"use client";

import { Card } from "@/components/ui";
import { useT } from "@/i18n/client";
import { useRules } from "@/lib/aferi/useAferi";
import { decimals } from "./units";

/** Quanto a Aferi ganha com o programa, com os percentuais gravados nos contratos. */
export function Fees() {
  const { f } = useT();
  const { data: r } = useRules();
  const pct = (v: number | undefined) => (v === undefined ? "—" : f.pct(v, decimals(v)));
  const premiums = r?.tiers.map((x) => x.premiumBps / 100);
  return (
    <Card>
      <dl className="divide-y divide-line">
        {[
          [premiums ? `${pct(Math.min(...premiums))} a ${pct(Math.max(...premiums))}` : "—", "de ágio na compra, conforme a faixa. É a diferença entre o preço e o valor do token no cofre."],
          [pct(r?.feePct), `da receita das usinas. Dessa taxa, ${pct(r?.pioneerPct)} da receita vai para quem comprou na primeira faixa.`],
          [pct(r?.performancePct), `do que o cofre render acima de ${pct(r?.hurdlePct)} ao ano, pagos em tokens que ficam travados por anos.`],
        ].map(([value, text]) => (
          <div key={text} className="flex flex-col gap-1 px-5 py-4 sm:flex-row sm:items-baseline sm:gap-6">
            <dt className="shrink-0 text-[20px] font-semibold tracking-[-0.01em] text-ink sm:w-28">{value}</dt>
            <dd className="text-[14px] text-ink-2">{text}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}
