/**
 * Atribuição de primeiro toque dos leads (de onde a pessoa chegou), sem cookies:
 *  - capturada no navegador na primeira página da visita (utm_source/medium/campaign da URL de
 *    entrada e o HOST do referrer externo — nunca o caminho nem a query de quem indicou);
 *  - quem clica num link antes de a página de entrada terminar de carregar (celular lento) não perde
 *    a campanha: ela é lida do endereço anterior, só quando ele é do próprio site;
 *  - guardada só no sessionStorage da aba (some ao fechar) e enviada apenas junto com o formulário,
 *    quando a pessoa já marcou a autorização;
 *  - respeita Do Not Track / Global Privacy Control (como o analytics do site): com eles, nada é guardado.
 *
 * Este módulo é usado no cliente e no servidor (mesmos formatos): não importe nada de servidor aqui.
 */
export interface Attribution {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  /** host do referrer externo, ex.: "www.google.com" */
  referrer?: string;
}

/** utm_* depois de normalizado: minúsculas ASCII, dígitos e . _ + - (até 64) */
export const UTM_RE = /^[a-z0-9._+-]{1,64}$/;
/** hostname com ao menos um ponto e TLD alfabético; IP literal não entra */
export const HOST_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;

export const ATTRIBUTION_KEYS = ["utm_source", "utm_medium", "utm_campaign", "referrer"] as const;
const STORAGE_KEY = "aferi:primeiro-toque";

/** "Verão 2027" → "verao-2027"; devolve undefined se não sobrar nada válido. */
export function normalizeUtm(v: string | null | undefined): string | undefined {
  if (!v) return undefined;
  const s = v
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9._+-]/g, "")
    .slice(0, 64);
  return UTM_RE.test(s) ? s : undefined;
}

/** Host do referrer, só se for externo (http/https) e com formato de hostname público. */
export function referrerHost(referrer: string | null | undefined, selfHost: string): string | undefined {
  if (!referrer) return undefined;
  try {
    const u = new URL(referrer);
    if (u.protocol !== "https:" && u.protocol !== "http:") return undefined;
    const h = u.hostname.toLowerCase();
    if (h === selfHost.toLowerCase()) return undefined;
    return HOST_RE.test(h) ? h : undefined;
  } catch {
    return undefined;
  }
}

/** utm_* de um endereço, normalizados; null se não houver nenhum válido. */
function campaignOf(url: URL): Attribution | null {
  const a: Attribution = {};
  for (const k of ["utm_source", "utm_medium", "utm_campaign"] as const) {
    const v = normalizeUtm(url.searchParams.get(k));
    if (v) a[k] = v;
  }
  return Object.keys(a).length ? a : null;
}

/** Atribuição a partir da URL de entrada e do referrer (puro: testável fora do navegador). */
export function attributionFrom(href: string, referrer: string): Attribution | null {
  if (!URL.canParse(href)) return null;
  const url = new URL(href);
  const previous = URL.canParse(referrer) ? new URL(referrer) : null;
  const campaign = campaignOf(url) ?? (previous?.origin === url.origin ? campaignOf(previous) : null);
  const host = referrerHost(referrer, url.hostname);
  return campaign || host ? { ...campaign, ...(host && { referrer: host }) } : null;
}

function privacySignal(): boolean {
  const n = navigator as Navigator & { globalPrivacyControl?: boolean };
  return n.globalPrivacyControl === true || n.doNotTrack === "1";
}

function storage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.sessionStorage : null;
  } catch {
    return null; // modo privado / storage bloqueado
  }
}

/** Primeira página da visita: guarda o primeiro toque (uma vez por aba). */
export function captureFirstTouch(): void {
  const s = storage();
  if (!s || privacySignal() || s.getItem(STORAGE_KEY) !== null) return;
  const a = attributionFrom(window.location.href, document.referrer);
  // "{}" marca que a visita já começou (navegações seguintes não viram "primeiro toque")
  s.setItem(STORAGE_KEY, JSON.stringify(a ?? {}));
}

/** Campos de atribuição para o corpo do formulário (vazio sem primeiro toque). */
export function firstTouchFields(): Attribution {
  const s = storage();
  if (!s || privacySignal()) return {};
  try {
    const raw = JSON.parse(s.getItem(STORAGE_KEY) ?? "{}") as Record<string, unknown>;
    const out: Attribution = {};
    for (const k of ATTRIBUTION_KEYS) {
      const v = raw[k];
      if (typeof v !== "string") continue;
      if (k === "referrer" ? HOST_RE.test(v) : UTM_RE.test(v)) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}
