/**
 * Instrumentação do funil (first-party, LGPD): landing → vitrine → usina → simulador → interesse/investir
 * → etapas do investimento (conectar → rede → login → KYC → valor → aprovação → aporte → recibo).
 *
 *  - Sem cookies e sem scripts de terceiros: os eventos vão por `navigator.sendBeacon` para a rota
 *    própria `/api/evento`, que valida, não guarda IP e só registra em memória / encaminha a um
 *    webhook opcional (ANALYTICS_WEBHOOK_URL).
 *  - Sem dados pessoais: nada de nome, e-mail, telefone, endereço de carteira ou query string. As
 *    propriedades aceitas são poucas e de formato restrito (slug da usina, nº de cotas, origem…).
 *  - `sid` é um identificador aleatório que vive só na memória da aba (some ao recarregar): permite
 *    ligar os passos de uma mesma visita sem identificar a pessoa e sem armazenar nada no navegador.
 *  - Respeita "Do Not Track" e Global Privacy Control: com eles ligados, nada é enviado.
 *  - Pronto para outros provedores (ex.: Cloudflare Web Analytics/Zaraz): registre um destino com
 *    `addAnalyticsSink` ou escute o evento de janela `aferi:analytics`.
 */

export const ANALYTICS_ENDPOINT = "/api/evento";

export const FUNNEL_EVENTS = [
  "cta_click",
  "view_plant",
  "simulate",
  "lead_submit",
  "wallet_connect",
  "invest_start",
  "invest_success",
  "report_download",
  // fluxo de investimento em etapas (/usinas/[slug]/investir): ver src/lib/invest/
  /** abriu o fluxo de investimento (props.mode: "demo" sem contratos publicados, "onchain" com) */
  "invest_view",
  /** chegou a uma etapa (props.tipo: connect, network, siwe, kyc, amount, approve, commit, receipt) */
  "invest_step",
  /** erro numa transação/assinatura (props.tipo: rejected, gas, balance, nonce, network, revert…) */
  "invest_error",
  /** voltou a um fluxo salvo neste navegador (recuperação de abandono) */
  "invest_resume",
  /** transação/fluxo bloqueado pela conferência de contratos (props.tipo: motivo) */
  "invest_blocked",
] as const;
export type FunnelEvent = (typeof FUNNEL_EVENTS)[number];

export const COTAS_BANDS = ["1", "2-4", "5-9", "10-24", "25-99", "100+"] as const;
export type CotasBand = (typeof COTAS_BANDS)[number];

export function cotasBand(n: number): CotasBand {
  if (n <= 1) return "1";
  if (n < 5) return "2-4";
  if (n < 10) return "5-9";
  if (n < 25) return "10-24";
  if (n < 100) return "25-99";
  return "100+";
}

export interface EventProps {
  /** slug da usina */
  slug?: string;
  /** quantidade de cotas (simulação/atalhos; nunca em eventos de transação — ver `faixa`) */
  cotas?: number;
  /** faixa de cotas nos eventos de transação: o número exato + horário casaria com o evento on-chain
   *  `Committed(investor, cotas, …)` e revelaria a carteira por trás da sessão */
  faixa?: CotasBand;
  /** onde o evento nasceu (ex.: "landing-hero", "usina-sticky") */
  source?: string;
  /** tipo do formulário (interesse, suporte, simulacao), etapa da compra (approve, commit…) ou categoria de erro */
  tipo?: string;
  /** modo do portfólio */
  mode?: "demo" | "onchain";
}

export interface AnalyticsPayload {
  v: 1;
  e: FunnelEvent;
  /** caminho da página, sem query string nem fragmento */
  p: string;
  sid: string;
  props?: EventProps;
}

export const SLUG_RE = /^[a-z0-9-]{1,64}$/;
export const TOKEN_RE = /^[a-z0-9_-]{1,32}$/;
export const PATH_RE = /^\/[A-Za-z0-9/_.-]{0,199}$/;

/** Mantém só propriedades permitidas e bem formadas (nunca texto livre). */
export function sanitizeProps(props?: EventProps): EventProps | undefined {
  if (!props) return undefined;
  const out: EventProps = {};
  if (props.slug && SLUG_RE.test(props.slug)) out.slug = props.slug;
  if (typeof props.cotas === "number" && Number.isInteger(props.cotas) && props.cotas >= 0 && props.cotas <= 1_000_000) out.cotas = props.cotas;
  if (props.faixa && (COTAS_BANDS as readonly string[]).includes(props.faixa)) out.faixa = props.faixa;
  if (props.source && TOKEN_RE.test(props.source)) out.source = props.source;
  if (props.tipo && TOKEN_RE.test(props.tipo)) out.tipo = props.tipo;
  if (props.mode === "demo" || props.mode === "onchain") out.mode = props.mode;
  return Object.keys(out).length ? out : undefined;
}

export type AnalyticsSink = (payload: AnalyticsPayload) => void;
const sinks = new Set<AnalyticsSink>();

/** Registra um destino adicional (ex.: integração futura com Cloudflare). Retorna a função de remoção. */
export function addAnalyticsSink(sink: AnalyticsSink): () => void {
  sinks.add(sink);
  return () => sinks.delete(sink);
}

let sid: string | null = null;
function sessionId(): string {
  if (!sid) {
    const b = new Uint8Array(8);
    crypto.getRandomValues(b);
    sid = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  }
  return sid;
}

/** Do Not Track ou Global Privacy Control ligados → não rastrear. */
export function privacyOptOut(nav: Partial<Navigator> & { globalPrivacyControl?: boolean } = typeof navigator === "undefined" ? {} : navigator): boolean {
  return nav.globalPrivacyControl === true || nav.doNotTrack === "1";
}

/** Monta o payload do evento (puro, testável). */
export function buildPayload(e: FunnelEvent, pathname: string, id: string, props?: EventProps): AnalyticsPayload {
  const p = pathname.split(/[?#]/)[0].slice(0, 200);
  const clean = sanitizeProps(props);
  return { v: 1, e, p: PATH_RE.test(p) ? p : "/", sid: id, ...(clean ? { props: clean } : {}) };
}

/** Dispara um evento do funil. Nunca lança erro nem bloqueia a interface. */
export function track(e: FunnelEvent, props?: EventProps): void {
  if (typeof window === "undefined" || privacyOptOut()) return;
  try {
    const payload = buildPayload(e, window.location.pathname, sessionId(), props);
    sinks.forEach((s) => {
      try {
        s(payload);
      } catch {
        /* destino externo com falha não afeta os demais */
      }
    });
    window.dispatchEvent(new CustomEvent("aferi:analytics", { detail: payload }));
    const body = JSON.stringify(payload);
    if (typeof navigator.sendBeacon === "function" && navigator.sendBeacon(ANALYTICS_ENDPOINT, new Blob([body], { type: "application/json" }))) return;
    void fetch(ANALYTICS_ENDPOINT, { method: "POST", body, headers: { "Content-Type": "application/json" }, keepalive: true, credentials: "omit" }).catch(() => {});
  } catch {
    /* instrumentação nunca quebra a página */
  }
}
