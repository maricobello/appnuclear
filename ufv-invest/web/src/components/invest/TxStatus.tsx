"use client";

import { CheckCircle2, ExternalLink, Loader2 } from "lucide-react";
import { explorerUrl } from "@/lib/web3/chains";
import type { TxState } from "@/lib/web3/useTx";
import { shortAddr } from "@/lib/fmt";
import { useT } from "@/i18n/client";
import { cx } from "@/components/ui";

/** Status de uma transação ("<rótulo>: Simulando…/Confirme na carteira…/Concluído" ou o erro humanizado). */
export function TxStatus({ state }: { state: TxState }) {
  const { d, t } = useT();
  if (state.step === "idle") return null;
  const stepText = state.step === "error" ? "" : d.tx[state.step];
  return (
    <div className={cx("mt-3 rounded-lg border px-3 py-2 text-[13px]", state.step === "error" ? "border-critical/30 bg-critical/5 text-critical" : state.step === "done" ? "border-good/30 bg-good/5 text-good" : "border-line bg-surface-2 text-ink-2")} role="status" aria-live="polite">
      <div className="flex items-center gap-2">
        {state.step === "done" ? <CheckCircle2 className="size-4 shrink-0" /> : state.step !== "error" ? <Loader2 className="size-4 shrink-0 animate-spin" /> : null}
        <span>{state.step === "error" ? state.error : `${state.label ? `${state.label}: ` : ""}${stepText}`}</span>
      </div>
      {state.hash && (
        <a href={explorerUrl("tx", state.hash)} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 text-[12px] text-ink-2 underline-offset-2 hover:underline">
          {t(d.ip.viewTx, { h: shortAddr(state.hash, 6) })} <ExternalLink className="size-3" />
        </a>
      )}
    </div>
  );
}
