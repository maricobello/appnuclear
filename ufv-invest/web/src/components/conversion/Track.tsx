"use client";

import Link from "@/components/Link";
import { useEffect, type ComponentProps } from "react";
import { track, type EventProps, type FunnelEvent } from "@/lib/analytics";

/** Registra um evento do funil quando o componente aparece (ex.: view_plant). Não renderiza nada. */
export function TrackView({ event, props }: { event: FunnelEvent; props?: EventProps }) {
  const key = JSON.stringify(props ?? {});
  useEffect(() => {
    track(event, JSON.parse(key) as EventProps);
  }, [event, key]);
  return null;
}

/** Link que registra `cta_click` com a origem do clique (sem atrasar a navegação). */
export function TrackLink({ source, slug, onClick, ...p }: ComponentProps<typeof Link> & { source: string; slug?: string }) {
  return (
    <Link
      {...p}
      onClick={(e) => {
        track("cta_click", { source, slug });
        onClick?.(e);
      }}
    />
  );
}
