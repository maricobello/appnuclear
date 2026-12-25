import { NextResponse, type NextRequest } from "next/server";
import { getAddress, isAddress } from "viem";
import { getAllAnalyses } from "@/lib/analysis";
import { getSession } from "@/lib/auth/session";
import { advisorMarketFrom, advisorPlantFromAnalysis, buildPortfolioReport, demoAsOf, demoPortfolio, type PortfolioReportInput } from "@/lib/advisor";
import { readWalletPortfolio } from "@/lib/advisor/onchain";
import { rateLimit } from "@/lib/rateLimit";
import { loadFontBytes } from "@/lib/report";
import { renderPortfolioReport } from "@/lib/report/portfolio";
import { siteUrl, TARGET_CHAIN_ID } from "@/lib/web3/chains";

export const maxDuration = 60;

/** Só a demonstração (dados fictícios, iguais para todos) é cacheada; relatórios de carteira nunca. */
const demoCache = new Map<string, { bytes: Uint8Array; reportId: string; hash: string }>();

const json = (status: number, error: string) => NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Relatório Consultivo de Performance da carteira (PDF) — GET /api/usinas/carteira/relatorio.
 * Fica sob /api/usinas/** para herdar o `outputFileTracingIncludes` das fontes do PDF (next.config.ts);
 * o segmento estático "carteira" tem precedência sobre /api/usinas/[slug].
 *  - `?modo=demo`: carteira fictícia de demonstração (sem login), marcada como tal em todas as páginas;
 *  - padrão: carteira da SESSÃO SIWE. O endereço nunca vem da requisição; se `?carteira=` for
 *    enviado e não for o da sessão, a resposta é 403 (não há como pedir o relatório de outra carteira).
 */
export async function GET(req: NextRequest) {
  const limited = await rateLimit(req, "portfolio-report", 5, 60_000);
  if (limited) return limited;
  // Fontes antes dos dados: na Cloudflare (plano gratuito) cada requisição tem um teto de
  // subrequisições, e as fontes vêm do binding ASSETS. Buscá-las depois das fontes de clima das
  // usinas esgotava o teto e o PDF caía em 500. A promessa fica em cache e o gerador a reaproveita.
  loadFontBytes().catch(() => {});
  const sp = req.nextUrl.searchParams;
  const demo = sp.get("modo") === "demo";

  let holder: `0x${string}` | null = null;
  if (!demo) {
    const session = await getSession();
    if (!session || session.chainId !== TARGET_CHAIN_ID) return json(401, "Confirme a sessão com a sua carteira (assinatura SIWE) para gerar o relatório.");
    const asked = sp.get("carteira");
    if (asked && (!isAddress(asked) || getAddress(asked) !== session.address)) return json(403, "O relatório só pode ser gerado para a carteira da sessão.");
    holder = session.address;
  }

  const analyses = await getAllAnalyses().catch(() => []);
  if (analyses.length === 0) return json(503, "Dados das usinas indisponíveis no momento. Tente novamente em instantes.");
  const plants = analyses.map(advisorPlantFromAnalysis);
  const market = advisorMarketFrom(analyses[0]);

  let input: PortfolioReportInput;
  if (demo) {
    const asOf = demoAsOf();
    const key = `${asOf.toISOString()}:${analyses.map((a) => a.dataHash).join(",")}:${market.cdiPct}:${market.selicPct}`;
    const hit = demoCache.get(key);
    if (hit) return pdfResponse(hit, "demo");
    const d = demoPortfolio(plants, asOf);
    input = { mode: "demo", asOf: asOf.toISOString(), holder: null, positions: d.positions, txs: d.txs, plants, market };
    const out = await renderPortfolioReport(buildPortfolioReport(input), { siteUrl });
    demoCache.clear();
    demoCache.set(key, out);
    return pdfResponse(out, "demo");
  }

  let wallet: Awaited<ReturnType<typeof readWalletPortfolio>>;
  try {
    wallet = await readWalletPortfolio(holder!, plants, analyses[0].market.usdtBrl);
  } catch {
    return json(502, "Não foi possível ler a carteira na blockchain agora. Tente novamente em instantes.");
  }
  input = { mode: "onchain", asOf: new Date().toISOString(), holder, positions: wallet.positions, txs: wallet.txs, plants, market };
  return pdfResponse(await renderPortfolioReport(buildPortfolioReport(input), { siteUrl }), "onchain");
}

function pdfResponse(out: { bytes: Uint8Array; reportId: string; hash: string }, mode: "demo" | "onchain") {
  return new NextResponse(Buffer.from(out.bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${out.reportId}.pdf"`,
      "Cache-Control": "private, no-store",
      Vary: "Cookie",
      "X-Data-Hash": out.hash,
      "X-Report-Mode": mode,
    },
  });
}
