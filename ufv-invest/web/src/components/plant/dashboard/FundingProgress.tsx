"use client";

import { CheckCircle2, Link2, Users } from "lucide-react";
import { useOfferingStats } from "@/lib/useOffering";
import { useT } from "@/i18n/client";
import { cx } from "@/components/ui";
import { fundingMetrics } from "./kpis";

/**
 * Captado × meta: cotas vendidas (lidas do contrato quando implantado; senão o valor ilustrativo
 * do catálogo, rotulado como tal), marcador da meta mínima e nº de investidores on-chain.
 */
export function FundingProgress(p: { slug: string; total: number; demoSold: number; softCap: number; cotaPriceBRL: number; status: "operacao" | "implantacao" | "encerrada"; live: boolean }) {
  const { d, t, f } = useT();
  const s = useOfferingStats(p.slug, { total: p.total, demoSold: p.status === "encerrada" ? p.total : p.demoSold });
  const m = fundingMetrics(s.sold, s.total, p.softCap);
  const x = d.pd.fund;
  const pct = Math.round(m.pct);
  // Antes de a oferta estar publicada não há captação real: nada de vendas, % ou "meta atingida"
  // ilustrativos (seria prova social e escassez inventadas). Mostra só a meta e o mínimo reais da oferta.
  if (!p.live || s.source !== "onchain") {
    return (
      <div>
        <div className="text-[12px] font-medium uppercase tracking-wide text-muted">{x.title}</div>
        <div className="mt-1 flex flex-wrap items-baseline gap-x-2">
          <span className="text-[13px] text-ink-2 tnum">{t(x.target, { v: f.brlCompact(p.total * p.cotaPriceBRL), t: f.num(p.total), n: f.num(p.softCap) })}</span>
        </div>
        <p className="mt-1.5 text-[12px] text-muted">{p.status === "encerrada" ? x.closedNoData : x.preLaunch}</p>
      </div>
    );
  }
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <div className="text-[12px] font-medium uppercase tracking-wide text-muted">{x.title}</div>
        <div className="text-[12px] text-muted">
          <span className="inline-flex items-center gap-1 text-good">
            <Link2 className="size-3" aria-hidden /> {x.onchain}
          </span>
        </div>
      </div>
      <div className="mt-1 flex flex-wrap items-baseline gap-x-2">
        <span className="text-[20px] font-semibold text-ink tnum">{f.brlCompact(m.sold * p.cotaPriceBRL)}</span>
        <span className="text-[13px] text-ink-2 tnum">{t(x.of, { v: f.brlCompact(m.total * p.cotaPriceBRL) })}</span>
      </div>
      <div className="relative mt-2.5">
        <div
          className="h-2.5 overflow-hidden rounded-full bg-surface-3"
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={t(d.sold.aria, { p: pct })}
        >
          <div className={cx("h-full rounded-full", p.status === "implantacao" ? "bg-gradient-to-r from-series-1/70 to-series-1" : "bg-gradient-to-r from-brand/60 to-brand")} style={{ width: `${Math.min(100, m.pct)}%` }} />
        </div>
        {m.softCapPct > 0 && m.softCapPct < 100 && (
          <span className="absolute -top-1 h-[18px] w-0.5 -translate-x-1/2 rounded-full bg-ink/80" style={{ left: `${m.softCapPct}%` }} aria-hidden />
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[12px] text-ink-2 tnum">
        <span>{t(x.cotas, { s: f.num(m.sold), t: f.num(m.total), p: pct })}</span>
        {m.softCapReached ? (
          <span className="inline-flex items-center gap-1 text-good">
            <CheckCircle2 className="size-3.5" aria-hidden /> {x.softOk}
          </span>
        ) : m.toSoftCap > 0 ? (
          <span>{t(x.softLeft, { n: f.num(m.toSoftCap) })}</span>
        ) : null}
      </div>
      {s.investors != null && s.investors > 0 && (
        <div className="mt-1 inline-flex items-center gap-1 text-[12px] text-muted">
          <Users className="size-3.5" aria-hidden /> {t(x.investors, { n: f.num(s.investors) })}
        </div>
      )}
    </div>
  );
}
