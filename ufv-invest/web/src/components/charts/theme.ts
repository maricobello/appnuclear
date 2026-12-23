/**
 * Tema dos gráficos. As cores são tokens CSS (`var(--…)`): o EChart troca cada `var()` pelo valor
 * calculado antes de desenhar (canvas não entende variáveis) e redesenha quando o tema do sistema muda.
 * Paleta sóbria: azul-marinho para a série principal, verde profundo para a secundária, vermelho só
 * para valores negativos/risco.
 */
export const C = {
  surface: "var(--surface)",
  grid: "var(--grid)",
  axis: "var(--axis)",
  ink: "var(--ink)",
  ink2: "var(--ink-2)",
  muted: "var(--muted)",
  s1: "var(--series-1)",
  s2: "var(--series-2)",
  s3: "var(--series-3)",
  s1Light: "var(--series-3)",
  neg: "var(--series-neg)",
  border: "var(--border-strong)",
};

/** Paleta categórica (pizza do portfólio): tons sóbrios, distinguíveis nos dois temas. */
export const CATEGORICAL = ["var(--cat-1)", "var(--cat-2)", "var(--cat-3)", "var(--cat-4)", "var(--cat-5)", "var(--cat-6)", "var(--cat-7)"];

const nf0 = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const fmt0 = (v: number) => nf0.format(v);
export const fmt1 = (v: number) => nf1.format(v);
export const fmtMi = (v: number) => {
  const a = Math.abs(v);
  if (a >= 1e6) return `${nf1.format(v / 1e6)} mi`;
  if (a >= 1e3) return `${nf0.format(v / 1e3)} mil`;
  return nf0.format(v);
};

export function base() {
  return {
    backgroundColor: "transparent",
    animationDuration: 400,
    textStyle: { color: C.muted, fontFamily: "var(--font-geist-sans), -apple-system, system-ui, sans-serif", fontSize: 12 },
    grid: { left: 8, right: 16, top: 56, bottom: 8, containLabel: true },
    tooltip: {
      trigger: "axis",
      backgroundColor: C.surface,
      borderColor: C.border,
      borderWidth: 1,
      padding: [8, 10],
      textStyle: { color: C.ink, fontSize: 12 },
      extraCssText: "border-radius:8px;box-shadow:var(--shadow-md);",
      axisPointer: { type: "shadow", shadowStyle: { color: C.grid } },
      confine: true,
    },
    legend: { top: 0, left: 0, icon: "roundRect", itemWidth: 10, itemHeight: 10, textStyle: { color: C.ink2, fontSize: 12 } },
  };
}

export function catAxis(data: (string | number)[], extra: Record<string, unknown> = {}) {
  return {
    type: "category",
    data,
    axisLine: { lineStyle: { color: C.axis } },
    axisTick: { show: false },
    axisLabel: { color: C.muted, fontSize: 11 },
    ...extra,
  };
}

export function valAxis(name?: string, formatter?: (v: number) => string, extra: Record<string, unknown> = {}) {
  return {
    type: "value",
    name,
    nameTextStyle: { color: C.muted, fontSize: 11, align: "left" },
    splitLine: { lineStyle: { color: C.grid } },
    axisLabel: { color: C.muted, fontSize: 11, formatter },
    ...extra,
  };
}

/** barra com topo arredondado (4px) ancorada na base; para valores negativos arredonda embaixo */
export const barRadius = (v: number): [number, number, number, number] => (v >= 0 ? [2, 2, 0, 0] : [0, 0, 2, 2]);
