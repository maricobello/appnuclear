import { readFile } from "node:fs/promises";
import type { Locator, Page } from "@playwright/test";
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
  // a foto principal vem pronta, como arquivo estático (convertida na hora, cada visitante esperava segundos)
  const foto = hero.locator("img").first();
  await expect.poll(() => foto.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0), "foto principal carregada").toBe(true);
  expect(await foto.evaluate((i: HTMLImageElement) => i.currentSrc)).toMatch(/\/_next\/static\/media\/hero-/);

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

test("relatório da carteira: a demonstração baixa em PDF, feito no navegador", async ({ page, consoleErrors }) => {
  await abrir(page, "/portfolio/relatorio");
  await page.getByRole("button", { name: pt.pf.seeDemo }).click();
  await semRolagemHorizontal(page);
  const espera = page.waitForEvent("download");
  await page.getByRole("button", { name: pt.rel.download }).click();
  const arquivo = await espera;
  expect(arquivo.suggestedFilename()).toMatch(/^RC-DEMO-\d{8}-[A-F0-9]{6}\.pdf$/);
  const pdf = await readFile(await arquivo.path());
  expect(pdf.subarray(0, 5).toString("latin1"), "assinatura %PDF-").toBe("%PDF-");
  expect(pdf.subarray(-1024).toString("latin1"), "PDF completo (marcador %%EOF)").toContain("%%EOF");
  expect(consoleErrors, "erros de console / exceções").toEqual([]);
});

test("vitrine: abrir não gasta pedidos extras no servidor e o toque na usina mostra que está carregando", async ({ page, consoleErrors }) => {
  const extras: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).searchParams.has("_rsc")) extras.push(new URL(r.url()).pathname);
  });
  await abrir(page, "/usinas");
  await page.locator("footer").scrollIntoViewIfNeeded(); // todos os links passam pela tela
  await page.waitForLoadState("networkidle");
  expect(extras, "pré-carregamento de links (cada um é uma execução do Worker)").toEqual([]);

  // segura a resposta da próxima página: enquanto ela não chega, a barra de progresso aparece
  let soltar = () => {};
  const espera = new Promise<void>((ok) => (soltar = ok));
  await page.route(/[?&]_rsc=/, async (route) => {
    await espera;
    await route.fallback();
  });
  await page.locator(`main a[href="/usinas/${alvo.usina}"]`).click();
  const progresso = page.getByRole("progressbar", { name: pt.common.loading });
  await expect(progresso).toBeVisible();
  soltar();
  await expect(page.locator("section#resumo")).toBeVisible();
  await expect(progresso).toHaveCount(0);
  expect(consoleErrors, "erros de console / exceções").toEqual([]);
});

/**
 * O que decide a visita vem pronto do servidor, no lugar certo: sem JavaScript, nada pode faltar.
 * Conteúdo dentro de um Suspense ou loading.tsx chega escondido e só aparece quando um script o move:
 * no celular em 4G, a página da usina ficava 2,5 s a mais no esqueleto (docs/qualidade.md).
 */
test.describe("conteúdo visível já na primeira pintura (sem JavaScript)", () => {
  test.use({ javaScriptEnabled: false });
  const visivel: [string, (page: Page) => Locator[]][] = [
    ["/", (p) => [p.locator('main a[href="/usinas"]').first()]],
    // a faixa da carteira também: se entrar depois, empurra os cartões na hora do toque
    ["/usinas", (p) => [p.getByText(pt.banner.title), p.locator(`main a[href="/usinas/${alvo.usina}"] h3`)]],
    [`/usinas/${alvo.usina}`, (p) => [p.locator("section#resumo"), p.locator(`section#resumo a[href="/usinas/${alvo.usina}/investir"]`)]],
    [`/usinas/${alvo.usina}/investir`, (p) => [p.locator("main h1"), p.locator("main")]],
    [`/simulador?usina=${alvo.usina}&cotas=7`, (p) => [p.locator("#sim-usina"), p.locator("#sim-cotas")]],
  ];
  for (const [caminho, partes] of visivel) {
    test(caminho.replace(/\?.*/, ""), async ({ page }) => {
      const res = await page.goto(caminho);
      expect(res?.status(), `HTTP de ${caminho}`).toBe(200);
      for (const parte of partes(page)) await expect(parte).toBeVisible();
      if (caminho.startsWith("/simulador")) await expect(page.locator("#sim-cotas"), "a quantidade do link").toHaveValue("7");
    });
  }
});

/** As demais páginas públicas: carregam, sem erro de console e sem vazar para os lados. */
for (const caminho of [`/usinas/${alvo.usina}/investir`, "/como-funciona", "/seguranca", "/sobre", "/verificar", "/privacidade"]) {
  test(`${caminho} carrega limpa`, async ({ page, consoleErrors }) => {
    await abrir(page, caminho);
    await semRolagemHorizontal(page);
    expect(consoleErrors, "erros de console / exceções").toEqual([]);
  });
}
