"use client";

import { useQuery } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { formatUnits } from "viem";
import { useBalance, useConnection, useReadContracts } from "wagmi";
import Link from "@/components/Link";
import { Badge, buttonClass, Card, CardHeader } from "@/components/ui";
import { useT } from "@/i18n/client";
import { shortAddr } from "@/lib/fmt";
import { useMounted } from "@/lib/useNow";
import { erc20Abi, identityRegistryAbi } from "@/lib/web3/abi";
import { AFERI_TESTNET_URL, gasSymbol, TARGET_CHAIN_ID } from "@/lib/web3/chains";
import { networkDeployment } from "@/lib/web3/deployments";
import { FaucetPanel } from "./FaucetPanel";

/** Cartão principal de /torneira: saldos da carteira, o botão de receber e o próximo passo. */
export function FaucetCard() {
  const { d, f } = useT();
  const x = d.fau;
  const { address } = useConnection();
  const mounted = useMounted();
  const { paymentToken, identityRegistry, paymentTokenDecimals = 18 } = networkDeployment();
  const enabled = Boolean(address && paymentToken && identityRegistry);
  const gas = useBalance({ address, chainId: TARGET_CHAIN_ID, query: { enabled } });
  const reads = useReadContracts({
    allowFailure: false,
    query: { enabled },
    contracts: [
      { address: paymentToken, abi: erc20Abi, functionName: "balanceOf", args: [address!], chainId: TARGET_CHAIN_ID },
      { address: identityRegistry, abi: identityRegistryAbi, functionName: "isVerified", args: [address!], chainId: TARGET_CHAIN_ID },
    ],
  });
  const [usdt, registered] = reads.data ?? [];
  const amount = (v: bigint | undefined, decimals: number, digits: number) => (v === undefined ? "—" : f.num(Number(formatUnits(v, decimals)), digits));

  return (
    <Card as="section">
      {mounted && address && (
        <>
          <CardHeader
            title={x.balance}
            subtitle={<span className="font-mono">{shortAddr(address)}</span>}
            right={registered !== undefined && <Badge tone={registered ? "good" : "warning"}>{registered ? x.registered : x.notRegistered}</Badge>}
          />
          <dl className="grid grid-cols-2 gap-4 border-b border-line px-5 py-4">
            {[
              ["USDT", amount(usdt, paymentTokenDecimals, 2)],
              [gasSymbol, amount(gas.data?.value, 18, 4)],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-[13px] text-muted">{k}</dt>
                <dd className="mt-0.5 text-[22px] font-semibold text-ink tnum">{v}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
      <div className="space-y-5 p-5">
        <FaucetPanel
          onReceived={() => {
            void gas.refetch();
            void reads.refetch();
          }}
        />
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-line pt-5">
          <Link href="/usinas" className={buttonClass.secondary}>
            {x.plants}
          </Link>
          <a href={AFERI_TESTNET_URL} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-[14px] font-medium text-ink-2 underline-offset-2 hover:text-ink hover:underline">
            {x.explorer} <ExternalLink className="size-3.5" aria-hidden />
          </a>
        </div>
      </div>
    </Card>
  );
}

/** "No ar desde …": a rede recomeça de tempos em tempos, e a data explica saldos que voltaram ao início. */
export function NetworkSince({ text }: { text: string }) {
  const { t, f } = useT();
  const since = useQuery({
    queryKey: ["rede-de-teste", "desde"],
    queryFn: async () => ((await (await fetch(`${AFERI_TESTNET_URL}/saude`)).json()) as { desde: number }).desde,
    staleTime: Infinity,
  });
  return since.data ? <p className="border-t border-line px-5 py-3 text-[13px] text-muted">{t(text, { d: f.date(since.data * 1000) })}</p> : null;
}
