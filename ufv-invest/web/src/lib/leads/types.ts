import type { Locale } from "@/i18n/config";
import type { Attribution } from "./attribution";

/**
 * Modelo dos contatos de investidores (leads). Um registro por e-mail (dedupe pelo hash do e-mail,
 * nunca o e-mail em claro como chave), com os últimos pedidos feitos nos formulários do site.
 * Só os campos validados na rota, mais protocolo, horários, idioma, origem e a atribuição de
 * primeiro toque (LGPD: dados mínimos para responder ao pedido e avisar da oferta).
 */
export const LEAD_TIPOS = ["interesse", "suporte", "simulacao"] as const;
export type LeadTipo = (typeof LEAD_TIPOS)[number];

/** Um envio de formulário (cada um tem o próprio protocolo). */
export interface LeadRequest {
  protocolo: string;
  em: string;
  tipo: LeadTipo;
  usina?: string;
  cotas?: number;
  mensagem?: string;
  origem?: string;
}

export type ConfirmationMail = "pendente" | "enviado";

export interface LeadRecord {
  v: 1;
  /** HMAC do e-mail normalizado (32 hex): chave do registro e referência nos links e no CRM */
  id: string;
  email: string;
  nome?: string;
  telefone?: string;
  idioma: Locale;
  criadoEm: string;
  atualizadoEm: string;
  /** última autorização marcada no formulário */
  consentimentoEm: string;
  /** dupla confirmação (link do e-mail) */
  confirmadoEm?: string;
  /** e-mail de confirmação: "pendente" = ainda não saiu (mailer desligado ou falhou) */
  confirmacao: { estado: ConfirmationMail; enviadoEm?: string; envios: number };
  /** primeiro toque (nunca sobrescrito por envios posteriores) */
  atribuicao?: Attribution;
  /** formulário do primeiro pedido (funil); também nunca sobrescrito */
  origem?: string;
  /** usinas e tipos de todos os pedidos (os pedidos antigos saem da lista, estes não) */
  usinas: string[];
  tipos: LeadTipo[];
  /** total de envios de formulário deste e-mail (a lista abaixo guarda só os últimos) */
  totalPedidos: number;
  /** últimos pedidos, do mais antigo para o mais novo */
  pedidos: LeadRequest[];
}

/**
 * Resumo de um lead para listas, funil, CSV e avisos em lote. No KV ele viaja nos metadados da
 * chave, então a listagem não precisa ler cada registro (limite de leituras/operações do plano Free).
 */
export interface LeadSummary {
  id: string;
  email: string;
  nome?: string;
  telefone?: string;
  idioma: Locale;
  criadoEm: string;
  atualizadoEm: string;
  confirmadoEm?: string;
  emailConfirmacao: ConfirmationMail;
  pedidos: number;
  ultimoProtocolo: string;
  /** cotas do último pedido que informou cotas */
  cotas?: number;
  tipos: LeadTipo[];
  usinas: string[];
  /** origem (formulário) do primeiro pedido */
  origem?: string;
  atribuicao?: Attribution;
}

/**
 * Persistência dos leads. Implementações: memória (dev/testes) e Cloudflare KV; um Postgres entra
 * ao lado implementando a mesma interface (ver docs/captacao.md).
 */
export interface LeadStore {
  readonly name: string;
  get(id: string): Promise<LeadRecord | null>;
  /** grava (cria ou substitui) o registro e o resumo derivado dele */
  save(lead: LeadRecord): Promise<void>;
  /** todos os resumos (no KV, a listagem é eventualmente consistente: até ~60 s de atraso) */
  list(): Promise<LeadSummary[]>;
  /** dupla confirmação; devolve o registro atualizado ou null se ele não existe mais */
  markConfirmed(id: string, at: string): Promise<LeadRecord | null>;
  /** exclusão (pedido do titular): registro, resumo e marcas de aviso; true se havia registro */
  delete(id: string): Promise<boolean>;
  /** ids que já receberam o aviso de abertura da oferta desta usina */
  noticesSent(slug: string): Promise<Set<string>>;
  recordNotices(slug: string, ids: string[]): Promise<void>;
}

export const MAX_REQUESTS_PER_LEAD = 10;
export const MAX_USINAS_PER_LEAD = 12;
export const LEAD_ID_RE = /^[a-f0-9]{32}$/;

/** Retenção (LGPD): sem confirmação o cadastro some em 90 dias; confirmado, 2 anos sem novo contato. */
export const RETENTION_UNCONFIRMED_S = 90 * 86_400;
export const RETENTION_CONFIRMED_S = 730 * 86_400;

export function retentionSeconds(lead: Pick<LeadRecord, "confirmadoEm">): number {
  return lead.confirmadoEm ? RETENTION_CONFIRMED_S : RETENTION_UNCONFIRMED_S;
}

export function summarize(r: LeadRecord): LeadSummary {
  const last = r.pedidos[r.pedidos.length - 1];
  const withCotas = [...r.pedidos].reverse().find((p) => typeof p.cotas === "number");
  return {
    id: r.id,
    email: r.email,
    nome: r.nome,
    telefone: r.telefone,
    idioma: r.idioma,
    criadoEm: r.criadoEm,
    atualizadoEm: r.atualizadoEm,
    confirmadoEm: r.confirmadoEm,
    emailConfirmacao: r.confirmacao.estado,
    pedidos: r.totalPedidos,
    ultimoProtocolo: last?.protocolo ?? "",
    cotas: withCotas?.cotas,
    tipos: r.tipos,
    usinas: r.usinas,
    origem: r.origem,
    atribuicao: r.atribuicao,
  };
}
