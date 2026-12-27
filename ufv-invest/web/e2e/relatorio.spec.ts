import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { PDFDocument } from "pdf-lib";
import { pt } from "../src/i18n/dict/pt";
import type { PortfolioReport } from "../src/lib/advisor/types";
import { extractAttachments } from "../src/lib/pdfAttachment";
import { ACCOUNT } from "./support/env";
import { connectFromHeader, expect, test } from "./support/fixtures";

/**
 * (f) Relatório da carteira em PDF: feito no aparelho da pessoa, com os dados que já estão na tela.
 * Sem assinatura, e sem que a posição saia do navegador.
 */
const SLUG = "ufv-horizonte-azul";

/** Clica em baixar e devolve o arquivo salvo, já lido, com os pedidos feitos ao site no caminho. */
async function baixar(page: Page) {
  const pedidos: string[] = [];
  page.on("request", (r) => pedidos.push(`${r.method()} ${new URL(r.url()).pathname}`));
  const espera = page.waitForEvent("download");
  await page.getByRole("button", { name: pt.rel.download }).click();
  const arquivo = await espera;
  const bytes = new Uint8Array(await readFile(await arquivo.path()));
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  const [anexo] = await extractAttachments(bytes);
  return {
    nome: arquivo.suggestedFilename(),
    paginas: pdf.getPageCount(),
    codigoDeclarado: /sha256:([0-9a-f]{64})/.exec(pdf.getKeywords() ?? "")?.[1],
    codigoDoAnexo: createHash("sha256").update(anexo.data).digest("hex"),
    dados: JSON.parse(new TextDecoder().decode(anexo.data)) as PortfolioReport,
    pedidos,
  };
}

test("carteira conectada: o PDF sai com a posição da tela, sem assinatura e sem passar pelo servidor", async ({ page, chain, state, useWallet, syncClock, consoleErrors }) => {
  const me = chain.account(ACCOUNT.claimer);
  await chain.invest(me, SLUG, 100);
  await chain.reachSoftCap(SLUG);
  await chain.pastWithdrawalWindow(SLUG);
  await chain.finalizeAndSettle(SLUG, state.deployer);
  await chain.distribute(SLUG, "36000"); // 10 USDT por cota: 1.000 USDT disponíveis para esta carteira

  await syncClock();
  const carteira = await useWallet(me);
  await page.goto("/portfolio");
  await connectFromHeader(page);
  await page.goto("/portfolio/relatorio");
  await expect(page.getByRole("main").getByText("Usina Horizonte Azul").first()).toBeVisible();
  const assinaturas = carteira.requested("personal_sign").length;

  const pdf = await baixar(page);
  expect(pdf.dados).toMatchObject({ mode: "onchain", holder: me });
  expect(pdf.dados.plants).toHaveLength(1);
  expect(pdf.dados.plants[0]).toMatchObject({ slug: SLUG, cotas: 100, pendingCotas: 0 });
  expect(pdf.dados.plants[0].claimableBRL).toBeGreaterThan(1_000);
  expect(pdf.codigoDeclarado, "código impresso = SHA-256 dos dados anexados").toBe(pdf.codigoDoAnexo);
  expect(pdf.nome).toMatch(new RegExp(`^RC-${me.slice(2, 8).toUpperCase()}-\\d{8}-[A-F0-9]{6}\\.pdf$`));
  expect(pdf.paginas).toBeGreaterThanOrEqual(3);

  expect(carteira.requested("personal_sign").length, "nenhuma assinatura a mais").toBe(assinaturas);
  expect(pdf.pedidos.filter((p) => p.includes("/api/usinas")), "a carteira não vai para o servidor").toEqual([]);
  await expect(page.getByRole("status").filter({ hasText: pt.rel.downloaded })).toBeVisible();
  expect(consoleErrors).toEqual([]);
});

test("demonstração: o PDF baixa sem carteira e sai marcado como demonstração", async ({ page, consoleErrors }) => {
  await page.goto("/portfolio/relatorio");
  await page.getByRole("button", { name: pt.pf.seeDemo }).click();
  const pdf = await baixar(page);
  expect(pdf.dados).toMatchObject({ mode: "demo", holder: null });
  expect(pdf.dados.plants.length).toBeGreaterThan(1);
  expect(pdf.dados.disclaimers[0]).toMatch(/^DEMONSTRAÇÃO/);
  expect(pdf.codigoDeclarado).toBe(pdf.codigoDoAnexo);
  expect(pdf.nome).toMatch(/^RC-DEMO-\d{8}-[A-F0-9]{6}\.pdf$/);
  expect(pdf.pedidos.filter((p) => p.includes("/api/usinas"))).toEqual([]);
  expect(consoleErrors).toEqual([]);
});

test("sem as fontes do PDF (rede caiu), a página avisa e deixa tentar de novo", async ({ page }) => {
  await page.goto("/portfolio/relatorio");
  await page.getByRole("button", { name: pt.pf.seeDemo }).click();
  await page.route("**/*.ttf", (r) => r.abort());
  await page.getByRole("button", { name: pt.rel.download }).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(pt.rel.errGeneric);

  await page.unroute("**/*.ttf");
  const pdf = await baixar(page);
  expect(pdf.dados.mode).toBe("demo");
});

test("a blockchain não responde: a carteira aparece como não lida, nunca como vazia", async ({ page, chain, state, useWallet }) => {
  const me = chain.account(ACCOUNT.claimer);
  await chain.invest(me, SLUG, 100);
  await useWallet(me);
  const no = (url: URL) => url.origin === new URL(state.rpcUrl).origin;
  await page.route(no, (r) => r.abort());

  await page.goto("/portfolio");
  await connectFromHeader(page);
  const main = page.getByRole("main");
  const aviso = main.getByRole("status").filter({ hasText: pt.pf.unread.t });
  await expect(aviso).toBeVisible({ timeout: 40_000 });
  await expect(main.getByText(pt.pf.empty)).toHaveCount(0);

  // no relatório também: nada de PDF de uma carteira que não foi lida
  await page.goto("/portfolio/relatorio");
  await expect(aviso).toBeVisible({ timeout: 40_000 });
  await expect(main.getByRole("button", { name: pt.rel.download })).toHaveCount(0);

  await page.unroute(no);
  await aviso.getByRole("button", { name: pt.err.retry }).click();
  await expect(main.getByText("Usina Horizonte Azul").first()).toBeVisible();
  await expect(aviso).toHaveCount(0);
  await expect(main.getByRole("button", { name: pt.rel.download })).toBeEnabled();
});
