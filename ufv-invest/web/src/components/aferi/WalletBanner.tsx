"use client";

import { useConnection } from "wagmi";
import { KeyRound, ShieldCheck, Wallet } from "lucide-react";
import { ConnectButton } from "@/components/wallet/ConnectButton";
import { useT } from "@/i18n/client";

/**
 * Chegada na vitrine: conectar a carteira é o primeiro passo para investir. Já vem no HTML do servidor
 * (que lê a carteira conectada no cookie): se entrasse depois, empurraria os cartões na hora do toque.
 */
export function WalletBanner() {
  const { isConnected } = useConnection();
  const { d } = useT();
  if (isConnected) return null;
  return (
    <div className="glass relative flex flex-wrap items-center justify-between gap-4 overflow-hidden rounded-[var(--radius)] px-5 py-4 text-ink sm:px-6">
      <div className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full border border-brand/15 bg-brand-soft text-brand">
          <Wallet className="size-5" />
        </span>
        <div>
          <div className="text-[15px] font-semibold">{d.banner.title}</div>
          <div className="flex items-center gap-1 text-[12px] text-muted">
            <ShieldCheck className="size-3.5 text-brand" aria-hidden /> {d.banner.sub}
          </div>
          <div className="flex items-center gap-1 text-[12px] text-muted">
            <KeyRound className="size-3.5 text-brand" aria-hidden /> {d.ix.banner.seed}
          </div>
        </div>
      </div>
      <ConnectButton />
    </div>
  );
}
