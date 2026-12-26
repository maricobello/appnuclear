"use client";

import Link from "@/components/Link";
import { useMemo, useState } from "react";
import { ArrowRight } from "lucide-react";
import type { CashFlowYear } from "@/lib/types";
import { track } from "@/lib/analytics";
import { useT } from "@/i18n/client";
import { buttonClass, cx } from "@/components/ui";
import { simulateCotas } from "./dashboard/kpis";

/**
 * Simulador de cotas embutido no painel: a renda é proporcional à participação (cotas / total)
 * no fluxo líquido projetado da SPE (cenário P50) — mesma regra de `projectCotas` do modelo.
 */
export function Simulator({
  slug,
  cashFlows,
  totalCotas,
  cotaPriceBRL,
  cotaPriceUSDT,
  minCotas,
  cdiNetFinalOf1000,
  ufvReinvestedFinalOf1000,
  canInvest = true,
}: {
  slug: string;
  cashFlows: CashFlowYear[];
  totalCotas: number;
  cotaPriceBRL: number;
  cotaPriceUSDT: number;
  minCotas: number;
  cdiNetFinalOf1000?: number;
  ufvReinvestedFinalOf1000?: number;
  canInvest?: boolean;
}) {
  const { d, t, f } = useT();
  const x = d.pd.sim;
  const step = Math.max(1, minCotas);
  const max = Math.max(step, Math.min(totalCotas, 2000));
  const [cotas, setCotas] = useState(Math.min(max, Math.max(minCotas, 10)));
  const r = useMemo(() => simulateCotas(cashFlows, cotas, totalCotas, cotaPriceBRL), [cotas, totalCotas, cashFlows, cotaPriceBRL]);
  const clamp = (n: number) => Math.max(minCotas, Math.min(totalCotas, Math.floor(Number.isFinite(n) ? n : minCotas)));
  const cdiFinal = cdiNetFinalOf1000 ? (cdiNetFinalOf1000 / 1000) * r.invested : undefined;
  const ufvFinal = ufvReinvestedFinalOf1000 ? (ufvReinvestedFinalOf1000 / 1000) * r.invested : undefined;

  return (
    <div>
      <label htmlFor="sim-cotas" className="flex items-baseline justify-between text-[14px] text-ink-2">
        <span>{x.qty}</span>
        <span className="tnum text-[12px] text-muted">{t(x.min, { n: f.num(minCotas) })}</span>
      </label>
      <div className="mt-2 flex items-center gap-3">
        <input
          id="sim-cotas"
          type="range"
          min={minCotas}
          max={max}
          step={step}
          value={Math.min(cotas, max)}
          onChange={(e) => setCotas(clamp(Number(e.target.value)))}
          onPointerUp={() => track("simulate", { slug, cotas, source: "usina-painel" })}
          className="h-2 min-w-0 flex-1 cursor-pointer accent-[var(--brand)]"
          aria-valuetext={t(x.valueText, { n: f.num(cotas), v: f.brl(r.invested, 0) })}
        />
        <input
          type="number"
          min={minCotas}
          max={totalCotas}
          value={cotas}
          onChange={(e) => setCotas(clamp(Number(e.target.value)))}
          className="w-24 rounded-lg border border-line-strong bg-surface px-3 py-2 text-right tnum text-ink"
          aria-label={x.qtyNum}
        />
      </div>
      <p className="mt-1.5 text-[13px] text-muted">
        {x.invest}: <b className="text-ink tnum">{f.brl(r.invested, 0)}</b> ≈ {f.usdt(cotas * cotaPriceUSDT)} · {t(x.share, { p: f.pct(r.share * 100, 3) })}
      </p>

      <dl className="mt-4 grid grid-cols-2 gap-3" aria-live="polite">
        <div className="rounded-xl border border-good/25 bg-brand-soft p-3">
          <dt className="text-[12px] text-ink-2">{x.monthly}</dt>
          <dd className="mt-1 text-[20px] font-semibold text-good tnum">{f.brl(r.avgMonthly)}</dd>
        </div>
        <div className="rounded-xl border border-line bg-surface-2 p-3">
          <dt className="text-[12px] text-muted">{x.y1}</dt>
          <dd className="mt-1 text-[20px] font-semibold text-ink tnum">{f.brl(r.firstYear)}</dd>
        </div>
        <div className="rounded-xl border border-line bg-surface-2 p-3">
          <dt className="text-[12px] text-muted">{t(x.total, { n: r.years })}</dt>
          <dd className="mt-1 text-[20px] font-semibold text-ink tnum">{f.brl(r.total, 0)}</dd>
          <dd className="text-[12px] text-muted tnum">{t(x.multiple, { v: f.num(r.multiple, 2) })}</dd>
        </div>
        <div className="rounded-xl border border-line bg-surface-2 p-3">
          <dt className="text-[12px] text-muted">{x.payback}</dt>
          <dd className="mt-1 text-[16px] font-semibold text-ink">{f.years(r.payback)}</dd>
        </div>
      </dl>
      {cdiFinal !== undefined && ufvFinal !== undefined && (
        <p className="mt-3 text-[13px] text-muted">{t(x.cmp, { inv: f.brl(r.invested, 0), ufv: f.brl(ufvFinal, 0), cdi: f.brl(cdiFinal, 0) })}</p>
      )}
      {canInvest && (
        <Link
          href={`/usinas/${slug}/investir`}
          onClick={() => track("cta_click", { source: "usina-painel-simulador", slug, cotas })}
          className={cx(buttonClass.primary, "mt-4 w-full py-3 sm:w-auto")}
        >
          {t(x.cta, { n: f.num(cotas) })} <ArrowRight className="size-4" aria-hidden />
        </Link>
      )}
      <p className="mt-3 text-[12px] text-muted">{x.note}</p>
    </div>
  );
}
