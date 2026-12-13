/**
 * Validação dos formulários de contato (interesse, suporte e "receba a simulação"), compartilhada
 * pelo cliente (mensagens inline) e espelhada pela rota /api/interesse (zod).
 * Obrigatórios: só e-mail e autorização (LGPD). Nome, telefone, cotas e mensagem são opcionais.
 */
export type LeadField = "nome" | "email" | "telefone" | "cotas" | "mensagem" | "aceite";

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const PHONE_RE = /^[\d\s()+-]*$/;

export function validateLead(v: { nome?: string; email: string; telefone?: string; cotas?: string; aceite: boolean }, withCotas = false): LeadField[] {
  const bad: LeadField[] = [];
  const nome = (v.nome ?? "").trim();
  if (nome.length > 0 && nome.length < 2) bad.push("nome");
  if (!EMAIL_RE.test(v.email.trim()) || v.email.trim().length > 160) bad.push("email");
  if (v.telefone && (!PHONE_RE.test(v.telefone) || v.telefone.trim().length > 20)) bad.push("telefone");
  const c = v.cotas ?? "";
  if (withCotas && c !== "" && !(Number.isInteger(Number(c)) && Number(c) >= 1 && Number(c) <= 1_000_000)) bad.push("cotas");
  if (!v.aceite) bad.push("aceite");
  return bad;
}
