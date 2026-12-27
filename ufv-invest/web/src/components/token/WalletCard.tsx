"use client";

import { useState } from "react";
import { parseEther } from "viem";
import { TxStatus } from "@/components/invest/TxStatus";
import { buttonClass, Card, CardHeader, cx } from "@/components/ui";
import { useT } from "@/i18n/client";
import { minRedeem, redeemPreview } from "@/lib/aferi/model";
import { useAferiTx, useHolding, useProgram, useRules, type Holding, type Program, type Rules } from "@/lib/aferi/useAferi";
import { aferiTokenAbi, aferiVaultAbi } from "@/lib/web3/abi";
import { aferiContracts } from "@/lib/web3/deployments";
import { units } from "./units";

/** O que a carteira conectada tem: saldo, bônus e resgate. */
export function WalletCard() {
  const { data: p } = useProgram();
  const { data: rules } = useRules();
  const { data: h } = useHolding();
  return (
    <section aria-labelledby="token-wallet">
      <Card>
        <CardHeader id="token-wallet" title="Sua carteira" />
        {h && p && rules ? <Body h={h} p={p} rules={rules} /> : <p className="p-5 text-[14px] text-ink-2">Conecte uma carteira para ver seus tokens, o bônus e o resgate.</p>}
      </Card>
    </section>
  );
}

function Row({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 px-5 py-3.5">
      <dt className="text-[14px] text-ink-2">{label}</dt>
      <dd className="text-right">
        <div className="text-[17px] font-semibold text-ink">{value}</div>
        {hint && <div className="text-[12px] text-muted">{hint}</div>}
      </dd>
    </div>
  );
}

function Body({ h, p, rules }: { h: Holding; p: Program; rules: Rules }) {
  const { f } = useT();
  const amount = (v: bigint) => {
    const n = units(v);
    return f.num(n, Number.isInteger(n) ? 0 : 2);
  };
  return (
    <>
      <dl className="divide-y divide-line">
        <Row label="Dinheiro de teste" value={f.usdt(units(h.usdt))} />
        <Row label="Tokens" value={`${amount(h.tokens)} AFERI`} hint={h.tokens > 0n ? `valem ${f.usdt(units((h.tokens * p.sharePrice) / 10n ** 18n))} no cofre hoje` : undefined} />
      </dl>
      <Bonus h={h} />
      <Redeem h={h} p={p} rules={rules} />
    </>
  );
}

function Bonus({ h }: { h: Holding }) {
  const { f } = useT();
  const tx = useAferiTx();
  // abaixo de um centavo não vale a taxa da rede
  const ready = h.bonus >= 10n ** 16n;
  return (
    <div className="border-t border-line px-5 py-4">
      <div className="flex items-baseline justify-between gap-4">
        <h3 className="text-[14px] font-medium text-ink">Bônus pioneiro</h3>
        {ready && <span className="text-[17px] font-semibold text-ink">{f.usdt(units(h.bonus))}</span>}
      </div>
      <p className="mt-1 text-[13px] text-muted">
        {h.points === 0n && !ready ? "Só para quem compra na primeira rodada: uma parte da taxa da Aferi sobre a energia vendida." : ready ? "Vem da taxa da Aferi sobre a energia vendida." : "Nada a receber agora. Entra quando as usinas depositam receita."}
      </p>
      {ready && (
        <button className={cx(buttonClass.secondary, "mt-3 w-full")} disabled={tx.busy} onClick={() => void tx.run("Bônus", { address: aferiContracts()!.token, abi: aferiTokenAbi, functionName: "claimBonus" })}>
          Receber bônus
        </button>
      )}
      <TxStatus state={tx.state} />
    </div>
  );
}

function Redeem({ h, p, rules }: { h: Holding; p: Program; rules: Rules }) {
  const { f } = useT();
  const tx = useAferiTx();
  const [value, setValue] = useState("");
  const { opened, pausedUntil, available } = p.redemption;
  const max = h.tokens < available ? h.tokens : available;
  const tokens = parseEther(value || "0");
  const { amount, fee } = redeemPreview(tokens, p.sharePrice, rules.exitFeeBps);
  const closed = !opened ? "O resgate ainda não foi aberto." : p.now < pausedUntil ? `O resgate está em pausa de emergência até ${f.date(pausedUntil * 1000, true)}.` : null;
  const issue = tokens > h.tokens ? "Você não tem tantos tokens." : tokens > available ? `O cofre paga até ${f.num(Math.floor(units(available)))} tokens agora.` : null;

  return (
    <div className="border-t border-line px-5 py-4">
      <h3 className="text-[14px] font-medium text-ink">Resgatar</h3>
      <p className="mt-1 text-[13px] text-muted">
        Devolve tokens e recebe USDT do cofre, só com dinheiro que veio de energia. A taxa de saída de {f.pct(rules.exitFeeBps / 100, 0)} fica no cofre.
      </p>
      {closed ? (
        <p className="mt-3 text-[13px] text-ink-2">{closed}</p>
      ) : (
        h.tokens > 0n && (
          <form
            className="mt-3 space-y-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await tx.run("Resgate", { address: aferiContracts()!.vault, abi: aferiVaultAbi, functionName: "redeem", args: [tokens, minRedeem(amount)] })) setValue("");
            }}
          >
            <div className="flex gap-2">
              <input
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                max={Math.floor(units(max))}
                value={value}
                disabled={tx.busy}
                aria-label="Quantidade para resgatar"
                aria-invalid={issue ? true : undefined}
                aria-describedby="token-redeem-note"
                placeholder={`até ${f.num(Math.floor(units(max)))}`}
                onChange={(e) => setValue(e.target.value.replace(/\D/g, "").slice(0, 7))}
                className="h-11 min-w-0 flex-1 rounded-lg border border-line-strong bg-surface px-3 text-[15px] text-ink outline-none placeholder:text-muted focus:border-brand focus:ring-2 focus:ring-brand/15"
              />
              <button className={buttonClass.secondary} disabled={tx.busy || issue !== null || tokens === 0n}>
                Resgatar
              </button>
            </div>
            <p id="token-redeem-note" className={cx("text-[13px]", issue ? "text-warning" : "text-ink-2")}>
              {issue ?? (tokens > 0n ? `Você recebe ${f.usdt(units(amount))}. Taxa: ${f.usdt(units(fee))}.` : `O cofre paga até ${f.num(Math.floor(units(available)))} tokens agora.`)}
            </p>
          </form>
        )
      )}
      <TxStatus state={tx.state} />
    </div>
  );
}
