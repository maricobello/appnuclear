"use client";

import Link from "@/components/Link";
import { Card } from "@/components/ui";
import { useT } from "@/i18n/client";
import { useProgram } from "@/lib/aferi/useAferi";
import { units } from "./units";

/** O que há no cofre: cada usina e o USDT em caixa, com o tamanho de cada parte. `names`: token da usina → página dela. */
export function VaultPlants({ names }: { names: Record<string, { slug: string; name: string }> }) {
  const { f } = useT();
  const { data: p } = useProgram();
  if (!p) return <Card className="p-5 text-[14px] text-muted">Lendo os contratos na rede…</Card>;
  const items = [
    ...p.plants
      .map((x) => ({
        key: x.offering,
        plant: names[x.plant.toLowerCase()],
        value: x.value,
        note: x.finalized ? `${f.num(Number(x.cotas))} cotas, compradas por ${f.usdt(units(x.cost), 0)}` : `${f.num(Number(x.cotas))} cotas reservadas; se a oferta não fechar, o dinheiro volta`,
      }))
      .sort((a, b) => (a.value > b.value ? -1 : 1)),
    { key: "caixa", plant: undefined, value: p.cash, note: "para resgates e para as próximas usinas" },
  ];
  return (
    <Card>
      <ul className="divide-y divide-line">
        {items.map((x) => {
          const pct = p.assets > 0n ? (units(x.value) / units(p.assets)) * 100 : 0;
          return (
            <li key={x.key} className="px-5 py-4">
              <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
                <span className="text-[15px] font-semibold text-ink">
                  {x.plant ? (
                    <Link href={`/usinas/${x.plant.slug}`} className="underline-offset-2 hover:underline">
                      {x.plant.name}
                    </Link>
                  ) : (
                    "USDT em caixa"
                  )}
                </span>
                <span className="text-[15px] text-ink">
                  {f.usdt(units(x.value), 0)} <span className="ml-1.5 text-[13px] text-muted">{f.pct(pct)}</span>
                </span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-3" aria-hidden>
                <div className="h-full rounded-full bg-brand" style={{ width: `${pct}%` }} />
              </div>
              <p className="mt-1.5 text-[13px] text-muted">{x.note}</p>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
