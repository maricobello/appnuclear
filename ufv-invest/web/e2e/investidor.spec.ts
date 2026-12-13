import type { Abi } from "viem";
import { identityRegistryAbi, offeringAbi } from "../src/lib/web3/abi";
import { ACCOUNT } from "./support/env";
import { connectFromHeader, expect, test, waitTx } from "./support/fixtures";

/**
 * (a) Jornada do investidor na "BSC testnet" (nó local): conectar a carteira → login SIWE →
 * KYC aprovado na hora pelo relayer do site → faucet de USDT → aprovação → aporte → posição no
 * portfólio → desistência dentro do prazo de 5 dias. No meio, a carteira troca de rede por conta
 * própria e o site precisa pedir a volta para a BNB Chain.
 */
const SLUG = "ufv-horizonte-azul";
const PLANT = "Usina Horizonte Azul";

test("investidor: conecta, faz KYC, investe, vê no portfólio e desiste", async ({ page, chain, state, useWallet, syncClock, consoleErrors }, testInfo) => {
  // o pedido de KYC fica na memória do servidor (não volta com o snapshot do nó): numa repetição do
  // teste (retry/--repeat-each) usa outra carteira, ainda sem cadastro
  const me = chain.account(ACCOUNT.investors[(testInfo.retry + testInfo.repeatEachIndex) % ACCOUNT.investors.length]);
  const { offering } = chain.plant(SLUG);
  await syncClock();
  // a carteira começa na BSC principal (56): o próprio connect do site pede a troca para a 97
  const wallet = await useWallet(me, 56);

  await page.goto(`/usinas/${SLUG}/investir`);
  await expect(page.getByText("Aberta", { exact: true })).toBeVisible();

  // ─── conectar + SIWE ────────────────────────────────────────────────────────────────────
  await connectFromHeader(page);
  expect(wallet.requested("eth_requestAccounts").length).toBeGreaterThan(0);
  expect(wallet.requested("wallet_switchEthereumChain").length).toBeGreaterThan(0);
  expect(wallet.chainId).toBe(97);
  // o "Entrar" do cabeçalho pede a assinatura SIWE logo depois de conectar → abre o formulário de KYC
  await expect(page.getByRole("textbox", { name: "Nome completo" })).toBeVisible();
  expect(wallet.requested("personal_sign")).toHaveLength(1);

  // ─── rede errada: a pessoa troca para a Ethereum na extensão ────────────────────────────
  await wallet.setChainFromWallet(1);
  const banner = page.getByRole("banner");
  await expect(banner.getByLabel("rede errada")).toBeVisible();
  await banner.getByRole("button", { expanded: false }).filter({ has: page.getByLabel("rede errada") }).click();
  await page.getByRole("menuitem", { name: /Trocar para BNB Smart Chain Testnet/ }).click();
  await expect(banner.getByLabel("rede errada")).toBeHidden();
  expect(wallet.chainId).toBe(97);
  await page.keyboard.press("Escape");

  // ─── KYC (relayer da testnet aprova na hora) ────────────────────────────────────────────
  await page.getByRole("textbox", { name: "Nome completo" }).fill("Maria Investidora Teste");
  await expect(page.getByRole("combobox", { name: "País de residência fiscal" })).toHaveValue("BR");
  await page.getByRole("textbox", { name: "CPF" }).fill("529.982.247-25");
  await page.getByRole("textbox", { name: "E-mail" }).fill("maria@example.com");
  await page.getByRole("checkbox", { name: /Autorizo o tratamento/ }).check();
  await page.getByRole("button", { name: "Enviar para verificação" }).click();
  // o painel relê o registro e libera o aporte
  const cotas = page.getByRole("spinbutton", { name: /^Cotas \(mín\./ });
  await expect(cotas).toBeVisible({ timeout: 40_000 });
  expect(await chain.read<boolean>(state.deployments.identityRegistry, identityRegistryAbi as Abi, "isVerified", [me])).toBe(true);

  // ─── faucet → aprovação → aporte ────────────────────────────────────────────────────────
  await cotas.fill("10");
  await page.getByRole("button", { name: "Pegar USDT de teste (faucet)" }).click();
  await waitTx(page, "Faucet de USDT de teste");
  await page.getByRole("button", { name: /^Aprovar / }).click();
  await waitTx(page, "Aprovação de USDT");
  await page.getByRole("button", { name: "Passo 2 de 2: Investir em 10 cotas" }).click();
  await waitTx(page, "Investimento");
  await expect(page.getByText("Sua reserva")).toBeVisible();
  await expect(page.getByText(/^10 cotas · /)).toBeVisible();
  const [committed] = await chain.read<readonly [bigint]>(offering, offeringAbi as Abi, "commitmentOf", [me]);
  expect(committed).toBe(10n);

  // ─── portfólio ──────────────────────────────────────────────────────────────────────────
  await page.goto("/portfolio");
  await expect(page.getByRole("heading", { name: "Meu portfólio" })).toBeVisible();
  const row = page.getByRole("row").filter({ hasText: PLANT });
  await expect(row).toBeVisible();
  await expect(row).toContainText("10 em custódia");

  // ─── desistência (dentro dos 5 dias) ────────────────────────────────────────────────────
  await page.goto(`/usinas/${SLUG}/investir`);
  await page.getByRole("button", { name: /^Desistir e receber / }).click();
  await waitTx(page, "Desistência");
  await expect(page.getByText("Você desistiu desta oferta")).toBeVisible();
  const after = await chain.read<readonly [bigint]>(offering, offeringAbi as Abi, "commitmentOf", [me]);
  expect(after[0]).toBe(0n);
  // o USDT voltou: 10.000 do faucet inteiros
  expect(await chain.usdtBalance(me)).toBe(10_000n * 10n ** 18n);

  expect(consoleErrors).toEqual([]);
});
