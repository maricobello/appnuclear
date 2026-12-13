"use client";

import { useMemo, useState } from "react";
import { EChart } from "@/components/charts/EChart";
import { barRadius, base, C, catAxis, valAxis } from "@/components/charts/theme";
import { useT } from "@/i18n/client";
import { cx } from "@/components/ui";
import { historyVsProjection } from "@/components/plant/dashboard/kpis";

type Props = {
  projection: number[];
  /** razão P90/P50 da energia anual (linha conservadora); omitida = sem linha P90 */
  p90Ratio?: number;
  /** geração estimada com a irradiação medida por satélite no último ano (null = sem histórico) */
  history: { year: number; values: (number | null)[] } | null;
  /** chave da nota em d.gen (com {d} = data, quando houver) */
  historyNote: { key: "noteNasa" | "noteBuilding" | "noteNoData" | "noteFirstYear"; date?: string };
};

const AMBER = "#f5b544";

/**
 * Geração mês a mês no estilo relatório: projeção P50 (barras), faixa conservadora P90 (linha) e,
 * quando houver, o histórico estimado com a irradiação medida (barras ao lado), com o desvio
 * histórico × P50 nos meses comparáveis.
 */
export function GenerationOverview({ projection, p90Ratio, history, historyNote }: Props) {
  const [mode, setMode] = useState<"comparar" | "projecao">(history ? "comparar" : "projecao");
  const { d, t, f } = useT();
  const g = d.gen;
  const x = d.pd.gen;
  const note = t(g[historyNote.key], { d: historyNote.date ? f.date(historyNote.date) : "" });
  const showHist = mode === "comparar" && Boolean(history);
  const cmp = useMemo(() => historyVsProjection(history?.values, projection), [history, projection]);

  const option = useMemo(() => {
    const months = f.months.map((m) => m[0].toUpperCase() + m.slice(1));
    const series: Record<string, unknown>[] = [
      {
        name: g.projP50,
        type: "bar",
        itemStyle: { color: C.s2 },
        barMaxWidth: showHist ? 14 : 22,
        barGap: "15%",
        data: projection.map((v) => ({ value: +v.toFixed(1), itemStyle: { color: C.s2, borderRadius: barRadius(1) } })),
      },
    ];
    if (showHist && history) {
      series.push({
        name: t(g.historyYear, { y: history.year }),
        type: "bar",
        itemStyle: { color: C.s1 },
        barMaxWidth: 14,
        data: history.values.map((v) => (v == null ? null : { value: +v.toFixed(1), itemStyle: { color: C.s1, borderRadius: barRadius(1) } })),
      });
    }
    if (p90Ratio && p90Ratio > 0) {
      series.push({
        name: x.p90,
        type: "line",
        symbol: "circle",
        symbolSize: 6,
        lineStyle: { width: 2, color: AMBER, type: [5, 4] },
        itemStyle: { color: AMBER, borderColor: C.surface, borderWidth: 2 },
        data: projection.map((v) => +(v * p90Ratio).toFixed(1)),
      });
    }
    return {
      ...base(),
      grid: { ...base().grid, top: 44 },
      legend: { ...base().legend, top: 0, left: 0, textStyle: { color: C.ink2, fontSize: 12 } },
      xAxis: catAxis(months),
      yAxis: valAxis("MWh", (v: number) => f.num(v)),
      series,
      tooltip: { ...base().tooltip, valueFormatter: (v: number) => (v == null ? "—" : `${f.num(v, 1)} MWh`) },
    };
  }, [projection, history, showHist, p90Ratio, f, g, t, x.p90]);

  const totalP50 = projection.reduce((s, v) => s + v, 0);
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-[15px] font-semibold text-ink">{g.title}</h3>
        <div className="inline-flex rounded-full bg-surface-2 p-1 text-[12px]" role="group" aria-label={g.period}>
          {(
            [
              ["comparar", x.compare],
              ["projecao", g.projection],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              disabled={id === "comparar" && !history}
              onClick={() => setMode(id)}
              aria-pressed={mode === id}
              className={cx("rounded-full px-3 py-1 font-medium transition disabled:cursor-not-allowed disabled:opacity-40", mode === id ? "bg-white/10 text-ink ring-1 ring-inset ring-white/15" : "text-ink-2 hover:text-ink")}
            >
              {mode === id && <span className="mr-1.5 inline-block size-1.5 rounded-full bg-leaf align-middle" aria-hidden />}
              {label}
            </button>
          ))}
        </div>
      </div>
      <EChart option={option} height={260} label={t(g.aria, { m: showHist ? x.ariaCompare : g.projLower })} />
      <dl className="mt-3 grid grid-cols-2 gap-3 text-[13px] sm:grid-cols-3">
        <div className="rounded-xl border border-line bg-surface-2/60 px-3 py-2">
          <dt className="text-[12px] text-muted">{x.totalP50}</dt>
          <dd className="font-semibold text-ink tnum">{f.num(totalP50)} MWh</dd>
        </div>
        {p90Ratio ? (
          <div className="rounded-xl border border-line bg-surface-2/60 px-3 py-2">
            <dt className="text-[12px] text-muted">{x.totalP90}</dt>
            <dd className="font-semibold text-ink tnum">{f.num(totalP50 * p90Ratio)} MWh</dd>
          </div>
        ) : null}
        <div className="col-span-2 rounded-xl border border-line bg-surface-2/60 px-3 py-2 sm:col-span-1">
          <dt className="text-[12px] text-muted">{history ? t(g.historyYear, { y: history.year }) : g.history}</dt>
          <dd className="font-semibold text-ink tnum">
            {cmp ? (
              <>
                {f.num(cmp.historyMWh)} MWh{" "}
                <span className={cx("text-[12px] font-medium", cmp.deviationPct >= 0 ? "text-good" : "text-warning")}>
                  ({t(x.vsP50, { v: f.pct(cmp.deviationPct, 1, true) })})
                </span>
              </>
            ) : (
              <span className="font-normal text-muted">{x.noHistory}</span>
            )}
          </dd>
        </div>
      </dl>
      <p className="mt-2 text-[12px] text-muted">
        {cmp && history ? `${t(x.cmpNote, { n: cmp.months, y: history.year })} ` : ""}
        {note}
      </p>
    </div>
  );
}
