import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

export const NETWORK_URL = "http://127.0.0.1:18602";
export const SITE_PORT = 13200;
export const SITE_URL = `http://localhost:${SITE_PORT}`;
/** código do link de acesso à página do token, só destes testes */
export const ACCESS_CODE = "codigo-de-teste-da-pagina-do-token";

/** Adianta o relógio da rede. O robô trabalha o tempo que passou, a não ser que `robo` seja falso. */
export async function advance(segundos: number, { robo = true } = {}) {
  const r = await fetch(`${NETWORK_URL}/local/avancar`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ segundos, robo }) });
  expect(r.ok, await r.text()).toBe(true);
}

/** Cria a carteira de teste do navegador e conecta, a partir do botão da página. */
export async function connectTestWallet(page: Page) {
  await page.getByRole("main").getByRole("button", { name: "Conectar carteira" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Conectar carteira" });
  await dialog.getByRole("button", { name: /Carteira de teste/ }).click();
  await expect(dialog).toBeHidden();
}

/** Conecta a carteira de teste e pega gás, USDT e cadastro na torneira. */
export async function fundTestWallet(page: Page) {
  await connectTestWallet(page);
  await page.getByRole("button", { name: "Receber dinheiro de teste" }).click();
}

/** Nenhuma violação séria ou crítica do axe (WCAG A e AA), com o conteúdo recolhido aberto. */
export async function expectAccessible(page: Page) {
  await page.locator("main details:not([open])").evaluateAll((ds) => ds.forEach((d) => d.setAttribute("open", "")));
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  const serious = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
}
