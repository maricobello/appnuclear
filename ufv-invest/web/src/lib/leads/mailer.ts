import { logSecurityEvent } from "@/lib/security/log";

/**
 * Envio de e-mails pela API HTTP da Resend (https://resend.com/docs/api-reference).
 *
 * Liga sozinho quando RESEND_API_KEY e LEADS_FROM_EMAIL estão definidos; sem eles é um no-op que
 * devolve `{ ok: false, reason: "desligado" }` — quem chama marca o e-mail como pendente. Nunca
 * lança, nunca registra endereço nem conteúdo (só o tipo da mensagem e o status HTTP).
 *
 * Sem imagens externas, sem pixel e sem links rastreados: o HTML é simples e os links apontam direto
 * para o site. (Deixe "open/click tracking" DESLIGADO no domínio da Resend — ver docs/captacao.md.)
 */
export interface MailMessage {
  to: string[];
  subject: string;
  html: string;
  text: string;
  replyTo?: string[];
  headers?: Record<string, string>;
}

export type MailKind = "confirmacao" | "equipe" | "oferta";
export type MailFailure = "desligado" | "config" | "rede" | "http";
export type MailResult = { ok: true } | { ok: false; reason: MailFailure; status?: number };

const API = "https://api.resend.com";
const TIMEOUT_MS = 8_000;
export const BATCH_MAX = 100;

const ADDRESS_RE = /^[^\s@<>()[\]\\,;:"]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

/** Endereço simples (sem nome), como os validados no formulário. */
export function isAddress(v: string): boolean {
  return v.length <= 254 && ADDRESS_RE.test(v);
}

/**
 * Remetente: "avisos@dominio" ou "Nome <avisos@dominio>". Sem quebra de linha (injeção de
 * cabeçalho) e com domínio verificado na Resend — senão a API recusa e o motivo aparece no log.
 */
export function parseFrom(raw: string | undefined): string | null {
  const v = raw?.trim();
  if (!v || /[\r\n]/.test(v)) return null;
  if (isAddress(v)) return `Aferi Capital <${v}>`;
  const m = /^([^<>"]{1,80})<([^<>\s]+)>$/.exec(v);
  return m && isAddress(m[2]) ? `${m[1].trim()} <${m[2]}>` : null;
}

/** Lista separada por vírgulas (até 5 endereços válidos). */
export function parseAddressList(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(isAddress)
    .slice(0, 5);
}

export interface MailerConfig {
  apiKey: string;
  from: string;
  team: string[];
}

export function mailerConfig(env: Record<string, string | undefined> = process.env): MailerConfig | null {
  const apiKey = env.RESEND_API_KEY?.trim();
  const from = parseFrom(env.LEADS_FROM_EMAIL);
  if (!apiKey || !from) return null;
  return { apiKey, from, team: parseAddressList(env.LEADS_TEAM_EMAIL) };
}

export function mailerEnabled(): boolean {
  return mailerConfig() !== null;
}

/** Endereços da equipe para a notificação interna (vazio = não notifica). */
export function teamAddresses(): string[] {
  return mailerConfig()?.team ?? [];
}

function payload(cfg: MailerConfig, m: MailMessage) {
  const replyTo = m.replyTo?.filter(isAddress) ?? [];
  return {
    from: cfg.from,
    to: m.to,
    subject: m.subject.replace(/[\r\n]+/g, " ").slice(0, 200),
    html: m.html,
    text: m.text,
    ...(replyTo.length ? { reply_to: replyTo } : {}),
    ...(m.headers ? { headers: m.headers } : {}),
  };
}

async function post(kind: MailKind, path: string, body: unknown, idempotencyKey: string | undefined, fetchImpl: typeof fetch): Promise<MailResult> {
  const cfg = mailerConfig();
  if (!cfg) return { ok: false, reason: "desligado" };
  try {
    const res = await fetchImpl(`${API}${path}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${cfg.apiKey}`,
        "content-type": "application/json",
        ...(idempotencyKey ? { "idempotency-key": idempotencyKey.slice(0, 256) } : {}),
      },
      body: JSON.stringify(body),
      // não segue redirecionamento (mesma regra do webhook): um 3xx vira falha "http", sem reenviar a chave
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.ok) return { ok: true };
    logSecurityEvent("mail_failed", { kind, status: res.status });
    return { ok: false, reason: res.status === 401 || res.status === 403 || res.status === 422 ? "config" : "http", status: res.status };
  } catch (e) {
    logSecurityEvent("mail_failed", { kind, error: e instanceof Error ? e.name : "erro" });
    return { ok: false, reason: "rede" };
  }
}

/** Uma mensagem. `idempotencyKey` (24 h na Resend) evita duplicar se a mesma tarefa rodar de novo. */
export async function sendMail(kind: MailKind, m: MailMessage, opts: { idempotencyKey?: string } = {}, fetchImpl: typeof fetch = fetch): Promise<MailResult> {
  const cfg = mailerConfig();
  if (!cfg) return { ok: false, reason: "desligado" };
  if (!m.to.length || !m.to.every(isAddress)) return { ok: false, reason: "config" };
  return post(kind, "/emails", payload(cfg, m), opts.idempotencyKey, fetchImpl);
}

/** Até 100 mensagens numa só requisição (uma subrequisição no Worker), tudo ou nada. */
export async function sendBatch(kind: MailKind, ms: MailMessage[], opts: { idempotencyKey?: string } = {}, fetchImpl: typeof fetch = fetch): Promise<MailResult> {
  const cfg = mailerConfig();
  if (!cfg) return { ok: false, reason: "desligado" };
  if (!ms.length || ms.length > BATCH_MAX || !ms.every((m) => m.to.length && m.to.every(isAddress))) return { ok: false, reason: "config" };
  return post(kind, "/emails/batch", ms.map((m) => payload(cfg, m)), opts.idempotencyKey, fetchImpl);
}
