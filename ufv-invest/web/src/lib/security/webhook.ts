import { logSecurityEvent } from "./log";

/**
 * Envio a webhooks configurados por variável de ambiente (LEADS_WEBHOOK_URL, KYC_WEBHOOK_URL) com
 * defesa contra SSRF (OWASP SSRF Prevention Cheat Sheet): só `https:`, porta padrão ou explícita
 * não privilegiada, sem credenciais na URL, sem `localhost`/IPs literais privados, de loopback,
 * link-local (metadados de nuvem 169.254.169.254), CGNAT ou IPv6 ULA, e sem seguir redirecionamentos
 * (um 30x para a rede interna seria a forma clássica de contornar a validação).
 *
 * Limite conhecido: um hostname público que RESOLVE para IP privado (DNS rebinding) não é pego aqui,
 * porque o runtime da borda não expõe a resolução de DNS; na Cloudflare, a flag
 * `global_fetch_strictly_public` do wrangler.jsonc cobre isso. Use URLs de provedores conhecidos.
 */
export type WebhookCheck = { ok: true; url: URL } | { ok: false; reason: string };

const BLOCKED_HOSTS = /^(localhost|localhost\.localdomain|ip6-localhost|ip6-loopback|metadata\.google\.internal|metadata)$|\.(localhost|local|internal|intranet|lan|home\.arpa)$/i;

function ipv4Private(host: string): boolean | null {
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return null;
  const [a, b] = [Number(m[1]), Number(m[2])];
  if ([a, b, Number(m[3]), Number(m[4])].some((n) => n > 255)) return true;
  return (
    a === 0 || // "esta rede"
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) || // CGNAT
    (a === 169 && b === 254) || // link-local / metadados de nuvem
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) || // benchmark
    a >= 224 // multicast/reservado/broadcast
  );
}

function ipv6Private(host: string): boolean | null {
  if (!host.startsWith("[")) return null;
  const h = host.slice(1, -1).toLowerCase();
  if (h === "::" || h === "::1") return true;
  if (/^f[cd]/.test(h)) return true; // ULA fc00::/7
  if (/^fe[89ab]/.test(h)) return true; // link-local fe80::/10
  if (/^ff/.test(h)) return true; // multicast
  const mapped = h.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return ipv4Private(mapped[1]) ?? true;
  if (h.startsWith("::ffff:")) return true; // IPv4 mapeado em hexadecimal: recusa
  return false;
}

export function checkWebhookUrl(raw: string | undefined | null): WebhookCheck {
  if (!raw) return { ok: false, reason: "vazia" };
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return { ok: false, reason: "malformada" };
  }
  if (url.protocol !== "https:") return { ok: false, reason: "só https" };
  if (url.username || url.password) return { ok: false, reason: "credenciais na URL" };
  if (url.port && Number(url.port) < 1024 && url.port !== "443") return { ok: false, reason: "porta não permitida" };
  const host = url.hostname;
  if (BLOCKED_HOSTS.test(host) || (!host.includes(".") && !host.startsWith("["))) return { ok: false, reason: "host interno" };
  // inteiros/hexadecimais (http://2130706433, 0x7f.1) já são normalizados pelo WHATWG URL para IPv4
  if (ipv4Private(host) || ipv6Private(host)) return { ok: false, reason: "IP privado/reservado" };
  return { ok: true, url };
}

/**
 * POST JSON ao webhook, sem seguir redirecionamentos e com timeout. Nunca lança: o formulário do
 * investidor não pode falhar porque o CRM caiu. Registra só o código de erro, nunca o corpo (PII).
 */
export async function postWebhook(kind: "leads" | "kyc", rawUrl: string | undefined, token: string | undefined, payload: unknown, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  if (!rawUrl) return false;
  const check = checkWebhookUrl(rawUrl);
  if (!check.ok) {
    logSecurityEvent("webhook_blocked", { kind, reason: check.reason });
    return false;
  }
  try {
    const res = await fetchImpl(check.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(payload),
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) logSecurityEvent("webhook_failed", { kind, status: res.status });
    return res.ok;
  } catch (e) {
    logSecurityEvent("webhook_failed", { kind, error: e instanceof Error ? e.name : "erro" });
    return false;
  }
}
