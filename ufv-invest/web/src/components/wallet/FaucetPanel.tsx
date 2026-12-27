"use client";

import { useMutation } from "@tanstack/react-query";
import { Coins, ExternalLink, Fuel, IdCard, Loader2 } from "lucide-react";
import { useConnection } from "wagmi";
import { buttonClass, cx } from "@/components/ui";
import { useT } from "@/i18n/client";
import { explorerUrl, gasSymbol } from "@/lib/web3/chains";
import { FaucetError, requestFaucet, type FaucetGift } from "@/lib/web3/faucet";
import { useWrongNetwork } from "@/lib/web3/useNetwork";
import { ConnectButton } from "./ConnectButton";

const ICON = { gas: Fuel, tusdt: Coins, cadastro: IdCard } as const;
const STEPS = Object.keys(ICON) as (keyof typeof ICON)[];
/** recusas que dizem quando tentar de novo; qualquer outra vira "tente daqui a pouco" */
const WAIT: Record<string, "wallet" | "ip" | "day"> = { carteira_em_espera: "wallet", ip_em_espera: "ip", limite_do_dia: "day" };

/**
 * Torneira da rede de teste: um botão envia gás, USDT de teste e o cadastro da carteira conectada.
 * Na compra ela ocupa o lugar do login e do formulário de identidade.
 */
export function FaucetPanel({ onReceived }: { onReceived?: () => void }) {
  const { address, isConnected } = useConnection();
  const wrongNetwork = useWrongNetwork();
  const { d, t, f } = useT();
  const x = d.fau;
  const faucet = useMutation({ mutationFn: requestFaucet, onSuccess: onReceived });
  // o resultado é da carteira que pediu: trocar de conta volta ao começo
  const mine = faucet.variables === address;
  const gift: FaucetGift | undefined = mine ? faucet.data : undefined;

  const refusal = (e: Error) => {
    const kind = e instanceof FaucetError && e.nextAt ? WAIT[e.code] : undefined;
    return kind ? t(x.err[kind], { d: f.date((e as FaucetError).nextAt! * 1000, true) }) : x.err.down;
  };

  return (
    <div className="space-y-4 text-[14px]">
      <div role="status">
        <p className="text-ink-2">{gift ? x.done : x.gives}</p>
        <ul className="mt-2 space-y-1.5">
          {STEPS.map((k) => {
            const Icon = ICON[k];
            const tx = gift?.transacoes.find((s) => s.etapa === k);
            if (gift && !tx) return null;
            return (
              <li key={k} className="flex items-center gap-2.5">
                <Icon className={cx("size-4 shrink-0", tx ? "text-good" : "text-brand")} aria-hidden />
                <span className="text-ink">{t(x.item[k], { g: gasSymbol })}</span>
                {tx && (
                  <a href={explorerUrl("tx", tx.hash)} target="_blank" rel="noopener noreferrer" className="ml-auto inline-flex shrink-0 items-center gap-1 text-[12px] text-ink-2 underline-offset-2 hover:underline">
                    {x.tx} <ExternalLink className="size-3" aria-hidden />
                  </a>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      {!isConnected || !address || wrongNetwork ? (
        <>
          <p className="text-ink-2">{x.connect}</p>
          <ConnectButton full />
        </>
      ) : (
        !gift && (
          <button className={cx(buttonClass.primary, "w-full")} disabled={faucet.isPending} onClick={() => faucet.mutate(address)}>
            {faucet.isPending && <Loader2 className="size-4 animate-spin" aria-hidden />}
            {faucet.isPending ? x.getting : x.get}
          </button>
        )
      )}
      {mine && faucet.error && (
        <p className="text-[13px] text-critical" role="alert">
          {refusal(faucet.error)}
        </p>
      )}
    </div>
  );
}
