import type { Abi } from "viem";
import { offeringAbi, plantTokenAbi } from "../src/lib/web3/abi";
import { ACCOUNT } from "./support/env";
import { connectFromHeader, expect, test, waitTx } from "./support/fixtures";

/**
 * (b) Operador na tela /admin, com a própria carteira: aceitar a administração dos contratos (o
 * deploy deixou a transferência pendente, com espera de 2 dias), encerrar a oferta que bateu a
 * meta depois do prazo de desistência (finalize), entregar as cotas (settle) e distribuir
 * rendimentos. A meta é completada por "investidores de fundo" direto no nó.
 */
const SLUG = "ufv-horizonte-azul";
const PLANT = "Usina Horizonte Azul";

test("admin: aceita a administração, encerra a oferta e distribui rendimentos", async ({ page, chain, state, useWallet, syncClock, consoleErrors }) => {
  const { offering, token } = chain.plant(SLUG);
  await chain.reachSoftCap(SLUG);
  // a espera da transferência de admin (2 dias) já passou
  await chain.warp(2 * 86_400 + 3_600);
  await syncClock();
  await useWallet(state.admin);

  await page.goto("/admin");
  await connectFromHeader(page);

  // ─── aceitar a administração (registro + token e oferta de cada usina) ──────────────────
  const total = 1 + 2 * Object.keys(state.deployments.plants).length;
  await expect(page.getByText(`Você é administrador de 0 de ${total} contratos. ${total} prontos para aceitar.`)).toBeVisible();
  await page.getByRole("button", { name: `Aceitar todos (${total})` }).click();
  await expect(page.getByText(`Você é administrador de ${total} de ${total} contratos.`, { exact: true })).toBeVisible({ timeout: 90_000 });
  expect(await chain.read<string>(offering, offeringAbi as Abi, "defaultAdmin")).toBe(state.admin);

  // ─── encerrar (finalize) depois do fim da captação + prazo de desistência ───────────────
  await chain.pastWithdrawalWindow(SLUG);
  await syncClock();
  await page.reload();
  // linha da usina no card "Ofertas"
  const offers = page.locator("div.py-4").filter({ has: page.getByText(PLANT, { exact: true }) });
  await expect(offers.getByText("Meta atingida")).toBeVisible();
  await offers.getByRole("button", { name: "Encerrar com sucesso" }).click();
  await waitTx(page, "Encerrar AFHAZ1");
  await expect(offers.getByText("Encerrada", { exact: true })).toBeVisible();

  // ─── entregar as cotas (settle) ─────────────────────────────────────────────────────────
  await offers.getByRole("button", { name: "Entregar cotas (lote de 50)" }).click();
  await waitTx(page, "Entregar cotas AFHAZ1");
  await expect(offers.getByRole("button", { name: "Entregar cotas (lote de 50)" })).toBeHidden();
  expect(await chain.read<boolean>(token, plantTokenAbi as Abi, "mintingFinished")).toBe(true);

  // ─── distribuir rendimentos ─────────────────────────────────────────────────────────────
  const dist = page.locator(".glass").filter({ has: page.getByRole("heading", { name: "Distribuir rendimentos" }) });
  await dist.getByRole("combobox", { name: "Usina" }).selectOption(SLUG);
  await dist.getByRole("button", { name: "Pegar USDT de teste" }).click();
  await waitTx(page, "Faucet de USDT de teste");
  await dist.getByRole("textbox", { name: "Valor (USDT)" }).fill("3500");
  await dist.getByRole("textbox", { name: "Período" }).fill("2027-01");
  await dist.getByRole("button", { name: /^1\/2 · Aprovar/ }).click();
  await waitTx(page, "Aprovação de USDT");
  await dist.getByRole("button", { name: /^2\/2 · Distribuir/ }).click();
  await waitTx(page, `Distribuição AFHAZ1 2027-01`);
  expect(await chain.read<bigint>(token, plantTokenAbi as Abi, "totalDistributed")).toBe(3500n * 10n ** 18n);
  // cada um dos 7 investidores de fundo (500 cotas de 3.500) tem 500 USDT para resgatar
  expect(await chain.read<bigint>(token, plantTokenAbi as Abi, "claimable", [chain.account(ACCOUNT.seeds[0])])).toBe(500n * 10n ** 18n);

  expect(consoleErrors).toEqual([]);
});
