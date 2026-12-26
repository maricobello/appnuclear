import { getPlant } from "@/data/plants";
import type { Locale } from "@/i18n/config";
import { getSecurityStore } from "@/lib/rateLimit";
import { logSecurityEvent } from "@/lib/security/log";
import { postWebhook } from "@/lib/security/webhook";
import type { Attribution } from "./attribution";
import { absoluteUrl, confirmationEmail, teamEmail } from "./emails";
import { mailerEnabled, sendMail, teamAddresses } from "./mailer";
import { getLeadStore } from "./store";
import { leadId, leadToken, newProtocol, normalizeEmail } from "./tokens";
import { MAX_REQUESTS_PER_LEAD, MAX_USINAS_PER_LEAD, type LeadRecord, type LeadRequest, type LeadStore, type LeadTipo } from "./types";

/**
 * Captação de um envio de formulário (rota /api/interesse), na ordem que preserva a conversão:
 *  1. grava o lead (uma escrita; deduplica pelo hash do e-mail e junta os pedidos) — se o store
 *     falhar, segue mesmo assim: o protocolo sai e o webhook/e-mail da equipe ainda levam o pedido;
 *  2. responde com o protocolo;
 *  3. depois da resposta: e-mail de confirmação (dupla confirmação), aviso à equipe e webhook do CRM.
 */
export interface CaptureInput {
  tipo: LeadTipo;
  email: string;
  nome?: string;
  telefone?: string;
  usina?: string;
  cotas?: number;
  mensagem?: string;
  idioma?: Locale;
  origem?: string;
  atribuicao?: Attribution;
}

export interface CaptureResult {
  protocolo: string;
  at: string;
  /** true = um e-mail com o link de confirmação está saindo (a tela avisa para olhar a caixa de entrada) */
  confirmar: boolean;
}

/** E-mails para o mesmo endereço em 24 h (confirmações/recibos): anti-abuso de quem digita o e-mail alheio. */
export const MAILS_PER_LEAD_PER_DAY = 3;
/** Notificações para a equipe por hora (um robô não enche a caixa da equipe). */
export const TEAM_MAILS_PER_HOUR = 30;

const clean = (v: string | undefined) => (v && v.trim() ? v.trim() : undefined);

/** Junta o envio ao registro existente (ou cria um). Primeiro toque e origem nunca são sobrescritos. */
export function mergeLead(existing: LeadRecord | null, input: CaptureInput, pedido: LeadRequest, now: string): LeadRecord {
  const email = normalizeEmail(input.email);
  const usinas = (existing?.usinas ?? []).filter((s) => s !== input.usina);
  if (input.usina) usinas.push(input.usina);
  const tipos = existing?.tipos.includes(input.tipo) ? existing.tipos : [...(existing?.tipos ?? []), input.tipo];
  return {
    v: 1,
    id: existing?.id ?? leadId(email),
    email,
    nome: clean(input.nome) ?? existing?.nome,
    telefone: clean(input.telefone) ?? existing?.telefone,
    idioma: input.idioma ?? existing?.idioma ?? "pt",
    criadoEm: existing?.criadoEm ?? now,
    atualizadoEm: now,
    consentimentoEm: now,
    confirmadoEm: existing?.confirmadoEm,
    confirmacao: existing?.confirmacao ?? { estado: "pendente", envios: 0 },
    atribuicao: existing?.atribuicao ?? (input.atribuicao && Object.keys(input.atribuicao).length ? input.atribuicao : undefined),
    origem: existing?.origem ?? input.origem,
    usinas: usinas.slice(-MAX_USINAS_PER_LEAD),
    tipos,
    totalPedidos: (existing?.totalPedidos ?? 0) + 1,
    pedidos: [...(existing?.pedidos ?? []), pedido].slice(-MAX_REQUESTS_PER_LEAD),
  };
}

async function withinLimit(key: string, limit: number, windowMs: number): Promise<boolean> {
  try {
    const { count } = await getSecurityStore().increment(key, windowMs);
    return count <= limit;
  } catch {
    return false;
  }
}

export interface Capture {
  result: CaptureResult;
  /** trabalho para depois da resposta (e-mails, webhook); nunca lança */
  deferred: () => Promise<void>;
}

export async function captureLead(input: CaptureInput, webhookPayload: Record<string, unknown>): Promise<Capture> {
  const now = new Date().toISOString();
  const protocolo = newProtocol();
  const webhook = (extra: Record<string, unknown>) =>
    postWebhook("leads", process.env.LEADS_WEBHOOK_URL, process.env.LEADS_WEBHOOK_TOKEN, { evento: "lead_novo", ...extra, ...webhookPayload, protocolo, at: now });
  try {
    return await capture(input, protocolo, now, webhook);
  } catch (e) {
    // ex.: SESSION_SECRET ausente em produção (sem ele não há id nem links): o protocolo sai e o CRM recebe
    logSecurityEvent("lead_capture_failed", { error: e instanceof Error ? e.name : "erro" });
    return { result: { protocolo, at: now, confirmar: false }, deferred: async () => void (await webhook({})) };
  }
}

async function capture(input: CaptureInput, protocolo: string, now: string, webhook: (extra: Record<string, unknown>) => Promise<unknown>): Promise<Capture> {
  const store: LeadStore = getLeadStore();
  const pedido: LeadRequest = {
    protocolo,
    em: now,
    tipo: input.tipo,
    ...(input.usina ? { usina: input.usina } : {}),
    ...(input.cotas ? { cotas: input.cotas } : {}),
    ...(clean(input.mensagem) ? { mensagem: clean(input.mensagem) } : {}),
    ...(input.origem ? { origem: input.origem } : {}),
  };

  const id = leadId(input.email);
  const existing = await store.get(id).catch(() => null);
  const lead = mergeLead(existing, input, pedido, now);

  // recibo/confirmação: quem ainda não confirmou recebe o link; a simulação é enviada mesmo a quem já confirmou
  const wantsMail = mailerEnabled() && (!lead.confirmadoEm || input.tipo === "simulacao");
  const sendsMail = wantsMail && (await withinLimit(`lead-mail:${id}`, MAILS_PER_LEAD_PER_DAY, 86_400_000));
  const asksConfirmation = sendsMail && !lead.confirmadoEm;
  if (asksConfirmation) lead.confirmacao = { estado: "enviado", enviadoEm: now, envios: lead.confirmacao.envios + 1 };

  let saved = true;
  try {
    await store.save(lead);
  } catch (e) {
    saved = false;
    logSecurityEvent("lead_store_failed", { store: store.name, action: "save", error: e instanceof Error ? e.name : "erro" });
  }

  const plant = input.usina ? getPlant(input.usina) : undefined;
  const deferred = async () => {
    const jobs: Promise<unknown>[] = [];
    if (sendsMail) {
      jobs.push(
        (async () => {
          const optoutUrl = absoluteUrl(`/api/interesse/sair?t=${leadToken("sair", id)}&l=${lead.idioma}`);
          const confirmUrl = asksConfirmation ? absoluteUrl(`/api/interesse/confirmar?t=${leadToken("confirmar", id)}`) : undefined;
          const mail = confirmationEmail({ locale: lead.idioma, pedido, plant, confirmUrl, optoutUrl });
          const r = await sendMail("confirmacao", { ...mail, to: [lead.email], replyTo: teamAddresses().slice(0, 1) }, { idempotencyKey: `recibo-${id}-${protocolo}` });
          if (!r.ok && asksConfirmation && saved) {
            // o envio falhou: volta para "pendente" (aparece no painel e pode ser reenviado num novo pedido)
            await store.save({ ...lead, confirmacao: { ...lead.confirmacao, estado: "pendente" } }).catch(() => undefined);
          }
        })(),
      );
    }
    const team = teamAddresses();
    if (team.length && (await withinLimit("lead-team", TEAM_MAILS_PER_HOUR, 3_600_000))) {
      jobs.push(sendMail("equipe", { ...teamEmail({ lead, pedido, plant, novo: !existing }), to: team }, { idempotencyKey: `equipe-${protocolo}` }));
    }
    jobs.push(webhook({ id, novo: !existing, confirmado: Boolean(lead.confirmadoEm), atribuicao: lead.atribuicao }));
    await Promise.allSettled(jobs);
  };

  return { result: { protocolo, at: now, confirmar: asksConfirmation }, deferred };
}
