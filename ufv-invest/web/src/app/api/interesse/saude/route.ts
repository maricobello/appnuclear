import { NextResponse, type NextRequest } from "next/server";
import { captureHealth } from "@/lib/leads/health";
import { rateLimit } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

/**
 * Saúde da captação, para o smoke depois de publicar e o monitor de hora em hora (docs/qualidade.md):
 * só leitura, leve (cabe no plano gratuito, ao contrário de /api/saude) e sem expor configuração nem
 * contagem de contatos. 200 = os contatos ficam guardados (ou vão ao CRM); 503 = estão se perdendo.
 */
export async function GET(req: NextRequest) {
  const limited = await rateLimit(req, "interesse-saude", 30, 60_000);
  if (limited) return limited;
  const report = await captureHealth();
  return NextResponse.json(report, { status: report.status === "down" ? 503 : 200, headers: { "Cache-Control": "no-store" } });
}
