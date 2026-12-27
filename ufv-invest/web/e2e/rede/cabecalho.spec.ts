import { expect, test, type Page } from "@playwright/test";
import { LOCALE_COOKIE, LOCALES } from "../../src/i18n/config";
import { pt } from "../../src/i18n/dict/pt";
import { connectTestWallet } from "./support";

/** (i) Do menor celular ao computador: todo botão do cabeçalho fica dentro da tela, e cada item do menu, em uma linha. */
const LARGURAS = [320, 360, 390, 402, 412, 430, 640, 768, 1024, 1100, 1280];

async function defeitosDoCabecalho(page: Page) {
  const defeitos: string[] = [];
  for (const largura of LARGURAS) {
    await page.setViewportSize({ width: largura, height: 800 });
    const achados = await page.locator("header").evaluate((header) => {
      const tela = document.documentElement.clientWidth;
      const visiveis = [...header.querySelectorAll("a, button")].filter((e) => e.getClientRects().length > 0);
      return visiveis.flatMap((e) => {
        const nome = e.getAttribute("aria-label") ?? e.textContent!.trim();
        const sobra = Math.round(e.getBoundingClientRect().right - tela);
        const texto = document.createRange();
        texto.selectNodeContents(e);
        const linhas = new Set([...texto.getClientRects()].map((r) => Math.round(r.top))).size;
        return [...(sobra > 0 ? [`"${nome}" passa ${sobra} px da borda`] : []), ...(e.closest("nav") && linhas > 1 ? [`"${nome}" em ${linhas} linhas`] : [])];
      });
    });
    defeitos.push(...achados.map((a) => `${largura} px: ${a}`));
  }
  return defeitos;
}

test("o cabeçalho cabe em qualquer tela, em todos os idiomas", async ({ page, baseURL }) => {
  const defeitos: string[] = [];
  for (const locale of LOCALES) {
    await page.context().addCookies([{ name: LOCALE_COOKIE, value: locale, url: baseURL! }]);
    await page.goto("/sobre");
    await expect(page.locator("html")).toHaveAttribute("lang", new RegExp(`^${locale}`));
    defeitos.push(...(await defeitosDoCabecalho(page)).map((d) => `${locale}, ${d}`));
  }
  expect(defeitos).toEqual([]);
});

test("com a carteira conectada, também", async ({ page }) => {
  await page.goto("/torneira");
  await connectTestWallet(page);
  await expect(page.locator('header button[aria-haspopup="menu"]')).toBeVisible();
  expect(await defeitosDoCabecalho(page)).toEqual([]);
});

test("no celular, a busca fica dentro do menu", async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 800 });
  await page.goto("/sobre");
  await page.getByRole("button", { name: pt.nav.openMenu }).click();
  const busca = page.getByRole("searchbox", { name: pt.nav.searchLabel });
  await expect(busca).not.toBeFocused(); // abrir o menu não chama o teclado do celular
  await busca.fill("lapa");
  await busca.press("Enter");
  await expect(page).toHaveURL(/\/usinas\?q=lapa$/);
  await expect(page.getByRole("navigation", { name: pt.nav.mainMobile })).toBeHidden();
});
