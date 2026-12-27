"use client";

import { useState } from "react";
import { parseEther } from "viem";
import { useConnection } from "wagmi";
import { TxStatus } from "@/components/invest/TxStatus";
import Link from "@/components/Link";
import { Badge, buttonClass, Card, CardHeader, cx, Notice } from "@/components/ui";
import { FaucetPanel } from "@/components/wallet/FaucetPanel";
import { useT } from "@/i18n/client";
import { buyIssue, OPENING, splitPayment } from "@/lib/aferi/model";
import { useAferiTx, useHolding, useProgram, useRules, type Program, type Rules } from "@/lib/aferi/useAferi";
import { aferiSaleAbi, erc20Abi } from "@/lib/web3/abi";
import { aferiContracts } from "@/lib/web3/deployments";
import { useWrongNetwork } from "@/lib/web3/useNetwork";
import { duration, units } from "./units";

const PICKS = [100, 500, 1_000];

/** A rodada de agora: preço, quanto já foi vendido e a compra de teste. */
export function RoundCard() {
  const { data: p } = useProgram();
  const { data: rules } = useRules();
  const o = p?.opening;
  const selling = Boolean(o?.isOpen && o.remaining > 0n);
  return (
    <section aria-labelledby="token-round">
      <Card>
        <CardHeader
          id="token-round"
          title={p && rules ? heading(p, rules) : "Rodada"}
          subtitle="Exemplo de configuração, com dinheiro de teste"
          right={p && <Badge tone={selling ? "good" : "default"}>{selling ? "Aberta" : o?.isOpen ? "Esgotada" : "Fechada"}</Badge>}
        />
        {p && rules ? <Body p={p} rules={rules} /> : <p className="p-5 text-[14px] text-muted">Lendo os contratos na rede…</p>}
      </Card>
    </section>
  );
}

function heading({ opening: o, currentTier }: Program, { tiers }: Rules) {
  const at = (tier: number) => `na faixa ${tier + 1} de ${tiers.length}`;
  if (o && (o.isOpen || o.state === OPENING.confirming)) return `Rodada ${o.id + 1}, ${at(o.tier)}`;
  return currentTier < tiers.length ? `Próxima rodada, ${at(currentTier)}` : "Venda encerrada";
}

function Body({ p, rules }: { p: Program; rules: Rules }) {
  const { f } = useT();
  const o = p.opening;
  if (!o?.isOpen) return <Closed p={p} rules={rules} />;

  const total = units(o.tokens);
  const sold = units(o.sold);
  const target = (total * rules.minTargetPct) / 100;
  const pct = (sold / total) * 100;
  return (
    <div className="space-y-6 p-5">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <div>
          <div className="text-[13px] text-muted">Preço nesta rodada, igual para todos</div>
          <div className="mt-1 text-[30px] font-semibold leading-none tracking-[-0.02em] text-ink">{f.usdt(units(o.price), 4)}</div>
        </div>
        <p className="text-[13px] text-ink-2">Fecha em {f.date((o.openedAt + rules.maxRoundDuration) * 1000, true)}</p>
      </div>

      <div>
        <div className="relative">
          <div className="h-2.5 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-label="Vendido nesta rodada" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-brand" style={{ width: `${Math.min(100, pct)}%` }} />
          </div>
          <span className="absolute -top-1 h-[18px] w-0.5 -translate-x-1/2 rounded-full bg-ink/80" style={{ left: `${rules.minTargetPct}%` }} aria-hidden />
        </div>
        <div className="mt-2.5 flex flex-wrap justify-between gap-x-6 gap-y-1 text-[13px] text-ink-2">
          <span>
            {f.num(sold)} de {f.num(total)} vendidos
          </span>
          <span>
            Meta mínima: {f.num(target)} {sold >= target ? "(atingida)" : ""}
          </span>
        </div>
      </div>

      {o.remaining === 0n ? <Notice>Tudo vendido. Se alguém desistir no prazo, os tokens voltam à venda.</Notice> : p.unitPrice > o.price ? <Notice>O cofre já vale mais que o preço desta rodada. A compra volta na próxima.</Notice> : p.paused ? <Notice tone="warning">Compras novas em pausa. Desistir, receber e resgatar continuam funcionando.</Notice> : <Buy p={p} rules={rules} price={o.price} remaining={o.remaining} />}
    </div>
  );
}

/** Entre uma rodada e outra: o que aconteceu com a última e o que falta para a próxima. */
function Closed({ p, rules }: { p: Program; rules: Rules }) {
  const { f } = useT();
  const o = p.opening;

  const last = () => {
    if (!o) return "Nenhuma rodada abriu ainda.";
    const name = `A rodada ${o.id + 1}`;
    if (o.state === OPENING.failed) return `${name} não chegou à meta. Quem comprou recebe tudo de volta, e os tokens podem ser oferecidos de novo.`;
    if (o.state === OPENING.confirming) return `${name} chegou à meta. As entregas começam quando acabar o prazo de desistência de todos.`;
    return `${name} valeu. O que sobrou dela foi cancelado para sempre.`;
  };
  const coming = () => {
    const next = rules.tiers[p.currentTier];
    if (!next) return "Todas as faixas foram vendidas. Não haverá outras rodadas.";
    if (p.sharePrice < next.minSharePrice) return `A faixa ${p.currentTier + 1} só abre quando o cofre valer ${f.usdt(units(next.minSharePrice))} por token. Hoje vale ${f.usdt(units(p.sharePrice), 4)}.`;
    // rodada que passou do prazo está encerrada mesmo que ninguém a tenha fechado
    const opensAt = o ? (o.closedAt || o.openedAt + rules.maxRoundDuration) + rules.roundInterval : 0;
    return p.now < opensAt ? `A próxima rodada pode abrir a partir de ${f.date(opensAt * 1000, true)}.` : "A próxima rodada já pode abrir.";
  };

  return (
    <div className="space-y-2 p-5 text-[14px] text-ink-2">
      <p>{last()}</p>
      {/* enquanto a última espera o prazo de desistência, a próxima ainda não existe */}
      {o?.state !== OPENING.confirming && <p>{coming()}</p>}
    </div>
  );
}

function Buy({ p, rules, price, remaining }: { p: Program; rules: Rules; price: bigint; remaining: bigint }) {
  const { f } = useT();
  const { isConnected } = useConnection();
  const wrongNetwork = useWrongNetwork();
  const { data: h, refetch } = useHolding();
  const tx = useAferiTx();
  const [value, setValue] = useState("100");
  const c = aferiContracts()!;

  const tokens = parseEther(value || "0");
  const pay = splitPayment(tokens, price, p.unitPrice);
  // `room` zero também é o que o contrato responde a quem desistiu nesta rodada
  const gaveUp = h?.room === 0n && h.purchases.some((x) => x.status === 2 && x.opening === p.opening?.id);
  const issue = h ? buyIssue(tokens, { minPurchase: rules.minPurchase, remaining, room: h.room, price, balance: h.usdt }) : null;
  const message =
    issue === "remaining"
      ? `Só restam ${f.num(units(remaining))} tokens nesta rodada.`
      : issue === "minimum"
        ? `O mínimo por compra é ${f.num(units(rules.minPurchase))} AFERI.`
        : issue === "room"
          ? `Cada carteira compra até ${f.pct(rules.maxWalletPct, 0)} da rodada. Você ainda pode comprar ${f.num(units(h!.room))}.`
          : issue === "balance"
            ? "Falta USDT de teste nesta carteira."
            : null;
  const ready = isConnected && !wrongNetwork && h?.verified && h.usdt > 0n;

  async function buy() {
    // autorização exata: nunca sobra permissão para a venda gastar depois
    if (h!.allowance !== pay.total) {
      const ok = await tx.run("Autorização de USDT", { address: c.paymentToken, abi: erc20Abi, functionName: "approve", args: [c.sale, pay.total] }, pay.total);
      if (!ok) return;
    }
    await tx.run("Compra", { address: c.sale, abi: aferiSaleAbi, functionName: "buy", args: [tokens, pay.total] });
  }

  if (gaveUp) return <Notice>Esta carteira desistiu de uma compra nesta rodada. Ela volta a comprar na próxima.</Notice>;

  return (
    <div className="space-y-5 border-t border-line pt-5">
      <div>
        <label htmlFor="token-amount" className="text-[13px] font-medium text-ink-2">
          Quantidade de AFERI
        </label>
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <input
            id="token-amount"
            type="number"
            inputMode="numeric"
            min={units(rules.minPurchase)}
            step={1}
            value={value}
            disabled={tx.busy}
            aria-invalid={message ? true : undefined}
            aria-describedby={message ? "token-amount-issue" : undefined}
            onChange={(e) => setValue(e.target.value.replace(/\D/g, "").slice(0, 7))}
            className={cx("h-12 w-36 rounded-lg border bg-surface px-3 text-[18px] font-semibold text-ink outline-none focus:border-brand focus:ring-2 focus:ring-brand/15", message ? "border-warning/60" : "border-line-strong")}
          />
          {PICKS.map((n) => (
            <button
              key={n}
              type="button"
              disabled={tx.busy}
              aria-pressed={value === String(n)}
              onClick={() => setValue(String(n))}
              className={cx("h-9 rounded-lg border px-3 text-[13px] font-medium transition", value === String(n) ? "border-brand bg-brand-soft text-brand" : "border-line-strong text-ink-2 hover:text-ink")}
            >
              {f.num(n)}
            </button>
          ))}
        </div>
        {message && (
          <p id="token-amount-issue" className="mt-1.5 text-[13px] text-warning">
            {message}{" "}
            {issue === "balance" && (
              <Link href="/torneira" className="underline underline-offset-2">
                Pedir mais
              </Link>
            )}
          </p>
        )}
      </div>

      <dl className="space-y-2 rounded-xl border border-line bg-surface-2 p-4 text-[14px]">
        {[
          ["Você paga", pay.total, "font-semibold text-ink"],
          ["Vai para o cofre", pay.vault, "text-ink-2"],
          ["Fica com a Aferi", pay.aferi, "text-ink-2"],
        ].map(([label, v, tone]) => (
          <div key={label as string} className="flex justify-between gap-4">
            <dt className="text-muted">{label as string}</dt>
            <dd className={tone as string}>{f.usdt(units(v as bigint))}</dd>
          </div>
        ))}
      </dl>

      {ready ? (
        <div>
          <button className={cx(buttonClass.primary, "w-full py-3")} disabled={tx.busy || issue !== null || tokens === 0n} onClick={buy}>
            Comprar com USDT de teste
          </button>
          <p className="mt-2 text-[12px] text-muted">
            Duas confirmações na carteira: autorizar exatamente {f.usdt(units(pay.total))} e comprar. Depois você tem {duration(rules.withdrawalWindow)} para desistir e receber tudo de volta.
          </p>
        </div>
      ) : (
        <FaucetPanel onReceived={() => void refetch()} />
      )}
      <TxStatus state={tx.state} />
    </div>
  );
}
