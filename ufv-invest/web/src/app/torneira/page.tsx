import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "@/components/Link";
import { buttonClass, Card, CardHeader, Container, SectionTitle } from "@/components/ui";
import { FaucetCard, NetworkSince } from "@/components/wallet/FaucetCard";
import { getT } from "@/i18n/server";
import { hasTokenAccess } from "@/lib/aferi/access";
import { AFERI_TESTNET_URL, chainName, gasSymbol, IS_AFERI_TESTNET, TARGET_CHAIN_ID } from "@/lib/web3/chains";

export async function generateMetadata(): Promise<Metadata> {
  const { d } = await getT();
  return { title: d.rede.title, robots: { index: false, follow: false } };
}

/** Torneira e guia da rede de teste da Aferi. Só existe quando o site aponta para ela. */
export default async function TorneiraPage() {
  if (!IS_AFERI_TESTNET) notFound();
  const { d } = await getT();
  const x = d.rede;
  const network = [
    [x.net.name, chainName],
    [x.net.rpc, AFERI_TESTNET_URL],
    [x.net.id, String(TARGET_CHAIN_ID)],
    [x.net.symbol, gasSymbol],
    [x.net.explorer, AFERI_TESTNET_URL],
  ];
  return (
    <Container className="py-12">
      <SectionTitle as="h1" title={x.title}>
        {x.lead}
      </SectionTitle>
      <div className="mt-10 grid items-start gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <FaucetCard />
          {/* só para quem recebeu o link: o site não divulga a página do token */}
          {(await hasTokenAccess()) && (
            <Link href="/token" className={`${buttonClass.outline} w-full`}>
              {x.token}
            </Link>
          )}
        </div>
        <div className="space-y-6">
          <Card as="section">
            <CardHeader title={x.how.t} />
            <ul className="space-y-3 p-5 text-[14px] leading-relaxed text-ink-2">
              {[x.how.a, x.how.b, x.how.c, x.how.d, x.how.e].map((text) => (
                <li key={text} className="flex gap-3">
                  <span className="mt-2 size-1.5 shrink-0 rounded-full bg-brand" aria-hidden />
                  {text}
                </li>
              ))}
            </ul>
            <NetworkSince text={x.since} />
          </Card>
          <Card as="section">
            <CardHeader title={x.net.t} subtitle={x.net.d} />
            <dl className="divide-y divide-line px-5">
              {network.map(([k, v]) => (
                <div key={k} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-3">
                  <dt className="text-[13px] text-muted">{k}</dt>
                  <dd className="break-all font-mono text-[13px] text-ink">{v}</dd>
                </div>
              ))}
            </dl>
          </Card>
        </div>
      </div>
    </Container>
  );
}
