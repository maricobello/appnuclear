"use client";

import { useState } from "react";
import { TxStatus } from "@/components/invest/TxStatus";
import { Badge, buttonClass, Card, CardHeader } from "@/components/ui";
import { useT } from "@/i18n/client";
import { purchaseStage, type PurchaseStage } from "@/lib/aferi/model";
import { useAferiTx, useHolding, useRules, type Holding } from "@/lib/aferi/useAferi";
import { aferiSaleAbi } from "@/lib/web3/abi";
import { aferiContracts } from "@/lib/web3/deployments";
import { units } from "./units";

const BADGE: Record<PurchaseStage, [label: string, tone: "default" | "good" | "warning" | "info"]> = {
  cancellable: ["No prazo de desistência", "info"],
  stopped: ["Entrega parada", "warning"],
  waiting: ["Esperando a meta", "info"],
  deliverable: ["Pronta para entrega", "good"],
  refundable: ["Rodada sem a meta", "warning"],
  delivered: ["Entregue", "good"],
  cancelled: ["Desistência", "default"],
  refunded: ["Devolvida", "default"],
};

/** Compras da carteira conectada, com o que dá para fazer em cada uma. */
export function Purchases() {
  const { data: h } = useHolding();
  const { data: rules } = useRules();
  if (!rules || !h?.purchases.length) return null;
  return (
    <section aria-labelledby="token-purchases" className="mt-6">
      <Card>
        <CardHeader id="token-purchases" title="Suas compras" subtitle="O dinheiro fica retido no contrato até a entrega. Nem a Aferi mexe nele." />
        <ul className="divide-y divide-line">
          {h.purchases.map((p) => (
            <Purchase key={String(p.id)} p={p} now={h.now} window={rules.withdrawalWindow} />
          ))}
        </ul>
      </Card>
    </section>
  );
}

function Purchase({ p, now, window }: { p: Holding["purchases"][number]; now: number; window: number }) {
  const { f } = useT();
  const tx = useAferiTx();
  const [confirming, setConfirming] = useState(false);
  const stage = purchaseStage(p, p.state, now, window, p.stopped);
  const paid = f.usdt(units(p.paid));
  const [label, tone] = BADGE[stage];
  const send = (what: string, functionName: "cancel" | "settle") => tx.run(what, { address: aferiContracts()!.sale, abi: aferiSaleAbi, functionName, args: [p.id] });

  const text: Record<PurchaseStage, string> = {
    cancellable: `Dá para desistir até ${f.date((p.boughtAt + window) * 1000, true)}.`,
    stopped: "O valor do cofre caiu depois que a rodada abriu. Você pode desistir e receber tudo de volta; se ele não voltar, a devolução é automática.",
    waiting: "O prazo de desistência passou. Os tokens saem quando a rodada chegar à meta; se ela não chegar, o dinheiro volta.",
    deliverable: "A rede entrega sozinha em alguns minutos. Se preferir, receba agora.",
    refundable: `A rodada não chegou à meta. Os ${paid} voltam para você.`,
    delivered: `Pago: ${paid}.`,
    cancelled: `Você desistiu e recebeu ${paid} de volta.`,
    refunded: `A rodada não valeu e os ${paid} voltaram para você.`,
  };

  return (
    <li className="px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-[16px] font-semibold text-ink">{f.num(units(p.tokens), Number.isInteger(units(p.tokens)) ? 0 : 2)} AFERI</span>
            <Badge tone={tone}>{label}</Badge>
          </div>
          <p className="mt-1 text-[13px] text-ink-2">
            Rodada {p.opening + 1}, {f.date(p.boughtAt * 1000, true)}. {text[stage]}
          </p>
        </div>
        {stage === "deliverable" && (
          <button className={buttonClass.secondary} disabled={tx.busy} onClick={() => void send("Entrega", "settle")}>
            Receber tokens
          </button>
        )}
        {stage === "refundable" && (
          <button className={buttonClass.secondary} disabled={tx.busy} onClick={() => void send("Devolução", "settle")}>
            Receber o dinheiro de volta
          </button>
        )}
        {(stage === "cancellable" || stage === "stopped") && !confirming && (
          <button className={buttonClass.ghost} onClick={() => setConfirming(true)}>
            Desistir
          </button>
        )}
      </div>
      {confirming && (stage === "cancellable" || stage === "stopped") && (
        <div className="mt-3 rounded-lg border border-line-strong bg-surface-2 p-4 text-[13px] text-ink-2">
          <p>
            Você recebe {paid} de volta agora. Em troca, esta carteira não compra de novo nesta rodada.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button className={buttonClass.dark} disabled={tx.busy} onClick={() => void send("Desistência", "cancel")}>
              Confirmar desistência
            </button>
            <button className={buttonClass.ghost} disabled={tx.busy} onClick={() => setConfirming(false)}>
              Voltar
            </button>
          </div>
        </div>
      )}
      <TxStatus state={tx.state} />
    </li>
  );
}
