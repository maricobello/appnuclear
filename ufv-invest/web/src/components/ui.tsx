import type { ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

export function Container({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8", className)}>{children}</div>;
}

export function Card({ children, className, as: As = "div" }: { children: ReactNode; className?: string; as?: "div" | "section" | "article" }) {
  return <As className={cx("glass rounded-[var(--radius)]", className)}>{children}</As>;
}

export function CardHeader({ title, subtitle, right, id }: { title: ReactNode; subtitle?: ReactNode; right?: ReactNode; id?: string }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4">
      <div className="min-w-0">
        <h2 id={id} className="text-[15px] font-semibold tracking-[-0.005em] text-ink">
          {title}
        </h2>
        {subtitle && <p className="mt-0.5 text-[13px] text-muted">{subtitle}</p>}
      </div>
      {right}
    </div>
  );
}

export function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "good" | "brand" | "default" }) {
  return (
    <div className="min-w-0">
      <div className="text-[12.5px] font-medium text-muted">{label}</div>
      <div className={cx("mt-1 truncate text-[22px] font-semibold leading-tight tracking-[-0.01em] tnum", tone === "brand" ? "text-brand" : tone === "good" ? "text-good" : "text-ink")}>{value}</div>
      {hint && <div className="mt-0.5 text-[12px] text-muted">{hint}</div>}
    </div>
  );
}

export function Badge({ children, tone = "default", className }: { children: ReactNode; tone?: "default" | "brand" | "good" | "warning" | "critical" | "info"; className?: string }) {
  const tones = {
    default: "border-line-strong bg-surface text-ink-2",
    brand: "border-brand/25 bg-brand-soft text-brand",
    good: "border-good/25 bg-good/[0.07] text-good",
    warning: "border-warning/30 bg-warning/[0.07] text-warning",
    critical: "border-critical/30 bg-critical/[0.07] text-critical",
    info: "border-info/25 bg-info/[0.07] text-info",
  };
  return <span className={cx("inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[12px] font-medium", tones[tone], className)}>{children}</span>;
}

export function Notice({ tone = "info", title, children }: { tone?: "info" | "warning" | "critical" | "good"; title?: ReactNode; children: ReactNode }) {
  const Icon = tone === "warning" ? AlertTriangle : tone === "critical" ? XCircle : tone === "good" ? CheckCircle2 : Info;
  const color =
    tone === "warning"
      ? "text-warning border-warning/30 border-l-warning bg-warning/[0.05]"
      : tone === "critical"
        ? "text-critical border-critical/30 border-l-critical bg-critical/[0.05]"
        : tone === "good"
          ? "text-good border-good/25 border-l-good bg-good/[0.05]"
          : "text-info border-info/20 border-l-info bg-info/[0.04]";
  return (
    <div className={cx("flex gap-3 rounded-[var(--radius)] border border-l-[3px] px-4 py-3 text-[13px]", color)} role={tone === "critical" ? "alert" : "status"}>
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0 text-ink-2">
        {title && <div className="font-semibold text-ink">{title}</div>}
        {children}
      </div>
    </div>
  );
}

export function SectionTitle({ eyebrow, title, children, id, as: H = "h2" }: { eyebrow?: string; title: ReactNode; children?: ReactNode; id?: string; as?: "h1" | "h2" }) {
  return (
    <div className="max-w-3xl">
      {eyebrow && <div className="eyebrow">{eyebrow}</div>}
      <H id={id} className="font-display mt-3 text-[32px] leading-[1.1] text-ink sm:text-[42px]">
        {title}
      </H>
      {children && <p className="mt-4 text-[16px] leading-relaxed text-ink-2">{children}</p>}
    </div>
  );
}

const btn = "inline-flex items-center justify-center gap-2 rounded-lg text-[14px] transition-colors disabled:cursor-not-allowed disabled:opacity-50";
export const buttonClass = {
  /** ação principal: verde profundo sólido, sem brilho */
  primary: `${btn} font-semibold bg-brand px-4 py-2.5 text-brand-ink shadow-card hover:bg-brand-hover`,
  /** ação secundária: contorno fino sobre a superfície */
  secondary: `${btn} font-semibold border border-line-strong bg-surface px-4 py-2.5 text-ink hover:border-ink/40 hover:bg-surface-2`,
  outline: `${btn} font-semibold border border-brand/40 bg-transparent px-4 py-2 text-[13px] text-brand hover:bg-brand-soft`,
  /** tinta sólida (azul-marinho no claro, quase branco no escuro) */
  dark: `${btn} font-semibold bg-ink px-4 py-2.5 text-page shadow-card hover:bg-ink/85`,
  ghost: `${btn} px-3 py-2 font-medium text-ink-2 hover:bg-surface-2 hover:text-ink`,
};

export { StatusChip } from "./StatusChip";

/** Ícone em círculo verde suave (estatísticas e listas) */
export function IconBubble({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cx("inline-flex size-10 shrink-0 items-center justify-center rounded-full border border-brand/15 bg-brand-soft text-brand", className)}>{children}</span>;
}

export function SourceDot({ status }: { status: "live" | "cache" | "fallback" | "error" }) {
  const map = {
    live: { c: "bg-good", l: "ao vivo" },
    cache: { c: "bg-series-2", l: "cache" },
    fallback: { c: "bg-warning", l: "referência" },
    error: { c: "bg-critical", l: "erro" },
  } as const;
  const m = map[status];
  return (
    <span className="inline-flex items-center gap-1.5 text-[12px] text-ink-2">
      <span className={cx("size-2 rounded-full", m.c)} aria-hidden />
      {m.l}
    </span>
  );
}
