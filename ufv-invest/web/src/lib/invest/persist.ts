import { INVEST_STEPS, type InvestStep } from "./steps";

/**
 * Recuperação de abandono: o fluxo guarda NO NAVEGADOR (localStorage) só a quantidade de cotas e a
 * etapa alcançada, por usina, por 7 dias. Nada de endereço de carteira, nome, documento ou e-mail.
 * Toda leitura/escrita é protegida (aba anônima, armazenamento bloqueado ou cheio não quebram a
 * tela) e o formato é validado na leitura. Puro com `storage` injetável: tests/invest.persist.test.ts.
 */

export const FLOW_TTL_MS = 7 * 86_400_000;

export interface SavedFlow {
  v: 1;
  cotas: number;
  step: InvestStep;
  /** epoch ms da última atualização */
  at: number;
}

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const key = (slug: string) => `aferi:investir:${slug}`;

function defaultStorage(): StorageLike | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadFlow(slug: string, now = Date.now(), storage: StorageLike | null = defaultStorage()): SavedFlow | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key(slug));
    if (!raw || raw.length > 500) return null;
    const o = JSON.parse(raw) as Partial<SavedFlow>;
    const valid =
      o?.v === 1 &&
      typeof o.cotas === "number" &&
      Number.isInteger(o.cotas) &&
      o.cotas > 0 &&
      o.cotas <= 1_000_000 &&
      typeof o.step === "string" &&
      (INVEST_STEPS as readonly string[]).includes(o.step) &&
      typeof o.at === "number" &&
      o.at <= now + 60_000 &&
      now - o.at < FLOW_TTL_MS;
    if (!valid) {
      storage.removeItem(key(slug));
      return null;
    }
    return { v: 1, cotas: o.cotas!, step: o.step as InvestStep, at: o.at! };
  } catch {
    return null;
  }
}

export function saveFlow(slug: string, data: { cotas: number; step: InvestStep }, now = Date.now(), storage: StorageLike | null = defaultStorage()): void {
  if (!storage || !Number.isInteger(data.cotas) || data.cotas <= 0 || data.cotas > 1_000_000) return;
  try {
    const value: SavedFlow = { v: 1, cotas: data.cotas, step: data.step, at: now };
    storage.setItem(key(slug), JSON.stringify(value));
  } catch {
    /* armazenamento indisponível ou cheio: o fluxo segue sem recuperação */
  }
}

export function clearFlow(slug: string, storage: StorageLike | null = defaultStorage()): void {
  try {
    storage?.removeItem(key(slug));
  } catch {
    /* idem */
  }
}

/** Vale a pena oferecer a retomada? (chegou além da escolha de valor ou mudou a quantidade) */
export function worthResuming(saved: SavedFlow | null, suggested: number): boolean {
  if (!saved || saved.step === "receipt") return false;
  return saved.cotas !== suggested || INVEST_STEPS.indexOf(saved.step) > INVEST_STEPS.indexOf("connect");
}
