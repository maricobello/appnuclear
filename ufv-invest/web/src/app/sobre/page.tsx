import type { Metadata } from "next";
import Link from "@/components/Link";
import { ArrowRight, Eye, Leaf, Lightbulb, ShieldCheck } from "lucide-react";
import { buttonClass, Container, cx, IconBubble } from "@/components/ui";
import { getT } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { d } = await getT();
  return { title: d.about.meta, description: d.about.metaDesc };
}

export default async function Sobre() {
  const { d } = await getT();
  const a = d.about;
  const values = [
    { icon: Eye, title: a.v1, text: a.v1d },
    { icon: ShieldCheck, title: a.v2, text: a.v2d },
    { icon: Leaf, title: a.v3, text: a.v3d },
    { icon: Lightbulb, title: a.v4, text: a.v4d },
  ];
  return (
    <Container className="pt-8">
      <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_440px]">
        <div>
          <h1 className="font-display text-[36px] leading-tight text-ink sm:text-[44px]">{a.h1}</h1>
          <p className="mt-2 text-[16px] font-medium text-brand">{a.tag}</p>
          <div className="mt-5 max-w-2xl space-y-4 text-[15px] leading-relaxed text-ink-2">
            <p>{a.p1}</p>
            <p>{a.p2}</p>
            <p>{a.p3}</p>
          </div>
        </div>
        <div className="glass rounded-[var(--radius)] border-l-[3px] border-l-brand p-8 text-ink">
          <div className="eyebrow">Aferi Capital</div>
          <p className="font-display mt-4 text-[24px] leading-snug">{a.boxTitle}</p>
          <p className="mt-4 text-[14px] text-ink-2">{a.boxText}</p>
        </div>
      </div>

      <section className="mt-14" aria-labelledby="valores">
        <h2 id="valores" className="font-display text-[28px] text-ink">
          {a.values}
        </h2>
        <ul className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {values.map((v) => (
            <li key={v.title} className="glass rounded-[var(--radius)] p-5">
              <IconBubble>
                <v.icon className="size-5" />
              </IconBubble>
              <h3 className="mt-3 text-[15px] font-semibold text-ink">{v.title}</h3>
              <p className="mt-1 text-[13px] leading-relaxed text-ink-2">{v.text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="glass mt-12 rounded-[var(--radius)] p-8 text-center text-ink sm:p-10">
        <h2 className="font-display text-[26px]">{a.cta}</h2>
        <Link href="/usinas" className={cx(buttonClass.primary, "mt-5")}>
          {a.ctaBtn} <ArrowRight className="size-4" />
        </Link>
      </section>
    </Container>
  );
}
