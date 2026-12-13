/**
 * Valor do aporte: leitura do campo, atalhos de valor, validação e retorno PROJETADO.
 *
 * Regra CVM: tudo o que é retorno aqui é estimativa do modelo de geração ("projetado"), nunca
 * "garantido" — os textos da interface dizem isso ao lado de cada número.
 * Puro: testado em tests/invest.amount.test.ts.
 */

/** Lê o campo de cotas: só dígitos, inteiro, com teto (centenas de dígitos viram Infinity). */
export function parseCotas(input: string | number | null | undefined): number {
  const digits = String(input ?? "").replace(/[^\d]/g, "").slice(0, 15);
  const n = Math.floor(Number(digits) || 0);
  return Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, n));
}

/** Valores-alvo em reais dos atalhos (a quantidade de cotas sai do preço da cota de cada usina). */
export const QUICK_BRL = [1_000, 5_000, 10_000, 25_000] as const;

export interface QuickPick {
  cotas: number;
  brl: number;
}

/** Atalhos de valor: ≈ R$ 1 mil, 5 mil, 10 mil e 25 mil, sem repetição, dentro de [mín, máx]. */
export function quickPicks(p: { minCotas: number; maxCotas?: number; cotaPriceBRL: number }): QuickPick[] {
  const min = Math.max(1, Math.floor(p.minCotas || 1));
  const max = p.maxCotas && p.maxCotas > 0 ? Math.floor(p.maxCotas) : Number.MAX_SAFE_INTEGER;
  if (!(p.cotaPriceBRL > 0) || max < min) return [];
  const out: QuickPick[] = [];
  for (const v of QUICK_BRL) {
    const cotas = Math.min(max, Math.max(min, Math.round(v / p.cotaPriceBRL)));
    if (!out.some((x) => x.cotas === cotas)) out.push({ cotas, brl: cotas * p.cotaPriceBRL });
  }
  return out;
}

/** Valor sugerido ao abrir o fluxo: ≈ R$ 10 mil (10 cotas de R$ 1 mil), respeitando mín/máx. */
export function suggestedCotas(p: { minCotas: number; maxCotas?: number; cotaPriceBRL: number }): number {
  const min = Math.max(1, Math.floor(p.minCotas || 1));
  const target = p.cotaPriceBRL > 0 ? Math.round(10_000 / p.cotaPriceBRL) : 10;
  const max = p.maxCotas && p.maxCotas > 0 ? p.maxCotas : Number.MAX_SAFE_INTEGER;
  return Math.max(min, Math.min(max, target));
}

export type AmountIssue = "zero" | "belowMin" | "aboveCap" | "soldOut" | "balance";

/**
 * Confere a quantidade contra as regras da oferta (lidas do contrato) e o saldo.
 * `maxPerInvestor` vale para o TOTAL da carteira (aportes anteriores + este).
 */
export function amountIssue(p: {
  cotas: number;
  minCotas: number;
  maxPerInvestor?: number;
  alreadyCommitted?: number;
  remaining?: number;
  balance?: bigint;
  cost?: bigint;
}): AmountIssue | null {
  if (p.cotas <= 0) return "zero";
  // o contrato aceita um lote abaixo do mínimo quando ele completa exatamente o hardcap (UFVOffering.commit)
  if (p.cotas < p.minCotas && !(p.remaining !== undefined && p.cotas === p.remaining)) return "belowMin";
  if (p.maxPerInvestor && p.maxPerInvestor > 0 && p.cotas + (p.alreadyCommitted ?? 0) > p.maxPerInvestor) return "aboveCap";
  if (p.remaining !== undefined && p.cotas > p.remaining) return "soldOut";
  if (p.balance !== undefined && p.cost !== undefined && p.balance < p.cost) return "balance";
  return null;
}

export interface Projection {
  /** renda média mensal projetada (R$) */
  monthly: number;
  /** renda anual média projetada (R$) = média mensal × 12; NÃO é a renda do 1º ano */
  year: number;
  /** valor investido (R$, pelo preço de referência da cota) */
  invested: number;
}

/** Retorno PROJETADO para o valor digitado (média do modelo, antes de impostos). */
export function projectReturn(p: { cotas: number; cotaPriceBRL: number; monthlyPerCotaBRL: number }): Projection {
  const cotas = Math.max(0, p.cotas);
  const monthly = cotas * Math.max(0, p.monthlyPerCotaBRL);
  return { monthly, year: monthly * 12, invested: cotas * Math.max(0, p.cotaPriceBRL) };
}
