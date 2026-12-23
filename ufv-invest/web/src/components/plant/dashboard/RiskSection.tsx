import { Banknote, Coins, Cpu, Droplets, Gauge, Landmark, ShieldCheck, Sun, Users } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { MonteCarloChart, TornadoChart } from "@/components/plant/Charts";
import { Notice } from "@/components/ui";
import { getT } from "@/i18n/server";
import type { PlantAnalysis } from "@/lib/types";
import { downside, type SensitivityKey } from "./kpis";
import { DashSection, Kpi } from "./Section";

type RiskId = "gen" | "reg" | "demand" | "cost" | "liq" | "tech" | "pay";

/** Riscos e mitigação: Monte Carlo, tornado e cada risco com o estresse calculado e o que o reduz. */
export async function RiskSection({ a, index }: { a: PlantAnalysis; index: string }) {
  const { d, t, f } = await getT();
  const x = d.pd.risk;
  const { plant, finance: fin, generation: g, market } = a;
  const mc = fin.monteCarlo;
  const baseIrr = fin.irrNominalPct;

  const stress = (k: SensitivityKey) => {
    const s = downside(fin.sensitivity, k, baseIrr);
    return s ? t(x.stress, { v: f.pct(s.irrPct), pp: f.num(s.deltaPp, 1) }) : null;
  };
  const regStress = plant.finance.revenueModel === "gd-assinatura" ? (stress("fioB") ?? stress("tariff")) : stress("tariff");

  const items: { id: RiskId; icon: LucideIcon; mit: string; impact: string | null }[] = [
    {
      id: "gen",
      icon: Sun,
      mit: t(x.gen.m, { u: f.pct(g.uncertainty.totalPct) }) + (g.crossCheck ? ` ${t(x.gen.mCross, { s: g.crossCheck.source, dev: f.pct(g.crossCheck.deviationPct, 1, true) })}` : ""),
      impact: stress("generation"),
    },
    { id: "reg", icon: Landmark, mit: x.reg.m, impact: regStress },
    {
      id: "demand",
      icon: Users,
      mit: t(x.demand.m, { p: f.pct(plant.finance.revenueLossPct) }) + (plant.commercial?.ppaActive ? ` ${x.demand.mPpa}` : ""),
      impact: stress("clientDiscount"),
    },
    { id: "cost", icon: Banknote, mit: plant.status === "implantacao" ? x.cost.mBuild : x.cost.m, impact: plant.status === "implantacao" ? stress("capex") : stress("opex") },
    { id: "liq", icon: Droplets, mit: t(x.liq.m, { n: plant.finance.horizonYears }), impact: null },
    { id: "tech", icon: Cpu, mit: x.tech.m, impact: null },
    { id: "pay", icon: Coins, mit: x.pay.m, impact: null },
  ];

  return (
    <DashSection id="riscos" index={index} title={d.pd.nav.riscos} lead={x.lead}>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Kpi label={x.p10} value={f.pct(mc.irrP10Pct)} hint={x.p10Hint} />
        <Kpi label={x.p50} value={f.pct(mc.irrP50Pct)} hint={x.p50Hint} tone="good" />
        <Kpi label={x.p90} value={f.pct(mc.irrP90Pct)} hint={x.p90Hint} />
        <Kpi label={x.belowCdi} value={f.pct(mc.probIrrBelowCdiPct, 0)} hint={t(x.npvNeg, { p: f.pct(mc.probNpvNegativePct, 0) })} tone={mc.probIrrBelowCdiPct > 25 ? "warning" : "default"} />
      </div>

      <h3 className="mt-6 text-[15px] font-semibold text-ink">{x.listTitle}</h3>
      <ul className="mt-3 grid gap-3 md:grid-cols-2">
        {items.map((r) => (
          <li key={r.id} className="glass flex gap-3 rounded-[var(--radius)] p-4">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-warning/10 text-warning">
              <r.icon className="size-4" aria-hidden />
            </span>
            <div className="min-w-0">
              <div className="text-[14px] font-semibold text-ink">{x[r.id].t}</div>
              <p className="mt-0.5 text-[13px] text-ink-2">{x[r.id].d}</p>
              {r.impact && (
                <p className="mt-1.5 inline-flex items-center gap-1.5 rounded-md bg-critical/10 px-2 py-0.5 text-[12px] font-medium text-critical tnum">
                  <Gauge className="size-3.5" aria-hidden /> {r.impact}
                </p>
              )}
              <p className="mt-2 flex gap-1.5 text-[13px] text-ink-2">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-good" aria-hidden />
                <span>
                  <b className="font-semibold text-good">{x.mitLabel}:</b> {r.mit}
                </span>
              </p>
            </div>
          </li>
        ))}
      </ul>

      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="glass rounded-[var(--radius)] p-5">
          <h3 className="text-[15px] font-semibold text-ink">{t(x.mcTitle, { n: f.num(mc.runs) })}</h3>
          <p className="mt-0.5 text-[13px] text-muted">{x.mcSub}</p>
          <div className="mt-3">
            <MonteCarloChart mc={mc} cdiPct={market.cdiPct} />
          </div>
        </div>
        <div className="glass rounded-[var(--radius)] p-5">
          <h3 className="text-[15px] font-semibold text-ink">{x.tornadoTitle}</h3>
          <p className="mt-0.5 text-[13px] text-muted">{t(x.tornadoSub, { v: f.pct(baseIrr) })}</p>
          <TornadoChart rows={fin.sensitivity} baseIrr={baseIrr} />
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="glass rounded-[var(--radius)] p-5">
          <h3 className="text-[15px] font-semibold text-ink">{d.pd.cond.title}</h3>
          <dl className="mt-3 space-y-2.5 text-[13px]">
            {(
              [
                [d.pd.cond.softL, t(d.pd.cond.soft, { n: f.num(plant.token.softCapCotas), v: f.brlCompact(plant.token.softCapCotas * plant.token.cotaPriceBRL) })],
                [d.pd.cond.withdrawL, d.pd.cond.withdraw],
                [d.pd.cond.custodyL, d.pd.cond.custody],
                [d.pd.cond.termL, t(d.pd.cond.term, { n: plant.finance.horizonYears })],
                [
                  d.pd.cond.periodL,
                  plant.token.offeringStart ? t(d.pd.cond.period, { a: f.date(plant.token.offeringStart), b: f.date(plant.token.offeringEnd) }) : d.pd.cond.periodTbd,
                ],
                [d.pd.cond.liqL, d.pd.cond.liq],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="grid gap-0.5 sm:grid-cols-[130px_minmax(0,1fr)] sm:gap-3">
                <dt className="font-semibold text-ink">{k}</dt>
                <dd className="text-ink-2">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="space-y-3">
          {plant.illustrative && (
            <Notice tone="warning" title={d.pd.ill.t}>
              {d.pd.ill.d}
            </Notice>
          )}
          {plant.status === "operacao" && (
            <Notice tone="info" title={t(d.pd.op.t, { d: f.date(plant.tech.commissioning) })}>
              {t(d.pd.op.d, { y: plant.finance.startYear })}
            </Notice>
          )}
          <Notice tone="info" title={d.pd.ng.t}>
            {d.pd.ng.d}
          </Notice>
        </div>
      </div>
    </DashSection>
  );
}
