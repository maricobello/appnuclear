import { NextResponse, type NextRequest } from "next/server";
import { getPlantAnalysis } from "@/lib/analysis";
import { rateLimit } from "@/lib/rateLimit";

/**
 * Análise completa em JSON (dados abertos: qualquer pessoa pode auditar os números). Sem cache no
 * caminho: logo depois de uma publicação, ele entregaria o arquivo antigo com a página já nova, e o
 * SHA-256 dos dois não bateria.
 */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/usinas/[slug]/analise">) {
  const limited = await rateLimit(req, "analysis", 30, 60_000);
  if (limited) return limited;
  const { slug } = await ctx.params;
  const analysis = await getPlantAnalysis(slug);
  if (!analysis) return NextResponse.json({ error: "usina não encontrada" }, { status: 404 });
  return NextResponse.json(analysis, { headers: { "Cache-Control": "no-store" } });
}
