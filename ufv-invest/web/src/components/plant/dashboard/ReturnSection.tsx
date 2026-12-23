import { BenchmarksChart, CashFlowChart } from "@/components/plant/Charts";
import { Simulator } from "@/components/plant/Simulator";
import { cx } from "@/components/ui";
import { getT } from "@/i18n/server";
import type { PlantAnalysis } from "@/lib/types";
import { scenarioCards } from "./kpis";
import { benchmarkKey } from "./labels";
import { DashSection, Kpi } from "./Section";

/** Retorno projetado: cenários (P90/P50/otimista), indicadores, simulador, fluxo de caixa e comparativos. */
export async function ReturnSection({ a, index }: { a: PlantAnalysis; index: string }) {
  const { d, t, f, locale } = await getT();
  const x = d.pd.ret;
  const { plant, finance: fin } = a;
  const scen = scenarioCards(fin);
  const N = plant.finance.horizonYears;
  const bmFinal = (k: "cdi" | "ufvCdi") => fin.benchmarks.find((b) => benchmarkKey(b.name) === k)?.finalValueOf1000BRL;

  return (
    <DashSection id="retorno" index={index} title={d.pd.nav.retorno} lead={x.lead}>
      <div className="grid gap-3 md:grid-cols-3">
        {scen.map((s) => {
          const isBase = s.name === "base";
          return (
            <div key={s.name} className={cx("rounded-[var(--radius)] border p-4", isBase ? "border-brand/35 bg-brand-soft" : "border-line bg-surface-2/60")}>
              <div className="flex items-center justify-between gap-2">
                <span className={cx("text-[13px] font-semibold", isBase ? "text-good" : "text-ink")}>{d.pd.scen[s.name]}</span>
                <span className="text-[11px] text-muted tnum">{t(x.energy, { p: f.pct(s.energyMult * 100, 0) })}</span>
              </div>
              <div className={cx("mt-2 text-[28px] font-semibold leading-none tracking-[-0.02em] tnum", isBase ? "text-good" : "text-ink")}>{f.pct(s.irrNominalPct)}</div>
              <div className="mt-1 text-[12px] text-muted">{x.irrYear}</div>
              <div className="mt-3 border-t border-line pt-2 text-[13px] text-ink-2 tnum">{t(x.monthly, { v: f.brl(s.avgMonthlyPerCotaBRL) })}</div>
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-[12px] text-muted">{x.scenNote}</p>

      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Kpi label={x.npv} value={f.brlCompact(fin.npvBRL)} hint={t(x.npvHint, { v: f.pct(fin.discountRatePct) })} tone={fin.npvBRL >= 0 ? "good" : "warning"} />
        <Kpi label={x.irrReal} value={f.pct(fin.irrRealPct)} hint={x.irrRealHint} />
        <Kpi label={x.moic} value={`${f.num(fin.moic, 2)}×`} hint={t(x.moicHint, { n: N })} />
        <Kpi label={x.y1} value={f.pct(fin.firstYearYieldPct)} hint={t(x.y1Hint, { v: f.pct(fin.avgYieldPct) })} />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div id="simular" className="glass scroll-mt-32 rounded-[var(--radius)] p-5">
          <h3 className="text-[15px] font-semibold text-ink">{x.simTitle}</h3>
          <p className="mb-4 mt-0.5 text-[13px] text-muted">{x.simSub}</p>
          <Simulator
            slug={plant.slug}
            cashFlows={fin.cashFlows}
            totalCotas={plant.token.totalCotas}
            cotaPriceBRL={plant.token.cotaPriceBRL}
            cotaPriceUSDT={plant.token.cotaPriceUSDT}
            minCotas={plant.token.minCotas}
            cdiNetFinalOf1000={bmFinal("cdi")}
            ufvReinvestedFinalOf1000={bmFinal("ufvCdi")}
            canInvest={plant.status !== "encerrada"}
          />
        </div>
        <div className="glass rounded-[var(--radius)] p-5">
          <h3 className="text-[15px] font-semibold text-ink">{t(x.bmTitle, { n: N })}</h3>
          <p className="mb-3 mt-0.5 text-[13px] text-muted">{x.bmSub}</p>
          <BenchmarksChart benchmarks={fin.benchmarks} />
          {locale === "pt" ? (
            <details className="group mt-3 text-[12px] text-muted">
              <summary className="cursor-pointer font-medium text-ink-2 hover:text-ink">{x.bmHow}</summary>
              <ul className="mt-2 space-y-1.5">
                {fin.benchmarks.map((b) => (
                  <li key={b.name}>
                    <b className="text-ink-2">{b.name}</b> ({f.pct(b.annualPct)} a.a.): {b.note}
                  </li>
                ))}
              </ul>
            </details>
          ) : (
            <p className="mt-3 text-[12px] text-muted">{x.bmNote}</p>
          )}
        </div>
      </div>

      <div className="glass mt-4 rounded-[var(--radius)] p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-[15px] font-semibold text-ink">{x.cfTitle}</h3>
          <span className="text-[12px] text-muted tnum">
            {t(x.cfMeta, { c: f.brlCompact(fin.investmentBRL), p: fin.paybackYears != null ? f.years(fin.paybackYears) : "—" })}
          </span>
        </div>
        <p className="mb-3 mt-0.5 text-[13px] text-muted">{x.cfSub}</p>
        <CashFlowChart cashFlows={fin.cashFlows} />
      </div>
    </DashSection>
  );
}
