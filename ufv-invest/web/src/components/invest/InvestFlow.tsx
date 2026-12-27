"use client";

import Link from "@/components/Link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { formatUnits, type Address } from "viem";
import { useBytecode, useConnection, useReadContracts, useSwitchChain } from "wagmi";
import { ExternalLink, History, Loader2, Users } from "lucide-react";
import { erc20Abi, identityRegistryAbi, mockUsdtAbi, offeringAbi, plantTokenAbi } from "@/lib/web3/abi";
import { chainName, explorerUrl, IS_TESTNET, NETWORKS, TARGET_CHAIN_ID } from "@/lib/web3/chains";
import { plantContracts } from "@/lib/web3/deployments";
import { useWrongNetwork } from "@/lib/web3/useNetwork";
import { useMounted, useNowSec } from "@/lib/useNow";
import { shortAddr } from "@/lib/fmt";
import { cotasBand, track } from "@/lib/analytics";
import { useT } from "@/i18n/client";
import { Badge, buttonClass, Card, CardHeader, cx, Notice } from "@/components/ui";
import { ConnectButton } from "@/components/wallet/ConnectButton";
import { FaucetPanel } from "@/components/wallet/FaucetPanel";
import { KycForm } from "@/components/wallet/KycForm";
import { useSiwe } from "@/components/wallet/useSiwe";
import { InterestButton } from "@/components/aferi/InterestDialog";
import { TxStatus } from "./TxStatus";
import { amountIssue, parseCotas, suggestedCotas } from "@/lib/invest/amount";
import { checkWiring, type ExpectedContracts } from "@/lib/invest/guard";
import { gasCostWei, TYPICAL_GAS } from "@/lib/invest/gas";
import { clearFlow, loadFlow, saveFlow, worthResuming } from "@/lib/invest/persist";
import { currentStep, type InvestStep } from "@/lib/invest/steps";
import { useGasQuote, useSafeTx, useStepTracking, type SafeTxParams } from "@/lib/invest/hooks";
import { useUsdtBrl } from "@/lib/invest/useUsdtBrl";
import { AmountPicker } from "./AmountPicker";
import { Receipt, type ReceiptData } from "./Receipt";
import { SecurityCard } from "./SecurityCard";
import { StepList, StepProgress, type GasQuotes } from "./StepList";
import { TxPreview } from "./TxPreview";

export interface InvestFlowProps {
  slug: string;
  symbol: string;
  cotaPriceBRL: number;
  cotaPriceUSDT: number;
  minCotas: number;
  monthlyPerCotaBRL: number;
  /** cotação da análise: vale até chegar a de agora (useUsdtBrl) */
  usdtBrl: number;
  /** nome da usina (formulário de interesse do modo demonstração) */
  name?: string;
  /** rentabilidade PROJETADA a.a. (%) para o resumo do valor */
  irrPct?: number;
  /** quantidade vinda do link (ex.: ?cotas=10 da caixa "Investir"); tem prioridade sobre o salvo */
  initialCotas?: number;
  /** conteúdo extra da coluna lateral (documentos, "antes de investir"…) */
  aside?: ReactNode;
}

const TYPICAL: GasQuotes = {
  approve: gasCostWei(TYPICAL_GAS.approve, NETWORKS[TARGET_CHAIN_ID].gasPriceWei),
  commit: gasCostWei(TYPICAL_GAS.commit, NETWORKS[TARGET_CHAIN_ID].gasPriceWei),
};

/**
 * Fluxo de investimento em etapas: conectar → rede → login (SIWE) → KYC → valor → aprovação exata
 * de USDT → aporte → recibo. Na rede de teste da Aferi a torneira faz o papel do login e do KYC. Sem
 * contratos publicados (deployments.json vazio para a rede alvo) vira o modo demonstração: simulação do
 * valor + captura de interesse.
 */
export function InvestFlow(p: InvestFlowProps) {
  const c = plantContracts(p.slug);
  const mode = c?.offering && c.paymentToken && c.identityRegistry ? "onchain" : "demo";
  useEffect(() => {
    track("invest_view", { slug: p.slug, mode });
  }, [p.slug, mode]);
  if (!c || !c.offering || !c.paymentToken || !c.identityRegistry) return <DemoFlow {...p} />;
  const expected: ExpectedContracts = { chainId: c.chainId, offering: c.offering, token: c.token, paymentToken: c.paymentToken, identityRegistry: c.identityRegistry, paymentTokenDecimals: c.paymentTokenDecimals };
  return <LiveFlow {...p} expected={expected} decimals={c.paymentTokenDecimals} />;
}

/** Quantidade de cotas com recuperação de abandono (localStorage, só cotas + etapa). */
function useCotasState(slug: string, suggested: number, initial?: number) {
  const mounted = useMounted();
  const fromUrl = initial && initial > 0 ? Math.floor(initial) : undefined;
  const saved = useMemo(() => (mounted && !fromUrl ? loadFlow(slug) : null), [mounted, slug, fromUrl]);
  const [edited, setEdited] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const value = edited ?? String(fromUrl ?? saved?.cotas ?? suggested);
  const resumed = !dismissed && edited === null && worthResuming(saved, suggested) ? saved : null;
  useEffect(() => {
    if (resumed) track("invest_resume", { slug, faixa: cotasBand(resumed.cotas), tipo: resumed.step });
    // só na primeira leitura do salvo
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved]);
  const reset = () => {
    clearFlow(slug);
    setDismissed(true);
    setEdited(String(suggested));
  };
  return { value, setValue: setEdited, resumed, reset, mounted };
}

function ResumeNotice({ cotas, onReset }: { cotas: string; onReset: () => void }) {
  const { d, t } = useT();
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-series-2/30 bg-series-2/5 px-4 py-2.5 text-[13px] text-ink-2" role="status">
      <span className="flex items-center gap-2">
        <History className="size-4 shrink-0 text-info" aria-hidden />
        {t(d.ix.resume, { n: cotas })}
      </span>
      <button type="button" className="text-[12px] font-medium text-ink underline-offset-2 hover:underline" onClick={onReset}>
        {d.ix.resumeReset}
      </button>
    </div>
  );
}

/** Esqueleto comum: etapas à esquerda (desktop) e segurança/documentos abaixo; conteúdo à direita. */
function Layout({ steps, main, side }: { steps: ReactNode; main: ReactNode; side: ReactNode }) {
  return (
    <div className="grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)] lg:grid-rows-[auto_1fr]">
      <aside className="hidden lg:col-start-1 lg:row-start-1 lg:block">{steps}</aside>
      <div className="min-w-0 space-y-4 lg:col-start-2 lg:row-span-2 lg:row-start-1">{main}</div>
      <div className="min-w-0 space-y-4 lg:col-start-1 lg:row-start-2">{side}</div>
    </div>
  );
}

// ─── Modo demonstração (contratos ainda não publicados) ────────────────────────────────────────

function DemoFlow(p: InvestFlowProps) {
  const { d, t, f } = useT();
  const suggested = suggestedCotas({ minCotas: p.minCotas, cotaPriceBRL: p.cotaPriceBRL });
  const st = useCotasState(p.slug, suggested, p.initialCotas);
  const cotas = parseCotas(st.value);
  const issue = amountIssue({ cotas, minCotas: p.minCotas });
  useEffect(() => {
    if (st.mounted && cotas > 0) saveFlow(p.slug, { cotas, step: "amount" });
  }, [st.mounted, p.slug, cotas]);
  useStepTracking(p.slug, "amount", st.mounted);

  const steps = (
    <Card className="p-5">
      <h2 className="text-[15px] font-semibold text-ink">{d.ix.stepsTitle}</h2>
      <StepList current={null} gas={TYPICAL} className="mt-4" />
    </Card>
  );
  const main = (
    <>
      <StepProgress current="amount" gas={TYPICAL} demo />
      {st.resumed && <ResumeNotice cotas={t(d.ix.amt.many, { n: f.num(st.resumed.cotas) })} onReset={st.reset} />}
      <Card>
        <CardHeader title={d.inv.card} subtitle={t(d.inv.cardSub, { s: p.symbol, c: chainName })} right={<Badge tone="info">{d.ix.demo.badge}</Badge>} />
        <div className="space-y-4 p-5 text-[14px]">
          <Notice tone="info" title={t(d.ix.demo.title, { c: chainName })}>
            {d.ix.demo.text}
          </Notice>
          <AmountPicker
            slug={p.slug}
            value={st.value}
            onChange={st.setValue}
            minCotas={p.minCotas}
            cotaPriceBRL={p.cotaPriceBRL}
            monthlyPerCotaBRL={p.monthlyPerCotaBRL}
            irrPct={p.irrPct}
            label={t(d.ip.cotasLabel, { min: f.num(p.minCotas), max: "" })}
            issue={issue && issue !== "zero" ? t(d.ix.amt.issue[issue], { n: f.num(p.minCotas) }) : issue === "zero" ? d.ix.amt.issue.zero : null}
          />
          <dl className="space-y-1 rounded-xl border border-line bg-surface-2 p-3 text-[13px]">
            <div className="flex justify-between">
              <dt className="text-muted">{d.ip.total}</dt>
              <dd className="font-semibold tnum">{f.brl(cotas * p.cotaPriceBRL, 0)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted">{d.ip.equiv}</dt>
              <dd className="tnum">≈ {f.usdt(cotas * p.cotaPriceUSDT)}</dd>
            </div>
          </dl>
          <InterestButton
            usina={{ slug: p.slug, name: p.name ?? p.symbol }}
            cotas={cotas > 0 ? cotas : undefined}
            source="investir-demo"
            label={d.ix.demo.cta}
            className={cx(buttonClass.primary, "w-full py-3 text-[15px]")}
          />
          <p className="text-[12px] text-muted">{d.ix.demo.after}</p>
        </div>
      </Card>
    </>
  );
  return <Layout steps={steps} main={main} side={<><SecurityCard contracts={null} />{p.aside}</>} />;
}

// ─── Fluxo real (contratos publicados na rede alvo) ────────────────────────────────────────────

const ZERO = "0x0000000000000000000000000000000000000000" as const;

function LiveFlow(p: InvestFlowProps & { expected: ExpectedContracts; decimals: number }) {
  const { expected: x, decimals: dec, slug } = p;
  const { d: L, t, f } = useT();
  const ip = L.ip;
  const { brl, num, usdt, date: dateBR } = f;
  const { address, isConnected } = useConnection();
  const wrongNetwork = useWrongNetwork();
  const switchChain = useSwitchChain();
  const siwe = useSiwe();
  const tx = useSafeTx(x, slug);
  const now = useNowSec();
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const suggested = suggestedCotas({ minCotas: p.minCotas, cotaPriceBRL: p.cotaPriceBRL });
  const st = useCotasState(slug, suggested, p.initialCotas);
  const me = address ?? ZERO;
  const off = x.offering;

  const reads = useReadContracts({
    allowFailure: true,
    query: { refetchInterval: 20_000 },
    contracts: [
      { address: off, abi: offeringAbi, functionName: "state", chainId: TARGET_CHAIN_ID },
      { address: off, abi: offeringAbi, functionName: "pricePerCota", chainId: TARGET_CHAIN_ID },
      { address: off, abi: offeringAbi, functionName: "minCotas", chainId: TARGET_CHAIN_ID },
      { address: off, abi: offeringAbi, functionName: "maxCotasPerInvestor", chainId: TARGET_CHAIN_ID },
      { address: off, abi: offeringAbi, functionName: "cotasSold", chainId: TARGET_CHAIN_ID },
      { address: off, abi: offeringAbi, functionName: "hardCapCotas", chainId: TARGET_CHAIN_ID },
      { address: off, abi: offeringAbi, functionName: "softCapCotas", chainId: TARGET_CHAIN_ID },
      { address: off, abi: offeringAbi, functionName: "startTime", chainId: TARGET_CHAIN_ID },
      { address: off, abi: offeringAbi, functionName: "endTime", chainId: TARGET_CHAIN_ID },
      { address: off, abi: offeringAbi, functionName: "commitmentOf", args: [me], chainId: TARGET_CHAIN_ID },
      { address: off, abi: offeringAbi, functionName: "withdrawableOf", args: [me], chainId: TARGET_CHAIN_ID },
      { address: x.identityRegistry, abi: identityRegistryAbi, functionName: "isVerified", args: [me], chainId: TARGET_CHAIN_ID },
      { address: x.paymentToken, abi: erc20Abi, functionName: "balanceOf", args: [me], chainId: TARGET_CHAIN_ID },
      { address: x.paymentToken, abi: erc20Abi, functionName: "allowance", args: [me, off], chainId: TARGET_CHAIN_ID },
      { address: x.token, abi: plantTokenAbi, functionName: "balanceOf", args: [me], chainId: TARGET_CHAIN_ID },
      { address: off, abi: offeringAbi, functionName: "hasWithdrawn", args: [me], chainId: TARGET_CHAIN_ID },
      // fiação da oferta (conferida contra o deployments.json) e trava de pausa
      { address: off, abi: offeringAbi, functionName: "token", chainId: TARGET_CHAIN_ID },
      { address: off, abi: offeringAbi, functionName: "paymentToken", chainId: TARGET_CHAIN_ID },
      { address: off, abi: offeringAbi, functionName: "identityRegistry", chainId: TARGET_CHAIN_ID },
      { address: off, abi: offeringAbi, functionName: "paused", chainId: TARGET_CHAIN_ID },
      { address: off, abi: offeringAbi, functionName: "investorCount", chainId: TARGET_CHAIN_ID },
      { address: x.paymentToken, abi: erc20Abi, functionName: "decimals", chainId: TARGET_CHAIN_ID },
    ],
  });
  const code = useBytecode({ address: off, chainId: TARGET_CHAIN_ID, query: { staleTime: 300_000 } });

  const data = reads.data;
  const v = <T,>(i: number) => (data?.[i]?.status === "success" ? (data[i].result as T) : undefined);
  const state = v<number>(0);
  const price = v<bigint>(1);
  const minCotas = Number(v<bigint>(2) ?? BigInt(p.minCotas));
  const maxPerInvestor = v<bigint>(3);
  const sold = v<bigint>(4) ?? 0n;
  const hardCap = v<bigint>(5);
  const softCap = v<bigint>(6);
  const start = v<bigint>(7);
  const end = v<bigint>(8);
  const commitment = v<readonly [bigint, bigint, bigint, boolean, boolean]>(9);
  const withdrawable = v<readonly [bigint, bigint, bigint]>(10);
  const verified = isConnected ? v<boolean>(11) : undefined;
  const balance = isConnected ? v<bigint>(12) : undefined;
  const allowance = isConnected ? v<bigint>(13) : undefined;
  const tokenBalance = isConnected ? v<bigint>(14) : undefined;
  const withdrewBefore = isConnected ? v<boolean>(15) === true : false;
  const paused = v<boolean>(19) === true;
  const investorCount = v<bigint>(20);

  const wiring = checkWiring(x, {
    token: v<Address>(16),
    paymentToken: v<Address>(17),
    identityRegistry: v<Address>(18),
    paymentTokenDecimals: v<number>(21) !== undefined ? Number(v<number>(21)) : undefined,
    hasCode: code.isSuccess ? Boolean(code.data && code.data !== "0x") : undefined,
  });
  const blocked = wiring.status === "mismatch";
  const blockedReason = blocked ? wiring.issues[0] : undefined;
  useEffect(() => {
    if (blockedReason) track("invest_blocked", { slug, tipo: blockedReason });
  }, [slug, blockedReason]);

  const cotas = parseCotas(st.value);
  const cost = price !== undefined ? price * BigInt(cotas) : undefined;
  const myCotas = commitment ? Number(commitment[0]) : 0;
  const myPaid = commitment?.[1] ?? 0n;
  const settled = commitment?.[3] ?? false;
  const refunded = commitment?.[4] ?? false;
  const wCotas = withdrawable ? Number(withdrawable[0]) : 0;
  const wAmount = withdrawable?.[1] ?? 0n;
  const wDeadline = withdrawable ? Number(withdrawable[2]) : 0;
  const canWithdraw = wCotas > 0 && now <= wDeadline && (state === 1 || state === 2 || state === 3);
  const remaining = hardCap !== undefined ? Number(hardCap - sold) : undefined;

  const issue = amountIssue({ cotas, minCotas, maxPerInvestor: maxPerInvestor ? Number(maxPerInvestor) : undefined, alreadyCommitted: myCotas, remaining, balance, cost });
  const amountOk = issue === null && cost !== undefined && balance !== undefined && cost > 0n;
  // allowance IGUAL ao custo: se sobrou autorização maior (aporte anterior, valor reduzido), a etapa reaprova
  // no valor exato — approve substitui o valor, então nunca fica sobra para a oferta
  const approved = allowance !== undefined && cost !== undefined && cost > 0n && allowance === cost;
  const step: InvestStep = currentStep({ connected: isConnected, wrongNetwork, signedIn: siwe.isSignedIn, verified, amountOk, approved, committed: receipt !== null });
  const open = state === 1 && !paused && !withdrewBefore && !blocked;
  useStepTracking(slug, step, open && st.mounted);
  useEffect(() => {
    if (st.mounted && open && cotas > 0 && step !== "receipt") saveFlow(slug, { cotas, step });
  }, [st.mounted, open, slug, cotas, step]);

  const approveParams: SafeTxParams | null = cost !== undefined && cost > 0n ? { address: x.paymentToken, abi: erc20Abi, functionName: "approve", args: [off, cost] } : null;
  const commitParams: SafeTxParams | null = cotas > 0 ? { address: off, abi: offeringAbi, functionName: "commit", args: [BigInt(cotas)] } : null;
  const approveGas = useGasQuote("approve", step === "approve" ? approveParams : null, address);
  const commitGas = useGasQuote("commit", step === "commit" ? commitParams : null, address);
  const gas: GasQuotes = { approve: approveGas.wei, commit: commitGas.wei };

  const after = () => reads.refetch();
  const fmtU = (val?: bigint) => (val === undefined ? "—" : usdt(Number(formatUnits(val, dec))));
  const progress = hardCap ? Number((sold * 10000n) / hardCap) / 100 : 0;
  const softPct = hardCap && softCap ? Number((softCap * 10000n) / hardCap) / 100 : 0;

  const issueText = (() => {
    if (!issue || !isConnected) return null;
    if (issue === "zero") return L.ix.amt.issue.zero;
    const n = issue === "belowMin" ? minCotas : issue === "aboveCap" ? Number(maxPerInvestor ?? 0n) : issue === "soldOut" ? (remaining ?? 0) : 0;
    return t(L.ix.amt.issue[issue], { n: num(n) });
  })();

  async function approve() {
    if (!approveParams || cost === undefined) return;
    track("invest_start", { slug, faixa: cotasBand(cotas), tipo: "approve" });
    if (await tx.run(ip.lbl.approve, "approve", approveParams, cost)) after();
  }
  async function commit() {
    if (!commitParams || cost === undefined) return;
    track("invest_start", { slug, faixa: cotasBand(cotas), tipo: "commit" });
    const r = await tx.run(ip.lbl.invest, "commit", commitParams);
    if (r) {
      track("invest_success", { slug, faixa: cotasBand(cotas) });
      setReceipt({ cotas, paid: fmtU(cost), hash: r.transactionHash, block: r.blockNumber });
      clearFlow(slug);
      after();
    }
  }

  // preço da cota em reais a partir do preço on-chain (os atalhos batem com o "Equivalente")
  const usdtBrl = useUsdtBrl(p.usdtBrl);
  const cotaBRL = price !== undefined && usdtBrl > 0 ? Number(formatUnits(price, dec)) * usdtBrl : p.cotaPriceBRL;
  const picker = (
    <AmountPicker
      slug={slug}
      value={st.value}
      onChange={st.setValue}
      minCotas={minCotas}
      maxCotas={maxPerInvestor ? Math.max(minCotas, Number(maxPerInvestor) - myCotas) : undefined}
      cotaPriceBRL={cotaBRL}
      monthlyPerCotaBRL={p.monthlyPerCotaBRL}
      irrPct={p.irrPct}
      disabled={tx.busy}
      issue={issueText}
      label={t(ip.cotasLabel, { min: num(minCotas), max: maxPerInvestor ? t(ip.cotasMax, { n: num(Number(maxPerInvestor)) }) : "" })}
    />
  );
  const checkout = (
    <div className="space-y-4">
      {picker}
      <dl className="space-y-1 rounded-xl border border-line bg-surface-2 p-3 text-[13px]">
        <div className="flex justify-between">
          <dt className="text-muted">{ip.total}</dt>
          <dd className="font-semibold tnum">{fmtU(cost)}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-muted">{ip.equiv}</dt>
          <dd className="tnum">≈ {brl(cost !== undefined ? Number(formatUnits(cost, dec)) * usdtBrl : undefined)}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-muted">{ip.balance}</dt>
          <dd className={cx("tnum", issue === "balance" && "text-warning")}>{fmtU(balance)}</dd>
        </div>
      </dl>

      {IS_TESTNET && balance !== undefined && cost !== undefined && balance < cost && (
        <div className="space-y-1">
          <button className={cx(buttonClass.secondary, "w-full")} disabled={tx.busy} onClick={async () => (await tx.run(ip.lbl.faucet, "faucet", { address: x.paymentToken, abi: mockUsdtAbi, functionName: "faucet" })) && after()}>
            {ip.faucet}
          </button>
          {TARGET_CHAIN_ID === 97 && (
            <a href="https://www.bnbchain.org/en/testnet-faucet" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[12px] text-muted underline-offset-2 hover:text-ink hover:underline">
              {L.ix.amt.gasFaucet} <ExternalLink className="size-3" aria-hidden />
            </a>
          )}
        </div>
      )}

      {step === "commit" && cost !== undefined ? (
        <TxPreview
          title={L.ix.pv.title2}
          contractLabel={L.ix.pv.offering}
          contract={off}
          verified={wiring.status === "ok"}
          action={L.ix.s.commit.d}
          pay={fmtU(cost)}
          get={t(L.ix.pv.getV, { n: num(cotas), s: p.symbol })}
          gasWei={gas.commit!}
        >
          <button className={cx(buttonClass.primary, "mt-3 w-full py-3 text-[15px]")} disabled={tx.busy || wiring.status !== "ok"} onClick={commit}>
            {ip.step2}
            {t(ip.investN, { n: num(cotas) })}
          </button>
        </TxPreview>
      ) : step === "approve" && cost !== undefined ? (
        <TxPreview
          title={L.ix.pv.title1}
          contractLabel={L.ix.pv.usdt}
          contract={x.paymentToken}
          verified={wiring.status === "ok"}
          action={t(L.ix.pv.approveAction, { v: fmtU(cost) })}
          pay={undefined}
          gasWei={gas.approve!}
        >
          <p className="mt-2 text-[12px] text-muted">
            {t(ip.step1, { v: fmtU(cost) })}{" "}
            <a className="font-mono underline-offset-2 hover:underline" href={explorerUrl("address", off)} target="_blank" rel="noopener noreferrer">
              {shortAddr(off)}
            </a>
            {ip.noUnlimited}
          </p>
          <button className={cx(buttonClass.primary, "mt-3 w-full py-3 text-[15px]")} disabled={tx.busy || wiring.status !== "ok"} onClick={approve}>
            {t(ip.approve, { v: fmtU(cost) })}
          </button>
        </TxPreview>
      ) : (
        <button className={cx(buttonClass.primary, "w-full py-3 text-[15px]")} disabled>
          {cost !== undefined && cost > 0n ? t(ip.approve, { v: fmtU(cost) }) : ip.loading}
        </button>
      )}
      <p className="text-[12px] text-muted">{ip.custody}</p>
    </div>
  );

  const stepBody = (() => {
    switch (step) {
      case "connect":
        return (
          <div className="space-y-4">
            {picker}
            <p className="text-ink-2">{L.ix.s.connect.d}</p>
            <ConnectButton full />
            <p className="text-[12px] text-muted">{L.ix.connectNote}</p>
          </div>
        );
      case "network":
        return (
          <div className="space-y-3">
            <p className="text-ink-2">{t(L.ix.s.network.d, { c: chainName })}</p>
            <button className={cx(buttonClass.primary, "w-full")} disabled={switchChain.isPending} onClick={() => switchChain.mutate({ chainId: TARGET_CHAIN_ID })}>
              {switchChain.isPending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
              {t(L.wal.switchTo, { c: chainName })}
            </button>
            <p className="text-[12px] text-muted">{L.ix.s.network.why}</p>
          </div>
        );
      case "siwe":
        if (verified === undefined) return <Loading text={L.ix.loadingKyc} />;
        return (
          <div className="space-y-3">
            <p className="text-ink-2">{L.ix.siweNote}</p>
            <button className={cx(buttonClass.primary, "w-full")} disabled={siwe.status === "signing"} onClick={() => siwe.signIn()}>
              {siwe.status === "signing" ? L.wal.signing : L.ix.siweBtn}
            </button>
            {siwe.error && (
              <p className="text-[13px] text-critical" role="alert">
                {siwe.error}
              </p>
            )}
          </div>
        );
      case "kyc":
        if (verified === undefined) return <Loading text={L.ix.loadingKyc} />;
        return (
          <div className="space-y-3">
            <Notice tone="warning" title={ip.kycTitle}>
              {ip.kycText} {L.ix.s.kyc.why}
            </Notice>
            <KycForm verifiedOnChain={false} onApproved={after} />
          </div>
        );
      case "faucet":
        if (verified === undefined) return <Loading text={L.ix.loadingKyc} />;
        return <FaucetPanel onReceived={after} />;
      case "receipt":
        return null;
      default:
        return checkout;
    }
  })();

  const body = receipt ? (
    <Receipt
      slug={slug}
      data={receipt}
      withdrawUntil={wDeadline > 0 ? dateBR(wDeadline * 1000, true) : undefined}
      onMore={() => {
        setReceipt(null);
        tx.reset();
      }}
    />
  ) : blocked ? (
    <Notice tone="critical" title={L.ix.sec.blockedTitle}>
      {L.ix.sec.blockedText}
    </Notice>
  ) : state === undefined ? (
    <Loading text={ip.loading} />
  ) : state === 0 ? (
    <Notice tone="info">{t(ip.opensAt, { d: start ? dateBR(Number(start) * 1000, true) : "—" })}</Notice>
  ) : state === 1 ? (
    paused ? (
      <Notice tone="warning">{L.tx.e.EnforcedPause}</Notice>
    ) : withdrewBefore ? (
      <Notice tone="info" title={ip.withdrew}>
        {ip.withdrewText}
      </Notice>
    ) : (
      stepBody
    )
  ) : state === 2 ? (
    <Notice tone="good">{ip.reached}</Notice>
  ) : state === 4 ? (
    <Notice tone="good">
      {ip.closedIn}{" "}
      <Link href="/portfolio" className="font-medium underline-offset-2 hover:underline">
        {ip.yourWallet}
      </Link>
      .
    </Notice>
  ) : (
    <Notice tone="warning">
      {state === 3 ? ip.failed : ip.cancelled}
      {ip.refundAll}
    </Notice>
  );

  const flowActive = open && !receipt;
  const steps = (
    <Card className="p-5">
      <h2 className="text-[15px] font-semibold text-ink">{L.ix.stepsTitle}</h2>
      <StepList current={flowActive || receipt ? step : null} gas={gas} className="mt-4" />
    </Card>
  );

  const main = (
    <>
      {(flowActive || receipt) && <StepProgress current={step} gas={gas} />}
      {flowActive && st.resumed && <ResumeNotice cotas={t(L.ix.amt.many, { n: num(st.resumed.cotas) })} onReset={st.reset} />}
      <Card>
        <CardHeader
          title={flowActive ? L.ix.s[step].t : L.inv.card}
          subtitle={t(L.inv.cardSub, { s: p.symbol, c: chainName })}
          right={<Badge tone={state === 1 ? "brand" : state === 4 ? "good" : state === 3 || state === 5 ? "critical" : "default"}>{state !== undefined ? ip.state[String(state) as "0"] : ip.loading}</Badge>}
        />
        <div className="p-5 text-[14px]">
          <div>
            <div className="flex flex-wrap justify-between gap-2 text-[13px]">
              <span className="text-ink-2">{t(ip.soldOf, { a: num(Number(sold)), b: hardCap ? num(Number(hardCap)) : "—" })}</span>
              <span className="flex items-center gap-3 text-muted">
                {investorCount !== undefined && investorCount > 0n && (
                  <span className="inline-flex items-center gap-1 tnum">
                    <Users className="size-3.5" aria-hidden />
                    {t(investorCount === 1n ? L.ix.proof1 : L.ix.proof, { n: num(Number(investorCount)), p: num(progress, 1) })}
                  </span>
                )}
                <a href={explorerUrl("address", off)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-mono text-[12px] hover:text-ink">
                  {shortAddr(off)} <ExternalLink className="size-3" aria-hidden />
                </a>
              </span>
            </div>
            <div className="relative mt-2 h-2 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label={ip.soldAria}>
              <div className="h-full rounded-full bg-brand" style={{ width: `${Math.min(100, progress)}%` }} />
              {softPct > 0 && <div className="absolute top-0 h-full w-0.5 bg-ink-2" style={{ left: `${softPct}%` }} title={ip.softCap} />}
            </div>
            <div className="mt-1 flex justify-between text-[12px] text-muted">
              <span>{t(ip.softCapN, { n: softCap ? num(Number(softCap)) : "—" })}</span>
              <span>
                {start ? dateBR(Number(start) * 1000) : "—"} → {end ? dateBR(Number(end) * 1000) : "—"}
              </span>
            </div>
          </div>
          <div className="mt-5">{body}</div>
          <TxStatus state={tx.state} />
        </div>
      </Card>

      {/* Posição do investidor: reserva, cotas na carteira, desistência, recebimento, reembolso */}
      {isConnected && !blocked && (myCotas > 0 || (tokenBalance ?? 0n) > 0n) && (
        <Card className="p-5 text-[13px]">
          {myCotas > 0 && (
            <div className="flex justify-between">
              <span className="text-muted">{ip.reserve}</span>
              <span className="tnum">{t(ip.reserveV, { n: num(myCotas), v: fmtU(myPaid) })}</span>
            </div>
          )}
          {(tokenBalance ?? 0n) > 0n && (
            <div className="mt-1 flex justify-between">
              <span className="text-muted">{ip.inWallet}</span>
              <span className="tnum">
                {num(Number(tokenBalance))} {p.symbol}
              </span>
            </div>
          )}
          {canWithdraw && (
            <>
              <p className="mt-2 text-[12px] text-muted">
                {t(ip.withdrawText, { n: num(wCotas), v: fmtU(wAmount), d: dateBR(wDeadline * 1000, true) })}
                {wCotas < myCotas && ip.withdrawOlder}
                {ip.withdrawNoRe}
              </p>
              <button
                className={cx(buttonClass.secondary, "mt-2 w-full")}
                disabled={tx.busy || wiring.status !== "ok"}
                onClick={async () => {
                  if (await tx.run(ip.lbl.withdraw, "withdraw", { address: off, abi: offeringAbi, functionName: "withdraw" })) {
                    setReceipt(null);
                    after();
                  }
                }}
              >
                {t(ip.withdrawBtn, { v: fmtU(wAmount) })}
              </button>
            </>
          )}
          {state === 4 && myCotas > 0 && !settled && (
            <button className={cx(buttonClass.primary, "mt-3 w-full")} disabled={tx.busy || wiring.status !== "ok"} onClick={async () => (await tx.run(ip.lbl.claim, "claim", { address: off, abi: offeringAbi, functionName: "claimTokens" })) && after()}>
              {t(ip.claimBtn, { n: num(myCotas) })}
            </button>
          )}
          {(state === 3 || state === 5) && myCotas > 0 && !refunded && (
            <button className={cx(buttonClass.primary, "mt-3 w-full")} disabled={tx.busy || wiring.status !== "ok"} onClick={async () => (await tx.run(ip.lbl.refund, "refund", { address: off, abi: offeringAbi, functionName: "refund" })) && after()}>
              {t(ip.refundBtn, { v: fmtU(myPaid) })}
            </button>
          )}
        </Card>
      )}
    </>
  );

  return <Layout steps={steps} main={main} side={<><SecurityCard contracts={x} wiring={wiring} />{p.aside}</>} />;
}

function Loading({ text }: { text: string }) {
  return (
    <div className="flex items-center gap-2 text-[13px] text-muted" role="status">
      <Loader2 className="size-4 animate-spin" aria-hidden /> {text}
    </div>
  );
}
