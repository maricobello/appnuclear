import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// a rota importa módulos server-only, a sessão (cookies), a cotação e a leitura on-chain: simulados aqui
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/session", () => ({ getSession: vi.fn() }));
vi.mock("@/lib/analysis", () => ({ getAllAnalyses: vi.fn() }));
vi.mock("@/lib/advisor/onchain", () => ({ readWalletPortfolio: vi.fn() }));
vi.mock("@/lib/sources", () => ({ getMarketRates: vi.fn(async () => ({ usdtBrl: 5.91 })) }));

import { PDFDocument } from "pdf-lib";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/usinas/carteira/relatorio/route";
import { getAllAnalyses } from "@/lib/analysis";
import { getSession } from "@/lib/auth/session";
import { readWalletPortfolio } from "@/lib/advisor/onchain";
import { advisorMarketFrom, advisorPlantFromAnalysis, buildPortfolioReport, demoPortfolio } from "@/lib/advisor";
import { extractAttachments } from "@/lib/pdfAttachment";
import { PORTFOLIO_ATTACHMENT_NAME, portfolioReportHash, renderPortfolioReport } from "@/lib/report/portfolio";
import { TARGET_CHAIN_ID } from "@/lib/web3/chains";
import type { PlantAnalysis } from "@/lib/types";
import { analysisFixturesBySlug, FIXTURE_GENERATED_AT } from "./fixtures/analysis.fixture";

const ANALYSES = Object.values(analysisFixturesBySlug) as PlantAnalysis[];
const ME = "0x1111111111111111111111111111111111111111" as const;
const OTHER = "0x2222222222222222222222222222222222222222";
const NOW = new Date("2026-12-12T18:30:00.000Z");
/** a carteira de demonstração fica na data da análise das usinas, ao meio-dia de Brasília */
const DEMO_AS_OF = `${FIXTURE_GENERATED_AT.slice(0, 10)}T15:00:00.000Z`;

let ipSeq = 0;
function get(query = "", ip = `10.8.0.${++ipSeq}`) {
  return new NextRequest(`http://localhost/api/usinas/carteira/relatorio${query}`, { headers: { "x-real-ip": ip } });
}

async function inspect(bytes: ArrayBuffer | Uint8Array) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const doc = await PDFDocument.load(u8, { updateMetadata: false });
  const [att] = await extractAttachments(u8);
  return { doc, att, attHash: createHash("sha256").update(att.data).digest("hex"), json: JSON.parse(new TextDecoder().decode(att.data)) };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.mocked(getAllAnalyses).mockResolvedValue(ANALYSES);
  vi.mocked(getSession).mockResolvedValue(null);
  vi.mocked(readWalletPortfolio).mockResolvedValue({ positions: [], txs: [] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("GET /api/usinas/carteira/relatorio — autorização", () => {
  it("sem sessão SIWE: 401 e nenhuma leitura de carteira", async () => {
    const res = await GET(get());
    expect(res.status).toBe(401);
    expect(readWalletPortfolio).not.toHaveBeenCalled();
  });

  it("sessão de outra rede: 401", async () => {
    vi.mocked(getSession).mockResolvedValue({ address: ME, chainId: TARGET_CHAIN_ID + 1, iat: 0, exp: 0 } as never);
    expect((await GET(get())).status).toBe(401);
  });

  it("pedir o relatório de outra carteira: 403, mesmo com sessão válida", async () => {
    vi.mocked(getSession).mockResolvedValue({ address: ME, chainId: TARGET_CHAIN_ID, iat: 0, exp: 0 } as never);
    for (const q of [`?carteira=${OTHER}`, "?carteira=nao-e-endereco"]) {
      const res = await GET(get(q));
      expect(res.status).toBe(403);
    }
    expect(readWalletPortfolio).not.toHaveBeenCalled();
  });

  it("lê SOMENTE a carteira da sessão e devolve PDF privado, sem cache", async () => {
    vi.mocked(getSession).mockResolvedValue({ address: ME, chainId: TARGET_CHAIN_ID, iat: 0, exp: 0 } as never);
    const res = await GET(get(`?carteira=${ME.toLowerCase()}`));
    expect(res.status).toBe(200);
    expect(readWalletPortfolio).toHaveBeenCalledTimes(1);
    expect(vi.mocked(readWalletPortfolio).mock.calls[0][0]).toBe(ME);
    // em reais pela cotação de agora, não pela da data da análise
    expect(vi.mocked(readWalletPortfolio).mock.calls[0][2]).toBe(5.91);
    expect(res.headers.get("Content-Type")).toBe("application/pdf");
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(res.headers.get("X-Report-Mode")).toBe("onchain");
    const { json } = await inspect(await res.arrayBuffer());
    expect(json.holder).toBe(ME);
    expect(json.mode).toBe("onchain");
  });

  it("falha na leitura on-chain: 502; sem dados das usinas: 503", async () => {
    vi.mocked(getSession).mockResolvedValue({ address: ME, chainId: TARGET_CHAIN_ID, iat: 0, exp: 0 } as never);
    vi.mocked(readWalletPortfolio).mockRejectedValueOnce(new Error("rpc"));
    expect((await GET(get())).status).toBe(502);
    vi.mocked(getAllAnalyses).mockResolvedValueOnce([]);
    expect((await GET(get())).status).toBe(503);
  });
});

describe("GET /api/usinas/carteira/relatorio — limite de taxa", () => {
  it("5 relatórios por minuto por IP; o 6º recebe 429", async () => {
    const ip = "10.7.7.7";
    for (let i = 0; i < 5; i++) expect((await GET(get("", ip))).status).toBe(401);
    const res = await GET(get("?modo=demo", ip));
    expect(res.status).toBe(429);
    expect(getAllAnalyses).not.toHaveBeenCalled();
  });
});

describe("GET /api/usinas/carteira/relatorio — PDF de demonstração", () => {
  it("é um PDF válido, marcado como demonstração, com o hash do JSON anexo nas palavras-chave", async () => {
    const res = await GET(get("?modo=demo"));
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Report-Mode")).toBe("demo");
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
    const { doc, att, attHash, json } = await inspect(bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(3);
    expect(att.name).toBe(PORTFOLIO_ATTACHMENT_NAME);
    expect(doc.getKeywords()).toContain(attHash);
    expect(res.headers.get("X-Data-Hash")).toBe(attHash);
    expect(res.headers.get("Content-Disposition")).toMatch(new RegExp(`^attachment; filename="RC-DEMO-${DEMO_AS_OF.slice(0, 10).replaceAll("-", "")}-[A-F0-9]{6}\\.pdf"$`));
    expect(json).toMatchObject({ mode: "demo", holder: null, asOf: DEMO_AS_OF });
    expect(json.disclaimers[0]).toMatch(/^DEMONSTRAÇÃO/);
    expect(json.plants.length).toBeGreaterThan(0);
    expect(getSession).not.toHaveBeenCalled();
  });

  it("é determinístico: mesma análise → bytes idênticos", async () => {
    const plants = ANALYSES.map(advisorPlantFromAnalysis);
    const asOf = DEMO_AS_OF;
    const d = demoPortfolio(plants, asOf);
    const report = () => buildPortfolioReport({ mode: "demo", asOf, holder: null, positions: d.positions, txs: d.txs, plants, market: advisorMarketFrom(ANALYSES[0]) });
    const a = await renderPortfolioReport(report(), { siteUrl: "https://exemplo.test" });
    const b = await renderPortfolioReport(report(), { siteUrl: "https://exemplo.test" });
    expect(Buffer.from(a.bytes).equals(Buffer.from(b.bytes))).toBe(true);
    expect(a.hash).toBe(portfolioReportHash(report()).hash);

    // pela rota, quem baixa dias depois recebe o mesmo documento
    const r1 = new Uint8Array(await (await GET(get("?modo=demo"))).arrayBuffer());
    vi.setSystemTime(new Date("2026-12-20T12:00:00.000Z"));
    const r2 = new Uint8Array(await (await GET(get("?modo=demo"))).arrayBuffer());
    expect(Buffer.from(r1).equals(Buffer.from(r2))).toBe(true);
  });

  it("carteira vazia gera PDF válido", async () => {
    const plants = ANALYSES.map(advisorPlantFromAnalysis);
    const r = buildPortfolioReport({ mode: "onchain", asOf: NOW.toISOString(), holder: ME, positions: [], txs: [], plants, market: advisorMarketFrom(ANALYSES[0]) });
    const out = await renderPortfolioReport(r, { siteUrl: "https://exemplo.test" });
    const { doc, attHash } = await inspect(out.bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(1);
    expect(attHash).toBe(out.hash);
  });
});
