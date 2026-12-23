import { GenerationOverview } from "@/components/aferi/GenerationOverview";
import { LivePanel } from "@/components/plant/LivePanel";
import { cx } from "@/components/ui";
import { getT } from "@/i18n/server";
import type { PlantAnalysis } from "@/lib/types";
import { exceedanceRows } from "./kpis";
import { DashSection, Kpi } from "./Section";

type HistoryNote = { key: "noteNasa" | "noteBuilding" | "noteNoData" | "noteFirstYear"; date?: string };

/** Performance de geração: P50/P90 × histórico estimado, probabilidade de excedência, qualidade e "agora". */
export async function PerformanceSection({ a, index, history, historyNote }: { a: PlantAnalysis; index: string; history: { year: number; values: (number | null)[] } | null; historyNote: HistoryNote }) {
  const { d, t, f } = await getT();
  const x = d.pd.perf;
  const g = a.generation;
  const p90Ratio = g.annualP50MWh > 0 ? g.p90MWh / g.annualP50MWh : 0.9;
  const rows = exceedanceRows(g);

  return (
    <DashSection id="performance" index={index} title={d.pd.nav.performance} lead={x.lead}>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Kpi className="lg:col-span-2" label={x.p50} value={`${f.num(g.annualP50MWh)} MWh`} hint={x.p50Hint} tone="good" />
        <Kpi className="lg:col-span-2" label={x.p90} value={`${f.num(g.p90MWh)} MWh`} hint={x.p90Hint} />
        <Kpi className="lg:col-span-2" label={x.yield} value={f.num(g.specificYieldKWhPerKWp)} hint={x.yieldHint} />
        <Kpi className="lg:col-span-2" label={x.pr} value={f.pct(g.performanceRatioPct)} hint={x.prHint} />
        <Kpi className="lg:col-span-2" label={x.cf} value={f.pct(g.capacityFactorPct)} hint={x.cfHint} />
        <Kpi className="lg:col-span-2" label={x.co2} value={`${f.num(g.co2AvoidedTonsYear)} t`} hint={x.co2Hint} />
      </div>

      <div className="glass mt-4 rounded-[var(--radius)] p-5">
        <GenerationOverview projection={g.monthly.map((m) => m.energyMWh)} p90Ratio={p90Ratio} history={history} historyNote={historyNote} />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="glass rounded-[var(--radius)] p-5">
          <h3 className="text-[15px] font-semibold text-ink">{x.excTitle}</h3>
          <p className="mt-0.5 text-[13px] text-muted">{x.excSub}</p>
          <ul className="mt-4 space-y-3">
            {rows.map((r) => (
              <li key={r.key}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-[13px]">
                  <span className="text-ink">
                    <b className="font-semibold">{d.pd.exc[r.key]}</b> <span className="text-muted">· {t(x.chance, { p: r.prob })}</span>
                  </span>
                  <span className="text-ink-2 tnum">
                    {f.num(r.mwh)} MWh {r.key !== "p50" && <span className="text-muted">({f.pct(r.vsP50Pct, 1, true)})</span>}
                  </span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-3" aria-hidden>
                  <div className={cx("h-full rounded-full", r.key === "p50" ? "bg-brand" : r.key === "p99" ? "bg-warning/70" : "bg-series-1/80")} style={{ width: `${r.widthPct}%` }} />
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-[12px] text-muted">
            {t(x.unc, { t: f.pct(g.uncertainty.totalPct), i: f.pct(g.uncertainty.interannualPct), r: f.pct(g.uncertainty.resourceDataPct), m: f.pct(g.uncertainty.modelPct) })}
            {g.crossCheck && ` ${t(x.cross, { s: g.crossCheck.source, v: f.num(g.crossCheck.annualMWh), dev: f.pct(g.crossCheck.deviationPct, 1, true) })}`}
          </p>
        </div>
        <div className="glass rounded-[var(--radius)] p-5">
          <h3 className="text-[15px] font-semibold text-ink">{d.pd.live.title}</h3>
          <p className="mt-0.5 text-[13px] text-muted">{d.pd.live.sub}</p>
          <div className="mt-4">
            <LivePanel slug={a.plant.slug} initial={a.live ?? null} acKW={a.plant.tech.acKW} municipio={a.plant.location.municipio} />
          </div>
        </div>
      </div>
    </DashSection>
  );
}
