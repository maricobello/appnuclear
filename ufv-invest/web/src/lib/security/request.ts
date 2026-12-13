import { NextResponse, type NextRequest } from "next/server";

/**
 * Proteções comuns às rotas POST (OWASP CSRF Prevention Cheat Sheet, ASVS V4.2/V13):
 *  - mesma origem: `Sec-Fetch-Site` (Fetch Metadata) e, na falta dele, `Origin` contra a lista de
 *    origens permitidas. Pedidos sem nenhum dos dois cabeçalhos não vêm de um navegador moderno
 *    (curl, scripts) e não servem de vetor de CSRF; seguem para o rate limit/Turnstile.
 *  - `Content-Type: application/json` obrigatório: um <form> de outro site não consegue enviar JSON
 *    sem preflight CORS (que o app não libera).
 *  - corpo limitado em bytes, lido em streaming (não confia só no Content-Length).
 */

/** Origens aceitas: a do próprio pedido, NEXT_PUBLIC_SITE_URL e ALLOWED_ORIGINS (vírgulas; espelhos). */
export function allowedOrigins(req: NextRequest): Set<string> {
  const set = new Set<string>();
  const add = (u: string | undefined | null) => {
    if (!u) return;
    try {
      set.add(new URL(u.trim()).origin);
    } catch {
      /* ignora entrada malformada */
    }
  };
  add(req.nextUrl.origin);
  add(process.env.NEXT_PUBLIC_SITE_URL);
  for (const o of (process.env.ALLOWED_ORIGINS ?? "").split(",")) add(o);
  return set;
}

export type GuardFailure = { status: 403 | 413 | 415 | 400; error: string; code: string };

export function checkSameOrigin(req: NextRequest): GuardFailure | null {
  const site = req.headers.get("sec-fetch-site");
  // same-site também é recusado: um subdomínio comprometido (ou outro app *.vercel.app) não é "nós"
  if (site && site !== "same-origin" && site !== "none") return { status: 403, error: "origem não permitida", code: "csrf" };
  const origin = req.headers.get("origin");
  if (origin) {
    if (origin === "null" || !allowedOrigins(req).has(origin)) return { status: 403, error: "origem não permitida", code: "csrf" };
  }
  return null;
}

export const JSON_LIMIT_BYTES = 16 * 1024;

/** Lê o corpo JSON com teto de bytes. Erros já viram a resposta adequada (413/415/400). */
export async function readJson(req: NextRequest, maxBytes = JSON_LIMIT_BYTES): Promise<{ ok: true; data: unknown } | { ok: false; failure: GuardFailure }> {
  const ct = req.headers.get("content-type") ?? "";
  if (!/^application\/json\b/i.test(ct)) return { ok: false, failure: { status: 415, error: "envie application/json", code: "content-type" } };
  const declared = Number(req.headers.get("content-length") ?? NaN);
  if (Number.isFinite(declared) && declared > maxBytes) return { ok: false, failure: { status: 413, error: "corpo grande demais", code: "too-large" } };
  if (!req.body) return { ok: false, failure: { status: 400, error: "requisição inválida", code: "empty" } };

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return { ok: false, failure: { status: 413, error: "corpo grande demais", code: "too-large" } };
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    buf.set(c, off);
    off += c.byteLength;
  }
  try {
    return { ok: true, data: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(buf)) as unknown };
  } catch {
    return { ok: false, failure: { status: 400, error: "requisição inválida", code: "json" } };
  }
}

export function failureResponse(f: GuardFailure): NextResponse {
  return NextResponse.json({ error: f.error, issues: [f.code] }, { status: f.status, headers: { "Cache-Control": "no-store" } });
}

/** Mesma origem + JSON limitado, numa chamada. */
export async function guardJsonPost(req: NextRequest, maxBytes = JSON_LIMIT_BYTES): Promise<{ ok: true; data: unknown } | { ok: false; response: NextResponse }> {
  const csrf = checkSameOrigin(req);
  if (csrf) return { ok: false, response: failureResponse(csrf) };
  const body = await readJson(req, maxBytes);
  if (!body.ok) return { ok: false, response: failureResponse(body.failure) };
  return body;
}

/** Separa o token do Turnstile do restante do corpo (o token nunca é guardado nem repassado). */
export function takeTurnstileToken(data: unknown): { token: string | undefined; rest: unknown } {
  if (!data || typeof data !== "object" || Array.isArray(data)) return { token: undefined, rest: data };
  const { turnstileToken, ...rest } = data as Record<string, unknown>;
  return { token: typeof turnstileToken === "string" ? turnstileToken : undefined, rest };
}
