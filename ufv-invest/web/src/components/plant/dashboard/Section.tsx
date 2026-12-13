import type { ReactNode } from "react";
import { cx } from "@/components/ui";

/** Seção do painel no estilo relatório: número, título, resumo e conteúdo. */
export function DashSection({ id, index, title, lead, children, className }: { id: string; index: string; title: string; lead?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section id={id} aria-labelledby={`${id}-titulo`} className={cx("scroll-mt-32 pt-14", className)}>
      <div className="flex items-start gap-3">
        <span className="mt-1 inline-flex h-6 min-w-8 items-center justify-center rounded-md border border-line-strong px-1.5 font-mono text-[11px] text-muted tnum" aria-hidden>
          {index}
        </span>
        <div className="min-w-0">
          <h2 id={`${id}-titulo`} className="text-[22px] font-semibold tracking-tight text-ink sm:text-[24px]">
            {title}
          </h2>
          {lead && <p className="mt-1 max-w-2xl text-[14px] text-ink-2">{lead}</p>}
        </div>
      </div>
      <div className="mt-5">{children}</div>
    </section>
  );
}

/** Indicador compacto (rótulo, valor, nota) usado nas grades do painel. */
export function Kpi({ label, value, hint, tone = "default", className }: { label: ReactNode; value: ReactNode; hint?: ReactNode; tone?: "default" | "good" | "warning"; className?: string }) {
  return (
    <div className={cx("min-w-0 rounded-xl border border-line bg-surface-2/60 px-3.5 py-3", className)}>
      <div className="text-[12px] font-medium text-muted">{label}</div>
      <div className={cx("mt-1 text-pretty text-[19px] font-semibold leading-tight tnum", tone === "good" ? "text-good" : tone === "warning" ? "text-warning" : "text-ink")}>{value}</div>
      {hint && <div className="mt-0.5 text-[12px] text-muted">{hint}</div>}
    </div>
  );
}
