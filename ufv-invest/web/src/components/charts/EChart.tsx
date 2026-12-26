"use client";

import { useEffect, useRef } from "react";
import type { ECharts, EChartsCoreOption } from "echarts/core";

export type ChartOption = EChartsCoreOption;

const VAR = /var\((--[\w-]+)\)/g;

/** Troca `var(--token)` pelo valor calculado no documento (o canvas não lê variáveis CSS). */
function resolveTokens<T>(value: T, read: (name: string) => string): T {
  if (typeof value === "string") return (value.includes("var(") ? value.replace(VAR, (_, n: string) => read(n) || "transparent") : value) as T;
  if (Array.isArray(value)) return value.map((v) => resolveTokens(v, read)) as T;
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = resolveTokens(v, read);
    return out as T;
  }
  return value;
}

/**
 * Wrapper do ECharts, redimensiona com o container e acompanha o tema claro/escuro. A biblioteca chega
 * depois da página (import() no efeito): no servidor ela só gastaria CPU e no celular atrasaria os botões.
 */
export function EChart({ option, height = 280, label }: { option: ChartOption; height?: number; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const chart = useRef<ECharts | null>(null);
  const latest = useRef(option);

  useEffect(() => {
    const el = ref.current;
    // `typeof window` tira a biblioteca do pacote do servidor (o compilador descarta o resto do efeito)
    if (typeof window === "undefined" || !el) return;
    let gone = false;
    let cleanup = () => {};
    void import("./echarts").then(({ init }) => {
      if (gone) return;
      const c = init(el, undefined, { renderer: "canvas" });
      chart.current = c;
      const paint = () => c.setOption(draw(el, latest.current), { notMerge: true });
      paint();
      const ro = new ResizeObserver(() => c.resize());
      ro.observe(el);
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      mq.addEventListener("change", paint);
      cleanup = () => {
        ro.disconnect();
        mq.removeEventListener("change", paint);
        c.dispose();
        chart.current = null;
      };
    });
    return () => {
      gone = true;
      cleanup();
    };
  }, []);

  useEffect(() => {
    latest.current = option;
    const el = ref.current;
    if (el) chart.current?.setOption(draw(el, option), { notMerge: true, lazyUpdate: true });
  }, [option]);

  return <div ref={ref} role="img" aria-label={label} style={{ height }} className="w-full" />;
}

function draw(el: HTMLElement, option: ChartOption): ChartOption {
  const css = getComputedStyle(el);
  const cache = new Map<string, string>();
  return resolveTokens(option, (n) => {
    if (!cache.has(n)) cache.set(n, css.getPropertyValue(n).trim());
    return cache.get(n)!;
  });
}
