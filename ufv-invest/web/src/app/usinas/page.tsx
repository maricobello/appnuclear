import type { Metadata } from "next";
import { Suspense } from "react";
import { getAllAnalyses, summarize } from "@/lib/analysis";
import { buttonClass, Container, cx } from "@/components/ui";
import { PlantCard } from "@/components/aferi/PlantCard";
import { UsinasExplorer } from "@/components/aferi/UsinasExplorer";
import { WalletBanner } from "@/components/aferi/WalletBanner";
import { TrustStrip } from "@/components/conversion/TrustStrip";
import { TrackLink } from "@/components/conversion/Track";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { d } = await getT();
  return { title: d.vit.title, description: d.vit.metaDesc };
}

export default async function UsinasPage() {
  const all = (await getAllAnalyses()).map(summarize);
  const { d, t, f } = await getT();
  const cards = Object.fromEntries(all.map((s, i) => [s.slug, <PlantCard key={s.slug} s={s} cta="solid" priority={i < 2} />]));
  return (
    <div>
      <Container className="page-in pt-6">
        <WalletBanner />
        <div className="mt-10 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow">{d.vit.eyebrow}</p>
            <h1 className="font-display mt-3 text-[40px] leading-none text-ink sm:text-[52px]">{d.vit.h1}</h1>
            <p className="mt-3 text-[16px] text-ink-2">{d.vit.sub}</p>
          </div>
          <div className="flex flex-col items-start gap-2 sm:items-end">
            <TrackLink href="/simulador" source="vitrine-simulate" className={cx(buttonClass.secondary, "py-2")}>
              {d.cv.vit.simulate}
            </TrackLink>
            <p className="text-[13px] text-muted tnum">{t(d.vit.count, { n: all.length, v: f.brl(Math.min(...all.map((s) => s.cotaPriceBRL)), 0) })}</p>
          </div>
        </div>
        <TrustStrip className="mt-6 border-y border-line py-3" />
        <div className="mt-8">
          <Suspense fallback={<div className="h-[640px]" />}>
            <UsinasExplorer items={all} cards={cards} />
          </Suspense>
        </div>
      </Container>
    </div>
  );
}
