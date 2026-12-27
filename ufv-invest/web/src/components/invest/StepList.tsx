"use client";

import { Check, ChevronDown } from "lucide-react";
import { cx } from "@/components/ui";
import { useT } from "@/i18n/client";
import { chainName, gasSymbol, IS_TESTNET } from "@/lib/web3/chains";
import { formatGas } from "@/lib/invest/gas";
import { INVEST_STEPS, stepProgress, stepStatus, type InvestStep } from "@/lib/invest/steps";

export type GasQuotes = Partial<Record<"approve" | "commit", bigint>>;

function useCostLabel() {
  const { d, t, f } = useT();
  const c = d.ix.cost;
  return (s: InvestStep, gas: GasQuotes): string => {
    switch (s) {
      case "network":
      case "siwe":
        return c.noGas;
      case "kyc":
        return c.platform;
      case "approve":
      case "commit": {
        const v = gas[s];
        return v !== undefined ? t(c.gas, { v: formatGas(v, f.tag) }) : c.free;
      }
      default:
        return c.free;
    }
  };
}

/**
 * Linha do tempo vertical das etapas: o que acontece, quanto custa de gás e por quê.
 * `current` = null mostra a lista como prévia (modo demonstração / oferta fora do período).
 */
export function StepList({ current, gas = {}, className }: { current: InvestStep | null; gas?: GasQuotes; className?: string }) {
  const { d, t } = useT();
  const cost = useCostLabel();
  return (
    <ol className={cx("relative", className)}>
      {INVEST_STEPS.map((s, i) => {
        const st = current ? stepStatus(s, current) : "todo";
        const txt = d.ix.s[s];
        return (
          <li key={s} className="relative flex gap-3 pb-4 last:pb-0" aria-current={st === "current" ? "step" : undefined}>
            {i < INVEST_STEPS.length - 1 && <span className={cx("absolute left-[13px] top-7 h-[calc(100%-22px)] w-px", st === "done" ? "bg-leaf/60" : "bg-line-strong")} aria-hidden />}
            <span
              className={cx(
                "relative z-10 flex size-7 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold",
                st === "done" ? "bg-brand text-brand-ink" : st === "current" ? "bg-surface text-brand ring-2 ring-brand" : "bg-surface text-ink-2 ring-1 ring-line-strong",
              )}
            >
              {st === "done" ? <Check className="size-4" aria-label={d.ix.doneAria} /> : i + 1}
            </span>
            <div className="min-w-0 pt-0.5">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className={cx("text-[13px] font-semibold", st === "todo" ? "text-ink-2" : "text-ink")}>{txt.t}</span>
                <span className={cx("text-[11px] tnum", s === "approve" || s === "commit" ? "text-warning" : "text-good")}>{cost(s, gas)}</span>
              </div>
              {(st === "current" || current === null) && (
                <>
                  <p className="text-[12px] leading-snug text-muted">{t(txt.d, { c: chainName })}</p>
                  <details className="group mt-0.5 text-[12px] text-muted">
                    <summary className="cursor-pointer list-none text-ink-2 underline-offset-2 hover:underline">{d.ix.why}</summary>
                    <p className="mt-0.5 leading-snug">{txt.why}</p>
                  </details>
                </>
              )}
            </div>
          </li>
        );
      })}
      {IS_TESTNET && <li className="pl-10 pt-1 text-[11px] text-muted">* {t(d.ix.cost.testGas, { g: gasSymbol })}</li>}
    </ol>
  );
}

/** Indicador compacto (celular): "Etapa 3 de 8 · Login", barra e a lista completa sob demanda. */
export function StepProgress({ current, gas, demo = false }: { current: InvestStep; gas?: GasQuotes; demo?: boolean }) {
  const { d, t } = useT();
  const p = stepProgress(current);
  return (
    <div className="glass rounded-[var(--radius)] p-4 lg:hidden">
      <div className="flex items-center justify-between gap-3 text-[13px]">
        <span className="font-semibold text-ink">
          {demo ? d.ix.stepsTitle : `${t(d.ix.progress, { n: p.n, t: p.total })} · ${d.ix.s[current].t}`}
        </span>
      </div>
      {!demo && (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-label={d.ix.progressAria} aria-valuemin={1} aria-valuemax={p.total} aria-valuenow={p.n}>
          <div className="h-full rounded-full bg-brand transition-[width] duration-500" style={{ width: `${Math.max(6, p.pct)}%` }} />
        </div>
      )}
      <details className="group mt-2">
        <summary className="flex cursor-pointer list-none items-center gap-1 text-[12px] font-medium text-ink-2">
          {d.ix.allSteps} <ChevronDown className="size-3.5 transition group-open:rotate-180" aria-hidden />
        </summary>
        <StepList current={demo ? null : current} gas={gas} className="mt-3" />
      </details>
    </div>
  );
}
