import { randomBytes } from "node:crypto";
import { keyedHash, signToken, verifyToken } from "@/lib/auth/token";
import { LEAD_ID_RE } from "./types";

/** E-mail como chave de deduplicação: sem espaços nas pontas e em minúsculas. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Identificador do lead: HMAC-SHA256 (chave SESSION_SECRET) do e-mail normalizado, 128 bits em hex.
 * É o "índice por hash": deduplica sem nunca usar o e-mail em claro como chave, e quem não tem o
 * segredo não consegue testar e-mails contra a base (ao contrário de um SHA-256 simples).
 */
export function leadId(email: string): string {
  return keyedHash("lead-email", normalizeEmail(email)).slice(0, 32);
}

/** Protocolo de cada envio de formulário (mesmo formato de antes: AF- + 8 hex). */
export function newProtocol(): string {
  return `AF-${randomBytes(4).toString("hex").toUpperCase()}`;
}

/**
 * Links dos e-mails (HMAC com SESSION_SECRET e propósito próprio — ver lib/auth/token.ts):
 *  - confirmar: dupla confirmação, vale 30 dias (`ate`); a assinatura continua verificável por mais
 *    tempo (`exp`, 120 dias) só para a página dizer "link expirado" em vez de "link inválido";
 *  - sair: excluir os dados, vale 800 dias (mais que a retenção máxima de 2 anos).
 * O token leva só o id pseudônimo do lead — nada de e-mail ou nome no link.
 */
export const CONFIRM_TOKEN_TTL_S = 30 * 86_400;
const CONFIRM_TOKEN_GRACE_S = 120 * 86_400;
export const OPTOUT_TOKEN_TTL_S = 800 * 86_400;
const MAX_TOKEN_LENGTH = 512;

export type LeadTokenKind = "confirmar" | "sair";
/** `emitidoEm` em ms (o token guarda só os prazos; a emissão sai deles) */
export type LeadTokenCheck = { ok: true; id: string; emitidoEm: number } | { ok: false; reason: "invalido" | "expirado" };

export function leadToken(kind: LeadTokenKind, id: string, now = Date.now()): string {
  const s = Math.floor(now / 1000);
  return kind === "confirmar"
    ? signToken({ id, ate: s + CONFIRM_TOKEN_TTL_S, exp: s + CONFIRM_TOKEN_GRACE_S }, "lead-confirm")
    : signToken({ id, exp: s + OPTOUT_TOKEN_TTL_S }, "lead-optout");
}

/** Token íntegro, do propósito certo e dentro do prazo → id do lead e quando o link foi emitido. */
export function readLeadToken(kind: LeadTokenKind, token: string | null | undefined, now = Date.now()): LeadTokenCheck {
  if (!token || token.length > MAX_TOKEN_LENGTH) return { ok: false, reason: "invalido" };
  const p = verifyToken<{ id?: unknown; ate?: unknown; exp: number }>(token, kind === "confirmar" ? "lead-confirm" : "lead-optout");
  if (!p || typeof p.id !== "string" || !LEAD_ID_RE.test(p.id)) return { ok: false, reason: "invalido" };
  if (kind === "sair") return { ok: true, id: p.id, emitidoEm: (p.exp - OPTOUT_TOKEN_TTL_S) * 1000 };
  if (typeof p.ate !== "number" || p.ate * 1000 < now) return { ok: false, reason: "expirado" };
  return { ok: true, id: p.id, emitidoEm: (p.ate - CONFIRM_TOKEN_TTL_S) * 1000 };
}
