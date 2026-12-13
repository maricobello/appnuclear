import type { Abi } from "viem";
import { plantTokenAbi } from "../src/lib/web3/abi";
import { ACCOUNT } from "./support/env";
import { expect, test, waitTx } from "./support/fixtures";

/**
 * (c) O investidor resgata rendimentos no portfólio. Estado preparado direto no nó: aporte de 100
 * cotas + investidores de fundo até a meta, encerramento, entrega das cotas e uma distribuição de
 * 36.000 USDT para 3.600 cotas (10 USDT por cota → 1.000 USDT para o investidor).
 */
const SLUG = "ufv-horizonte-azul";
const PLANT = "Usina Horizonte Azul";

test("investidor resgata rendimentos (claim) no portfólio", async ({ page, chain, state, useWallet, syncClock, consoleErrors }) => {
  const me = chain.account(ACCOUNT.claimer);
  const { token } = chain.plant(SLUG);
  await chain.invest(me, SLUG, 100);
  await chain.reachSoftCap(SLUG); // +3.500 cotas dos investidores de fundo = 3.600 no total
  await chain.pastWithdrawalWindow(SLUG);
  // o deployer ainda é o admin (a transferência para a conta 1 não foi aceita neste cenário)
  await chain.finalizeAndSettle(SLUG, state.deployer);
  expect(await chain.read<bigint>(token, plantTokenAbi as Abi, "balanceOf", [me])).toBe(100n);
  await chain.distribute(SLUG, "36000");
  const before = await chain.usdtBalance(me);

  await syncClock();
  await useWallet(me);
  await page.goto("/portfolio");
  await page.getByRole("main").getByRole("button", { name: "Conectar carteira" }).click();
  await page.getByRole("dialog", { name: "Conectar carteira" }).getByRole("button", { name: /Carteira E2E/ }).click();

  const row = page.getByRole("row").filter({ hasText: PLANT });
  await expect(row.getByRole("cell").nth(1)).toHaveText("100");
  const claim = row.getByRole("button", { name: /^Resgatar R\$/ });
  await expect(claim).toBeVisible();
  await claim.click();
  await waitTx(page, `Resgate ${PLANT}`);
  await expect(claim).toBeHidden();

  expect((await chain.usdtBalance(me)) - before).toBe(1_000n * 10n ** 18n);
  expect(await chain.read<bigint>(token, plantTokenAbi as Abi, "claimable", [me])).toBe(0n);
  // a coluna "Distribuições recebidas" passa a mostrar o valor resgatado
  await expect(row.getByRole("cell").nth(3)).not.toHaveText(/R\$\s?0,00/);

  expect(consoleErrors).toEqual([]);
});
