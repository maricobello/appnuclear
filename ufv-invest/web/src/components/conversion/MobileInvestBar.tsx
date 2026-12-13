"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { track } from "@/lib/analytics";
import { buttonClass, cx } from "@/components/ui";
import { useT } from "@/i18n/client";

/**
 * CTA fixo no celular (abaixo de lg) na página da usina: aporte mínimo, renda estimada e os dois
 * próximos passos. Some quando a caixa de investimento (`#investir`) está visível ou já passou,
 * para não cobrir o formulário nem o rodapé. Renderizado num portal em <body>: ancestrais com
 * transform/filter (animações de entrada) quebrariam o `position: fixed`.
 */
const noop = () => () => {};
export function MobileInvestBar({
  slug,
  cotaPriceBRL,
  monthlyPerCotaBRL,
  minCotas,
  cotas,
}: {
  slug: string;
  cotaPriceBRL: number;
  monthlyPerCotaBRL: number;
  minCotas: number;
  /** quantidade levada ao fluxo de investimento (padrão: a mínima) */
  cotas?: number;
}) {
  const { d, t, f } = useT();
  const [hidden, setHidden] = useState(false);
  // sem quantidade explícita o fluxo usa a retomada salva ou o valor sugerido
  const investCotas = cotas && cotas > 0 ? Math.max(1, minCotas, Math.floor(cotas)) : undefined;
  const mounted = useSyncExternalStore(noop, () => true, () => false);

  useEffect(() => {
    const box = document.getElementById("investir");
    if (!box || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setHidden(e.isIntersecting || e.boundingClientRect.top < 0), { threshold: 0 });
    io.observe(box);
    return () => io.disconnect();
  }, []);

  if (!mounted) return null;
  return createPortal(
    <div
      role="region"
      aria-label={d.cv.sticky.aria}
      className={cx(
        "fixed inset-x-0 bottom-0 z-40 border-t border-line-strong bg-surface/95 px-4 pt-3 shadow-[0_-12px_40px_-12px_rgba(0,0,0,0.7)] backdrop-blur-md transition-transform duration-300 lg:hidden",
        "pb-[max(0.75rem,env(safe-area-inset-bottom))]",
        hidden && "pointer-events-none translate-y-full",
      )}
      aria-hidden={hidden || undefined}
    >
      <div className="mx-auto flex max-w-xl items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate text-[14px] font-semibold text-ink tnum">{t(d.ix.mb.from, { v: f.brl(Math.max(1, minCotas) * cotaPriceBRL, 0) })}</div>
          <div className="truncate text-[12px] text-good tnum">{t(d.cv.sticky.monthly, { v: f.brl(monthlyPerCotaBRL) })}</div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Link
            href={`/simulador?usina=${slug}&cotas=${Math.max(minCotas, 10)}`}
            tabIndex={hidden ? -1 : undefined}
            onClick={() => track("cta_click", { source: "usina-sticky-simulate", slug })}
            className={cx(buttonClass.secondary, "px-3 py-2.5")}
          >
            {d.cv.sticky.simulate}
          </Link>
          <Link
            href={`/usinas/${slug}/investir${investCotas ? `?cotas=${investCotas}` : ""}`}
            tabIndex={hidden ? -1 : undefined}
            onClick={() => track("cta_click", { source: "usina-sticky-invest", slug, cotas: investCotas })}
            className={cx(buttonClass.primary, "px-4 py-2.5")}
          >
            {d.cv.sticky.invest}
          </Link>
        </div>
      </div>
    </div>,
    document.body,
  );
}
