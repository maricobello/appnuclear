import { IS_AFERI_TESTNET } from "@/lib/web3/chains";

/**
 * Etapas do fluxo de investimento (do clique em "Investir" à transação confirmada).
 *
 * A etapa atual é DERIVADA do estado real (carteira, rede, sessão SIWE, registro de KYC on-chain,
 * saldo e aprovação de USDT) — nunca guardada à parte. Assim a tela não "pula" etapas nem fica
 * presa numa etapa que a carteira já cumpriu (ex.: quem já tem KYC on-chain não precisa do login).
 * Puro e sem dependências de React/wagmi: testado em tests/invest.steps.test.ts.
 */

const ALL_STEPS = ["connect", "network", "siwe", "kyc", "faucet", "amount", "approve", "commit", "receipt"] as const;
export type InvestStep = (typeof ALL_STEPS)[number];
/** Na rede de teste da Aferi a torneira já cadastra a carteira: não há login nem formulário com documento. */
export const INVEST_STEPS: readonly InvestStep[] = ALL_STEPS.filter((s) => (IS_AFERI_TESTNET ? s !== "siwe" && s !== "kyc" : s !== "faucet"));
export type StepStatus = "done" | "current" | "todo";

/** Etapas que custam gás pago pelo investidor (as demais são grátis ou pagas pela plataforma). */
export const GAS_STEPS: readonly InvestStep[] = ["approve", "commit"];

export interface FlowInput {
  connected: boolean;
  /** carteira conectada numa rede diferente da do site */
  wrongNetwork: boolean;
  /** sessão SIWE válida para a conta conectada */
  signedIn: boolean;
  /** carteira habilitada no IdentityRegistry (undefined = ainda lendo) */
  verified: boolean | undefined;
  /** quantidade válida (mínimo, teto por investidor, cotas restantes) e saldo de USDT suficiente */
  amountOk: boolean;
  /** allowance de USDT para a oferta ≥ custo do aporte */
  approved: boolean;
  /** aporte confirmado nesta visita (mostra o recibo) */
  committed: boolean;
}

export function currentStep(i: FlowInput): InvestStep {
  if (!i.connected) return "connect";
  if (i.wrongNetwork) return "network";
  if (i.committed) return "receipt";
  // KYC on-chain já aprovado dispensa o login por assinatura (ele só serve para enviar os dados)
  if (i.verified !== true) return IS_AFERI_TESTNET ? "faucet" : i.signedIn ? "kyc" : "siwe";
  if (!i.amountOk) return "amount";
  if (!i.approved) return "approve";
  return "commit";
}

export function stepIndex(s: InvestStep): number {
  return INVEST_STEPS.indexOf(s);
}

export function stepStatus(s: InvestStep, current: InvestStep): StepStatus {
  const a = stepIndex(s);
  const b = stepIndex(current);
  return a < b ? "done" : a === b ? "current" : "todo";
}

/** Progresso para o indicador ("Etapa 3 de 8", barra em %). */
export function stepProgress(current: InvestStep): { n: number; total: number; pct: number } {
  const n = stepIndex(current) + 1;
  const total = INVEST_STEPS.length;
  return { n, total, pct: Math.round(((n - 1) / (total - 1)) * 100) };
}
