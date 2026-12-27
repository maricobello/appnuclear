import { expect, test } from "@playwright/test";
import { connectTestWallet, expectAccessible, fundTestWallet } from "./support";

/** A rede de teste para quem nunca usou uma: criar carteira, receber dinheiro e comprar cotas. */
test("a torneira entrega gás, USDT e cadastro a uma carteira criada na hora", async ({ page }) => {
  await page.goto("/torneira");
  await expect(page.getByRole("heading", { level: 1, name: "Dinheiro de teste" })).toBeVisible();
  await connectTestWallet(page);
  await expect(page.getByText("Carteira ainda sem cadastro")).toBeVisible();

  await page.getByRole("button", { name: "Receber dinheiro de teste" }).click();
  await expect(page.getByText("Pronto. Sua carteira recebeu:")).toBeVisible();
  await expect(page.getByText("Carteira cadastrada")).toBeVisible();
  await expect(page.getByRole("definition").filter({ hasText: "10.000,00" })).toBeVisible();
  await expect(page.getByRole("link", { name: "ver transação" })).toHaveCount(3);

  // a mesma carteira volta depois de recarregar, e a torneira diz quando ela pode pedir de novo
  await page.reload();
  await expect(page.getByText("Carteira cadastrada")).toBeVisible();
  await page.getByRole("button", { name: "Receber dinheiro de teste" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Esta carteira já recebeu. Ela pode pedir de novo em");
});

test("compra de cotas com a carteira de teste, do zero ao recibo", async ({ page }) => {
  await page.goto("/usinas/ufv-serra-dourada/investir?cotas=10");
  await fundTestWallet(page);
  await page.getByRole("button", { name: /^Aprovar / }).click();
  await page.getByRole("button", { name: "Passo 2 de 2: Investir em 10 cotas" }).click();
  await expect(page.getByRole("heading", { name: "Aporte confirmado" })).toBeVisible();
});

test("a torneira é acessível", async ({ page }) => {
  await page.goto("/torneira");
  await expect(page.getByText(/^Esta rede está no ar desde/)).toBeVisible();
  await expectAccessible(page);
});
