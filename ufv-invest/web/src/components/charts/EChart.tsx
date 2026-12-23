"use client";

import { useEffect, useRef } from "react";
import * as echarts from "echarts/core";
import { BarChart, LineChart, PieChart } from "echarts/charts";
import { GridComponent, LegendComponent, MarkLineComponent, TooltipComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";

echarts.use([BarChart, LineChart, PieChart, GridComponent, TooltipComponent, LegendComponent, MarkLineComponent, CanvasRenderer]);

export type ChartOption = echarts.EChartsCoreOption;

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

/** Wrapper do ECharts (tree-shaken), redimensiona com o container e acompanha o tema claro/escuro. */
export function EChart({ option, height = 280, label }: { option: ChartOption; height?: number; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  const latest = useRef(option);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const c = echarts.init(el, undefined, { renderer: "canvas" });
    chart.current = c;
    const ro = new ResizeObserver(() => c.resize());
    ro.observe(el);
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const repaint = () => c.setOption(draw(el, latest.current), { notMerge: true });
    mq.addEventListener("change", repaint);
    return () => {
      ro.disconnect();
      mq.removeEventListener("change", repaint);
      c.dispose();
      chart.current = null;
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
