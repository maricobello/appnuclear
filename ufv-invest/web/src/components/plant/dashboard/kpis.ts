/**
 * Cálculos puros do painel da usina (sem React, sem rede): tudo o que a tela mostra sai de
 * `getPlantAnalysis`/`plants` e passa por aqui para virar KPI, barra ou faixa. Testado em
 * tests/painel.kpis.test.ts.
 */
import type { CashFlowYear, FinancialResult, GenerationResult, SensitivityRow } from "@/lib/types";

const DAY_MS = 86_400_000;

/* ─── Janela da oferta ─────────────────────────────────────────────────────────────────── */

export type OfferingPhase = "tbd" | "upcoming" | "open" | "closed";

/** Fase da oferta pelo calendário do catálogo (sem datas = "a definir"). */
export function offeringWindow(start: string | undefined, end: string | undefined, now: Date | number = Date.now()) {
  const t = typeof now === "number" ? now : now.getTime();
  const s = start ? Date.parse(start) : NaN;
  const e = end ? Date.parse(end) : NaN;
  if (!Number.isFinite(s) && !Number.isFinite(e)) return { phase: "tbd" as OfferingPhase, days: null };
  if (Number.isFinite(s) && t < s) return { phase: "upcoming" as OfferingPhase, days: Math.ceil((s - t) / DAY_MS) };
  if (Number.isFinite(e) && t > e) return { phase: "closed" as OfferingPhase, days: null };
  return { phase: "open" as OfferingPhase, days: Number.isFinite(e) ? Math.max(0, Math.ceil((e - t) / DAY_MS)) : null };
}

/* ─── Captação ─────────────────────────────────────────────────────────────────────────── */

/** Captado × meta: percentual vendido, posição da meta mínima e cotas restantes. */
export function fundingMetrics(sold: number, total: number, softCap: number) {
  const tot = Math.max(1, total);
  const s = Math.min(tot, Math.max(0, sold));
  const soft = Math.min(tot, Math.max(0, softCap));
  return {
    sold: s,
    total: tot,
    pct: (s / tot) * 100,
    softCapPct: (soft / tot) * 100,
    softCapReached: soft > 0 && s >= soft,
    toSoftCap: Math.max(0, soft - s),
    remaining: tot - s,
  };
}

/* ─── Faixa de TIR (P10–P90) ───────────────────────────────────────────────────────────── */

/**
 * Posições (0–100 %) de P10, P50, P90 e do CDI numa régua comum, com folga nas pontas,
 * para desenhar a faixa de retorno projetada em CSS.
 */
export function irrScale(p10: number, p50: number, p90: number, cdi: number) {
  const vals = [p10, p50, p90, cdi].filter(Number.isFinite);
  if (vals.length === 0) return null;
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const pad = Math.max(1, (hi - lo) * 0.15);
  const min = Math.floor(lo - pad);
  const max = Math.ceil(hi + pad);
  const at = (v: number) => (Number.isFinite(v) ? ((v - min) / (max - min)) * 100 : null);
  return { min, max, p10: at(p10), p50: at(p50), p90: at(p90), cdi: at(cdi) };
}

/* ─── Geração: probabilidade de excedência e histórico ─────────────────────────────────── */

export type ExceedanceKey = "p50" | "p75" | "p90" | "p90y10" | "p99";

/** Linhas P50…P99 com o desvio em relação ao P50 e a largura relativa da barra. */
export function exceedanceRows(g: Pick<GenerationResult, "annualP50MWh" | "p75MWh" | "p90MWh" | "p90TenYearMWh" | "p99MWh">) {
  const rows: { key: ExceedanceKey; prob: number; mwh: number }[] = [
    { key: "p50", prob: 50, mwh: g.annualP50MWh },
    { key: "p75", prob: 75, mwh: g.p75MWh },
    { key: "p90y10", prob: 90, mwh: g.p90TenYearMWh },
    { key: "p90", prob: 90, mwh: g.p90MWh },
    { key: "p99", prob: 99, mwh: g.p99MWh },
  ];
  const max = Math.max(...rows.map((r) => r.mwh), 1);
  return rows.map((r) => ({
    ...r,
    vsP50Pct: g.annualP50MWh > 0 ? (r.mwh / g.annualP50MWh - 1) * 100 : 0,
    widthPct: (r.mwh / max) * 100,
  }));
}

/**
 * Compara o histórico estimado (irradiação medida no último ano) com a projeção P50 só nos
 * meses que têm histórico. `null` quando não há nenhum mês comparável.
 */
export function historyVsProjection(history: (number | null)[] | null | undefined, projection: number[]) {
  if (!history) return null;
  let hist = 0;
  let proj = 0;
  let months = 0;
  history.forEach((v, i) => {
    if (v == null || !Number.isFinite(v) || !Number.isFinite(projection[i])) return;
    hist += v;
    proj += projection[i];
    months++;
  });
  if (months === 0 || proj <= 0) return null;
  return { months, historyMWh: hist, projectionMWh: proj, deviationPct: (hist / proj - 1) * 100 };
}

/* ─── Cenários de retorno ──────────────────────────────────────────────────────────────── */

export type ScenarioName = "conservador" | "base" | "otimista";

/** Cenários na ordem conservador → base → otimista; sem cenários no modelo, usa só a base. */
export function scenarioCards(f: Pick<FinancialResult, "scenarios" | "irrNominalPct" | "perCota">) {
  const order: ScenarioName[] = ["conservador", "base", "otimista"];
  const list = (f.scenarios ?? []).filter((s) => Number.isFinite(s.irrNominalPct));
  if (list.length === 0) return [{ name: "base" as ScenarioName, energyMult: 1, irrNominalPct: f.irrNominalPct, avgMonthlyPerCotaBRL: f.perCota.avgMonthlyIncomeBRL }];
  return order.map((n) => list.find((s) => s.name === n)).filter((s): s is NonNullable<typeof s> => Boolean(s));
}

/* ─── Sensibilidade (para os riscos com mitigação) ─────────────────────────────────────── */

/** Variáveis do tornado do modelo financeiro (rótulos em português vindos de lib/finance). */
export const SENSITIVITY_KEYS = {
  generation: "Geração de energia",
  tariff: "Tarifa de energia",
  capex: "CAPEX",
  opex: "OPEX",
  discount: "Taxa de desconto",
  clientDiscount: "Desconto ao assinante",
  fioB: "Fio B",
} as const;
export type SensitivityKey = keyof typeof SENSITIVITY_KEYS;

/** Chave estável de uma linha de sensibilidade (pelo início do rótulo), ou null. */
export function sensitivityKey(variable: string): SensitivityKey | null {
  for (const [k, prefix] of Object.entries(SENSITIVITY_KEYS) as [SensitivityKey, string][]) {
    if (variable.startsWith(prefix)) return k;
  }
  return null;
}

/** TIR no cenário desfavorável de uma variável e a perda em p.p. sobre a base. */
export function downside(rows: SensitivityRow[], key: SensitivityKey, baseIrr: number) {
  const r = rows.find((x) => sensitivityKey(x.variable) === key);
  if (!r) return null;
  const worst = Math.min(r.irrLowPct, r.irrHighPct);
  if (!Number.isFinite(worst)) return null;
  return { irrPct: worst, deltaPp: worst - baseIrr, row: r };
}

/* ─── Simulador de cotas ───────────────────────────────────────────────────────────────── */

/**
 * Renda de `cotas` cotas: participação proporcional (cotas / total) no fluxo líquido projetado
 * da SPE (cenário P50) — mesma regra de `projectCotas` do modelo financeiro.
 */
export function simulateCotas(cashFlows: CashFlowYear[], cotas: number, totalCotas: number, cotaPriceBRL: number) {
  const share = cotas / Math.max(1, totalCotas);
  const incomes = cashFlows.filter((c) => c.year > 0).map((c) => c.netCashFlowBRL * share);
  const invested = cotas * cotaPriceBRL;
  let cum = -invested;
  let payback: number | null = null;
  for (let i = 0; i < incomes.length; i++) {
    const before = cum;
    cum += incomes[i];
    if (payback === null && before < 0 && cum >= 0 && incomes[i] > 0) payback = i + -before / incomes[i];
  }
  const total = incomes.reduce((a, b) => a + b, 0);
  return {
    invested,
    share,
    firstYear: incomes[0] ?? 0,
    avgMonthly: total / Math.max(1, incomes.length * 12),
    total,
    years: incomes.length,
    payback,
    multiple: invested > 0 ? total / invested : 0,
  };
}
