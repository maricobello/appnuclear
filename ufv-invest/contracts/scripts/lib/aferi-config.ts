import fs from "node:fs";
import path from "node:path";
import { parseUnits } from "ethers";

/** Regras do programa AFERI já em unidades dos contratos (config/aferi.json). */
export interface AferiConfig {
  maxSupply: bigint;
  seed: bigint;
  /** duração de um ano; menor na rede de teste, onde o relógio é acelerado */
  year: bigint;
  vault: {
    initialSharePrice: bigint;
    amortizationYears: bigint;
    maxConstruction: bigint;
    approvalDelay: bigint;
    minCashBps: bigint;
    maxPlantBps: bigint;
    maxOfferingBps: bigint;
    exitFeeBps: bigint;
    redemptionCapBps: bigint;
    redemptionWindow: bigint;
    hurdleBps: bigint;
    performanceFeeBps: bigint;
    performancePeriod: bigint;
    performanceCap: bigint;
  };
  sale: {
    minPurchase: bigint;
    maxWalletBps: bigint;
    minTargetBps: bigint;
    /** menor pedaço de uma faixa que uma rodada pode oferecer */
    minOfferBps: bigint;
    withdrawalWindow: bigint;
    maxRoundDuration: bigint;
    minRoundInterval: bigint;
    /** só na rede de teste: entrega durante a rodada, assim que a meta é atingida */
    deliverOnTarget: boolean;
  };
  /** faixas de preço, na ordem em que são vendidas */
  tiers: { tokens: bigint; minSharePrice: bigint; premiumBps: bigint }[];
  router: { feeBps: bigint; pioneerBps: bigint; pioneerYears: bigint };
  /** cada lote de tokens do fundador: carência e prazo total, contados do dia em que nasce */
  founder: { batchYears: bigint; cliffYears: bigint };
}
export type AferiProfile = "mainnet" | "testnet";

export const AFERI_CONFIG_FILE = path.resolve(__dirname, "../../config/aferi.json");

const UNITS = { d: 86_400n, h: 3_600n, m: 60n };

/** "5d", "48h" ou "10m" em segundos. */
export function parseDuration(value: string): bigint {
  const m = /^(\d+)([dhm])$/.exec(value);
  if (!m) throw new Error(`duração inválida: "${value}" (use 5d, 48h ou 10m)`);
  return BigInt(m[1]) * UNITS[m[2] as keyof typeof UNITS];
}

type Raw = Record<string, unknown>;
const DURATIONS = new Set(["year", "maxConstruction", "approvalDelay", "redemptionWindow", "performancePeriod", "withdrawalWindow", "maxRoundDuration", "minRoundInterval"]);
/** valores em AFERI inteiros (o token tem 18 casas) */
const TOKENS = new Set(["maxSupply", "seed", "performanceCap", "minPurchase", "tokens"]);
const PRICES = new Set(["initialSharePrice", "minSharePrice"]);

export function loadAferiConfig(profile: AferiProfile, paymentDecimals: number, file = AFERI_CONFIG_FILE): AferiConfig {
  const raw = JSON.parse(fs.readFileSync(file, "utf8")) as Record<AferiProfile, Raw>;
  const merged = profile === "mainnet" ? raw.mainnet : merge(raw.mainnet, raw[profile]);
  const convert = (key: string, value: unknown): unknown => {
    if (Array.isArray(value)) return value.map((v) => convert(key, v));
    if (typeof value === "object" && value !== null) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, convert(k, v)]));
    if (typeof value === "boolean") return value;
    if (DURATIONS.has(key)) return parseDuration(String(value));
    if (TOKENS.has(key)) return parseUnits(String(value), 18);
    if (PRICES.has(key)) return parseUnits(String(value), paymentDecimals);
    return BigInt(value as number);
  };
  return convert("", merged) as AferiConfig;
}

/** `changes` sobre `base`, recusando campo que não existe (erro de digitação viraria regra ignorada). */
function merge(base: Raw, changes: Raw): Raw {
  const out: Raw = { ...base };
  for (const [k, v] of Object.entries(changes)) {
    if (!(k in base)) throw new Error(`aferi.json: campo desconhecido "${k}"`);
    out[k] = typeof v === "object" && v !== null && !Array.isArray(v) ? merge(base[k] as Raw, v as Raw) : v;
  }
  return out;
}
