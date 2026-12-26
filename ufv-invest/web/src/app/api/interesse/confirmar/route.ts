import { NextResponse, type NextRequest } from "next/server";
import { rateLimit } from "@/lib/rateLimit";
import { postWebhook } from "@/lib/security/webhook";
import { runAfterResponse } from "@/lib/leads/defer";
import { getLeadStore } from "@/lib/leads/store";
import { readLeadToken } from "@/lib/leads/tokens";
import type { Locale } from "@/i18n/config";

export const dynamic = "force-dynamic";

/**
 * Dupla confirmação (LGPD: consentimento verificável): o link do e-mail de confirmação traz um token
 * HMAC (propósito "lead-confirm", 30 dias) com o id pseudônimo do lead. Marca o lead como confirmado
 * e leva a uma página curta no idioma do lead. Não recebe nem devolve dado pessoal.
 *
 * O redirecionamento é relativo (não depende do Host da requisição) e a página de destino não leva
 * o token, então ele não vaza para o histórico nem para o Referer de quem for clicado depois.
 */
export type ConfirmStatus = "ok" | "expirado" | "invalido" | "removido" | "erro";

/**
 * O KV leva até ~60 s para mostrar um registro novo em outra região: quem abre o link logo depois de
 * recebê-lo pode cair num servidor que ainda não vê o cadastro. Nessa janela a resposta é "tente de
 * novo", nunca "não encontrado" (que faria a pessoa achar que os dados dela foram apagados).
 */
const RECENT_LINK_MS = 2 * 60_000;

function toPage(status: ConfirmStatus, locale?: Locale) {
  const q = new URLSearchParams({ s: status, ...(locale ? { l: locale } : {}) });
  return new NextResponse(null, {
    status: 303,
    headers: { Location: `/interesse/confirmacao?${q}`, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
}

export async function GET(req: NextRequest) {
  const limited = await rateLimit(req, "interesse-confirmar", 20, 60_000);
  if (limited) return limited;
  const check = readLeadToken("confirmar", req.nextUrl.searchParams.get("t"));
  if (!check.ok) return toPage(check.reason);

  let lead;
  try {
    // sem reserva em memória: se o KV estiver fora, a pessoa vê "tente de novo" em vez de "não encontrado"
    lead = await getLeadStore({ strict: true }).markConfirmed(check.id, new Date().toISOString());
  } catch {
    return toPage("erro");
  }
  if (!lead) return toPage(Date.now() - check.emitidoEm < RECENT_LINK_MS ? "erro" : "removido");

  const { id, confirmadoEm } = lead;
  await runAfterResponse(() => postWebhook("leads", process.env.LEADS_WEBHOOK_URL, process.env.LEADS_WEBHOOK_TOKEN, { evento: "lead_confirmado", id, confirmadoEm }));
  return toPage("ok", lead.idioma);
}
