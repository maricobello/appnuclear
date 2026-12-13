import "server-only";
import type { NextRequest, NextResponse } from "next/server";
import { clientIp } from "@/lib/rateLimit";
import { allowedOrigins, failureResponse } from "@/lib/security/request";
import { logSecurityEvent } from "@/lib/security/log";

/**
 * Cloudflare Turnstile — verificação no servidor (siteverify).
 * https://developers.cloudflare.com/turnstile/get-started/server-side-validation/
 *
 * - Desligado por padrão: sem `TURNSTILE_SECRET_KEY` nada é bloqueado (modo "disabled").
 * - Ligado: o token (uso único, válido por 300 s) é obrigatório e conferido com timeout, uma nova
 *   tentativa com a mesma `idempotency_key` (o token não "queima" no retry), `hostname` contra as
 *   origens do site e `action` contra a ação esperada (um token emitido no formulário de leads não
 *   vale no KYC).
 * - Indisponibilidade do siteverify: por padrão falha FECHADO; rotas de baixo risco podem passar
 *   `failOpen: true` (o rate limit continua valendo).
 * - Chaves de teste oficiais (1x…AA passa, 2x…AA falha, 3x…AA "token já usado") respondem com
 *   hostname "example.com" e action vazia; com elas, essas duas checagens são puladas. Nunca use
 *   chave de teste em produção (SECURITY.md → checklist).
 */
export const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const TEST_SECRET = /^[123]x0+AA$/;
const MAX_TOKEN = 2048;

export type TurnstileVerdict =
  | { ok: true; mode: "disabled" | "verified" | "fail-open" }
  | { ok: false; reason: "missing" | "invalid" | "hostname" | "action" | "unavailable"; codes?: string[] };

export interface TurnstileOptions {
  /** ação declarada no widget (`data-action`), ex.: "interesse", "kyc" */
  action: string;
  remoteip?: string;
  /** hostnames aceitos na resposta; padrão: TURNSTILE_ALLOWED_HOSTNAMES ou as origens permitidas */
  hostnames?: string[];
  failOpen?: boolean;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  /** idempotency key (UUID); padrão: gerada aqui */
  idempotencyKey?: string;
}

export function turnstileEnabled(): boolean {
  return Boolean(process.env.TURNSTILE_SECRET_KEY);
}

interface SiteverifyResponse {
  success: boolean;
  "error-codes"?: string[];
  hostname?: string;
  action?: string;
  challenge_ts?: string;
}

export async function verifyTurnstile(token: string | undefined | null, opts: TurnstileOptions): Promise<TurnstileVerdict> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return { ok: true, mode: "disabled" };
  if (!token || typeof token !== "string" || token.length > MAX_TOKEN) return { ok: false, reason: "missing" };

  const fetchImpl = opts.fetchImpl ?? fetch;
  const body = JSON.stringify({
    secret,
    response: token,
    ...(opts.remoteip && opts.remoteip !== "anon" ? { remoteip: opts.remoteip } : {}),
    idempotency_key: opts.idempotencyKey ?? crypto.randomUUID(),
  });

  let data: SiteverifyResponse | null = null;
  for (let attempt = 0; attempt < 2 && !data; attempt++) {
    try {
      const res = await fetchImpl(SITEVERIFY_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        cache: "no-store",
        redirect: "manual",
        signal: AbortSignal.timeout(opts.timeoutMs ?? 5000),
      });
      if (res.status >= 500) continue;
      data = (await res.json()) as SiteverifyResponse;
    } catch {
      /* timeout/rede: tenta de novo com a mesma idempotency_key */
    }
  }

  if (!data || typeof data.success !== "boolean") {
    logSecurityEvent("turnstile_unavailable", { action: opts.action, reason: opts.failOpen ? "fail-open" : "fail-closed" });
    return opts.failOpen ? { ok: true, mode: "fail-open" } : { ok: false, reason: "unavailable" };
  }
  if (!data.success) {
    const codes = (data["error-codes"] ?? []).map(String).slice(0, 5);
    // erro de configuração nosso (segredo errado) não é culpa do visitante, mas também não libera
    logSecurityEvent("turnstile_rejected", { action: opts.action, codes });
    return { ok: false, reason: "invalid", codes };
  }

  if (!TEST_SECRET.test(secret)) {
    const hostnames = opts.hostnames ?? configuredHostnames();
    if (hostnames.length && (!data.hostname || !hostnames.includes(data.hostname.toLowerCase()))) {
      logSecurityEvent("turnstile_rejected", { action: opts.action, reason: "hostname" });
      return { ok: false, reason: "hostname" };
    }
    if ((data.action ?? "") !== opts.action) {
      logSecurityEvent("turnstile_rejected", { action: opts.action, reason: "action" });
      return { ok: false, reason: "action" };
    }
  }
  return { ok: true, mode: "verified" };
}

function configuredHostnames(): string[] {
  return (process.env.TURNSTILE_ALLOWED_HOSTNAMES ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
}

/** Verificação a partir do pedido: IP do cliente e hostnames das origens aceitas pelo site. */
export function verifyTurnstileRequest(req: NextRequest, token: string | undefined, opts: Omit<TurnstileOptions, "remoteip">): Promise<TurnstileVerdict> {
  const configured = configuredHostnames();
  const hostnames = opts.hostnames ?? (configured.length ? configured : [...allowedOrigins(req)].map((o) => new URL(o).hostname.toLowerCase()));
  return verifyTurnstile(token, { ...opts, hostnames, remoteip: clientIp(req) });
}

/** Resposta padronizada (403, issues: ["turnstile"]); o formulário reinicia o widget ao vê-la. */
export function turnstileFailure(): NextResponse {
  return failureResponse({ status: 403, error: "não foi possível confirmar que você não é um robô — tente de novo", code: "turnstile" });
}
