import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { rateLimit } from "@/lib/rateLimit";
import { guardJsonPost } from "@/lib/security/request";
import { logSecurityEvent } from "@/lib/security/log";
import { postWebhook } from "@/lib/security/webhook";
import { ADMIN_DENIED, requireAdmin } from "@/lib/leads/admin";
import { runAfterResponse } from "@/lib/leads/defer";
import { getLeadStore } from "@/lib/leads/store";
import { LEAD_ID_RE } from "@/lib/leads/types";

export const dynamic = "force-dynamic";

/**
 * Ação do admin: excluir um lead a pedido do titular por outro canal (e-mail à equipe, "Fale
 * conosco" — LGPD art. 18, VI). Mesmo efeito do link "excluir meus dados" dos e-mails: o registro e
 * as marcas de aviso saem do store e o CRM recebe "lead_excluido".
 * CSRF: mesma origem + JSON (guardJsonPost); a sessão é cookie SameSite=Strict.
 */
const Body = z.object({
  id: z.string().regex(LEAD_ID_RE),
  /** confirmação explícita na tela (exclusão não tem volta) */
  confirmo: z.literal(true),
});
const NO_STORE = { "Cache-Control": "no-store" };

export async function POST(req: NextRequest) {
  const limited = await rateLimit(req, "leads-excluir", 20, 60_000);
  if (limited) return limited;
  const body = await guardJsonPost(req, 512);
  if (!body.ok) return body.response;
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ error: ADMIN_DENIED[auth.status] }, { status: auth.status, headers: NO_STORE });
  const parsed = Body.safeParse(body.data);
  if (!parsed.success) return NextResponse.json({ error: "confira os campos", issues: parsed.error.issues.map((i) => i.path.join(".")) }, { status: 400, headers: NO_STORE });

  const { id } = parsed.data;
  try {
    await getLeadStore().delete(id);
  } catch {
    return NextResponse.json({ error: "não foi possível excluir agora; tente de novo", issues: ["store"] }, { status: 503, headers: NO_STORE });
  }
  logSecurityEvent("lead_deleted", { kind: "admin" });
  await runAfterResponse(() => postWebhook("leads", process.env.LEADS_WEBHOOK_URL, process.env.LEADS_WEBHOOK_TOKEN, { evento: "lead_excluido", id, em: new Date().toISOString() }));
  return NextResponse.json({ ok: true }, { headers: NO_STORE });
}
