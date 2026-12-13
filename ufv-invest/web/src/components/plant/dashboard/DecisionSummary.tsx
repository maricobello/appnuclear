import Link from "next/link";
import { ArrowRight, CalendarClock, FileDown, SlidersHorizontal } from "lucide-react";
import { TrackLink } from "@/components/conversion/Track";
import { buttonClass, cx } from "@/components/ui";
import { getT } from "@/i18n/server";
import type { PlantAnalysis } from "@/lib/types";
import { FundingProgress } from "./FundingProgress";
import { irrScale, offeringWindow } from "./kpis";
import { ReportLink } from "./ReportLink";
import { Kpi } from "./Section";

/**
 * Topo do painel — "resumo para decisão": retorno projetado com a faixa provável (P10–P90) contra
 * o CDI, renda, payback, preço/mínimo e prazo, captação × meta e os próximos passos.
 */
/** `live`: o contrato da oferta está publicado — só então há prazo real, captação e urgência. */
export async function DecisionSummary({ a, now, live }: { a: PlantAnalysis; now: number; live: boolean }) {
  const { d, t, f } = await getT();
  const x = d.pd.sum;
  const { plant, finance: fin, market } = a;
  const tok = plant.token;
  const mc = fin.monteCarlo;
  const scale = irrScale(mc.irrP10Pct, fin.irrNominalPct, mc.irrP90Pct, market.cdiPct);
  const win = offeringWindow(tok.offeringStart, tok.offeringEnd, now);
  const closed = plant.status === "encerrada";
  const minCotas = Math.max(1, tok.minCotas);

  const windowLabel = closed
    ? d.box.closed
    : !live
      ? d.pd.win.prep
      : win.phase === "open"
      ? win.days == null
        ? d.pd.win.openNoEnd
        : win.days <= 1
          ? d.pd.win.openToday
          : t(d.pd.win.open, { n: win.days, d: f.date(tok.offeringEnd) })
      : win.phase === "upcoming"
        ? t(d.pd.win.upcoming, { n: win.days ?? 0, d: f.date(tok.offeringStart) })
        : win.phase === "closed"
          ? t(d.pd.win.closed, { d: f.date(tok.offeringEnd) })
          : d.pd.win.tbd;

  return (
    <section id="resumo" aria-labelledby="resumo-titulo" className="glass relative mt-6 scroll-mt-32 overflow-hidden rounded-2xl">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(40rem_16rem_at_0%_0%,rgba(61,220,132,0.10),transparent_70%)]" aria-hidden />
      <div className="relative p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="resumo-titulo" className="text-[12px] font-semibold uppercase tracking-[0.14em] text-brand">
            {x.title}
          </h2>
          <span className={cx("inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12px] font-medium ring-1 ring-inset", live && win.phase === "open" && !closed ? "bg-sun/10 text-sun ring-sun/25" : "bg-surface-3 text-ink-2 ring-line-strong")}>
            <CalendarClock className="size-3.5" aria-hidden /> {windowLabel}
          </span>
        </div>

        <div className="mt-4 grid gap-6 md:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
          <div className="min-w-0">
            <div className="text-[13px] font-medium text-ink-2">{x.irr}</div>
            <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2">
              <span className="text-[44px] font-bold leading-none tracking-tight text-brand tnum sm:text-[52px]">{f.pct(fin.irrNominalPct)}</span>
              <span className="text-[13px] text-ink-2">{x.irrUnit}</span>
            </div>
            {scale && (
              <div className="mt-5">
                <div className="relative h-2 rounded-full bg-surface-3" role="img" aria-label={t(x.rangeAria, { lo: f.pct(mc.irrP10Pct), hi: f.pct(mc.irrP90Pct), cdi: f.pct(market.cdiPct) })}>
                  {scale.p10 != null && scale.p90 != null && (
                    <div className="absolute inset-y-0 rounded-full bg-gradient-to-r from-brand/35 via-brand/70 to-brand/35" style={{ left: `${scale.p10}%`, width: `${scale.p90 - scale.p10}%` }} />
                  )}
                  {scale.p50 != null && <span className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-page bg-brand" style={{ left: `${scale.p50}%` }} />}
                  {scale.cdi != null && <span className="absolute -top-1.5 h-5 w-0.5 -translate-x-1/2 rounded-full bg-critical" style={{ left: `${scale.cdi}%` }} />}
                </div>
                <div className="mt-2 flex flex-wrap justify-between gap-x-3 gap-y-1 text-[12px] text-muted tnum" aria-hidden>
                  <span>{t(x.range, { lo: f.pct(mc.irrP10Pct), hi: f.pct(mc.irrP90Pct) })}</span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block h-3 w-0.5 rounded-full bg-critical" /> {t(x.cdi, { v: f.pct(market.cdiPct) })}
                  </span>
                </div>
              </div>
            )}
            <p className="mt-3 text-[13px] text-ink-2">{t(x.belowCdi, { p: f.pct(mc.probIrrBelowCdiPct, 0), n: f.num(mc.runs) })}</p>
          </div>

          <div className="grid min-w-0 grid-cols-2 gap-3 content-start">
            <Kpi label={x.monthly} value={f.brl(fin.perCota.avgMonthlyIncomeBRL)} hint={x.monthlyHint} tone="good" />
            <Kpi label={x.payback} value={fin.paybackYears != null ? f.nYears(Math.ceil(fin.paybackYears)) : "—"} hint={x.paybackHint} />
            <Kpi label={x.price} value={f.brl(tok.cotaPriceBRL, 0)} hint={t(x.min, { v: f.brl(minCotas * tok.cotaPriceBRL, 0) })} />
            <Kpi label={x.term} value={f.nYears(plant.finance.horizonYears)} hint={x.termHint} />
          </div>
        </div>

        <div className="mt-6 space-y-5 border-t border-line pt-5">
          <FundingProgress slug={plant.slug} total={tok.totalCotas} demoSold={tok.demoSoldCotas ?? 0} softCap={tok.softCapCotas} cotaPriceBRL={tok.cotaPriceBRL} status={plant.status} live={live} />
          <div className="flex flex-wrap items-center gap-2">
            {closed ? (
              <Link href="/usinas" className={cx(buttonClass.primary, "flex-1 py-3 sm:flex-none")}>
                {d.box.others} <ArrowRight className="size-4" aria-hidden />
              </Link>
            ) : (
              <>
                <TrackLink href={`/usinas/${plant.slug}/investir`} source="usina-resumo-investir" slug={plant.slug} className={cx(buttonClass.primary, "flex-1 py-3 text-[15px] sm:flex-none")}>
                  {x.invest} <ArrowRight className="size-4" aria-hidden />
                </TrackLink>
                <TrackLink href={`/simulador?usina=${plant.slug}&cotas=${Math.max(minCotas, 10)}`} source="usina-resumo-simular" slug={plant.slug} className={cx(buttonClass.secondary, "flex-1 py-3 sm:flex-none")}>
                  <SlidersHorizontal className="size-4" aria-hidden /> {x.simulate}
                </TrackLink>
              </>
            )}
            <ReportLink href={`/api/usinas/${plant.slug}/relatorio`} slug={plant.slug} source="usina-resumo" className={cx(buttonClass.ghost, "w-full py-3 sm:w-auto")}>
              <FileDown className="size-4" aria-hidden /> {x.report}
            </ReportLink>
          </div>
        </div>
        <p className="mt-4 text-[11px] leading-relaxed text-muted">{x.note}</p>
      </div>
    </section>
  );
}
