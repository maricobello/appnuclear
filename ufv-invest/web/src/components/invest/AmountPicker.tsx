"use client";

import { Minus, Plus, TrendingUp } from "lucide-react";
import { cx } from "@/components/ui";
import { useT } from "@/i18n/client";
import { track } from "@/lib/analytics";
import { parseCotas, projectReturn, quickPicks } from "@/lib/invest/amount";

/**
 * Escolha do valor: campo de cotas (− / +), atalhos de valor em reais e o retorno PROJETADO
 * recalculado na hora para o valor digitado (sempre "projetado", nunca "garantido" — regra CVM).
 */
export function AmountPicker(p: {
  slug: string;
  value: string;
  onChange: (v: string) => void;
  minCotas: number;
  maxCotas?: number;
  cotaPriceBRL: number;
  monthlyPerCotaBRL: number;
  irrPct?: number;
  label: string;
  disabled?: boolean;
  issue?: string | null;
}) {
  const { d, t, f } = useT();
  const a = d.ix.amt;
  const cotas = parseCotas(p.value);
  const picks = quickPicks({ minCotas: p.minCotas, maxCotas: p.maxCotas, cotaPriceBRL: p.cotaPriceBRL });
  const proj = projectReturn({ cotas, cotaPriceBRL: p.cotaPriceBRL, monthlyPerCotaBRL: p.monthlyPerCotaBRL });
  const set = (n: number) => p.onChange(String(Math.max(0, n)));
  const cotasTxt = (n: number) => (n === 1 ? a.one : t(a.many, { n: f.num(n) }));

  return (
    <div className="space-y-3">
      <div>
        <label htmlFor="invest-cotas" className="text-[13px] text-ink-2">
          {p.label}
        </label>
        <div className={cx("mt-1 flex h-12 items-center rounded-lg border bg-surface focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/15", p.issue ? "border-warning/60" : "border-line-strong")}>
          <button type="button" className="flex h-full w-11 items-center justify-center text-ink-2 hover:text-good disabled:opacity-30" onClick={() => set(cotas - 1)} disabled={p.disabled || cotas <= p.minCotas} aria-label={d.common.decrease}>
            <Minus className="size-4" />
          </button>
          <input
            id="invest-cotas"
            type="number"
            inputMode="numeric"
            min={p.minCotas}
            max={p.maxCotas}
            step={1}
            value={p.value}
            disabled={p.disabled}
            aria-invalid={p.issue ? true : undefined}
            aria-describedby={p.issue ? "invest-cotas-issue" : undefined}
            onChange={(e) => p.onChange(e.target.value.replace(/[^\d]/g, "").slice(0, 9))}
            className="h-full w-full min-w-0 bg-transparent text-center text-[18px] font-semibold text-ink outline-none tnum [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
          />
          <button type="button" className="flex h-full w-11 items-center justify-center text-ink-2 hover:text-good disabled:opacity-30" onClick={() => set(Math.max(cotas + 1, p.minCotas))} disabled={p.disabled || (p.maxCotas !== undefined && cotas >= p.maxCotas)} aria-label={d.common.increase}>
            <Plus className="size-4" />
          </button>
        </div>
        {p.issue && (
          <p id="invest-cotas-issue" className="mt-1 text-[12px] text-warning">
            {p.issue}
          </p>
        )}
      </div>

      {picks.length > 1 && (
        <div role="group" aria-label={a.quick} className="flex flex-wrap gap-2">
          {picks.map((q) => (
            <button
              key={q.cotas}
              type="button"
              disabled={p.disabled}
              aria-pressed={q.cotas === cotas}
              onClick={() => {
                set(q.cotas);
                track("cta_click", { source: "investir-atalho", slug: p.slug, cotas: q.cotas });
              }}
              className={cx(
                "rounded-lg border px-3 py-1.5 text-[12px] font-medium tnum transition disabled:opacity-50",
                q.cotas === cotas ? "border-brand bg-brand-soft text-brand" : "border-line-strong bg-surface text-ink-2 hover:border-brand/50 hover:text-ink",
              )}
            >
              {f.brl(q.brl, 0)} <span className="text-muted">· {cotasTxt(q.cotas)}</span>
            </button>
          ))}
        </div>
      )}

      <div className="rounded-lg border border-line bg-page/60 p-4" aria-live="polite">
        <div className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">
          <TrendingUp className="size-4 text-brand" aria-hidden /> {a.projTitle}
        </div>
        <dl className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div>
            <dt className="text-[12px] text-muted">{a.monthly}</dt>
            <dd className="text-[20px] font-semibold tracking-[-0.01em] text-good tnum">{f.brl(proj.monthly)}</dd>
          </div>
          <div>
            <dt className="text-[12px] text-muted">{a.year}</dt>
            <dd className="text-[20px] font-semibold tracking-[-0.01em] text-ink tnum">{f.brl(proj.year, 0)}</dd>
          </div>
          {p.irrPct !== undefined && (
            <div>
              <dt className="text-[12px] text-muted">{a.irr}</dt>
              <dd className="text-[20px] font-semibold tracking-[-0.01em] text-ink tnum">{t(a.irrV, { r: f.pct(p.irrPct) })}</dd>
            </div>
          )}
        </dl>
        <p className="mt-2 text-[11px] leading-snug text-muted">{a.cvm}</p>
      </div>
    </div>
  );
}
