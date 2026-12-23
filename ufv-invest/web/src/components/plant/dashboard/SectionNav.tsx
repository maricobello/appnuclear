"use client";

import { useEffect, useRef, useState } from "react";
import { cx } from "@/components/ui";

export type NavItem = { id: string; label: string };

/**
 * Navegação fixa por seções do painel (âncoras). Destaca a seção visível (IntersectionObserver)
 * e, no celular, mantém o item ativo à vista dentro da faixa rolável.
 */
export function SectionNav({ items, label }: { items: NavItem[]; label: string }) {
  const [active, setActive] = useState(items[0]?.id);
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const visible = new Map<string, number>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) visible.set(e.target.id, e.boundingClientRect.top);
          else visible.delete(e.target.id);
        }
        // a primeira seção (na ordem da página) que cruza a faixa de leitura
        const first = items.find((i) => visible.has(i.id));
        if (first) setActive(first.id);
      },
      { rootMargin: "-140px 0px -55% 0px", threshold: 0 },
    );
    for (const i of items) {
      const el = document.getElementById(i.id);
      if (el) io.observe(el);
    }
    return () => io.disconnect();
  }, [items]);

  useEffect(() => {
    const ul = list.current;
    const a = ul?.querySelector<HTMLElement>(`[data-id="${active}"]`);
    if (!ul || !a) return;
    const left = a.offsetLeft - ul.clientWidth / 2 + a.clientWidth / 2;
    ul.scrollTo({ left: Math.max(0, left), behavior: "smooth" });
  }, [active]);

  return (
    <nav aria-label={label} className="sticky top-16 z-30 -mx-4 border-b border-line bg-page px-4 sm:mx-0 sm:px-0">
      <ul ref={list} className="flex gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {items.map((i) => (
          <li key={i.id} className="shrink-0">
            <a
              href={`#${i.id}`}
              data-id={i.id}
              aria-current={active === i.id ? "location" : undefined}
              onClick={() => setActive(i.id)}
              className={cx(
                "relative block whitespace-nowrap px-3 py-3 text-[13px] font-medium transition-colors after:absolute after:inset-x-3 after:-bottom-px after:h-0.5 after:rounded-full",
                active === i.id ? "text-ink after:bg-brand" : "text-ink-2 after:bg-transparent hover:text-ink",
              )}
            >
              {i.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
