import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { rateLimit } from "@/lib/rateLimit";
import { guardJsonPost } from "@/lib/security/request";
import { readOnChainState } from "@/lib/web3/server";
import { ADMIN_DENIED, requireAdmin } from "@/lib/leads/admin";
import { notifyOfferOpening, type OfferRefusal } from "@/lib/leads/offer";

export const dynamic = "force-dynamic";

/**
 * Ação do admin: "avisar os leads confirmados de que a oferta da usina X abriu". Um lote por
 * chamada (até 100); a resposta diz quantos ainda faltam. Idempotente (ver lib/leads/offer.ts).
 * CSRF: mesma origem + JSON (guardJsonPost); a sessão é cookie SameSite=Strict.
 */
const Body = z.object({
  usina: z.string().regex(/^[a-z0-9-]{1,80}$/),
  /** confirmação explícita na tela (evita disparo por engano) */
  confirmo: z.literal(true),
});

const STATUS: Record<OfferRefusal, number> = {
  "usina-invalida": 400,
  "oferta-nao-aberta": 409,
  "mailer-desligado": 409,
  "store-indisponivel": 503,
  "em-andamento": 409,
  "envio-falhou": 502,
};

export async function POST(req: NextRequest) {
  const limited = await rateLimit(req, "leads-oferta", 6, 60_000);
  if (limited) return limited;
  const body = await guardJsonPost(req, 1024);
  if (!body.ok) return body.response;
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ error: ADMIN_DENIED[auth.status] }, { status: auth.status, headers: { "Cache-Control": "no-store" } });
  const parsed = Body.safeParse(body.data);
  if (!parsed.success) return NextResponse.json({ error: "confira os campos", issues: parsed.error.issues.map((i) => i.path.join(".")) }, { status: 400 });

  const outcome = await notifyOfferOpening(parsed.data.usina, { readState: readOnChainState });
  return NextResponse.json(outcome, { status: outcome.ok ? 200 : STATUS[outcome.motivo ?? "envio-falhou"], headers: { "Cache-Control": "no-store" } });
}
