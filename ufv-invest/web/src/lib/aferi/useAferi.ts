"use client";

import { useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getContract, parseAbi, type Address } from "viem";
import { useConnection } from "wagmi";
import { getPublicClient } from "wagmi/actions";
import { useGuardedTx, type SafeTxParams } from "@/lib/invest/hooks";
import { useMounted } from "@/lib/useNow";
import { aferiRouterAbi, aferiSaleAbi, aferiTokenAbi, aferiVaultAbi, erc20Abi, identityRegistryAbi } from "@/lib/web3/abi";
import { MULTICALL3_ADDRESS, TARGET_CHAIN_ID } from "@/lib/web3/chains";
import { wagmiConfig } from "@/lib/web3/config";
import { aferiContracts } from "@/lib/web3/deployments";
import { AFERI_ERRORS } from "./errors";
import { checkAferiTx } from "./guard";

/**
 * Leituras do programa AFERI. Cada `Promise.all` vira uma chamada só ao Multicall3, então os números de
 * um mesmo bloco vêm juntos. A hora é a da rede, a mesma que os contratos usam: o relógio do aparelho
 * pode estar errado.
 */
const POLL_MS = 15_000;
const LIVE = ["aferi", "agora"];

function open() {
  const c = aferiContracts();
  const client = getPublicClient(wagmiConfig, { chainId: TARGET_CHAIN_ID });
  if (!c || !client) throw new Error("o token AFERI não existe nesta rede");
  return {
    client,
    contracts: c,
    sale: getContract({ address: c.sale, abi: aferiSaleAbi, client }).read,
    vault: getContract({ address: c.vault, abi: aferiVaultAbi, client }).read,
    token: getContract({ address: c.token, abi: aferiTokenAbi, client }).read,
    router: getContract({ address: c.router, abi: aferiRouterAbi, client }).read,
    usdt: getContract({ address: c.paymentToken, abi: erc20Abi, client }).read,
    registry: getContract({ address: c.identityRegistry, abi: identityRegistryAbi, client }).read,
    clock: getContract({ address: MULTICALL3_ADDRESS, abi: parseAbi(["function getCurrentBlockTimestamp() view returns (uint256)"]), client }).read,
  };
}

/** Regras gravadas nos contratos: não mudam nunca. */
async function readRules() {
  const { sale, vault, token, router } = open();
  const [count, minPurchase, maxWalletBps, minTargetBps, withdrawalWindow, maxRoundDuration, roundInterval, cap, exitFeeBps, redemptionCapBps, hurdleBps, performanceFeeBps, feeBps, pioneerBps] = await Promise.all([
    sale.roundCount(),
    sale.minPurchase(),
    sale.maxWalletBps(),
    sale.minTargetBps(),
    sale.withdrawalWindow(),
    sale.maxRoundDuration(),
    sale.minRoundInterval(),
    token.maxSupply(),
    vault.exitFeeBps(),
    vault.redemptionCapBps(),
    vault.hurdleBps(),
    vault.performanceFeeBps(),
    router.feeBps(),
    router.pioneerBps(),
  ]);
  const rounds = await Promise.all(Array.from({ length: Number(count) }, (_, i) => sale.round([BigInt(i)])));
  return {
    rounds,
    minPurchase,
    maxWalletPct: Number(maxWalletBps) / 100,
    minTargetPct: Number(minTargetBps) / 100,
    withdrawalWindow: Number(withdrawalWindow),
    maxRoundDuration: Number(maxRoundDuration),
    roundInterval: Number(roundInterval),
    cap,
    exitFeeBps: Number(exitFeeBps),
    redemptionCapPct: Number(redemptionCapBps) / 100,
    hurdlePct: Number(hurdleBps) / 100,
    performancePct: Number(performanceFeeBps) / 100,
    feePct: Number(feeBps) / 100,
    pioneerPct: Number(pioneerBps) / 100,
  };
}

/** Situação do programa: rodada, cofre e resgate. */
async function readProgram() {
  const { sale, vault, token, clock } = open();
  const [now, sharePrice, unitPrice, cash, assets, energyReceived, positions, redeemable, redemptionsOpenedAt, redemptionsPausedUntil, minted, openings, current, isOpen, remaining, paused] = await Promise.all([
    clock.getCurrentBlockTimestamp(),
    vault.sharePrice(),
    vault.costOf([10n ** 18n]),
    vault.cash(),
    vault.totalAssets(),
    vault.totalEnergyReceived(),
    vault.positions(),
    vault.redeemableNow(),
    vault.redemptionsOpenedAt(),
    vault.redemptionsPausedUntil(),
    token.totalMinted(),
    sale.openingCount(),
    sale.currentRound(),
    sale.isOpen(),
    sale.remaining(),
    sale.paused(),
  ]);
  const last = openings - 1n;
  const [opening, state] = openings > 0n ? await Promise.all([sale.opening([last]), sale.stateOf([last])]) : [];
  return {
    now: Number(now),
    /** valor de hoje de 1 AFERI, e o mesmo arredondado a favor do cofre (o que ele cobra na entrega) */
    sharePrice,
    unitPrice,
    cash,
    assets,
    energyReceived,
    plants: positions,
    redemption: { opened: redemptionsOpenedAt > 0n, pausedUntil: Number(redemptionsPausedUntil), available: redeemable },
    minted,
    /** linha da tabela em venda ou a próxima; igual ao total de rodadas quando todas terminaram */
    currentRound: Number(current),
    paused,
    opening: opening && { id: Number(last), round: opening.round, price: opening.price, sold: opening.sold, openedAt: Number(opening.openedAt), closedAt: Number(opening.closedAt), state: Number(state), isOpen, remaining },
  };
}

/** O que a carteira conectada tem no programa. */
async function readHolding(account: Address) {
  const { contracts, sale, token, usdt, registry, clock } = open();
  const [now, usdtBalance, allowance, tokens, verified, bonus, points, room, ids] = await Promise.all([
    clock.getCurrentBlockTimestamp(),
    usdt.balanceOf([account]),
    usdt.allowance([account, contracts.sale]),
    token.balanceOf([account]),
    registry.isVerified([account]),
    token.bonusOf([account]),
    token.pioneerPoints([account]),
    sale.walletRoom([account]),
    sale.purchasesOf([account]),
  ]);
  const recent = [...ids].reverse().slice(0, 20);
  const list = await Promise.all(recent.map((id) => sale.purchase([id])));
  const openings = [...new Set(list.map((p) => p.opening))];
  const states = new Map(
    await Promise.all(
      openings.map(async (o) => {
        const id = BigInt(o);
        const [opening, state, stopped] = await Promise.all([sale.opening([id]), sale.stateOf([id]), sale.deliveryPaused([id])]);
        return [o, { round: opening.round, state: Number(state), stopped }] as const;
      }),
    ),
  );
  return {
    now: Number(now),
    usdt: usdtBalance,
    allowance,
    tokens,
    verified,
    bonus,
    points,
    room,
    purchases: list.map((p, i) => ({ id: recent[i], tokens: p.tokens, paid: p.paid, boughtAt: Number(p.boughtAt), status: Number(p.status), opening: p.opening, ...states.get(p.opening)! })),
  };
}

export type Rules = Awaited<ReturnType<typeof readRules>>;
export type Program = Awaited<ReturnType<typeof readProgram>>;
export type Holding = Awaited<ReturnType<typeof readHolding>>;

export const useRules = () => useQuery({ queryKey: ["aferi", "regras"], queryFn: readRules, staleTime: Infinity });
export const useProgram = () => useQuery({ queryKey: [...LIVE, "programa"], queryFn: readProgram, refetchInterval: POLL_MS });

export function useHolding() {
  const { address } = useConnection();
  const account = useMounted() ? address : undefined;
  return useQuery({ queryKey: [...LIVE, "carteira", account], queryFn: () => readHolding(account!), enabled: Boolean(account), refetchInterval: POLL_MS });
}

/** Executor das transações do token: só o que `checkAferiTx` permite, e os números da tela atualizados depois. */
export function useAferiTx() {
  const { run: runGuarded, ...tx } = useGuardedTx({ named: AFERI_ERRORS });
  const cache = useQueryClient();
  const run = useCallback(
    async (label: string, params: SafeTxParams, approveAmount?: bigint) => {
      const receipt = await runGuarded(label, checkAferiTx(aferiContracts(), { ...params, approveAmount }), params);
      if (receipt) await cache.invalidateQueries({ queryKey: LIVE });
      return receipt;
    },
    [runGuarded, cache],
  );
  return { ...tx, run };
}
