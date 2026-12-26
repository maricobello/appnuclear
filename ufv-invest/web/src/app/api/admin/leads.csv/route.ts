import { NextResponse, type NextRequest } from "next/server";
import { rateLimit } from "@/lib/rateLimit";
import { logSecurityEvent } from "@/lib/security/log";
import { ADMIN_DENIED, requireAdmin } from "@/lib/leads/admin";
import { leadsCsv } from "@/lib/leads/csv";
import { applyFilters, newestFirst, parseFilters } from "@/lib/leads/funnel";
import { getLeadStore } from "@/lib/leads/store";

export const dynamic = "force-dynamic";

/**
 * Exportação dos leads em CSV (mesmos filtros da tela /admin/leads). Mesma regra de acesso do
 * prontuário: sessão SIWE + carteira em ADMIN_WALLETS ou com papel administrativo no registro.
 * Dados pessoais: baixe só o necessário, guarde em local protegido e apague quando não precisar mais.
 */
export async function GET(req: NextRequest) {
  const limited = await rateLimit(req, "leads-csv", 10, 60_000);
  if (limited) return limited;
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ error: ADMIN_DENIED[auth.status] }, { status: auth.status, headers: { "Cache-Control": "no-store" } });

  const rows = newestFirst(applyFilters(await getLeadStore().list(), parseFilters(req.nextUrl.searchParams)));
  logSecurityEvent("leads_exported", { count: rows.length });
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  return new NextResponse(leadsCsv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="aferi-leads-${day}.csv"`,
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
