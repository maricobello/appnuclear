import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { advisorMarketFrom, advisorPlantFromAnalysis, buildPortfolioReport, demoAsOf, demoPortfolio } from "@/lib/advisor";
import { extractAttachments } from "@/lib/pdfAttachment";
import { loadFontBytes } from "@/lib/report";
import { PORTFOLIO_ATTACHMENT_NAME, renderPortfolioReport } from "@/lib/report/portfolio";
import type { PlantAnalysis } from "@/lib/types";
import { analysisFixturesBySlug, FIXTURE_GENERATED_AT } from "./fixtures/analysis.fixture";

/** O PDF da carteira. Baixar de verdade, no navegador, é o e2e/relatorio.spec.ts. */
const ANALYSES = Object.values(analysisFixturesBySlug) as PlantAnalysis[];
const PLANTS = ANALYSES.map(advisorPlantFromAnalysis);
const MARKET = advisorMarketFrom(ANALYSES[0]);
const ME = "0x1111111111111111111111111111111111111111";

const render = async (report: ReturnType<typeof demo>) => renderPortfolioReport(report, { siteUrl: "https://exemplo.test", fonts: await loadFontBytes() });

function demo() {
  const asOf = demoAsOf(new Date(FIXTURE_GENERATED_AT)).toISOString();
  return buildPortfolioReport({ mode: "demo", asOf, holder: null, ...demoPortfolio(PLANTS, asOf), plants: PLANTS, market: MARKET });
}

async function inspect(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const [att] = await extractAttachments(bytes);
  return { doc, att, attHash: createHash("sha256").update(att.data).digest("hex"), json: JSON.parse(new TextDecoder().decode(att.data)) };
}

describe("PDF da carteira", () => {
  it("demonstração: PDF válido, marcado como tal, com o SHA-256 dos dados anexados nas palavras-chave", async () => {
    const out = await render(demo());
    expect(new TextDecoder().decode(out.bytes.slice(0, 5))).toBe("%PDF-");
    const { doc, att, attHash, json } = await inspect(out.bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(3);
    expect(att.name).toBe(PORTFOLIO_ATTACHMENT_NAME);
    expect(out.hash).toBe(attHash);
    expect(doc.getKeywords()).toContain(`sha256:${attHash}`);
    expect(json).toMatchObject({ mode: "demo", holder: null, asOf: `${FIXTURE_GENERATED_AT.slice(0, 10)}T15:00:00.000Z` });
    expect(json.disclaimers[0]).toMatch(/^DEMONSTRAÇÃO/);
    expect(json.plants.length).toBeGreaterThan(0);
  });

  it("é determinístico: mesma carteira → bytes idênticos", async () => {
    const [a, b] = [await render(demo()), await render(demo())];
    expect(Buffer.from(a.bytes).equals(Buffer.from(b.bytes))).toBe(true);
  });

  it("carteira vazia gera PDF válido", async () => {
    const out = await render(buildPortfolioReport({ mode: "onchain", asOf: "2026-12-12T18:30:00.000Z", holder: ME, positions: [], txs: [], plants: PLANTS, market: MARKET }));
    const { doc, attHash, json } = await inspect(out.bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(1);
    expect(out.hash).toBe(attHash);
    expect(json.holder).toBe(ME);
  });
});
