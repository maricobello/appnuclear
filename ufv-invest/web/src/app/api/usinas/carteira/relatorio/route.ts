import { NextResponse, type NextRequest } from "next/server";
import { getAddress, isAddress } from "viem";
import { getAllAnalyses } from "@/lib/analysis";
import { getSession } from "@/lib/auth/session";
import { advisorMarketFrom, advisorPlantFromAnalysis, buildPortfolioReport, demoReport } from "@/lib/advisor";
import { readWalletPortfolio } from "@/lib/advisor/onchain";
import { publishedPdf } from "@/lib/publishedAnalysis";
import { rateLimit } from "@/lib/rateLimit";
import { loadFontBytes } from "@/lib/report";
import { portfolioReportHash, portfolioReportId, renderPortfolioReport } from "@/lib/report/portfolio";
import { getMarketRates } from "@/lib/sources";
import { siteUrl, TARGET_CHAIN_ID } from "@/lib/web3/chains";

export const maxDuration = 60;

/** Só a demonstração (dados fictícios, iguais para todos) é cacheada, por hash; relatórios de carteira nunca. */
const demoCache = new Map<string, Uint8Array>();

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
  // subrequisições, e as fontes vêm do binding ASSETS. Com a análise publicada vencida, as consultas de
  // clima das sete usinas esgotam o teto, e o PDF cairia em 500. A promessa fica em cache.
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

  if (demo) {
    const report = demoReport(analyses);
    const { hash } = portfolioReportHash(report);
    const reportId = portfolioReportId(report, hash);
    // já pronto no pacote publicado; sem ele, é feito uma vez por análise
    const ready = await publishedPdf(`${reportId}.pdf`);
    if (ready) return pdfResponse(ready.body, { reportId, hash }, "demo");
    let bytes = demoCache.get(hash);
    if (!bytes) {
      ({ bytes } = await renderPortfolioReport(report, { siteUrl }));
      demoCache.clear();
      demoCache.set(hash, bytes);
    }
    return pdfResponse(Buffer.from(bytes), { reportId, hash }, "demo");
  }

  const plants = analyses.map(advisorPlantFromAnalysis);
  let wallet: Awaited<ReturnType<typeof readWalletPortfolio>>;
  try {
    // valores em reais pela cotação de agora, não pela da data da análise
    wallet = await readWalletPortfolio(holder!, plants, (await getMarketRates()).usdtBrl);
  } catch {
    return json(502, "Não foi possível ler a carteira na blockchain agora. Tente novamente em instantes.");
  }
  const report = buildPortfolioReport({ mode: "onchain", asOf: new Date().toISOString(), holder, positions: wallet.positions, txs: wallet.txs, plants, market: advisorMarketFrom(analyses[0]) });
  const out = await renderPortfolioReport(report, { siteUrl });
  return pdfResponse(Buffer.from(out.bytes), out, "onchain");
}

function pdfResponse(body: BodyInit | null, out: { reportId: string; hash: string }, mode: "demo" | "onchain") {
  return new NextResponse(body, {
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
