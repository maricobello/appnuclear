import type { Abi } from "viem";
import { erc20Abi, offeringAbi } from "../src/lib/web3/abi";
import { ACCOUNT } from "./support/env";
import { connectFromHeader, expect, test, waitTx } from "./support/fixtures";
import { currentStepName, funnelEvents, recordFunnel } from "./support/invest";
import type { MockWallet } from "./support/wallet";

/**
 * Segurança e conversão do fluxo de investimento (/usinas/[slug]/investir):
 *  - rejeição na carteira vira mensagem humana, nada é enviado e o evento só leva a categoria;
 *  - investidor com KYC on-chain pula o login/KYC e vai direto ao valor (aprovação exata → aporte → recibo);
 *  - contrato oficial sem código na rede → fluxo bloqueado, nenhuma transação é pedida;
 *  - recuperação de abandono: a quantidade escolhida volta depois de recarregar (sem endereço salvo).
 */
const SLUG = "ufv-vale-verde";

type Req = { method: string; params?: unknown[] };
type Res = { result?: unknown; error?: { code: number; message: string } };

/** A pessoa rejeita as próximas `n` transações na extensão (código 4001, como as carteiras reais). */
function rejectNextTx(wallet: MockWallet, n = 1) {
  const w = wallet as unknown as { handle: (r: Req) => Promise<Res> };
  const original = w.handle.bind(wallet);
  let left = n;
  w.handle = async (req) => {
    if (req.method === "eth_sendTransaction" && left > 0) {
      left--;
      return { error: { code: 4001, message: "User rejected the request." } };
    }
    return original(req);
  };
}

test("rejeição na carteira é explicada; investidor com KYC on-chain aprova o valor exato e recebe o recibo", async ({ page, chain, state, useWallet, consoleErrors }) => {
  const me = chain.account(ACCOUNT.investors[4]);
  const { offering } = chain.plant(SLUG);
  await chain.kyc(me);
  await chain.usdt(me, "50000");
  const wallet = await useWallet(me);
  rejectNextTx(wallet);
  await recordFunnel(page);

  await page.goto(`/usinas/${SLUG}/investir?cotas=5`);
  await expect(page.getByText("Aberta", { exact: true })).toBeVisible();
  await connectFromHeader(page);
  // KYC já no registro on-chain: login e verificação ficam para trás
  await expect.poll(() => currentStepName(page)).toContain("Autorizar USDT");
  await expect(page.getByRole("spinbutton", { name: /^Cotas \(mín\./ })).toHaveValue("5");

  const approve = page.getByRole("button", { name: /^Aprovar / });
  await approve.click();
  await expect(page.getByRole("status").filter({ hasText: "Você cancelou na carteira. Nada foi enviado" })).toBeVisible();
  const price = await chain.read<bigint>(offering, offeringAbi as Abi, "pricePerCota");
  expect(await chain.read<bigint>(state.deployments.paymentToken, erc20Abi as Abi, "allowance", [me, offering])).toBe(0n);

  await approve.click();
  await waitTx(page, "Aprovação de USDT");
  expect(await chain.read<bigint>(state.deployments.paymentToken, erc20Abi as Abi, "allowance", [me, offering])).toBe(price * 5n);
  await page.getByRole("button", { name: "Passo 2 de 2: Investir em 5 cotas" }).click();
  await waitTx(page, "Investimento");
  await expect(page.getByRole("heading", { name: "Aporte confirmado" })).toBeVisible();
  const [committed] = await chain.read<readonly [bigint]>(offering, offeringAbi as Abi, "commitmentOf", [me]);
  expect(committed).toBe(5n);

  const events = await funnelEvents(page);
  expect(events.some((e) => e.e === "invest_error" && e.props?.tipo === "rejected")).toBe(true);
  expect(events.some((e) => e.e === "invest_success" && e.props?.faixa === "5-9" && e.props?.cotas === undefined)).toBe(true);
  expect(JSON.stringify(events).toLowerCase()).not.toContain(me.slice(2).toLowerCase());
  // só o que a pessoa confirmou chegou à rede: a aprovação (a rejeitada não saiu da extensão) e o aporte
  expect(wallet.requested("eth_sendTransaction")).toHaveLength(2);
  expect(consoleErrors).toEqual([]);
});

test("contrato oficial sem código na rede: fluxo bloqueado e nenhuma transação pedida", async ({ page, chain, useWallet }) => {
  const me = chain.account(ACCOUNT.investors[4]);
  const { offering } = chain.plant(SLUG);
  await chain.kyc(me);
  await chain.rpc("hardhat_setCode", [offering, "0x"]);
  const wallet = await useWallet(me);
  await recordFunnel(page);

  await page.goto(`/usinas/${SLUG}/investir`);
  await expect(page.getByRole("alert").filter({ hasText: "Operação bloqueada por segurança" })).toBeVisible();
  await connectFromHeader(page);
  await expect(page.getByRole("alert").filter({ hasText: "Operação bloqueada por segurança" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Aprovar / })).toHaveCount(0);
  expect(wallet.requested("eth_sendTransaction")).toHaveLength(0);
  const events = await funnelEvents(page);
  expect(events.some((e) => e.e === "invest_blocked" && e.props?.tipo === "no_code")).toBe(true);
});

test("recuperação de abandono: a quantidade escolhida volta ao recarregar (sem dados da carteira)", async ({ page, chain, consoleErrors }) => {
  // `chain` volta o nó ao snapshot (o teste anterior apagou o código da oferta)
  void chain;
  await page.goto(`/usinas/${SLUG}/investir`);
  await expect(page.getByText("Aberta", { exact: true })).toBeVisible();
  // sem carteira o fluxo mostra a etapa de conexão; a quantidade vem da caixa da usina ou do salvo
  await expect.poll(() => currentStepName(page)).toContain("Conectar carteira");
  await page.evaluate((slug) => localStorage.setItem(`aferi:investir:${slug}`, JSON.stringify({ v: 1, cotas: 25, step: "approve", at: Date.now() })), SLUG);
  await page.reload();
  await expect(page.getByText(/Bem-vindo de volta: retomamos seu aporte de 25 cotas/)).toBeVisible();
  await page.getByRole("button", { name: "Começar de novo" }).click();
  await expect(page.getByText(/Bem-vindo de volta/)).toBeHidden();
  const saved = await page.evaluate(() => JSON.stringify(Object.entries(localStorage)));
  expect(saved).not.toMatch(/0x[0-9a-f]{40}/i);
  expect(consoleErrors).toEqual([]);
});
