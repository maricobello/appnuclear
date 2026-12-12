/**
 * Log de eventos de segurança SEM dados pessoais (LGPD art. 6º III/VII; OWASP Logging Cheat Sheet).
 * Só aceita campos de uma lista fechada, com valores curtos e sem quebras de linha (anti log
 * injection). Nunca registre nome, e-mail, telefone, CPF/passaporte, IP em claro, token ou corpo.
 * IP/carteira, quando úteis para correlação, entram como `ref` já pseudonimizado pelo chamador.
 */
const ALLOWED = new Set(["kind", "reason", "status", "error", "route", "action", "codes", "store", "ref", "limit", "count"]);

export function logSecurityEvent(event: string, fields: Record<string, string | number | boolean | string[] | undefined> = {}) {
  if (process.env.VITEST || process.env.NODE_ENV === "test") return;
  const safe: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (!ALLOWED.has(k) || v === undefined) continue;
    const s = Array.isArray(v) ? v.join(",") : v;
    safe[k] = typeof s === "string" ? s.replace(/[\r\n\t]/g, " ").slice(0, 120) : s;
  }
  console.warn(JSON.stringify({ sec: event.replace(/[^a-z0-9_]/gi, "").slice(0, 40), ...safe }));
}
