import { isLocale } from "@/i18n/config";
import { logSecurityEvent } from "@/lib/security/log";
import type { Attribution } from "./attribution";
import { LEAD_TIPOS, retentionSeconds, summarize, type LeadRecord, type LeadStore, type LeadSummary, type LeadTipo } from "./types";

/**
 * Onde os leads ficam:
 *  - Cloudflare Workers com o binding KV `LEADS` (wrangler.jsonc): KvLeadStore, com a memória como
 *    reserva se uma escrita falhar (ex.: cota diária do plano Free) — o lead nunca se perde na hora;
 *  - sem binding (dev, testes, `next start`, Vercel sem KV): memória da instância, como antes.
 *
 * Desenho para o plano Free do KV (1.000 escritas/dia, 1.000 listagens/dia, 1.000 operações por
 * invocação, list() eventualmente consistente):
 *  - um registro por e-mail na chave `lead:<id>` (id = HMAC do e-mail): 1 escrita por envio de
 *    formulário e 1 na confirmação; nada de índice separado;
 *  - o resumo vai nos METADADOS da chave (≤ 1024 bytes): a lista, o funil, o CSV e os avisos em lote
 *    saem de list() sem ler registro por registro;
 *  - avisos de oferta já enviados ficam num conjunto por usina (`aviso:<slug>`): 1 escrita por lote;
 *  - retenção pela expiração do próprio KV (expirationTtl), sem rotina de limpeza.
 */

/** Subconjunto do KVNamespace da Cloudflare usado aqui (o binding real é compatível). */
export interface KVNamespaceLike {
  get(key: string, options: { type: "json" }): Promise<unknown>;
  put(key: string, value: string, options?: { expirationTtl?: number; metadata?: unknown }): Promise<void>;
  delete(key: string): Promise<void>;
  list(options?: { prefix?: string; limit?: number; cursor?: string }): Promise<{ keys: { name: string; expiration?: number; metadata?: unknown }[]; list_complete: boolean; cursor?: string }>;
}

const LEAD_PREFIX = "lead:";
const NOTICE_PREFIX = "aviso:";
/** o KV aceita até 1024 bytes de metadados; folga para o serializador da Cloudflare */
export const META_MAX_BYTES = 1000;
const MAX_LIST_PAGES = 20; // 20 mil leads por listagem

function isRecord(v: unknown, id: string): v is LeadRecord {
  if (!v || typeof v !== "object") return false;
  const r = v as Partial<LeadRecord>;
  return r.v === 1 && r.id === id && typeof r.email === "string" && Array.isArray(r.pedidos) && typeof r.criadoEm === "string";
}

/** Garante campos que versões futuras possam acrescentar (registro lido do KV). */
function normalizeRecord(r: LeadRecord): LeadRecord {
  return {
    ...r,
    idioma: isLocale(r.idioma) ? r.idioma : "pt",
    usinas: Array.isArray(r.usinas) ? r.usinas : [],
    tipos: Array.isArray(r.tipos) ? r.tipos : [],
    totalPedidos: typeof r.totalPedidos === "number" ? r.totalPedidos : r.pedidos.length,
    confirmacao: r.confirmacao ?? { estado: "pendente", envios: 0 },
  };
}

// ─── metadados compactos (resumo do lead no list() do KV) ───────────────────────────────────

const TIPO_CODE: Record<LeadTipo, string> = { interesse: "i", suporte: "s", simulacao: "m" };
const CODE_TIPO = Object.fromEntries(Object.entries(TIPO_CODE).map(([k, v]) => [v, k])) as Record<string, LeadTipo>;

export interface LeadMeta {
  v: 1;
  e: string;
  n?: string;
  f?: string;
  l: string;
  a: number;
  u: number;
  c?: number;
  m: 0 | 1;
  k: number;
  p: string;
  q?: number;
  t: string;
  s: string[];
  o?: string;
  us?: string;
  um?: string;
  uc?: string;
  r?: string;
}

const sec = (iso: string) => Math.floor(new Date(iso).getTime() / 1000);
const iso = (s: number) => new Date(s * 1000).toISOString();
const bytes = (o: unknown) => new TextEncoder().encode(JSON.stringify(o)).length;

export function toMeta(s: LeadSummary): LeadMeta {
  const m: LeadMeta = {
    v: 1,
    e: s.email,
    n: s.nome,
    f: s.telefone,
    l: s.idioma,
    a: sec(s.criadoEm),
    u: sec(s.atualizadoEm),
    c: s.confirmadoEm ? sec(s.confirmadoEm) : undefined,
    m: s.emailConfirmacao === "enviado" ? 1 : 0,
    k: s.pedidos,
    p: s.ultimoProtocolo,
    q: s.cotas,
    t: s.tipos.map((t) => TIPO_CODE[t]).join(""),
    s: s.usinas,
    o: s.origem,
    us: s.atribuicao?.utm_source,
    um: s.atribuicao?.utm_medium,
    uc: s.atribuicao?.utm_campaign,
    r: s.atribuicao?.referrer,
  };
  for (const k of Object.keys(m) as (keyof LeadMeta)[]) if (m[k] === undefined) delete m[k];
  return fitMeta(m);
}

/**
 * Cabe nos 1024 bytes de metadados do KV, sacrificando primeiro o que menos importa: atribuição,
 * depois o nome, e por último as usinas mais antigas (o e-mail e as usinas recentes ficam — são o
 * que o aviso de oferta usa). O registro completo continua no valor da chave.
 */
export function fitMeta(meta: LeadMeta): LeadMeta {
  const m: LeadMeta = { ...meta, s: [...meta.s] };
  const fits = () => bytes(m) <= META_MAX_BYTES;
  for (const k of ["r", "uc", "um", "us"] as const) {
    if (fits()) return m;
    delete m[k];
  }
  for (const len of [60, 24]) {
    if (fits()) return m;
    if (m.n) m.n = Array.from(m.n).slice(0, len).join("");
  }
  if (!fits()) delete m.n;
  while (!fits() && m.s.length) m.s.shift();
  return m;
}

export function fromMeta(id: string, meta: unknown): LeadSummary | null {
  if (!meta || typeof meta !== "object") return null;
  const m = meta as Partial<LeadMeta>;
  if (m.v !== 1 || typeof m.e !== "string" || typeof m.a !== "number" || typeof m.u !== "number") return null;
  const atribuicao: Attribution = {};
  if (m.us) atribuicao.utm_source = m.us;
  if (m.um) atribuicao.utm_medium = m.um;
  if (m.uc) atribuicao.utm_campaign = m.uc;
  if (m.r) atribuicao.referrer = m.r;
  return {
    id,
    email: m.e,
    nome: m.n,
    telefone: m.f,
    idioma: isLocale(m.l) ? m.l : "pt",
    criadoEm: iso(m.a),
    atualizadoEm: iso(m.u),
    confirmadoEm: typeof m.c === "number" ? iso(m.c) : undefined,
    emailConfirmacao: m.m === 1 ? "enviado" : "pendente",
    pedidos: typeof m.k === "number" ? m.k : 1,
    ultimoProtocolo: typeof m.p === "string" ? m.p : "",
    cotas: typeof m.q === "number" ? m.q : undefined,
    tipos: [...(typeof m.t === "string" ? m.t : "")].map((c) => CODE_TIPO[c]).filter((t): t is LeadTipo => LEAD_TIPOS.includes(t)),
    usinas: Array.isArray(m.s) ? m.s.filter((x): x is string => typeof x === "string") : [],
    origem: typeof m.o === "string" ? m.o : undefined,
    atribuicao: Object.keys(atribuicao).length ? atribuicao : undefined,
  };
}

// ─── memória (dev, testes, runtimes sem KV) ──────────────────────────────────────────────────

const MEMORY_MAX = 5000;

export class MemoryLeadStore implements LeadStore {
  readonly name = "memory";
  private leads = new Map<string, { lead: LeadRecord; exp: number }>();
  private notices = new Map<string, Set<string>>();

  private live(id: string): LeadRecord | null {
    const e = this.leads.get(id);
    if (!e) return null;
    if (e.exp <= Date.now()) {
      this.leads.delete(id);
      return null;
    }
    return e.lead;
  }

  async get(id: string) {
    const r = this.live(id);
    return r ? structuredClone(r) : null;
  }

  async save(lead: LeadRecord) {
    this.leads.delete(lead.id); // reinsere no fim (ordem de uso para o descarte)
    this.leads.set(lead.id, { lead: structuredClone(lead), exp: Date.now() + retentionSeconds(lead) * 1000 });
    while (this.leads.size > MEMORY_MAX) this.leads.delete(this.leads.keys().next().value as string);
  }

  async list() {
    const out: LeadSummary[] = [];
    for (const id of [...this.leads.keys()]) {
      const r = this.live(id);
      if (r) out.push(summarize(r));
    }
    return out;
  }

  async markConfirmed(id: string, at: string) {
    const r = this.live(id);
    if (!r) return null;
    if (!r.confirmadoEm) await this.save({ ...r, confirmadoEm: at });
    return this.get(id);
  }

  async delete(id: string) {
    const existed = this.live(id) !== null;
    this.leads.delete(id);
    for (const set of this.notices.values()) set.delete(id);
    return existed;
  }

  async noticesSent(slug: string) {
    return new Set(this.notices.get(slug) ?? []);
  }

  async recordNotices(slug: string, ids: string[]) {
    const set = this.notices.get(slug) ?? new Set<string>();
    for (const id of ids) set.add(id);
    this.notices.set(slug, set);
  }

  clear() {
    this.leads.clear();
    this.notices.clear();
  }
}

// ─── Cloudflare KV ───────────────────────────────────────────────────────────────────────────

export class KvLeadStore implements LeadStore {
  readonly name = "kv";
  constructor(private kv: KVNamespaceLike) {}

  async get(id: string) {
    const v = await this.kv.get(LEAD_PREFIX + id, { type: "json" });
    return isRecord(v, id) ? normalizeRecord(v) : null;
  }

  async save(lead: LeadRecord) {
    await this.kv.put(LEAD_PREFIX + lead.id, JSON.stringify(lead), { expirationTtl: retentionSeconds(lead), metadata: toMeta(summarize(lead)) });
  }

  async list() {
    const out: LeadSummary[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_LIST_PAGES; page++) {
      const res = await this.kv.list({ prefix: LEAD_PREFIX, limit: 1000, cursor });
      for (const k of res.keys) {
        const s = fromMeta(k.name.slice(LEAD_PREFIX.length), k.metadata);
        if (s) out.push(s);
      }
      if (res.list_complete || !res.cursor) break;
      cursor = res.cursor;
    }
    return out;
  }

  async markConfirmed(id: string, at: string) {
    const r = await this.get(id);
    if (!r) return null;
    if (r.confirmadoEm) return r;
    const next = { ...r, confirmadoEm: at };
    await this.save(next);
    return next;
  }

  async delete(id: string) {
    const r = await this.get(id);
    await this.kv.delete(LEAD_PREFIX + id);
    // a marca "já avisado" também é dado do titular (pseudônimo): sai junto
    for (const slug of r?.usinas ?? []) {
      const ids = await this.readNotices(slug);
      if (ids.has(id)) {
        ids.delete(id);
        await this.writeNotices(slug, ids);
      }
    }
    return r !== null;
  }

  private async readNotices(slug: string): Promise<Set<string>> {
    const v = (await this.kv.get(NOTICE_PREFIX + slug, { type: "json" })) as { ids?: unknown } | null;
    return new Set(Array.isArray(v?.ids) ? v.ids.filter((x): x is string => typeof x === "string") : []);
  }

  private async writeNotices(slug: string, ids: Set<string>) {
    await this.kv.put(NOTICE_PREFIX + slug, JSON.stringify({ v: 1, ids: [...ids] }));
  }

  noticesSent(slug: string) {
    return this.readNotices(slug);
  }

  async recordNotices(slug: string, ids: string[]) {
    const set = await this.readNotices(slug);
    const before = set.size;
    for (const id of ids) set.add(id);
    if (set.size !== before) await this.writeNotices(slug, set);
  }
}

/**
 * KV com a memória da instância como reserva: se o KV falhar (rede, cota diária), o lead fica na
 * memória (e segue para o webhook/e-mail) em vez de se perder; a listagem junta as duas fontes.
 *
 * Uma instância por requisição (getLeadStore): depois da primeira falha do KV ela passa a usar só a
 * memória — assim uma leitura que falhou nunca vira uma escrita que sobrescreve no KV um registro
 * existente (com confirmação e histórico) por um registro "novo".
 */
export class FallbackLeadStore implements LeadStore {
  readonly name: string;
  private down = false;
  constructor(
    private primary: LeadStore,
    private backup: LeadStore,
  ) {
    this.name = `${primary.name}+${backup.name}`;
  }

  private async attempt<T>(action: string, run: (s: LeadStore) => Promise<T>): Promise<{ ok: true; value: T } | { ok: false }> {
    if (this.down) return { ok: false };
    try {
      return { ok: true, value: await run(this.primary) };
    } catch (e) {
      this.down = true;
      logSecurityEvent("lead_store_failed", { store: this.primary.name, action, error: e instanceof Error ? e.name : "erro" });
      return { ok: false };
    }
  }

  async get(id: string) {
    const r = await this.attempt("get", (s) => s.get(id));
    return (r.ok ? r.value : null) ?? (await this.backup.get(id));
  }

  async save(lead: LeadRecord) {
    const r = await this.attempt("save", (s) => s.save(lead));
    if (!r.ok) await this.backup.save(lead);
  }

  async list() {
    const r = await this.attempt("list", (s) => s.list());
    const byId = new Map((r.ok ? r.value : []).map((s) => [s.id, s]));
    for (const s of await this.backup.list()) {
      const cur = byId.get(s.id);
      if (!cur || cur.atualizadoEm < s.atualizadoEm) byId.set(s.id, s);
    }
    return [...byId.values()];
  }

  async markConfirmed(id: string, at: string) {
    const r = await this.attempt("confirm", (s) => s.markConfirmed(id, at));
    return (r.ok ? r.value : null) ?? (await this.backup.markConfirmed(id, at));
  }

  async delete(id: string) {
    // exclusão a pedido do titular: tenta as duas fontes sempre (mesmo com o KV marcado como fora)
    const [a, b] = await Promise.all([
      this.primary.delete(id).catch((e) => {
        logSecurityEvent("lead_store_failed", { store: this.primary.name, action: "delete", error: e instanceof Error ? e.name : "erro" });
        throw e;
      }),
      this.backup.delete(id),
    ]);
    return a || b;
  }

  async noticesSent(slug: string) {
    const r = await this.attempt("notices", (s) => s.noticesSent(slug));
    return new Set([...(r.ok ? r.value : []), ...(await this.backup.noticesSent(slug))]);
  }

  async recordNotices(slug: string, ids: string[]) {
    const r = await this.attempt("notices", (s) => s.recordNotices(slug, ids));
    if (!r.ok) await this.backup.recordNotices(slug, ids);
  }
}

// ─── escolha do store ────────────────────────────────────────────────────────────────────────

/**
 * Binding KV `LEADS` do Worker (OpenNext guarda o env da requisição neste símbolo; é o mesmo
 * acesso de lib/report). Fora da Cloudflare não existe: cai na memória.
 */
export function kvBinding(): KVNamespaceLike | null {
  const ctx = (globalThis as unknown as Record<symbol, { env?: Record<string, unknown> } | undefined>)[Symbol.for("__cloudflare-context__")];
  const kv = ctx?.env?.LEADS as Partial<KVNamespaceLike> | undefined;
  return kv && typeof kv.get === "function" && typeof kv.put === "function" && typeof kv.list === "function" && typeof kv.delete === "function" ? (kv as KVNamespaceLike) : null;
}

/**
 * Uma base em memória por processo (ou isolate do Worker), presa ao globalThis: a rota que grava e a
 * página do painel que lê ficam em bundles diferentes, e o `next dev` recarrega módulos.
 */
const MEMORY_KEY = Symbol.for("aferi.leads.memory");
const slot = globalThis as unknown as Record<symbol, MemoryLeadStore | undefined>;
export const memoryLeadStore: MemoryLeadStore = (slot[MEMORY_KEY] ??= new MemoryLeadStore());
let override: LeadStore | null = null;

/**
 * Store da requisição atual (resolva antes de agendar trabalho para depois da resposta).
 * `strict`: sem reserva em memória — para o aviso de oferta, que precisa da lista real de quem já
 * foi avisado (com o KV fora, melhor recusar do que arriscar avisar alguém duas vezes).
 */
export function getLeadStore(opts: { strict?: boolean } = {}): LeadStore {
  if (override) return override;
  const kv = kvBinding();
  if (!kv) return memoryLeadStore;
  return opts.strict ? new KvLeadStore(kv) : new FallbackLeadStore(new KvLeadStore(kv), memoryLeadStore);
}

/** Troca o store (testes ou outro backend, ex.: Postgres). `null` volta ao padrão. */
export function setLeadStore(store: LeadStore | null) {
  override = store;
}
