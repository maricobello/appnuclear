import { LEAD_ID_RE, LEAD_TIPOS, type LeadSummary, type LeadTipo } from "./types";

/** Filtros, ordenação e funil do painel de leads (puro: sem rede, sem store). */

// ─── filtros ─────────────────────────────────────────────────────────────────────────────────

export interface LeadFilters {
  tipo?: LeadTipo;
  usina?: string;
  origem?: string;
  fonte?: string;
  confirmado?: "sim" | "nao";
}

const TOKEN_RE = /^[a-z0-9._+-]{1,64}$/;

/** Filtros da URL (searchParams da página ou da exportação); valor fora do formato é ignorado. */
export function parseFilters(sp: Record<string, string | string[] | undefined> | URLSearchParams): LeadFilters {
  const get = (k: string) => {
    const v = sp instanceof URLSearchParams ? sp.get(k) : sp[k];
    const s = Array.isArray(v) ? v[0] : v;
    return typeof s === "string" ? s.trim().toLowerCase() : "";
  };
  const f: LeadFilters = {};
  const tipo = get("tipo");
  if ((LEAD_TIPOS as readonly string[]).includes(tipo)) f.tipo = tipo as LeadTipo;
  for (const k of ["usina", "origem", "fonte"] as const) {
    const v = get(k);
    if (TOKEN_RE.test(v)) f[k] = v;
  }
  const c = get("confirmado");
  if (c === "sim" || c === "nao") f.confirmado = c;
  return f;
}

export function filtersQuery(f: LeadFilters): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `?${s}` : "";
}

/** Fonte do primeiro toque: utm_source, senão o host do referrer, senão "direto". */
export function sourceOf(s: LeadSummary): string {
  return s.atribuicao?.utm_source ?? s.atribuicao?.referrer ?? "direto";
}

export function applyFilters(rows: LeadSummary[], f: LeadFilters): LeadSummary[] {
  return rows.filter(
    (s) =>
      (!f.tipo || s.tipos.includes(f.tipo)) &&
      (!f.usina || s.usinas.includes(f.usina)) &&
      (!f.origem || s.origem === f.origem) &&
      (!f.fonte || sourceOf(s) === f.fonte) &&
      (!f.confirmado || (f.confirmado === "sim") === Boolean(s.confirmadoEm)),
  );
}

/** Mais recentes primeiro (último envio). */
export function newestFirst(rows: LeadSummary[]): LeadSummary[] {
  return [...rows].sort((a, b) => (a.atualizadoEm < b.atualizadoEm ? 1 : a.atualizadoEm > b.atualizadoEm ? -1 : 0));
}

export function isLeadId(v: unknown): v is string {
  return typeof v === "string" && LEAD_ID_RE.test(v);
}

// ─── funil ───────────────────────────────────────────────────────────────────────────────────

export interface Bucket {
  key: string;
  leads: number;
  confirmados: number;
}

export interface Funnel {
  leads: number;
  confirmados: number;
  aguardandoEnvio: number;
  pedidos: number;
  porOrigem: Bucket[];
  porFonte: Bucket[];
  porUsina: Bucket[];
  porTipo: Bucket[];
  /** últimos 30 dias (fuso de Brasília), do mais antigo para o mais novo */
  porDia: { dia: string; novos: number; confirmados: number }[];
}

const DAY_FMT = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });
const dayKey = (iso: string) => DAY_FMT.format(new Date(iso));

function buckets(rows: LeadSummary[], keys: (s: LeadSummary) => string[]): Bucket[] {
  const m = new Map<string, Bucket>();
  for (const s of rows) {
    for (const key of new Set(keys(s))) {
      const b = m.get(key) ?? { key, leads: 0, confirmados: 0 };
      b.leads++;
      if (s.confirmadoEm) b.confirmados++;
      m.set(key, b);
    }
  }
  return [...m.values()].sort((a, b) => b.leads - a.leads || a.key.localeCompare(b.key));
}

export function funnel(rows: LeadSummary[], now = Date.now(), days = 30): Funnel {
  const porDia: Funnel["porDia"] = [];
  const index = new Map<string, Funnel["porDia"][number]>();
  for (let i = days - 1; i >= 0; i--) {
    const dia = dayKey(new Date(now - i * 86_400_000).toISOString());
    if (index.has(dia)) continue;
    const row = { dia, novos: 0, confirmados: 0 };
    index.set(dia, row);
    porDia.push(row);
  }
  for (const s of rows) {
    const a = index.get(dayKey(s.criadoEm));
    if (a) a.novos++;
    if (s.confirmadoEm) {
      const c = index.get(dayKey(s.confirmadoEm));
      if (c) c.confirmados++;
    }
  }
  return {
    leads: rows.length,
    confirmados: rows.filter((s) => s.confirmadoEm).length,
    aguardandoEnvio: rows.filter((s) => !s.confirmadoEm && s.emailConfirmacao === "pendente").length,
    pedidos: rows.reduce((n, s) => n + s.pedidos, 0),
    porOrigem: buckets(rows, (s) => [s.origem ?? "—"]),
    porFonte: buckets(rows, (s) => [sourceOf(s)]),
    porUsina: buckets(rows, (s) => (s.usinas.length ? s.usinas : ["—"])),
    porTipo: buckets(rows, (s) => s.tipos),
    porDia,
  };
}
