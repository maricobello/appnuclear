import { NextResponse, type NextRequest } from "next/server";
import { isLocale } from "@/i18n/config";
import { rateLimit } from "@/lib/rateLimit";
import { checkSameOrigin, failureResponse, readJson } from "@/lib/security/request";
import { logSecurityEvent } from "@/lib/security/log";
import { postWebhook } from "@/lib/security/webhook";
import { runAfterResponse } from "@/lib/leads/defer";
import { getLeadStore } from "@/lib/leads/store";
import { readLeadToken } from "@/lib/leads/tokens";

export const dynamic = "force-dynamic";

/**
 * Sair da lista = EXCLUIR os dados (LGPD art. 18, VI): o registro do lead, o resumo e as marcas de
 * aviso saem do store; o CRM recebe o evento "lead_excluido" para apagar a cópia dele.
 *
 * GET (link do rodapé dos e-mails): não apaga nada — leva à página /interesse/sair com o token no
 * FRAGMENTO (#t=…), que não vai para o servidor, logs nem Referer; a página pede um clique de
 * confirmação. Assim, robôs de antivírus que abrem os links dos e-mails não excluem ninguém.
 *
 * POST: a exclusão. Aceita o JSON da página ({ t }) e o descadastro com um clique dos provedores de
 * e-mail (RFC 8058: `List-Unsubscribe=One-Click` em form-urlencoded, token na query).
 */
const ONE_CLICK_MAX_BYTES = 512;

function noStore(res: NextResponse) {
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("Referrer-Policy", "no-referrer");
  return res;
}

export async function GET(req: NextRequest) {
  const limited = await rateLimit(req, "interesse-sair", 20, 60_000);
  if (limited) return limited;
  const t = req.nextUrl.searchParams.get("t");
  const l = req.nextUrl.searchParams.get("l");
  const q = isLocale(l) ? `?l=${l}` : "";
  const check = readLeadToken("sair", t);
  const location = check.ok ? `/interesse/sair${q}#t=${encodeURIComponent(t!)}` : `/interesse/sair${q ? `${q}&` : "?"}s=invalido`;
  return noStore(new NextResponse(null, { status: 303, headers: { Location: location } }));
}

/** Corpo curto em texto, lido em streaming com teto (não confia só no Content-Length). */
async function readSmallText(req: NextRequest, maxBytes: number): Promise<string | null> {
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

async function tokenFrom(req: NextRequest): Promise<{ ok: true; token: string | null; oneClick: boolean } | { ok: false; response: NextResponse }> {
  const ct = req.headers.get("content-type") ?? "";
  if (/^application\/x-www-form-urlencoded\b/i.test(ct)) {
    const declared = Number(req.headers.get("content-length") ?? NaN);
    if (Number.isFinite(declared) && declared > ONE_CLICK_MAX_BYTES) return { ok: false, response: failureResponse({ status: 413, error: "corpo grande demais", code: "too-large" }) };
    const raw = await readSmallText(req, ONE_CLICK_MAX_BYTES);
    if (raw === null) return { ok: false, response: failureResponse({ status: 413, error: "corpo grande demais", code: "too-large" }) };
    if (new URLSearchParams(raw).get("List-Unsubscribe") !== "One-Click") return { ok: false, response: failureResponse({ status: 400, error: "requisição inválida", code: "one-click" }) };
    return { ok: true, token: req.nextUrl.searchParams.get("t"), oneClick: true };
  }
  const body = await readJson(req, 2 * 1024);
  if (!body.ok) return { ok: false, response: failureResponse(body.failure) };
  const t = (body.data as { t?: unknown } | null)?.t;
  return { ok: true, token: typeof t === "string" ? t : null, oneClick: false };
}

export async function POST(req: NextRequest) {
  const limited = await rateLimit(req, "interesse-sair", 10, 60_000);
  if (limited) return limited;
  const csrf = checkSameOrigin(req);
  if (csrf) return failureResponse(csrf);
  const input = await tokenFrom(req);
  if (!input.ok) return input.response;

  const check = readLeadToken("sair", input.token);
  if (!check.ok) return noStore(NextResponse.json({ error: "link inválido ou vencido", issues: ["token"] }, { status: 400 }));

  try {
    await getLeadStore().delete(check.id);
  } catch {
    // não diz "excluído" sem ter excluído: a pessoa tenta de novo (o motivo já foi para o log)
    return noStore(NextResponse.json({ error: "não foi possível concluir agora", issues: ["store"] }, { status: 503 }));
  }
  logSecurityEvent("lead_deleted", { kind: input.oneClick ? "one-click" : "pagina" });
  const id = check.id;
  await runAfterResponse(() => postWebhook("leads", process.env.LEADS_WEBHOOK_URL, process.env.LEADS_WEBHOOK_TOKEN, { evento: "lead_excluido", id, em: new Date().toISOString() }));
  return noStore(input.oneClick ? new NextResponse(null, { status: 200 }) : NextResponse.json({ ok: true }));
}
