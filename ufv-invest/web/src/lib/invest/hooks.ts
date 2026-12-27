"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Abi, Address, TransactionReceipt } from "viem";
import type { Config } from "wagmi";
import { getConnection, getPublicClient, simulateContract, switchChain, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { wagmiConfig } from "@/lib/web3/config";
import { NETWORKS, TARGET_CHAIN_ID } from "@/lib/web3/chains";
import type { TxState } from "@/lib/web3/useTx";
import { track } from "@/lib/analytics";
import { useT } from "@/i18n/client";
import { checkTx, GuardError, type ExpectedContracts, type TxKind } from "./guard";
import { classifyTxError, humanizeTxError, type ErrorTexts, type TxErrorKind } from "./errors";
import { gasCostWei, TYPICAL_GAS } from "./gas";
import type { InvestStep } from "./steps";

export type SafeTxParams = { address: Address; abi: Abi; functionName: string; args?: readonly unknown[] };
type SimulateArgs = Parameters<typeof simulateContract>[1];
type WriteArgs = Parameters<typeof writeContract>[1];

type Problem = "invest_blocked" | "invest_error";

/**
 * Executor de transações com trava, mais estrito que o `useTx` genérico:
 *  1. TRAVA: quem chama confere contrato, função, destinatário e valor contra o deployments.json e passa o
 *     que não bateu em `issues`; com qualquer item ali a carteira nem abre;
 *  2. confere/troca a rede; 3. SIMULA (eth_call) — se reverter, mostra o motivo sem abrir a carteira;
 *  4. pede a assinatura; 5. aguarda 1 confirmação.
 * Erros viram mensagens humanas por categoria (rejeição, gás, saldo, nonce, rede…). `named` acrescenta
 * frases para erros próprios dos contratos da tela. `report` recebe só a categoria do problema: nunca
 * endereço, hash ou mensagem crua.
 */
export function useGuardedTx({ named, report }: { named?: Record<string, string>; report?: (event: Problem, tipo: string) => void } = {}) {
  const [state, setState] = useState<TxState & { kind?: TxErrorKind }>({ step: "idle" });
  const { d } = useT();
  const texts: ErrorTexts = useMemo(() => ({ kinds: d.ix.err, refused: d.tx.refused, named: { ...(d.tx.e as Record<string, string>), ...named } }), [d, named]);

  const run = useCallback(
    async (label: string, issues: readonly string[], params: SafeTxParams): Promise<TransactionReceipt | null> => {
      try {
        if (issues.length) {
          report?.("invest_blocked", issues[0]);
          throw new GuardError(issues);
        }
        const conn = getConnection(wagmiConfig);
        if (!conn.address) throw new Error("wallet not connected");
        if (conn.chainId !== TARGET_CHAIN_ID) {
          setState({ step: "switching", label });
          await switchChain(wagmiConfig, { chainId: TARGET_CHAIN_ID });
        }
        setState({ step: "simulating", label });
        const { request } = await simulateContract(wagmiConfig as Config, { ...params, account: conn.address, chainId: TARGET_CHAIN_ID } as unknown as SimulateArgs);
        setState({ step: "signing", label });
        const hash = await writeContract(wagmiConfig as Config, request as unknown as WriteArgs);
        setState({ step: "pending", label, hash });
        const receipt = await waitForTransactionReceipt(wagmiConfig, { hash, chainId: TARGET_CHAIN_ID, confirmations: 1 });
        if (receipt.status !== "success") throw new Error(d.tx.reverted);
        setState({ step: "done", label, hash });
        return receipt;
      } catch (e) {
        const c = classifyTxError(e);
        if (c.kind !== "guard") report?.("invest_error", c.kind);
        setState((s) => ({ step: "error", label, hash: s.hash, kind: c.kind, error: humanizeTxError(c, texts) }));
        return null;
      }
    },
    [report, texts, d.tx.reverted],
  );

  const reset = useCallback(() => setState({ step: "idle" }), []);
  const busy = state.step === "switching" || state.step === "simulating" || state.step === "signing" || state.step === "pending";
  return { state, run, reset, busy };
}

/** Transações da compra de cotas de uma usina: a trava é a lista oficial dela (guard.ts). */
export function useSafeTx(expected: ExpectedContracts | null, slug: string) {
  const report = useCallback((event: Problem, tipo: string) => track(event, { slug, tipo }), [slug]);
  const { run: runGuarded, ...tx } = useGuardedTx({ report });
  const run = useCallback(
    (label: string, kind: TxKind, params: SafeTxParams, approveAmount?: bigint) =>
      runGuarded(label, checkTx(expected, { kind, chainId: TARGET_CHAIN_ID, address: params.address, functionName: params.functionName, args: params.args, approveAmount }), params),
    [runGuarded, expected],
  );
  return { ...tx, run };
}

const keyArgs = (args?: readonly unknown[]) => JSON.stringify(args ?? [], (_k, v) => (typeof v === "bigint" ? v.toString() : v));

/**
 * Custo de gás estimado de uma etapa (em wei). Com a carteira conectada estima na rede; se a
 * estimativa reverter (ex.: aporte antes da aprovação) ou a rede falhar, usa o valor típico.
 */
export function useGasQuote(kind: "approve" | "commit", params: SafeTxParams | null, account: Address | undefined): { wei: bigint; live: boolean } {
  const typical = gasCostWei(TYPICAL_GAS[kind], NETWORKS[TARGET_CHAIN_ID].gasPriceWei);
  const q = useQuery({
    queryKey: ["aferi-gas", kind, params?.address, params?.functionName, keyArgs(params?.args), account],
    enabled: Boolean(params && account),
    staleTime: 30_000,
    retry: false,
    queryFn: async () => {
      const client = getPublicClient(wagmiConfig, { chainId: TARGET_CHAIN_ID });
      if (!client || !params || !account) return null;
      const price = await client.getGasPrice().catch(() => NETWORKS[TARGET_CHAIN_ID].gasPriceWei);
      const gas = await client.estimateContractGas({ address: params.address, abi: params.abi, functionName: params.functionName, args: params.args as unknown[], account }).catch(() => TYPICAL_GAS[kind]);
      return gasCostWei(gas, price).toString();
    },
  });
  return q.data ? { wei: BigInt(q.data), live: true } : { wei: typical, live: false };
}

const seenSteps = new Set<string>();

/** `invest_step` uma vez por etapa e por visita (a aba guarda o conjunto só em memória). */
export function useStepTracking(slug: string, step: InvestStep, active: boolean) {
  useEffect(() => {
    if (!active) return;
    const k = `${slug}:${step}`;
    if (seenSteps.has(k)) return;
    seenSteps.add(k);
    track("invest_step", { slug, tipo: step });
  }, [slug, step, active]);
}
