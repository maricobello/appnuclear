"use client";

import Link from "@/components/Link";
import { formatUnits, hexToString, type Address, type Hex } from "viem";
import { useReadContract, useReadContracts } from "wagmi";
import { AlertTriangle, BadgeCheck, Clock, ExternalLink, FileCheck2 } from "lucide-react";
import { offeringAbi, plantTokenAbi } from "@/lib/web3/abi";
import { chainName, explorerUrl, TARGET_CHAIN_ID } from "@/lib/web3/chains";
import { plantContracts } from "@/lib/web3/deployments";
import { checkWiring } from "@/lib/invest/guard";
import { shortAddr } from "@/lib/fmt";
import { useT } from "@/i18n/client";

export function docName(name: Hex): string {
  try {
    return hexToString(name, { size: 32 }).replace(/\0+$/, "");
  } catch {
    return shortAddr(name, 6);
  }
}

/**
 * Transparência on-chain da usina: números lidos dos contratos, endereços com link para o explorer
 * (conferidos contra a lista oficial — deployments.json — pela fiação da oferta) e documentos
 * registrados. Sem contratos publicados, explica que os endereços aparecem aqui na implantação.
 */
export function OnChainPanel({ slug, dataHash }: { slug: string; dataHash: string }) {
  const c = plantContracts(slug);
  const { d, t, f } = useT();
  const oc = d.oc;
  const enabled = Boolean(c?.token);
  const ZERO = "0x0000000000000000000000000000000000000000" as const;
  const tok = c?.token ?? ZERO;
  const off = c?.offering ?? ZERO;

  const base = useReadContracts({
    allowFailure: true,
    query: { enabled, refetchInterval: 60_000 },
    contracts: [
      { address: tok, abi: plantTokenAbi, functionName: "totalSupply", chainId: TARGET_CHAIN_ID },
      { address: tok, abi: plantTokenAbi, functionName: "maxSupply", chainId: TARGET_CHAIN_ID },
      { address: tok, abi: plantTokenAbi, functionName: "totalDistributed", chainId: TARGET_CHAIN_ID },
      { address: off, abi: offeringAbi, functionName: "totalRaised", chainId: TARGET_CHAIN_ID },
      { address: off, abi: offeringAbi, functionName: "investorCount", chainId: TARGET_CHAIN_ID },
      { address: off, abi: offeringAbi, functionName: "token", chainId: TARGET_CHAIN_ID },
      { address: off, abi: offeringAbi, functionName: "paymentToken", chainId: TARGET_CHAIN_ID },
      { address: off, abi: offeringAbi, functionName: "identityRegistry", chainId: TARGET_CHAIN_ID },
    ],
  });
  const docs = useReadContract({ address: c?.token, abi: plantTokenAbi, functionName: "getAllDocuments", chainId: TARGET_CHAIN_ID, query: { enabled } });
  const names = (docs.data ?? []) as readonly Hex[];
  const docDetails = useReadContracts({
    allowFailure: true,
    query: { enabled: enabled && names.length > 0 },
    contracts: names.map((n) => ({ address: tok, abi: plantTokenAbi, functionName: "getDocument", args: [n], chainId: TARGET_CHAIN_ID }) as const),
  });

  if (!c) {
    return (
      <div className="space-y-2 text-[13px] text-ink-2">
        <p className="flex items-start gap-2">
          <Clock className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
          <span>
            {t(oc.notDeployed, { c: chainName })} {oc.soon}
          </span>
        </p>
        <p className="text-muted">
          {oc.hash} <span className="break-all font-mono text-[11px] text-ink-2">{dataHash}</span>
        </p>
      </div>
    );
  }

  const r = base.data;
  const val = (i: number) => (r?.[i]?.status === "success" ? (r[i].result as bigint) : undefined);
  const addrAt = (i: number) => (r?.[i]?.status === "success" ? (r[i].result as Address) : undefined);
  const dec = c.paymentTokenDecimals;
  const wiring =
    c.offering && c.paymentToken && c.identityRegistry
      ? checkWiring(
          { chainId: c.chainId, offering: c.offering, token: c.token, paymentToken: c.paymentToken, identityRegistry: c.identityRegistry },
          { token: addrAt(5), paymentToken: addrAt(6), identityRegistry: addrAt(7), hasCode: addrAt(5) !== undefined ? true : undefined },
        )
      : null;
  const rows: [string, string][] = [
    [oc.issued, val(0) !== undefined ? t(oc.issuedV, { a: f.num(Number(val(0))), b: val(1) !== undefined ? f.num(Number(val(1))) : "—" }) : "—"],
    [oc.distributed, val(2) !== undefined ? f.usdt(Number(formatUnits(val(2)!, dec))) : "—"],
    ...(c.offering
      ? ([
          [oc.custody, val(3) !== undefined ? f.usdt(Number(formatUnits(val(3)!, dec))) : "—"],
          [oc.investors, val(4) !== undefined ? f.num(Number(val(4))) : "—"],
        ] as [string, string][])
      : []),
  ];

  return (
    <div className="space-y-4 text-[13px]">
      <dl className="space-y-1.5">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3">
            <dt className="text-muted">{k}</dt>
            <dd className="text-right tnum text-ink">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="space-y-1.5">
        {wiring && wiring.status !== "pending" && (
          <p className={wiring.status === "ok" ? "flex items-center gap-1.5 text-[12px] font-medium text-good" : "flex items-center gap-1.5 text-[12px] font-medium text-critical"} role={wiring.status === "ok" ? undefined : "alert"}>
            {wiring.status === "ok" ? <BadgeCheck className="size-3.5" aria-hidden /> : <AlertTriangle className="size-3.5" aria-hidden />}
            {wiring.status === "ok" ? oc.wiringOk : oc.wiringBad}
          </p>
        )}
        {[
          [oc.token, c.token],
          [oc.offering, c.offering],
          [oc.registry, c.identityRegistry],
        ].map(([k, a]) =>
          a ? (
            <a key={k} href={explorerUrl("address", a, c.chainId)} target="_blank" rel="noopener noreferrer" className="flex items-center justify-between gap-2 rounded-lg border border-line bg-surface-2 px-3 py-2 hover:border-line-strong">
              <span className="text-muted">{k}</span>
              <span className="inline-flex items-center gap-1 font-mono text-[12px] text-ink-2">
                {shortAddr(a, 6)} <ExternalLink className="size-3" aria-hidden />
              </span>
            </a>
          ) : null,
        )}
      </div>
      <div>
        <div className="font-medium text-ink-2">{oc.docs}</div>
        {names.length === 0 ? (
          <p className="mt-1 text-muted">{oc.noDocs}</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {names.map((n, i) => {
              const dd = docDetails.data?.[i];
              const doc = dd?.status === "success" ? (dd.result as readonly [string, Hex, bigint]) : undefined;
              return (
                <li key={n} className="rounded-lg border border-line bg-surface-2 px-3 py-2">
                  <div className="flex items-center gap-2 text-ink">
                    <FileCheck2 className="size-4 text-good" aria-hidden /> {docName(n)}
                  </div>
                  {doc && (
                    <div className="mt-1 text-[11px] text-muted">
                      <div className="break-all font-mono">sha256 {doc[1].slice(2)}</div>
                      <div>{t(oc.registered, { d: f.date(Number(doc[2]) * 1000, true) })}</div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <Link href="/verificar" className="mt-2 inline-block text-[13px] text-brand underline-offset-2 hover:underline">
          {oc.verify}
        </Link>
      </div>
    </div>
  );
}
