import { getSecurityStore } from "@/lib/rateLimit";

/**
 * Freios do relayer de KYC da testnet (a carteira do site que paga gás para aprovar investidores).
 * Sem isto, um robô que gera carteiras novas e faz SIWE em cada uma drena o saldo de gás do relayer
 * e o fluxo de demonstração para para todos.
 *
 * Cotas (janela de 24 h, configuráveis por ambiente):
 *  - KYC_RELAYER_MAX_PER_IP_DAY      (padrão 3)   aprovações automáticas por IP
 *  - KYC_RELAYER_MAX_PER_WALLET_DAY  (padrão 2)   tentativas por carteira (o envio é idempotente)
 *  - KYC_RELAYER_MAX_PER_DAY         (padrão 300) teto global do dia
 *  - KYC_RELAYER_MIN_BALANCE_WEI     (padrão 0,005 BNB) abaixo disso o relayer não envia transação
 * Com o store em memória as cotas valem por instância; com Upstash (rateLimit.ts) valem para todas.
 * Ao bater um limite o pedido NÃO falha: fica "pendente" para aprovação manual (contrato da rota mantido).
 */
/** janela das cotas = tempo máximo que um IP fica na memória (citado em /privacidade) */
export const RELAYER_WINDOW_MS = 24 * 60 * 60_000;

function envInt(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback; // vazio (cópia do .env.example) = padrão, nunca 0
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

export function relayerLimits() {
  return {
    perIp: envInt("KYC_RELAYER_MAX_PER_IP_DAY", 3),
    perWallet: envInt("KYC_RELAYER_MAX_PER_WALLET_DAY", 2),
    perDay: envInt("KYC_RELAYER_MAX_PER_DAY", 300),
    minBalanceWei: (() => {
      try {
        return BigInt(process.env.KYC_RELAYER_MIN_BALANCE_WEI?.trim() || "5000000000000000");
      } catch {
        return 5_000_000_000_000_000n;
      }
    })(),
  };
}

export type RelayerGate = { ok: true } | { ok: false; reason: string };

/**
 * Consome as cotas (carteira → IP → global) e confere o saldo mínimo. `balanceWei` vem do
 * `relayerInfo()` (null = não foi possível ler; aí deixa seguir e a própria transação decide).
 */
export async function relayerGate(params: { ip: string; wallet: string; balanceWei: bigint | null }): Promise<RelayerGate> {
  const lim = relayerLimits();
  if (params.balanceWei !== null && params.balanceWei < lim.minBalanceWei) return { ok: false, reason: "relayer com saldo baixo — aprovação manual" };
  const store = getSecurityStore();
  const wallet = await store.increment(`relayer:wallet:${params.wallet.toLowerCase()}`, RELAYER_WINDOW_MS);
  if (wallet.count > lim.perWallet) return { ok: false, reason: "limite diário de tentativas desta carteira" };
  const ip = await store.increment(`relayer:ip:${params.ip}`, RELAYER_WINDOW_MS);
  if (ip.count > lim.perIp) return { ok: false, reason: "limite diário de aprovações automáticas desta rede" };
  const day = await store.increment(`relayer:day:${new Date().toISOString().slice(0, 10)}`, RELAYER_WINDOW_MS);
  if (day.count > lim.perDay) return { ok: false, reason: "limite diário do aprovador automático atingido" };
  return { ok: true };
}

/** Saldo do relayer em cache curto (evita 2 leituras de RPC por pedido de KYC). */
let balanceCache: { at: number; value: bigint | null } | null = null;
export async function cachedRelayerBalance(read: () => Promise<{ balanceWei: string | null }>, ttlMs = 60_000): Promise<bigint | null> {
  if (balanceCache && Date.now() - balanceCache.at < ttlMs) return balanceCache.value;
  const info = await read().catch(() => ({ balanceWei: null }));
  let value: bigint | null = null;
  try {
    value = info.balanceWei !== null ? BigInt(info.balanceWei) : null;
  } catch {
    value = null;
  }
  balanceCache = { at: Date.now(), value };
  return value;
}

export function resetRelayerBalanceCache() {
  balanceCache = null;
}
