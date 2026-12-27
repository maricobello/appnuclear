import { expect, test, type Page } from "@playwright/test";
import { ACCESS_CODE, advance, expectAccessible, fundTestWallet } from "./support";

const DAY = 86_400;
/** prazo de desistência nesta rede (10 min) e uma folga */
const AFTER_WINDOW = 11 * 60;

const enter = async (page: Page) => {
  await page.goto(`/token/entrar?codigo=${ACCESS_CODE}`);
  await expect(page).toHaveURL(/\/token$/);
};
/** A rede andou: recarrega em vez de esperar a próxima leitura (a carteira de teste volta sozinha). */
const later = async (page: Page, seconds: number, robot?: { robo: boolean }) => {
  await advance(seconds, robot);
  await page.reload();
};
const purchases = (page: Page) => page.getByRole("region", { name: "Suas compras" });
const position = (page: Page) => page.getByRole("region", { name: "Sua carteira" });

async function buy(page: Page, tokens: number) {
  await page.getByRole("spinbutton", { name: "Quantidade de AFERI" }).fill(String(tokens));
  await page.getByRole("button", { name: "Comprar com USDT de teste" }).click();
  await expect(purchases(page).getByRole("listitem").first()).toContainText(`${tokens.toLocaleString("pt-BR")} AFERI`);
}

test("a página só abre com o link de acesso, e some do endereço o código", async ({ page }) => {
  for (const url of ["/token", "/token/entrar?codigo=errado", "/token/entrar"]) {
    await page.goto(url);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Demonstração fechada");
    await expect(page.getByRole("main")).not.toContainText("AFERI");
  }
  const shortcut = page.getByRole("main").getByRole("link", { name: "Abrir a demonstração do token" });
  await page.goto("/torneira");
  await expect(page.getByRole("button", { name: "Conectar carteira" }).last()).toBeVisible();
  await expect(shortcut).toHaveCount(0);

  await enter(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Um token, um cofre de usinas solares");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await page.goto("/torneira");
  await shortcut.click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Um token, um cofre de usinas solares");
});

test("comprar, ver para onde o dinheiro vai e desistir com tudo de volta", async ({ page }) => {
  await enter(page);
  await fundTestWallet(page);
  await page.getByRole("spinbutton", { name: "Quantidade de AFERI" }).fill("100");
  const line = (label: string) => page.getByText(label, { exact: true }).locator("..");
  await expect(line("Você paga")).toContainText("102,50 USDT");
  // as duas partes somam o preço, e a do cofre é o valor de 100 tokens hoje
  const cents = async (label: string) => Number((await line(label).innerText()).replace(/\D/g, ""));
  expect((await cents("Vai para o cofre")) + (await cents("Fica com a Aferi"))).toBe(10_250);
  expect(await cents("Vai para o cofre")).toBeGreaterThan(10_000);
  await buy(page, 100);

  const row = purchases(page).getByRole("listitem").first();
  await expect(row).toContainText("Dá para desistir até");
  await expect(position(page)).toContainText("9.897,50 USDT");
  await row.getByRole("button", { name: "Desistir" }).click();
  await expect(row).toContainText("não compra de novo nesta rodada");
  await row.getByRole("button", { name: "Confirmar desistência" }).click();
  await expect(row).toContainText("Você desistiu e recebeu 102,50 USDT de volta");
  await expect(position(page)).toContainText("10.000,00 USDT");
  await expect(page.getByText("Esta carteira desistiu de uma compra nesta rodada")).toBeVisible();
});

test("receber os tokens, o bônus pago pela energia e resgatar uma parte", async ({ page }) => {
  await enter(page);
  await fundTestWallet(page);
  await buy(page, 1000);

  // passado o prazo de desistência, a pessoa não precisa esperar o robô
  await later(page, AFTER_WINDOW, { robo: false });
  const row = purchases(page).getByRole("listitem").first();
  await row.getByRole("button", { name: "Receber tokens" }).click();
  await expect(row).toContainText("Entregue");
  await expect(position(page)).toContainText("1.000 AFERI");

  // um dia aqui é um mês de energia vendida: entra receita, e com ela o bônus de quem veio na primeira faixa
  await later(page, DAY);
  await position(page).getByRole("button", { name: "Receber bônus" }).click();
  await expect(position(page)).toContainText("Nada a receber agora");

  await position(page).getByRole("spinbutton", { name: "Quantidade para resgatar" }).fill("100");
  await position(page).getByRole("button", { name: "Resgatar" }).click();
  await expect(position(page)).toContainText("900 AFERI");
});

test("a página não promete ganho nem tem cara de oferta", async ({ page }) => {
  await enter(page);
  await expect(page.getByRole("table", { name: /Faixas de preço/ })).toBeVisible();
  await expect(page.getByText("Este token não está à venda")).toBeVisible();
  const text = await page.getByRole("main").innerText();
  expect(text).not.toMatch(/garantid|renda passiva|\bCDI\b|poupança|lucro certo|sem risco|lista de espera|reserve|avise-me|últim[ao]s (unidades|vagas)|não perca|\bcorra\b|quem (chega|entra) primeiro/i);
});

for (const [name, width] of [["computador", 1280], ["celular", 360]] as const) {
  test(`a página do token é acessível e cabe na tela (${name})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await enter(page);
    await expect(page.getByRole("table", { name: /Faixas de preço/ })).toBeVisible();
    await expectAccessible(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  });
}
