import { test as base, expect, type APIResponse, type Locator, type Page, type Response } from "@playwright/test";
import { alvo, LIMITE_CPU } from "./alvo";

/**
 * Fixtures da regressão ao vivo. Tudo aqui é SÓ LEITURA contra o site publicado:
 *
 *  - `page`: antes de cada teste a página ganha três travas —
 *     1. Global Privacy Control ligado: o `track()` do funil não envia nada (lib/analytics.ts);
 *     2. qualquer pedido ao próprio site que não seja GET/HEAD é abortado e falha o teste (nenhum
 *        lead, KYC, login ou evento chega à produção, nem por engano de um teste novo);
 *     3. o beacon do Cloudflare Web Analytics é respondido localmente (o monitor não conta visita).
 *  - `consoleErrors`: erros de console e exceções da página. Falha de rede de um recurso de
 *    TERCEIRO (RPC público, WalletConnect…) vira anotação "aviso" em vez de erro: não é regressão
 *    do site. Bloqueio de CSP, erro de hidratação e erro de script continuam sendo erro.
 */
type Fixtures = { consoleErrors: string[] };

const GPC = () => {
  Object.defineProperty(Navigator.prototype, "globalPrivacyControl", { get: () => true, configurable: true });
};

export const test = base.extend<Fixtures>({
  page: async ({ page, baseURL }, entregar) => {
    const origem = new URL(baseURL!).origin;
    const escritas: string[] = [];
    await page.addInitScript(GPC);
    await page.route(
      (url) => url.origin === origem,
      (route) => {
        const req = route.request();
        if (req.method() === "GET" || req.method() === "HEAD") return route.fallback();
        escritas.push(`${req.method()} ${new URL(req.url()).pathname}`);
        return route.abort("blockedbyclient");
      },
    );
    await page.route(/^https:\/\/(static\.)?cloudflareinsights\.com\//, (route) =>
      route.request().resourceType() === "script" ? route.fulfill({ status: 200, contentType: "text/javascript", body: "" }) : route.fulfill({ status: 204 }),
    );
    await entregar(page);
    expect(escritas, "pedidos de escrita ao site (proibidos na regressão ao vivo)").toEqual([]);
  },

  consoleErrors: async ({ page, baseURL }, entregar, testInfo) => {
    const origem = new URL(baseURL!).origin;
    const erros: string[] = [];
    const terceiros: string[] = [];
    page.on("console", (m) => {
      if (m.type() !== "error") return;
      const fonte = m.location().url;
      const msg = `console: ${m.text()}${fonte ? ` (${fonte})` : ""}`;
      if (/^Failed to load resource/.test(m.text()) && origemDe(fonte) && origemDe(fonte) !== origem) terceiros.push(msg);
      else erros.push(msg);
    });
    page.on("pageerror", (e) => erros.push(`pageerror: ${e.message}`));
    await entregar(erros);
    for (const t of terceiros) testInfo.annotations.push({ type: "aviso", description: `recurso de terceiro falhou: ${t}` });
  },
});

export { expect };

function origemDe(u: string): string | null {
  try {
    return new URL(u).origin;
  } catch {
    return null;
  }
}

/**
 * Abre uma página do site e exige HTML 200 com o título principal visível. Num 5xx, a mensagem diz
 * se foi o limite de CPU do plano da Cloudflare (1102) ou traz o começo do corpo, para o diagnóstico.
 */
export async function abrir(page: Page, caminho: string): Promise<Response> {
  const res = await page.goto(caminho, { waitUntil: "load" });
  expect(res, `sem resposta para ${caminho}`).not.toBeNull();
  if (res!.status() !== 200) {
    const bruto = await res!.text().catch(() => "");
    const corpo = LIMITE_CPU.test(bruto) ? "erro 1102 da Cloudflare: limite de CPU do plano" : bruto.replace(/\s+/g, " ").slice(0, 200);
    expect(res!.status(), `HTTP de ${caminho} (corpo: ${corpo})`).toBe(200);
  }
  expect(res!.headers()["content-type"] ?? "", `tipo de ${caminho}`).toContain("text/html");
  await expect(page.locator("main h1").first(), `título de ${caminho}`).toBeVisible();
  await hidratado(page.locator("main"));
  return res!;
}

/**
 * Espera o React assumir o elemento (hidratação): só então os eventos (digitar, clicar no +) têm
 * efeito e os erros de hidratação já foram emitidos. O React grava as props em `__reactProps$…`
 * em cada nó que hidrata; esperar por isso dispensa pausas fixas.
 */
export async function hidratado(alvoEl: Locator) {
  await expect
    .poll(() => alvoEl.first().evaluate((el) => Object.keys(el).some((k) => k.startsWith("__reactProps$"))), { message: "hidratação do React", timeout: 30_000 })
    .toBe(true);
}

/** Nada vaza para os lados: a largura do documento cabe na janela de layout. */
export async function semRolagemHorizontal(page: Page) {
  const sobra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(sobra, "rolagem horizontal (px além da largura da tela)").toBeLessThanOrEqual(1);
}

/**
 * Rotas pesadas no Workers Free (PDF, /api/saude) podem estourar os 10 ms de CPU: a Cloudflare
 * responde "error code: 1102". Nesse caso (e só com CF_WORKERS_PLANO=free) o teste é marcado como
 * pulado, com o motivo no relatório — igual ao smoke do workflow do espelho. Sem nova tentativa:
 * repetir só gastaria a cota de CPU.
 */
export async function pularSeLimiteCpu(res: APIResponse, rota: string) {
  if (alvo.plano !== "free" || res.status() < 500) return;
  const corpo = await res.text().catch(() => "");
  if (!LIMITE_CPU.test(corpo)) return;
  test.info().annotations.push({ type: "aviso", description: `${rota}: limite de CPU do Workers Free (1102); a rota só funciona no espelho com o plano Workers Paid` });
  test.skip(true, `${rota} → error code 1102 (limite de CPU do Workers Free)`);
}

/** Espera as animações finitas terminarem (o axe mede contraste no estado final, não no meio do fade). */
export async function animacoesConcluidas(page: Page) {
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getComputedTiming().iterations === Infinity),
  );
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

/** "R$ 1.234,56" → 1234.56 */
export function lerBRL(texto: string): number {
  const limpo = texto.replace(/[^\d,.-]/g, "").replace(/\./g, "").replace(",", ".");
  const n = Number(limpo);
  if (!Number.isFinite(n) || limpo === "") throw new Error(`valor em reais ilegível: "${texto}"`);
  return n;
}
