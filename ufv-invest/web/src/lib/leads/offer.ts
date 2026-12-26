import { createHash } from "node:crypto";
import { offeringWindow } from "@/components/plant/dashboard/kpis";
import { getPlant } from "@/data/plants";
import type { Locale } from "@/i18n/config";
import { getSecurityStore } from "@/lib/rateLimit";
import { logSecurityEvent } from "@/lib/security/log";
import type { OnChainState, Plant } from "@/lib/types";
import { plantContracts } from "@/lib/web3/deployments";
import { absoluteUrl, escapeHtml, offerEmail, type MailContent } from "./emails";
import { BATCH_MAX, mailerEnabled, sendBatch, type MailMessage } from "./mailer";
import { getLeadStore } from "./store";
import { leadToken } from "./tokens";
import type { LeadStore, LeadSummary } from "./types";

/**
 * Aviso "a oferta da usina X abriu" para quem CONFIRMOU o e-mail e pediu aviso daquela usina.
 * Disparado pelo admin (/admin/leads), em lotes de até 100 (uma requisição à Resend por lote) e
 * idempotente: quem já recebeu o aviso desta usina nunca recebe de novo —
 *  - o conjunto `aviso:<usina>` guarda os ids avisados (gravado depois de cada lote enviado);
 *  - a mesma lista de ids não sai duas vezes em 10 min (marca no store de segurança: clique duplo,
 *    listagem do KV ainda atrasada); se o envio falhar, dá para tentar de novo depois de 1 min;
 *  - a Resend recebe uma Idempotency-Key derivada da usina + ids (24 h), a última barreira.
 * Só com a oferta aberta (Res. CVM 88: publicidade só depois do início da oferta): pelo contrato na
 * rede quando a usina tem contrato; senão, pelas datas do catálogo.
 */
export type OfferPhase = OnChainState["offeringState"] | "tbd" | "upcoming" | "open" | "closed" | "encerrada" | "rede-indisponivel";

export interface OfferGate {
  open: boolean;
  fase: OfferPhase;
  fonte: "contrato" | "calendario" | "catalogo";
}

export async function offerGate(plant: Plant, readState: (slug: string) => Promise<OnChainState | null>, now = Date.now()): Promise<OfferGate> {
  if (plant.status === "encerrada") return { open: false, fase: "encerrada", fonte: "catalogo" };
  if (plantContracts(plant.slug)?.offering) {
    const st = await readState(plant.slug);
    if (!st) return { open: false, fase: "rede-indisponivel", fonte: "contrato" };
    return { open: st.offeringState === "active", fase: st.offeringState, fonte: "contrato" };
  }
  const phase = offeringWindow(plant.token.offeringStart, plant.token.offeringEnd, now).phase;
  return { open: phase === "open", fase: phase, fonte: "calendario" };
}

const OPTOUT_SENTINEL = "https://optout.invalid/__aferi__";

export function optoutUrlFor(lead: Pick<LeadSummary, "id" | "idioma">): string {
  return absoluteUrl(`/api/interesse/sair?t=${leadToken("sair", lead.id)}&l=${lead.idioma}`);
}

/** Uma mensagem por lead; o conteúdo é montado uma vez por idioma (CPU do Worker) e só o link de saída muda. */
export function offerMessages(plant: Plant, leads: Pick<LeadSummary, "id" | "email" | "idioma">[]): MailMessage[] {
  const cache = new Map<Locale, MailContent>();
  const sub = (s: string, v: string) => s.split(OPTOUT_SENTINEL).join(v);
  return leads.map((l) => {
    let tpl = cache.get(l.idioma);
    if (!tpl) {
      tpl = offerEmail({ lead: l, plant, optoutUrl: OPTOUT_SENTINEL });
      cache.set(l.idioma, tpl);
    }
    const url = optoutUrlFor(l);
    return {
      to: [l.email],
      subject: tpl.subject,
      html: sub(tpl.html, escapeHtml(url)),
      text: sub(tpl.text, url),
      headers: Object.fromEntries(Object.entries(tpl.headers ?? {}).map(([k, v]) => [k, sub(v, url)])),
    };
  });
}

/** Confirmados que pediram aviso desta usina, do mais antigo para o mais novo. */
export function offerCandidates(all: LeadSummary[], slug: string): LeadSummary[] {
  return all.filter((s) => s.confirmadoEm && s.usinas.includes(slug)).sort((a, b) => (a.confirmadoEm! < b.confirmadoEm! ? -1 : a.confirmadoEm! > b.confirmadoEm! ? 1 : a.id.localeCompare(b.id)));
}

export type OfferRefusal = "usina-invalida" | "oferta-nao-aberta" | "mailer-desligado" | "store-indisponivel" | "em-andamento" | "envio-falhou";

export interface OfferOutcome {
  ok: boolean;
  motivo?: OfferRefusal;
  gate?: OfferGate;
  /** confirmados que pediram aviso desta usina */
  candidatos: number;
  jaAvisados: number;
  enviados: number;
  /** ainda sem aviso depois deste lote (clique de novo para o próximo) */
  restantes: number;
  /** o lote saiu, mas a marca "avisado" não foi gravada (a Idempotency-Key ainda segura 24 h) */
  marcaPendente?: boolean;
}

export interface OfferDeps {
  readState: (slug: string) => Promise<OnChainState | null>;
  store?: LeadStore;
  now?: number;
  fetchImpl?: typeof fetch;
}

const empty = { candidatos: 0, jaAvisados: 0, enviados: 0, restantes: 0 };

export async function notifyOfferOpening(slug: string, deps: OfferDeps): Promise<OfferOutcome> {
  const plant = getPlant(slug);
  if (!plant) return { ok: false, motivo: "usina-invalida", ...empty };
  const gate = await offerGate(plant, deps.readState, deps.now);
  if (!gate.open) return { ok: false, motivo: "oferta-nao-aberta", gate, ...empty };

  const store = deps.store ?? getLeadStore({ strict: true });
  let all: LeadSummary[];
  let sent: Set<string>;
  try {
    [all, sent] = await Promise.all([store.list(), store.noticesSent(slug)]);
  } catch (e) {
    logSecurityEvent("lead_offer_failed", { reason: "store", error: e instanceof Error ? e.name : "erro" });
    return { ok: false, motivo: "store-indisponivel", gate, ...empty };
  }
  const candidates = offerCandidates(all, slug);
  const pending = candidates.filter((s) => !sent.has(s.id));
  const counts = { candidatos: candidates.length, jaAvisados: candidates.length - pending.length };
  if (!mailerEnabled()) return { ok: false, motivo: "mailer-desligado", gate, ...counts, enviados: 0, restantes: pending.length };
  if (!pending.length) return { ok: true, gate, ...counts, enviados: 0, restantes: 0 };

  const batch = pending.slice(0, BATCH_MAX);
  const ids = batch.map((s) => s.id);
  const digest = createHash("sha256").update(`${slug}:${[...ids].sort().join(",")}`).digest("hex").slice(0, 40);
  const sec = getSecurityStore();
  // mesmo lote enviado há pouco (listagem do KV atrasada) ou em envio agora (clique duplo)
  if ((await sec.exists(`lead-offer-sent:${digest}`)) || !(await sec.setIfAbsent(`lead-offer-lock:${digest}`, 60_000))) {
    return { ok: false, motivo: "em-andamento", gate, ...counts, enviados: 0, restantes: pending.length };
  }

  const r = await sendBatch("oferta", offerMessages(plant, batch), { idempotencyKey: `oferta-${slug}-${digest}` }, deps.fetchImpl);
  if (!r.ok) return { ok: false, motivo: "envio-falhou", gate, ...counts, enviados: 0, restantes: pending.length };
  await sec.setIfAbsent(`lead-offer-sent:${digest}`, 10 * 60_000).catch(() => false);

  let marcaPendente = false;
  try {
    await store.recordNotices(slug, ids);
  } catch (e) {
    marcaPendente = true;
    logSecurityEvent("lead_offer_failed", { reason: "marca", count: ids.length, error: e instanceof Error ? e.name : "erro" });
  }
  logSecurityEvent("lead_offer_sent", { count: ids.length, ref: slug });
  return { ok: true, gate, ...counts, enviados: ids.length, restantes: pending.length - ids.length, ...(marcaPendente ? { marcaPendente } : {}) };
}
