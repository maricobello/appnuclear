"use client";

import { Badge, Card } from "@/components/ui";
import { useT } from "@/i18n/client";
import { useProgram, useRules } from "@/lib/aferi/useAferi";
import { decimals, units } from "./units";

/** A tabela de faixas de preço gravada no contrato, com a situação de cada uma. */
export function TiersTable() {
  const { f } = useT();
  const { data: rules } = useRules();
  const { data: p } = useProgram();
  if (!rules) return <Card className="p-5 text-[14px] text-muted">Lendo os contratos na rede…</Card>;
  const situation = (i: number): [string, "default" | "good" | "info"] | null => {
    if (!p) return null;
    if (p.opening?.isOpen && p.opening.tier === i) return ["Aberta", "good"];
    if (i < p.currentTier) return ["Encerrada", "default"];
    return i === p.currentTier ? ["Próxima", "info"] : null;
  };
  return (
    <Card className="overflow-hidden">
      <table className="w-full text-[14px]">
        <caption className="sr-only">Faixas de preço (exemplo de configuração)</caption>
        <thead>
          <tr className="border-b border-line text-left align-bottom text-[12px] text-muted sm:text-[13px]">
            <th scope="col" className="px-3 py-3 font-medium sm:px-5">
              Faixa
            </th>
            <th scope="col" className="px-3 py-3 text-right font-medium sm:px-5">
              Tokens
            </th>
            <th scope="col" className="px-3 py-3 text-right font-medium sm:px-5">
              Ágio da Aferi
            </th>
            <th scope="col" className="px-3 py-3 text-right font-medium sm:px-5">
              O cofre precisa valer, por token
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rules.tiers.map((t, i) => {
            const s = situation(i);
            return (
              <tr key={i}>
                <th scope="row" className="px-3 py-3.5 text-left font-semibold text-ink sm:px-5">
                  <span className="mr-2.5">{i + 1}</span>
                  {s && <Badge tone={s[1]}>{s[0]}</Badge>}
                </th>
                <td className="px-3 py-3.5 text-right text-ink-2 sm:px-5">{f.num(units(t.tokens))}</td>
                <td className="px-3 py-3.5 text-right text-ink-2 sm:px-5">{f.pct(t.premiumBps / 100, decimals(t.premiumBps / 100))}</td>
                <td className="px-3 py-3.5 text-right text-ink-2 sm:px-5">{f.usdt(units(t.minSharePrice))}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}
