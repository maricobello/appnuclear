import { pt } from "../src/i18n/dict/pt";
import { alvo } from "./support/alvo";
import { abrir, expect, hidratado, lerBRL, semRolagemHorizontal, test } from "./support/fixtures";

/**
 * Regressão ao vivo das páginas que decidem a visita: início → vitrine → usina → simulador.
 * Roda nos projetos "desktop" (1280 px) e "celular" (360 px): em todos, sem erro de console e sem
 * rolagem horizontal. Só leitura (ver support/fixtures.ts).
 */

test("início: tese e chamadas para investir e simular", async ({ page, consoleErrors }) => {
  await abrir(page, "/");
  const hero = page.locator("main section").first();
  await expect(hero.locator("h1")).toHaveText(/\S/);
  const cta = hero.locator('a[href="/usinas"]');
  await expect(cta).toBeVisible();
  await expect(cta).toHaveAccessibleName(/\S/);
  await expect(hero.locator('a[href^="/simulador"]')).toBeVisible();
  await semRolagemHorizontal(page);

  // a chamada principal leva à vitrine
  await cta.click();
  await expect(page).toHaveURL(/\/usinas$/);
  await expect(page.locator("main h1")).toHaveText(pt.vit.h1);
  expect(consoleErrors, "erros de console / exceções").toEqual([]);
});

test("vitrine: lista as usinas com retorno projetado e valor da cota", async ({ page, consoleErrors }) => {
  await abrir(page, "/usinas");
  const cards = page.locator('main a[href^="/usinas/"]').filter({ has: page.locator("h3") });
  await expect(cards.first()).toBeVisible();
  const todos = await cards.all();
  expect(todos.length, "usinas na vitrine").toBeGreaterThanOrEqual(1);
  for (const card of todos) {
    await expect(card.locator("h3")).toHaveText(/\S/);
    await expect(card).toContainText(/\d+,\d+\s*%/);
    await expect(card).toContainText(/R\$\s*\d/);
  }
  await expect(page.locator(`main a[href="/usinas/${alvo.usina}"]`), `a usina ${alvo.usina} está na vitrine`).toHaveCount(1);
  await semRolagemHorizontal(page);
  expect(consoleErrors, "erros de console / exceções").toEqual([]);
});

test("usina: resumo para decisão com retorno, investir, simular e relatório", async ({ page, consoleErrors }) => {
  await abrir(page, `/usinas/${alvo.usina}`);
  const resumo = page.locator("section#resumo");
  await expect(resumo).toBeVisible();
  await expect(resumo.getByRole("heading", { name: pt.pd.sum.title })).toBeVisible();
  await expect(resumo.getByText(pt.pd.sum.irr, { exact: true })).toBeVisible();
  await expect(resumo).toContainText(/\d+,\d+\s*%/);
  await expect(resumo.locator(`a[href="/usinas/${alvo.usina}/investir"]`)).toBeVisible();
  await expect(resumo.locator(`a[href^="/simulador?usina=${alvo.usina}"]`)).toBeVisible();
  await expect(resumo.locator(`a[href="/api/usinas/${alvo.usina}/relatorio"]`)).toBeVisible();
  await semRolagemHorizontal(page);
  expect(consoleErrors, "erros de console / exceções").toEqual([]);
});

test("simulador: total e renda acompanham a quantidade de cotas", async ({ page, consoleErrors }) => {
  await abrir(page, `/simulador?usina=${alvo.usina}`);
  await expect(page.locator("#sim-usina")).toHaveValue(alvo.usina);
  // menor bloco que contém a escolha da usina e o cálculo
  const calc = page.locator("div").filter({ has: page.locator("#sim-usina") }).filter({ has: page.locator("#sim-cotas") }).last();
  const valor = (rotulo: string) => calc.getByText(rotulo, { exact: true }).locator("xpath=following-sibling::*[1]");
  const preco = lerBRL(await valor(pt.sim.pricePerShare).innerText());
  const mensalPorCota = lerBRL(await valor(pt.sim.monthlyPerShare).innerText());
  expect(preco, "valor da cota").toBeGreaterThan(0);
  expect(mensalPorCota, "distribuição mensal por cota").toBeGreaterThan(0);

  // os valores exibidos são arredondados (cota sem centavos, renda com 2 casas): tolerância de meio dígito por cota
  const confere = async (n: number) => {
    await expect.poll(async () => Math.abs(lerBRL(await valor(pt.sim.total).innerText()) - n * preco), { message: `total de ${n} cotas` }).toBeLessThanOrEqual(0.5 * n + 0.5);
    await expect.poll(async () => Math.abs(lerBRL(await valor(pt.sim.monthlyEst).innerText()) - n * mensalPorCota), { message: `renda de ${n} cotas` }).toBeLessThanOrEqual(0.005 * n + 0.005);
  };

  const cotas = page.locator("#sim-cotas");
  await hidratado(cotas);
  await cotas.fill("7");
  await expect(cotas).toHaveValue("7");
  await confere(7);
  await calc.getByRole("button", { name: pt.common.increase }).click();
  await expect(cotas).toHaveValue("8");
  await confere(8);

  await page.getByRole("button", { name: pt.sim.run, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`[?&]cotas=8(&|$)`));
  await expect(page.getByRole("img", { name: pt.sim.chartAria })).toBeVisible();
  await semRolagemHorizontal(page);
  expect(consoleErrors, "erros de console / exceções").toEqual([]);
});

/** As demais páginas públicas: carregam, sem erro de console e sem vazar para os lados. */
for (const caminho of [`/usinas/${alvo.usina}/investir`, "/como-funciona", "/seguranca", "/sobre", "/verificar", "/privacidade"]) {
  test(`${caminho} carrega limpa`, async ({ page, consoleErrors }) => {
    await abrir(page, caminho);
    await semRolagemHorizontal(page);
    expect(consoleErrors, "erros de console / exceções").toEqual([]);
  });
}
