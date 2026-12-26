"use client";

import { useQuery } from "@tanstack/react-query";
import { Cloud, Moon, Sun, Thermometer, Zap } from "lucide-react";
import type { LiveConditions } from "@/lib/types";
import { SourceDot } from "@/components/ui";
import { useT } from "@/i18n/client";
import { ForecastChart } from "./Charts";

/**
 * Condições "agora" na usina (estimativa pelo modelo a partir do tempo previsto) e previsão de geração.
 * O navegador busca depois: a página não espera o serviço de clima para abrir.
 */
export function LivePanel({ slug, acKW, municipio }: { slug: string; acKW: number; municipio: string }) {
  const { d, t, f } = useT();
  const x = d.pd.live;
  const { data, isPending } = useQuery({
    queryKey: ["live", slug],
    queryFn: async () => {
      const r = await fetch(`/api/usinas/${slug}/ao-vivo`);
      if (!r.ok) throw new Error(String(r.status));
      return (await r.json()) as LiveConditions | null;
    },
    refetchInterval: 10 * 60_000,
    staleTime: 5 * 60_000,
  });

  // mesma altura do painel pronto (no celular os dois quadros ficam empilhados), para a página não pular
  if (isPending) return <div role="status" aria-label={d.common.loading} className="h-[600px] animate-pulse rounded-xl bg-surface-2 min-[420px]:h-[454px]" />;
  if (!data) {
    return <p className="text-[14px] text-muted">{x.unavailable}</p>;
  }
  const load = acKW > 0 ? (data.estimatedPowerKW / acKW) * 100 : 0;
  const time = new Intl.DateTimeFormat(f.tag, { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }).format(new Date(data.time));
  return (
    <div>
      <div className="flex items-center justify-between gap-2 text-[13px] text-muted">
        <span className="min-w-0 truncate">{t(x.where, { c: municipio, h: time })}</span>
        <SourceDot status={data.provenance.status} />
      </div>
      <div className="mt-3 grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
        <div className="rounded-xl border border-line bg-surface-2 p-3">
          <div className="flex items-center gap-1.5 text-[12px] text-muted">
            <Zap className="size-3.5 text-brand" aria-hidden /> {x.power}
          </div>
          <div className="mt-1 text-[20px] font-semibold tnum">{f.num(data.estimatedPowerKW)} kW</div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-3" aria-hidden>
            <div className="h-full rounded-full bg-brand" style={{ width: `${Math.min(100, Math.max(0, load))}%` }} />
          </div>
          <div className="mt-1 text-[12px] text-muted">{t(x.load, { p: f.pct(load, 0) })}</div>
        </div>
        <div className="space-y-1.5 rounded-xl border border-line bg-surface-2 p-3 text-[13px] text-ink-2">
          <div className="flex items-center gap-1.5">
            {data.isDay ? <Sun className="size-3.5 text-brand" aria-hidden /> : <Moon className="size-3.5 text-muted" aria-hidden />} {f.num(data.ghiWm2)} W/m² <span className="text-muted">(GHI)</span>
          </div>
          <div className="flex items-center gap-1.5">
            <Sun className="size-3.5 text-series-2" aria-hidden /> {f.num(data.poaWm2)} W/m² <span className="text-muted">({x.poa})</span>
          </div>
          <div className="flex items-center gap-1.5">
            <Thermometer className="size-3.5" aria-hidden /> {f.num(data.tempC, 1)} °C
          </div>
          <div className="flex items-center gap-1.5">
            <Cloud className="size-3.5" aria-hidden /> {t(x.clouds, { p: f.num(data.cloudCoverPct) })}
          </div>
        </div>
      </div>
      {data.forecast.length > 0 && (
        <div className="mt-4">
          <div className="text-[13px] font-medium text-ink-2">{t(x.forecast, { n: data.forecast.length })}</div>
          <ForecastChart forecast={data.forecast} />
        </div>
      )}
      <p className="mt-1 text-[12px] text-muted">{x.note}</p>
    </div>
  );
}
