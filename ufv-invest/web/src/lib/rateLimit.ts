import { NextResponse, type NextRequest } from "next/server";

/**
 * Limite de taxa e marcações de "uso único" sobre um store trocável (OWASP ASVS V11.1 — anti-automação).
 *
 * - Padrão: `MemoryStore` (por instância). Na Vercel/Workers cada instância tem o próprio mapa, então
 *   o limite efetivo é `limite × nº de instâncias quentes`; serve de freio local, não de cota global.
 * - Compartilhado: com `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`, usa o Redis REST da Upstash
 *   (Vercel Marketplace ou Cloudflare Workers) via `fetch`, sem dependência npm. Qualquer outro backend
 *   (Durable Object, Redis próprio) só precisa implementar `SecurityStore` e ser registrado com
 *   `setSecurityStore()`. Veja SECURITY.md → "Rate limit distribuído".
 * - A primeira linha de defesa continua sendo a borda: regras de rate limiting do WAF da Cloudflare
 *   (docs/cloudflare.md) ou do Vercel Firewall, que valem para todas as instâncias.
 */
export interface SecurityStore {
  readonly name: string;
  /** Janela fixa: incrementa o contador da chave e devolve o total e quando a janela termina (ms epoch). */
  increment(key: string, windowMs: number): Promise<{ count: number; resetAt: number }>;
  /** Grava a chave só se ela não existir (SET NX PX). `true` = primeira vez (uso único). */
  setIfAbsent(key: string, ttlMs: number): Promise<boolean>;
  /** A chave existe e não expirou? */
  exists(key: string): Promise<boolean>;
}

const MAX_KEYS = 20_000;

export class MemoryStore implements SecurityStore {
  readonly name = "memory";
  private counters = new Map<string, { count: number; reset: number }>();
  private flags = new Map<string, number>();

  private sweep(now: number) {
    if (this.counters.size > MAX_KEYS) for (const [k, v] of this.counters) if (v.reset <= now) this.counters.delete(k);
    if (this.flags.size > MAX_KEYS) for (const [k, exp] of this.flags) if (exp <= now) this.flags.delete(k);
    // ainda cheio (ataque com chaves únicas): descarta as mais antigas em vez de crescer sem limite
    for (const m of [this.counters, this.flags] as Map<string, unknown>[]) {
      while (m.size > MAX_KEYS) m.delete(m.keys().next().value as string);
    }
  }

  async increment(key: string, windowMs: number) {
    const now = Date.now();
    const b = this.counters.get(key);
    if (!b || b.reset <= now) {
      const fresh = { count: 1, reset: now + windowMs };
      this.counters.set(key, fresh);
      this.sweep(now);
      return { count: 1, resetAt: fresh.reset };
    }
    b.count++;
    return { count: b.count, resetAt: b.reset };
  }

  async setIfAbsent(key: string, ttlMs: number) {
    const now = Date.now();
    const exp = this.flags.get(key);
    if (exp !== undefined && exp > now) return false;
    this.flags.set(key, now + ttlMs);
    this.sweep(now);
    return true;
  }

  async exists(key: string) {
    const exp = this.flags.get(key);
    return exp !== undefined && exp > Date.now();
  }

  clear() {
    this.counters.clear();
    this.flags.clear();
  }
}

/**
 * Upstash Redis via REST (`/pipeline`). Comandos: INCR + PEXPIRE NX + PTTL; SET NX PX; EXISTS.
 * Em falha de rede o chamador cai para a memória (o rate limit nunca derruba o site).
 */
export class UpstashRestStore implements SecurityStore {
  readonly name = "upstash";
  constructor(
    private url: string,
    private token: string,
    private fetchImpl: typeof fetch = (...a) => fetch(...a),
  ) {}

  private async pipeline(cmds: (string | number)[][]): Promise<unknown[]> {
    const res = await this.fetchImpl(`${this.url.replace(/\/+$/, "")}/pipeline`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(cmds),
      signal: AbortSignal.timeout(1500),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`upstash ${res.status}`);
    const out = (await res.json()) as { result?: unknown; error?: string }[];
    if (!Array.isArray(out) || out.some((r) => r.error)) throw new Error("upstash: resposta inválida");
    return out.map((r) => r.result);
  }

  async increment(key: string, windowMs: number) {
    const [count, , pttl] = await this.pipeline([["INCR", key], ["PEXPIRE", key, windowMs, "NX"], ["PTTL", key]]);
    const ttl = Number(pttl);
    return { count: Number(count), resetAt: Date.now() + (ttl > 0 ? ttl : windowMs) };
  }

  async setIfAbsent(key: string, ttlMs: number) {
    const [r] = await this.pipeline([["SET", key, "1", "PX", ttlMs, "NX"]]);
    return r === "OK";
  }

  async exists(key: string) {
    const [r] = await this.pipeline([["EXISTS", key]]);
    return Number(r) > 0;
  }
}

/** Envolve um store remoto: se ele falhar, usa a memória (fail-open só para o limite de taxa). */
class FallbackStore implements SecurityStore {
  readonly name: string;
  constructor(
    private primary: SecurityStore,
    private backup: SecurityStore,
  ) {
    this.name = `${primary.name}+${backup.name}`;
  }
  increment(key: string, windowMs: number) {
    return this.primary.increment(key, windowMs).catch(() => this.backup.increment(key, windowMs));
  }
  setIfAbsent(key: string, ttlMs: number) {
    return this.primary.setIfAbsent(key, ttlMs).catch(() => this.backup.setIfAbsent(key, ttlMs));
  }
  exists(key: string) {
    return this.primary.exists(key).catch(() => this.backup.exists(key));
  }
}

export const memoryStore = new MemoryStore();
let current: SecurityStore | null = null;

export function getSecurityStore(): SecurityStore {
  if (current) return current;
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  current = url && token && url.startsWith("https://") ? new FallbackStore(new UpstashRestStore(url, token), memoryStore) : memoryStore;
  return current;
}

/** Troca o store (testes ou backend próprio). `null` volta ao padrão das variáveis de ambiente. */
export function setSecurityStore(store: SecurityStore | null) {
  current = store;
}

/**
 * IP do cliente para limites e para o Turnstile. Só confia em cabeçalhos que a plataforma sobrescreve:
 * - `CLIENT_IP_HEADER` (ex.: `cf-connecting-ip` quando o domínio está atrás do proxy da Cloudflare);
 * - Cloudflare Workers: `cf-connecting-ip` (definido pela borda, não pelo cliente);
 * - Vercel: `x-real-ip` / primeiro item de `x-forwarded-for` (reescritos pela Vercel).
 * Atrás da Cloudflare com origem na Vercel, defina CLIENT_IP_HEADER=cf-connecting-ip E
 * ORIGIN_AUTH_SECRET (a Cloudflare injeta `x-origin-auth` por Transform Rule — docs/cloudflare.md):
 * sem o segredo certo, quem acessa a origem direto (*.vercel.app) não consegue forjar o IP e
 * escapar do limite; cai no x-real-ip da Vercel.
 */
export function clientIp(req: NextRequest | Request): string {
  const h = req.headers;
  const configured = process.env.CLIENT_IP_HEADER?.toLowerCase().trim();
  const pick = (v: string | null | undefined) => v?.split(",")[0]?.trim().slice(0, 64) || undefined;
  if (configured && fromTrustedEdge(h)) return pick(h.get(configured)) ?? "anon";
  if (isCloudflareWorkers()) return pick(h.get("cf-connecting-ip")) ?? "anon";
  return pick(h.get("x-real-ip")) ?? pick(h.get("x-forwarded-for")) ?? "anon";
}

/** O pedido passou pela borda configurada? (sem ORIGIN_AUTH_SECRET, confia no CLIENT_IP_HEADER) */
function fromTrustedEdge(h: Headers): boolean {
  const secret = process.env.ORIGIN_AUTH_SECRET;
  if (!secret) return true;
  const given = h.get("x-origin-auth") ?? "";
  // comparação em tempo constante (não vaza o segredo por tempo de resposta)
  let diff = given.length ^ secret.length;
  for (let i = 0; i < secret.length; i++) diff |= secret.charCodeAt(i) ^ given.charCodeAt(i % Math.max(1, given.length));
  return diff === 0;
}

export function isCloudflareWorkers(): boolean {
  return typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";
}

export function tooMany(resetAt: number): NextResponse {
  return NextResponse.json(
    { error: "muitas requisições — aguarde um pouco" },
    { status: 429, headers: { "Retry-After": String(Math.max(1, Math.ceil((resetAt - Date.now()) / 1000))), "Cache-Control": "no-store" } },
  );
}

/** Limite por IP e rota. Devolve a resposta 429 pronta, ou `null` se pode seguir. */
export async function rateLimit(req: NextRequest, key: string, limit: number, windowMs: number): Promise<NextResponse | null> {
  return rateLimitKey(`${key}:${clientIp(req)}`, limit, windowMs);
}

/** Limite por chave arbitrária (carteira, cota global diária...). */
export async function rateLimitKey(id: string, limit: number, windowMs: number): Promise<NextResponse | null> {
  const { count, resetAt } = await getSecurityStore().increment(`rl:${id}`, windowMs);
  return count > limit ? tooMany(resetAt) : null;
}
