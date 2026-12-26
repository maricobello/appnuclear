import type { Page } from "@playwright/test";
import { pt } from "../src/i18n/dict/pt";
import type { LiveConditions } from "../src/lib/types";
import { connectFromHeader, expect, test } from "./support/fixtures";

/**
 * (d) Páginas públicas: carregam sem erro de console, sem exceção não tratada e sem erro de
 * hidratação (React #418/#423/#425), no celular (360 px) e no desktop (1280 px), com os contratos
 * implantados no nó local (as telas leem a rede de verdade).
 */
const PAGES = [
  "/",
  "/usinas",
  "/usinas/ufv-horizonte-azul",
  "/usinas/ufv-horizonte-azul/investir",
  "/simulador",
  "/como-funciona",
  "/seguranca",
  "/sobre",
  "/verificar",
  "/carteira",
  "/portfolio",
  "/admin",
];
/** contas de teste do Hardhat que nenhum outro cenário usa */
const ACCOUNT_VAZAMENTO = 15;
const ACCOUNT_FAIXA = 16;
const HYDRATION = /hydrat|did not match|#418|#423|#425|server rendered HTML/i;

for (const width of [360, 1280]) {
  test.describe(`${width} px`, () => {
    test.use({ viewport: { width, height: width < 600 ? 780 : 900 } });

    for (const path of PAGES) {
      test(`${path} carrega limpa`, async ({ page, chain, consoleErrors }) => {
        void chain; // volta ao snapshot: a página lê os contratos do nó
        const res = await page.goto(path, { waitUntil: "load" });
        expect(res?.status(), `HTTP de ${path}`).toBeLessThan(400);
        await page.waitForLoadState("networkidle");
        await expect(page.locator("main, h1").first()).toBeVisible();
        expect(consoleErrors.filter((e) => HYDRATION.test(e)), "erros de hidratação").toEqual([]);
        expect(consoleErrors, "erros de console / exceções").toEqual([]);
        // nada vaza para os lados no celular
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(overflow, "rolagem horizontal").toBeLessThanOrEqual(1);
      });
    }
  });
}

/**
 * "Agora na usina" é buscado pelo navegador depois que a página abre: o serviço de clima não segura a
 * página, e a troca da espera pelos dados não empurra o que vem abaixo.
 */
test.describe("condições da usina agora", () => {
  const AO_VIVO = "**/api/usinas/ufv-horizonte-azul/ao-vivo";
  const agora: LiveConditions = {
    time: "2026-10-04T15:00:00.000Z",
    ghiWm2: 812,
    poaWm2: 874,
    tempC: 27.4,
    cloudCoverPct: 12,
    isDay: true,
    estimatedPowerKW: 777,
    forecast: ["04", "05", "06", "07", "08", "09", "10"].map((d) => ({ date: `2026-10-${d}`, ghiKWhM2: 5.6, poaKWhM2: 6.1, energyMWh: 6.4, tempMaxC: 31, cloudCoverPct: 20 })),
    provenance: { id: "open-meteo", name: "Open-Meteo", url: "https://open-meteo.com", fetchedAt: "2026-10-04T15:00:00.000Z", status: "live" },
  };
  const painelDe = (page: Page) => page.getByRole("heading", { name: pt.pd.live.title }).locator("xpath=..");

  for (const width of [360, 1280]) {
    test(`${width} px: espera com o espaço reservado, depois os dados`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      let liberar = () => {};
      const resposta = new Promise<void>((r) => (liberar = r));
      await page.route(AO_VIVO, async (route) => {
        await resposta;
        await route.fulfill({ json: agora });
      });
      await page.goto("/usinas/ufv-horizonte-azul");
      const painel = painelDe(page);
      await expect(painel.getByRole("status", { name: pt.common.loading })).toBeVisible();
      const antes = (await painel.boundingBox())!.height;
      liberar();
      await expect(painel.getByText("777 kW")).toBeVisible();
      await expect(painel.locator("svg, canvas").last()).toBeVisible();
      const depois = (await painel.boundingBox())!.height;
      expect(Math.abs(depois - antes), `altura do painel: ${antes} → ${depois}`).toBeLessThanOrEqual(24);
    });
  }

  test("serviço de clima fora do ar: a página segue inteira e o painel avisa", async ({ page }) => {
    await page.route(AO_VIVO, (route) => route.fulfill({ status: 503, json: { error: "indisponível" } }));
    await page.goto("/usinas/ufv-horizonte-azul");
    await expect(painelDe(page).getByText(pt.pd.live.unavailable)).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });
});

/**
 * Regressão: o estado da carteira de um visitante (cookie `wagmi.store`) não pode passar para o
 * HTML renderizado para o próximo. Com um config do wagmi único no servidor, a requisição com
 * cookie deixava a conexão gravada no processo, e a visita anônima seguinte recebia a tela em
 * "reconectando" (erro de hidratação #418 e endereço alheio no SSR).
 */
test("estado da carteira não vaza entre requisições no SSR", async ({ page, chain, consoleErrors, state }) => {
  void chain;
  const path = "/usinas/ufv-horizonte-azul/investir";
  const alheio = state.accounts[ACCOUNT_VAZAMENTO];
  const store = {
    state: {
      connections: {
        __type: "Map",
        value: [["e2e", { accounts: [alheio], chainId: 97, connector: { id: "dev.aferi.e2e", name: "Carteira E2E", type: "injected", uid: "e2e" } }]],
      },
      chainId: 97,
      current: "e2e",
    },
    version: 2,
  };
  const comCookie = await page.request.get(path, { headers: { cookie: `wagmi.store=${JSON.stringify(store)}` } });
  expect(comCookie.status()).toBe(200);

  const anonimo = await page.context().request.get(path, { headers: { cookie: "" } });
  const html = await anonimo.text();
  expect(html.toLowerCase(), "endereço do visitante anterior no HTML").not.toContain(alheio.slice(2, 10).toLowerCase());

  await page.goto(path, { waitUntil: "load" });
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("main").getByRole("button", { name: "Conectar carteira" })).toBeVisible();
  expect(consoleErrors.filter((e) => HYDRATION.test(e)), "erros de hidratação").toEqual([]);
  expect(consoleErrors, "erros de console / exceções").toEqual([]);
});

/**
 * A faixa "Conecte sua carteira" já vem no HTML do servidor: se entrasse depois, empurraria os cartões
 * bem na hora do toque. Quem está conectado não a recebe (o servidor lê a conexão no cookie).
 */
test("vitrine: a faixa da carteira segue a conexão já no HTML do servidor", async ({ page, browser, chain, useWallet, consoleErrors }) => {
  await useWallet(chain.account(ACCOUNT_FAIXA));
  const faixa = page.getByText(pt.banner.title);
  await page.goto("/usinas");
  await expect(faixa).toBeVisible();
  await connectFromHeader(page);
  await expect(faixa).toHaveCount(0);

  // o que o servidor manda para este visitante, sem o JavaScript corrigir nada
  const semJs = await browser.newContext({ baseURL: new URL(page.url()).origin, storageState: await page.context().storageState(), javaScriptEnabled: false });
  const doServidor = await semJs.newPage();
  await doServidor.goto("/usinas");
  await expect(doServidor.locator('main a[href^="/usinas/"]').first()).toBeVisible();
  await expect(doServidor.getByText(pt.banner.title)).toHaveCount(0);
  await semJs.close();

  // e a página volta conectada, sem a faixa e sem erro de hidratação
  await page.reload({ waitUntil: "networkidle" });
  await expect(page.getByRole("banner").getByRole("button", { name: /Conectar/ })).toHaveCount(0);
  await expect(faixa).toHaveCount(0);
  expect(consoleErrors, "erros de console / exceções").toEqual([]);
});
