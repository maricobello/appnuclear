"use client";

import { useT } from "@/i18n/client";

/** Mensagem do carregamento do painel (no idioma do visitante), anunciada a leitores de tela. */
export function LoadingStatus() {
  const { d } = useT();
  return (
    <div role="status" aria-live="polite" className="flex items-center gap-2.5 text-[14px] text-ink-2">
      <span className="relative flex size-2.5" aria-hidden>
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-brand opacity-60 motion-reduce:animate-none" />
        <span className="relative inline-flex size-2.5 rounded-full bg-brand" />
      </span>
      <span>
        <span className="font-medium text-ink">{d.pd.load.title}</span> <span className="text-muted">{d.pd.load.msg}</span>
      </span>
    </div>
  );
}
