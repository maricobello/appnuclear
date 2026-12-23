"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, MapPin } from "lucide-react";
import type { PlantSummary } from "@/lib/analysis";
import { useT } from "@/i18n/client";
import { StatusChip } from "@/components/ui";
import { SoldBar } from "./Sold";

const hash = (t: string) => [...t].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

/** Card de usina: só o que decide o clique — rentabilidade, cota, prazo de retorno. */
export function PlantCard({ s, priority = false }: { s: PlantSummary; cta?: "outline" | "solid"; priority?: boolean }) {
  const { d, f } = useT();
  return (
    <Link
      href={`/usinas/${s.slug}`}
      className="group relative flex flex-col overflow-hidden rounded-[var(--radius)] border border-line bg-surface shadow-card transition-[border-color,box-shadow] duration-200 hover:border-line-strong hover:shadow-pop"
    >
      <div className="relative aspect-[2/1] overflow-hidden bg-navy-2">
        {s.cover ? (
          <Image
            src={s.cover}
            alt=""
            fill
            sizes="(min-width:1024px) 380px, (min-width:640px) 50vw, 100vw"
            className="object-cover"
            loading={priority ? "eager" : "lazy"}
          />
        ) : (
          // sem foto real ainda: imagem ilustrativa bem desfocada (não pode parecer foto da usina);
          // cada card mostra um recorte diferente (céu, sol, painéis)
          <Image
            src="/images/ilustrativa/usina-desfocada.jpg"
            alt=""
            fill
            sizes="(min-width:1024px) 380px, (min-width:640px) 50vw, 100vw"
            className="scale-125 object-cover saturate-[0.6] brightness-[1.12] contrast-[0.92]"
            style={{ objectPosition: `${(hash(s.slug) % 90) + 5}% ${(hash(s.slug + "y") % 70) + 15}%` }}
            loading={priority ? "eager" : "lazy"}
          />
        )}
        <div className="absolute left-3 top-3 flex gap-1.5">
          <StatusChip status={s.status} className="!bg-surface !ring-0 shadow-card" />
          {s.ppaActive && <span className="rounded-full bg-surface px-2.5 py-0.5 text-[12px] font-semibold text-ink-2 shadow-card">{d.card.ppa}</span>}
        </div>
      </div>
      <div className="flex flex-1 flex-col px-5 pb-5 pt-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="truncate text-[17px] font-semibold tracking-[-0.01em] text-ink">{s.name}</h3>
            <p className="mt-0.5 flex items-center gap-1 text-[13px] text-muted">
              <MapPin className="size-3.5 shrink-0" aria-hidden /> {s.municipio}, {s.uf} · {f.num(s.dcKWp / 1000, 1)} MWp
            </p>
          </div>
          <ArrowUpRight className="mt-1 size-4 shrink-0 text-muted transition-colors group-hover:text-brand" aria-hidden />
        </div>
        <div className="mt-4 flex items-baseline justify-between gap-3 border-t border-line pt-4">
          <span className="text-[13px] text-muted">{d.card.irr}</span>
          <span className="text-[26px] font-semibold leading-none tracking-[-0.02em] text-good tnum">
            {f.pct(s.irrNominalPct)}
            <span className="ml-1.5 text-[12px] font-medium tracking-normal text-muted">{d.card.perYear}</span>
          </span>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line text-[13px]">
          <div className="bg-surface px-3 py-2.5">
            <dt className="text-muted">{d.card.share}</dt>
            <dd className="mt-0.5 font-semibold text-ink tnum">{f.brl(s.cotaPriceBRL, 0)}</dd>
          </div>
          <div className="bg-surface px-3 py-2.5">
            <dt className="text-muted">{d.card.payback}</dt>
            <dd className="mt-0.5 font-semibold text-ink tnum">{s.paybackYears != null ? f.years(s.paybackYears) : "—"}</dd>
          </div>
        </dl>
        <SoldBar slug={s.slug} total={s.totalCotas} demoSold={s.demoSoldCotas} status={s.status} className="mt-auto pt-4" />
      </div>
    </Link>
  );
}
