"use client";

import { useMemo, useState } from "react";
import { EChart } from "@/components/charts/EChart";
import { barRadius, base, C, catAxis, valAxis } from "@/components/charts/theme";
import { cx } from "@/components/ui";
import { useT } from "@/i18n/client";
import { benchmarkLabel, sensitivityLabel } from "./dashboard/labels";
import type { Benchmark, CashFlowYear, LiveConditions, MonteCarloSummary, MonthlyGeneration, SensitivityRow } from "@/lib/types";

/** Formatadores numéricos dos gráficos no idioma da interface. */
function useChartFmt() {
  const { f } = useT();
  return useMemo(() => {
    const n0 = (v: number) => f.num(v, 0);
    const n1 = (v: number) => f.num(v, 1);
    const mi = (v: number) => {
      const a = Math.abs(v);
      if (a >= 1e6) return `${f.num(v / 1e6, 1)} mi`;
      if (a >= 1e3) return `${f.num(v / 1e3, 0)} mil`;
      return f.num(v, 0);
    };
    return { n0, n1, mi };
  }, [f]);
}

/** Geração mensal P50 (barras) com a linha P90 — mesma unidade, um eixo. */
export function GenerationChart({ monthly, p90Ratio }: { monthly: MonthlyGeneration[]; p90Ratio: number }) {
  const { d, f } = useT();
  const { n0, n1 } = useChartFmt();
  const ch = d.pd.ch;
  const option = useMemo(
    () => ({
      ...base(),
      xAxis: catAxis(f.months),
      yAxis: valAxis("MWh", n0),
      series: [
        {
          name: ch.p50,
          type: "bar",
          itemStyle: { color: C.s1 },
          barMaxWidth: 28,
          data: monthly.map((m) => ({ value: +m.energyMWh.toFixed(1), itemStyle: { color: C.s1, borderRadius: barRadius(1) } })),
        },
        {
          name: ch.p90,
          type: "line",
          symbol: "circle",
          symbolSize: 8,
          lineStyle: { width: 2, color: C.s2 },
          itemStyle: { color: C.s2, borderColor: C.surface, borderWidth: 2 },
          data: monthly.map((m) => +(m.energyMWh * p90Ratio).toFixed(1)),
        },
      ],
      tooltip: { ...base().tooltip, valueFormatter: (v: number) => `${n1(v)} MWh` },
    }),
    [monthly, p90Ratio, ch, f.months, n0, n1],
  );
  return <EChart option={option} height={280} label={ch.genAria} />;
}

export function IrradianceChart({ ghi }: { ghi: number[] }) {
  const { d, f } = useT();
  const { n1 } = useChartFmt();
  const ch = d.pd.ch;
  const option = useMemo(
    () => ({
      ...base(),
      grid: { ...base().grid, top: 28 },
      legend: { show: false },
      xAxis: catAxis(f.months),
      yAxis: valAxis("kWh/m²/dia", (v: number) => n1(v)),
      series: [{ name: ch.ghi, type: "bar", barMaxWidth: 26, data: ghi.map((v) => ({ value: +v.toFixed(2), itemStyle: { color: C.s1, borderRadius: barRadius(1) } })) }],
      tooltip: { ...base().tooltip, valueFormatter: (v: number) => `${n1(v)} kWh/m²/dia` },
    }),
    [ghi, ch, f.months, n1],
  );
  return <EChart option={option} height={240} label={ch.ghiAria} />;
}

export function CashFlowChart({ cashFlows }: { cashFlows: CashFlowYear[] }) {
  const [mode, setMode] = useState<"anual" | "acumulado">("acumulado");
  const { d, t } = useT();
  const { mi, n0 } = useChartFmt();
  const ch = d.pd.ch;
  const option = useMemo(() => {
    const years = cashFlows.map((c) => (c.year === 0 ? ch.inv : String(c.calendarYear)));
    const values = cashFlows.map((c) => (mode === "anual" ? c.netCashFlowBRL : c.cumulativeBRL));
    return {
      ...base(),
      grid: { ...base().grid, top: 28 },
      legend: { show: false },
      xAxis: catAxis(years, { axisLabel: { color: C.muted, fontSize: 11, interval: "auto" } }),
      yAxis: valAxis("R$", mi),
      series: [
        {
          name: mode === "anual" ? ch.cfNet : ch.cfCum,
          type: "bar",
          barMaxWidth: 18,
          data: values.map((v) => ({ value: Math.round(v), itemStyle: { color: v >= 0 ? C.s2 : C.neg, borderRadius: barRadius(v) } })),
        },
      ],
      tooltip: { ...base().tooltip, valueFormatter: (v: number) => `R$ ${Math.abs(v) >= 1e3 ? mi(v) : n0(v)}` },
    };
  }, [cashFlows, mode, ch, mi, n0]);
  return (
    <div>
      <div className="mb-2 inline-flex rounded-full bg-surface-2 p-1 text-[12px]" role="group" aria-label={ch.cfView}>
        {(
          [
            ["acumulado", ch.cumulative],
            ["anual", ch.annual],
          ] as const
        ).map(([m, l]) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => setMode(m)}
            className={cx("rounded-md px-3 py-1 font-medium transition", mode === m ? "bg-surface text-ink shadow-card ring-1 ring-inset ring-line-strong" : "text-ink-2 hover:text-ink")}
          >
            {l}
          </button>
        ))}
      </div>
      <EChart option={option} height={280} label={t(ch.cfAria, { m: mode === "anual" ? ch.annual : ch.cumulative })} />
    </div>
  );
}

export function MonteCarloChart({ mc, cdiPct }: { mc: MonteCarloSummary; cdiPct: number }) {
  const { d, t } = useT();
  const { n0, n1 } = useChartFmt();
  const ch = d.pd.ch;
  const option = useMemo(() => {
    const labels = mc.histogram.map((b) => `${n1(b.fromPct)}–${n1(b.toPct)}%`);
    const mark = (v: number) => {
      const i = mc.histogram.findIndex((b) => v >= b.fromPct && v < b.toPct);
      return i < 0 ? (v < (mc.histogram[0]?.fromPct ?? 0) ? 0 : mc.histogram.length - 1) : i;
    };
    return {
      ...base(),
      grid: { ...base().grid, top: 40 },
      legend: { show: false },
      xAxis: catAxis(labels, { name: ch.irrNominal, nameLocation: "middle", nameGap: 28, nameTextStyle: { color: C.muted }, axisLabel: { color: C.muted, fontSize: 10, interval: Math.ceil(labels.length / 6) - 1, hideOverlap: true, formatter: (v: string) => `${v.split("–")[0]}%` } }),
      yAxis: valAxis(ch.runs, n0),
      series: [
        {
          name: ch.scenarios,
          type: "bar",
          itemStyle: { color: C.s2 },
          barCategoryGap: "8%",
          data: mc.histogram.map((b) => ({ value: b.count, itemStyle: { color: b.toPct <= cdiPct ? C.neg : C.s2, borderRadius: [3, 3, 0, 0] } })),
          markLine: {
            symbol: "none",
            silent: true,
            label: { color: C.ink2, fontSize: 11, formatter: "{b}" },
            lineStyle: { type: [4, 3], width: 1.5 },
            data: [
              // P10/P90 sem rótulo (os valores estão nos indicadores acima): evita sobrepor P50 e CDI
              { name: `P10 ${n1(mc.irrP10Pct)}%`, xAxis: mark(mc.irrP10Pct), lineStyle: { color: C.ink2 }, label: { show: false } },
              { name: `P50 ${n1(mc.irrP50Pct)}%`, xAxis: mark(mc.irrP50Pct), lineStyle: { color: C.s1 } },
              { name: `P90 ${n1(mc.irrP90Pct)}%`, xAxis: mark(mc.irrP90Pct), lineStyle: { color: C.ink2 }, label: { show: false } },
              { name: `CDI ${n1(cdiPct)}%`, xAxis: mark(cdiPct), lineStyle: { color: C.neg } },
            ],
          },
        },
      ],
      tooltip: { ...base().tooltip, valueFormatter: (v: number) => t(ch.ofRuns, { v: n0(v), n: n0(mc.runs) }) },
    };
  }, [mc, cdiPct, ch, n0, n1, t]);
  return <EChart option={option} height={300} label={ch.mcAria} />;
}

export function TornadoChart({ rows, baseIrr }: { rows: SensitivityRow[]; baseIrr: number }) {
  const { d } = useT();
  const { n1 } = useChartFmt();
  const ch = d.pd.ch;
  const option = useMemo(() => {
    // linhas que só afetam o VPL (ex.: taxa de desconto) não mudam a TIR — ficam fora do tornado
    const sorted = rows
      .filter((r) => Math.abs(r.irrHighPct - baseIrr) > 0.005 || Math.abs(r.irrLowPct - baseIrr) > 0.005)
      .sort((a, b) => Math.abs(a.irrHighPct - a.irrLowPct) - Math.abs(b.irrHighPct - b.irrLowPct));
    return {
      ...base(),
      grid: { left: 8, right: 24, top: 52, bottom: 8, containLabel: true },
      legend: { ...base().legend, data: [ch.unfavorable, ch.favorable] },
      xAxis: valAxis(undefined, (v: number) => `${v > 0 ? "+" : ""}${n1(v)}`, { position: "top", splitNumber: 4, axisLabel: { color: C.muted, fontSize: 11, hideOverlap: true, formatter: (v: number) => `${v > 0 ? "+" : ""}${n1(v)}` } }),
      yAxis: catAxis(
        sorted.map((r) => sensitivityLabel(r.variable, d)),
        { axisLabel: { color: C.ink2, fontSize: 11, width: 170, overflow: "truncate" } },
      ),
      series: [
        {
          name: ch.unfavorable,
          type: "bar",
          itemStyle: { color: C.neg },
          stack: "t",
          barMaxWidth: 16,
          data: sorted.map((r) => ({ value: +(Math.min(r.irrLowPct, r.irrHighPct) - baseIrr).toFixed(2), itemStyle: { color: C.neg, borderRadius: [4, 0, 0, 4] } })),
        },
        {
          name: ch.favorable,
          type: "bar",
          itemStyle: { color: C.s2 },
          stack: "t",
          barMaxWidth: 16,
          data: sorted.map((r) => ({ value: +(Math.max(r.irrLowPct, r.irrHighPct) - baseIrr).toFixed(2), itemStyle: { color: C.s2, borderRadius: [0, 4, 4, 0] } })),
        },
      ],
      tooltip: {
        ...base().tooltip,
        formatter: (ps: { dataIndex: number }[]) => {
          const r = sorted[ps[0]?.dataIndex ?? 0];
          if (!r) return "";
          const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);
          return `<b>${esc(sensitivityLabel(r.variable, d))}</b><br/>${esc(r.lowLabel)}: ${ch.irr} ${n1(r.irrLowPct)}%<br/>${esc(r.highLabel)}: ${ch.irr} ${n1(r.irrHighPct)}%<br/><span style="color:${C.muted}">${ch.base}: ${n1(baseIrr)}%</span>`;
        },
      },
    };
  }, [rows, baseIrr, ch, d, n1]);
  return <EChart option={option} height={Math.max(220, rows.length * 38 + 70)} label={ch.tornadoAria} />;
}

export function BenchmarksChart({ benchmarks }: { benchmarks: Benchmark[] }) {
  const { d } = useT();
  const { mi, n0 } = useChartFmt();
  const ch = d.pd.ch;
  const option = useMemo(() => {
    const sorted = [...benchmarks].sort((a, b) => a.finalValueOf1000BRL - b.finalValueOf1000BRL);
    return {
      ...base(),
      grid: { left: 8, right: 72, top: 12, bottom: 8, containLabel: true },
      legend: { show: false },
      // valores rotulados direto nas barras: eixo X sem rótulos para não poluir
      xAxis: valAxis(undefined, mi, { axisLabel: { show: false }, splitLine: { show: false } }),
      yAxis: catAxis(
        sorted.map((b) => benchmarkLabel(b.name, d)),
        { axisLabel: { color: C.ink2, fontSize: 12, width: 170, overflow: "truncate" } },
      ),
      series: [
        {
          name: ch.final1000,
          type: "bar",
          itemStyle: { color: C.s2 },
          barMaxWidth: 20,
          label: { show: true, position: "right", color: C.ink2, fontSize: 11, formatter: (p: { value: number }) => `R$ ${n0(p.value)}` },
          data: sorted.map((b) => ({
            value: Math.round(b.finalValueOf1000BRL),
            itemStyle: { color: b.name.startsWith("UFV") ? C.s2 : C.s1, borderRadius: [0, 4, 4, 0] },
          })),
        },
      ],
      tooltip: { ...base().tooltip, valueFormatter: (v: number) => `R$ ${n0(v)}` },
    };
  }, [benchmarks, ch, d, mi, n0]);
  return <EChart option={option} height={Math.max(200, benchmarks.length * 44 + 30)} label={ch.bmAria} />;
}

export function ForecastChart({ forecast }: { forecast: LiveConditions["forecast"] }) {
  const { d, f, t } = useT();
  const { n0, n1 } = useChartFmt();
  const ch = d.pd.ch;
  const option = useMemo(() => {
    const fmtDay = new Intl.DateTimeFormat(f.tag, { weekday: "short", day: "2-digit", timeZone: "UTC" });
    return {
      ...base(),
      grid: { ...base().grid, top: 28 },
      legend: { show: false },
      xAxis: catAxis(forecast.map((x) => fmtDay.format(new Date(`${x.date}T12:00:00Z`)))),
      yAxis: valAxis("MWh", n1),
      series: [{ name: ch.forecastEnergy, type: "bar", barMaxWidth: 30, data: forecast.map((x) => ({ value: +x.energyMWh.toFixed(2), itemStyle: { color: C.s1, borderRadius: barRadius(1) } })) }],
      tooltip: {
        ...base().tooltip,
        formatter: (ps: { dataIndex: number }[]) => {
          const x = forecast[ps[0]?.dataIndex ?? 0];
          if (!x) return "";
          return `<b>${f.date(`${x.date}T12:00:00Z`)}</b><br/>${t(ch.forecastTip, { e: n1(x.energyMWh), g: n1(x.ghiKWhM2), c: n0(x.cloudCoverPct), t: n0(x.tempMaxC) })}`;
        },
      },
    };
  }, [forecast, ch, f, t, n0, n1]);
  return <EChart option={option} height={220} label={ch.forecastAria} />;
}
