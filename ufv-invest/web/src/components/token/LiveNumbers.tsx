"use client";

import { Card, Notice, Stat } from "@/components/ui";
import { useT } from "@/i18n/client";
import { useProgram, useRules } from "@/lib/aferi/useAferi";
import { units } from "./units";

/** Quatro números do cofre, lidos da rede. */
export function LiveNumbers() {
  const { f } = useT();
  const { data: p, isError } = useProgram();
  const { data: rules } = useRules();
  const plantsPct = p && p.assets > 0n ? 100 - (units(p.cash) / units(p.assets)) * 100 : undefined;
  return (
    <>
      <Card className="grid gap-x-6 gap-y-5 p-5 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Valor de 1 AFERI no cofre" value={p ? f.usdt(units(p.sharePrice), 4) : "—"} hint="o que há no cofre dividido pelos tokens" />
        <Stat label="No cofre" value={p ? f.usdt(units(p.assets), 0) : "—"} hint={plantsPct === undefined ? "usinas e USDT" : `${f.pct(plantsPct)} em usinas, o resto em USDT`} />
        <Stat label="Energia já recebida" value={p ? f.usdt(units(p.energyReceived), 0) : "—"} hint="receita das usinas que entrou no cofre" />
        <Stat label="Tokens emitidos" value={p ? f.num(units(p.minted)) : "—"} hint={rules ? `de ${f.num(units(rules.cap))} no máximo, para sempre` : "o máximo é fixo"} />
      </Card>
      {isError && !p && (
        <div className="mt-4">
          <Notice tone="warning">A rede de teste não respondeu. A página tenta de novo sozinha.</Notice>
        </div>
      )}
    </>
  );
}
