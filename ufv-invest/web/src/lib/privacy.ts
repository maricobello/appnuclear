import { SESSION_TTL_S } from "@/lib/auth/session";
import { LOCALE_COOKIE_MAX_AGE_S } from "@/i18n/config";
import { FLOW_TTL_MS } from "@/lib/invest/persist";
import { mailerConfig } from "@/lib/leads/mailer";
import { RETENTION_CONFIRMED_S, RETENTION_UNCONFIRMED_S } from "@/lib/leads/types";
import { RELAYER_WINDOW_MS } from "@/lib/security/relayerGuard";

/**
 * Fatos do aviso de privacidade (/privacidade) que o código já conhece: prazos e fornecedores.
 * Os textos ficam em scripts/i18n/textos_12_privacidade.py. Mudou o que se coleta, guarda ou
 * compartilha? Mude o texto e esta data (AAAA-MM-DD, horário de Brasília).
 */
export const PRIVACY_NOTICE_DATE = "2026-12-26";

/** Empresa responsável pelos dados e contato do encarregado (LGPD, art. 9º, III e IV, e art. 41). */
export interface Controller {
  razaoSocial: string;
  cnpj: string;
  /** nome de quem responde pelos pedidos dos titulares */
  encarregado: string;
  email: string;
}

/** `null` enquanto a empresa não existir: a página diz que os dados entram antes da primeira oferta. */
export const CONTROLLER = null as Controller | null;

const DAY_S = 86_400;

/** Prazos citados no aviso, tirados das constantes que os aplicam (não digite números no texto). */
export const privacyTerms = {
  semConfirmarDias: RETENTION_UNCONFIRMED_S / DAY_S,
  confirmadoAnos: RETENTION_CONFIRMED_S / (365 * DAY_S),
  sessaoHoras: SESSION_TTL_S / 3600,
  /** maior janela em que um IP fica na memória (cotas do KYC); os limites de taxa usam 1 minuto */
  ipHoras: RELAYER_WINDOW_MS / 3_600_000,
  retomarDias: FLOW_TTL_MS / (DAY_S * 1000),
  idiomaAnos: LOCALE_COOKIE_MAX_AGE_S / (365 * DAY_S),
};

export type Processor = "cloudflare" | "resend" | "crm" | "kyc" | "upstash" | "walletconnect" | "chain";

/**
 * Quem recebe dados NESTA instalação: os opcionais entram no aviso quando são ligados por ambiente.
 * A hospedagem descrita é a Cloudflare; se o site passar a ser servido por outra (ex.: Vercel), acrescente-a.
 */
export function processors(
  env: Record<string, string | undefined> = process.env,
  // embutida no build (NEXT_PUBLIC_*): precisa ser lida pelo nome, não pelo objeto do ambiente
  walletConnect = Boolean(process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID),
): Processor[] {
  const on: [Processor, boolean][] = [
    ["cloudflare", true],
    ["resend", mailerConfig(env) !== null],
    ["crm", Boolean(env.LEADS_WEBHOOK_URL)],
    ["kyc", Boolean(env.KYC_WEBHOOK_URL)],
    ["upstash", Boolean(env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN)],
    ["walletconnect", walletConnect],
    ["chain", true],
  ];
  return on.filter(([, v]) => v).map(([p]) => p);
}
