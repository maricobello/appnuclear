"use client";

import Link from "@/components/Link";
import { useMemo, useState } from "react";
import { useConnection } from "wagmi";
import { AlertTriangle, ArrowRight, CalendarDays, CheckCircle2, Download, Info, Lightbulb, Loader2, ShieldCheck } from "lucide-react";
import {
  BAND_LABEL,
  REALIZED_NOTE,
  RISK_LABEL,
  buildPortfolioReport,
  type Advice,
  type AdvisorMarket,
  type AdvisorPlant,
  type PerformanceBand,
  type PortfolioReport,
} from "@/lib/advisor";
import { fmtBRL, fmtDate, fmtNum, fmtPct, fmtPp } from "@/lib/report/format";
import { track } from "@/lib/analytics";
import { useSiwe } from "@/components/wallet/useSiwe";
import { Badge, buttonClass, Card, CardHeader, cx, Notice, StatusChip } from "@/components/ui";
import { useT } from "@/i18n/client";
import { usePortfolio } from "./data";
import { RequireWallet } from "./Shell";

/**
 * Relatório Consultivo de Performance (página do portfólio). O cálculo é o mesmo do PDF
 * (lib/advisor, função pura); a página é exibida em português (com aviso nos demais idiomas).
 */

const BAND_TONE: Record<PerformanceBand, "good" | "warning" | "critical" | "default"> = {
  acima_p50: "good",
  entre_p90_p50: "warning",
  abaixo_p90: "critical",
  sem_historico: "default",
};

const ADVICE: Record<Advice["level"], { icon: typeof Info; cls: string; tag: string }> = {
  alerta: { icon: AlertTriangle, cls: "border-critical/35 bg-critical/5 [&_svg.lvl]:text-critical", tag: "Alerta" },
  atencao: { icon: AlertTriangle, cls: "border-warning/35 bg-warning/5 [&_svg.lvl]:text-warning", tag: "Atenção" },
  info: { icon: Lightbulb, cls: "border-series-1/30 bg-series-1/5 [&_svg.lvl]:text-info", tag: "Orientação" },
  positivo: { icon: CheckCircle2, cls: "border-good/30 bg-good/5 [&_svg.lvl]:text-good", tag: "Positivo" },
};

const pa = (v: number | null | undefined, d = 1) => (v === null || v === undefined || !Number.isFinite(v) ? "—" : `${fmtPct(v, d)} a.a.`);

function Kpi({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "good" | "warning" | "critical" }) {
  return (
    <div className="glass min-w-0 rounded-xl p-4">
      <div className="text-[12px] text-muted">{label}</div>
      <div className={cx("mt-1 text-[20px] font-semibold leading-tight tnum sm:text-[22px]", tone === "good" ? "text-good" : tone === "warning" ? "text-warning" : tone === "critical" ? "text-critical" : "text-ink")}>{value}</div>
      {hint && <div className="mt-0.5 text-[12px] text-muted">{hint}</div>}
    </div>
  );
}

/** Barra horizontal acessível (o valor também aparece em texto). */
function Bar({ label, sub, value, max, display, accent }: { label: string; sub?: string; value: number; max: number; display: string; accent?: boolean }) {
  const w = max > 0 ? Math.max(1, Math.min(100, (value / max) * 100)) : 0;
  return (
    <li className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-3 text-[13px] sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto]">
      <span className="min-w-0">
        <span className={cx("block truncate", accent ? "font-semibold text-ink" : "text-ink-2")}>{label}</span>
        {sub && <span className="block truncate text-[11px] text-muted">{sub}</span>}
      </span>
      <span className="h-2.5 rounded-full bg-surface-3" aria-hidden>
        <span className={cx("block h-full rounded-full", accent ? "bg-sun" : "bg-series-1/70")} style={{ width: `${w}%` }} />
      </span>
      <span className={cx("tnum", accent ? "font-semibold text-ink" : "font-semibold text-ink-2")}>{display}</span>
    </li>
  );
}

function DownloadButton({ demo }: { demo: boolean }) {
  const { d } = useT();
  const siwe = useSiwe();
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");
  const [msg, setMsg] = useState<string | null>(null);
  const needsSiwe = !demo && !siwe.isSignedIn;

  async function run() {
    setMsg(null);
    if (needsSiwe && !(await siwe.signIn())) return;
    setState("busy");
    try {
      const r = await fetch(`/api/usinas/carteira/relatorio${demo ? "?modo=demo" : ""}`, { credentials: "same-origin" });
      if (!r.ok) throw new Error(r.status === 401 ? d.rel.errAuth : r.status === 429 ? d.rel.errRate : d.rel.errGeneric);
      const blob = await r.blob();
      const name = /filename="([^"]+)"/.exec(r.headers.get("Content-Disposition") ?? "")?.[1] ?? "relatorio-carteira.pdf";
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setState("done");
      setMsg(d.rel.downloaded);
      track("report_download", { mode: demo ? "demo" : "onchain" });
    } catch (e) {
      setState("error");
      setMsg(e instanceof Error ? e.message : d.rel.errGeneric);
    }
  }

  return (
    <div className="flex flex-col items-stretch gap-1.5 sm:items-end">
      <button className={cx(buttonClass.primary, "py-3")} onClick={run} disabled={state === "busy" || siwe.status === "signing"} aria-busy={state === "busy"}>
        {state === "busy" || siwe.status === "signing" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Download className="size-4" aria-hidden />}
        {state === "busy" ? d.rel.downloading : needsSiwe ? d.rel.signIn : d.rel.download}
      </button>
      <p className={cx("max-w-sm text-[12px] sm:text-right", state === "error" ? "text-critical" : "text-muted")} role={state === "error" ? "alert" : "status"}>
        {msg ?? (demo ? d.rel.demoPdf : needsSiwe ? d.rel.signInHint : "")}
      </p>
    </div>
  );
}

function Body({ r }: { r: PortfolioReport }) {
  const t = r.totals;
  const c = r.concentration;
  const maxBench = Math.max(...r.benchmarks.projected.map((b) => b.annualPct), 1);
  const gen = r.plants.filter((p) => p.generation);

  return (
    <div className="space-y-5" lang="pt-BR">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Kpi label="Valor investido" value={fmtBRL(t.investedBRL)} hint={`${fmtNum(t.cotas + t.pendingCotas)} cotas · ${fmtNum(t.plants)} ${t.plants === 1 ? "usina" : "usinas"}`} />
        <Kpi label="Rendimentos recebidos" value={fmtBRL(t.receivedBRL)} hint={t.claimableBRL > 0 ? `+ ${fmtBRL(t.claimableBRL)} para sacar` : "Distribuições creditadas"} tone="good" />
        <Kpi label="A receber em 12 meses" value={fmtBRL(t.claimableBRL + t.next12mBRL)} hint="Disponível + estimativa P50" />
        <Kpi label="Yield realizado" value={pa(t.realizedYieldPct)} hint={t.yieldP50Pct !== null ? `Projetado (P50): ${pa(t.yieldP50Pct)}` : "Após 2 meses de distribuições"} />
        <Kpi label="TIR projetada (P50)" value={pa(t.projectedIrrPct)} hint={t.projectedIrrPct !== null ? `${fmtPp(t.projectedIrrPct - r.market.cdiPct)} vs. CDI hoje` : undefined} />
        <Kpi label="Concentração" value={r.plants.length ? RISK_LABEL[c.level] : "—"} hint={c.topName ? `Maior posição: ${fmtPct(c.topWeightPct, 0)}` : undefined} tone={c.level === "alta" ? "critical" : c.level === "moderada" ? "warning" : undefined} />
      </div>

      <Card as="section">
        <CardHeader id="rel-resumo" title="Resumo executivo" subtitle={`Posição em ${fmtDate(r.asOf)} · CDI ${fmtPct(r.market.cdiPct, 2)} a.a. · Selic ${fmtPct(r.market.selicPct, 2)} a.a.`} />
        <ul className="space-y-2.5 px-5 py-4 text-[14px] leading-relaxed text-ink-2">
          {r.summary.map((s) => (
            <li key={s} className="flex gap-2.5">
              <span className="mt-2 size-1.5 shrink-0 rounded-full bg-sun" aria-hidden />
              <span>{s}</span>
            </li>
          ))}
        </ul>
      </Card>

      <Card as="section" className="overflow-hidden">
        <CardHeader title="Parecer do assessor" subtitle="Observações por regras objetivas, em ordem de prioridade. A decisão é sempre sua." />
        <ul className="grid gap-3 p-4 sm:p-5 md:grid-cols-2">
          {r.advice.map((a) => {
            const st = ADVICE[a.level];
            return (
              <li key={a.id} className={cx("flex gap-3 rounded-xl border p-4", st.cls)}>
                <st.icon className="lvl mt-0.5 size-5 shrink-0" aria-hidden />
                <div className="min-w-0">
                  <p className="text-[12px] font-medium text-muted">{st.tag}</p>
                  <h3 className="text-[14px] font-semibold text-ink">{a.title}</h3>
                  <p className="mt-1 text-[13px] leading-relaxed text-ink-2">{a.text}</p>
                  {a.action && (
                    <Link href={a.action.href} className="mt-2 inline-flex items-center gap-1 text-[13px] font-semibold text-good hover:underline">
                      {a.action.label} <ArrowRight className="size-3.5" aria-hidden />
                    </Link>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </Card>

      {r.plants.length > 0 && (
        <Card as="section">
          <CardHeader title="Desempenho por usina" subtitle="Rendimento de caixa realizado (anualizado) × projetado nos cenários esperado (P50) e conservador (P90)." />
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Tabela do desempenho por usina">
            <table className="w-full min-w-[760px] text-[13px]">
              <caption className="sr-only">Desempenho realizado e projetado por usina</caption>
              <thead className="text-left text-[12px] text-muted">
                <tr className="border-b border-line">
                  <th scope="col" className="px-5 py-2.5 font-medium">Usina</th>
                  <th scope="col" className="py-2.5 text-right font-medium">Investido</th>
                  <th scope="col" className="py-2.5 text-right font-medium">Recebido</th>
                  <th scope="col" className="py-2.5 text-right font-medium">A sacar</th>
                  <th scope="col" className="py-2.5 text-right font-medium">Realizado</th>
                  <th scope="col" className="py-2.5 text-right font-medium">P50</th>
                  <th scope="col" className="py-2.5 text-right font-medium">P90</th>
                  <th scope="col" className="px-5 py-2.5 font-medium">Situação</th>
                </tr>
              </thead>
              <tbody className="tnum">
                {r.plants.map((p) => (
                  <tr key={p.slug} className="border-b border-line/60 last:border-0">
                    <th scope="row" className="px-5 py-3 text-left font-normal">
                      <Link href={`/usinas/${p.slug}`} className="font-medium text-ink hover:text-good">
                        {p.name}
                      </Link>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-muted">
                        {p.municipio} - {p.uf} · {fmtNum(p.cotas + p.pendingCotas)} cotas · {fmtPct(p.weightPct, 0)}
                        <StatusChip status={p.status} />
                      </div>
                    </th>
                    <td className="py-3 text-right">{fmtBRL(p.investedBRL, 0)}</td>
                    <td className="py-3 text-right text-good">{fmtBRL(p.receivedBRL)}</td>
                    <td className="py-3 text-right">{fmtBRL(p.claimableBRL)}</td>
                    <td className="py-3 text-right font-semibold text-ink">{pa(p.realizedYieldPct)}</td>
                    <td className="py-3 text-right">{pa(p.yieldP50Pct)}</td>
                    <td className="py-3 text-right">{pa(p.yieldP90Pct)}</td>
                    <td className="px-5 py-3">
                      <Badge tone={BAND_TONE[p.band]}>{BAND_LABEL[p.band]}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="border-t border-line px-5 py-3 text-[12px] text-muted">
            Yield de caixa não é TIR: as distribuições incluem a devolução gradual do capital. Usinas em implantação ainda não distribuem. Valores brutos, antes de impostos.
          </p>
        </Card>
      )}

      {r.plants.length > 0 && (
        <Card as="section">
          <CardHeader title="Geração de energia: real × esperada" subtitle="Base de toda a renda distribuída." />
          {gen.length === 0 ? (
            <p className="px-5 py-4 text-[13px] text-muted">Ainda não há dado de geração para as usinas desta carteira (em implantação ou sem medição publicada).</p>
          ) : (
            <ul className="divide-y divide-line">
              {gen.map((p) => {
                const g = p.generation!;
                return (
                  <li key={p.slug} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-5 py-3 text-[13px]">
                    <span className="min-w-0">
                      <span className="block font-medium text-ink">{p.name}</span>
                      <span className="block text-[11px] text-muted">
                        {g.basis === "satelite" ? `Irradiação medida por satélite (NASA POWER), ${g.year}, ${g.months} meses` : `Medidor da usina, ${g.year}`}
                      </span>
                    </span>
                    <span className="tnum text-ink-2">
                      {fmtNum(g.actualMWh, 0)} MWh × {fmtNum(g.expectedMWh, 0)} MWh esperados{" "}
                      <b className={cx("ml-1", g.deltaPct >= -5 ? "text-good" : g.deltaPct >= -10 ? "text-warning" : "text-critical")}>
                        {g.deltaPct > 0 ? "+" : ""}
                        {fmtPct(g.deltaPct)}
                      </b>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          {gen.length > 0 && <p className="border-t border-line px-5 py-3 text-[12px] text-muted">Enquanto a telemetria não é publicada, a geração “real” aplica a irradiação medida por satélite ao modelo da usina; não é leitura do medidor.</p>}
        </Card>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card as="section">
          <CardHeader title="Comparação com a renda fixa" subtitle="Taxa anual: TIR projetada da carteira × alternativas com os dados de mercado de hoje." />
          <ul className="space-y-3 px-5 py-4">
            {r.benchmarks.projected.map((b) => (
              <Bar key={b.key} label={b.name} value={b.annualPct} max={maxBench} display={fmtPct(b.annualPct, 2)} accent={b.key === "carteira"} sub={b.diffPp !== null ? `Carteira ${fmtPp(b.diffPp)}` : undefined} />
            ))}
          </ul>
          {r.benchmarks.realized && (
            <div className="border-t border-line px-5 py-4 text-[13px]">
              <h3 className="font-semibold text-ink">No período ({fmtNum(r.benchmarks.realized.days)} dias desde o 1º aporte)</h3>
              <dl className="mt-2 space-y-1.5 tnum">
                {(
                  [
                    ["Distribuições recebidas + disponíveis", r.benchmarks.realized.portfolioBRL, true],
                    ["Juros do CDI (bruto)", r.benchmarks.realized.cdiGrossBRL, false],
                    ["Juros do CDI, líquido de IR", r.benchmarks.realized.cdiNetBRL, false],
                    ["Rendimento da poupança", r.benchmarks.realized.poupancaBRL, false],
                  ] as const
                ).map(([k, v, hi]) => (
                  <div key={k} className="flex justify-between gap-4">
                    <dt className="text-ink-2">{k}</dt>
                    <dd className={cx("font-semibold", hi ? "text-good" : "text-ink")}>{fmtBRL(v)}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-2 text-[12px] text-muted">{REALIZED_NOTE}</p>
            </div>
          )}
        </Card>

        <Card as="section">
          <CardHeader title="Concentração e risco" subtitle={`Nível ${RISK_LABEL[c.level].toLowerCase()} · ${fmtNum(c.effectiveN, 1)} posições efetivas (HHI ${fmtNum(c.hhi, 2)})`} />
          {r.plants.length === 0 ? (
            <p className="px-5 py-4 text-[13px] text-muted">Sem posições para avaliar.</p>
          ) : (
            <div className="space-y-4 px-5 py-4">
              <ul className="space-y-3" aria-label="Participação no valor investido por usina">
                {r.plants.map((p) => (
                  <Bar key={p.slug} label={p.name} sub={`${p.uf}${p.status === "implantacao" ? " · em implantação" : ""}`} value={p.weightPct} max={100} display={fmtPct(p.weightPct, 0)} />
                ))}
              </ul>
              <dl className="grid grid-cols-2 gap-3 text-[13px]">
                <div className="rounded-lg bg-surface-2 p-3">
                  <dt className="text-[12px] text-muted">Em implantação</dt>
                  <dd className="text-[16px] font-semibold text-ink tnum">{fmtPct(c.implantacaoPct, 0)}</dd>
                </div>
                <div className="rounded-lg bg-surface-2 p-3">
                  <dt className="text-[12px] text-muted">Chance TIR &lt; CDI</dt>
                  <dd className="text-[16px] font-semibold text-ink tnum">{fmtPct(c.probIrrBelowCdiPct, 0)}</dd>
                </div>
                <div className="col-span-2 rounded-lg bg-surface-2 p-3">
                  <dt className="text-[12px] text-muted">Por estado</dt>
                  <dd className="text-ink-2">{c.byUf.map((u) => `${u.uf} ${fmtPct(u.weightPct, 0)}`).join(" · ")}</dd>
                </div>
              </dl>
            </div>
          )}
        </Card>
      </div>

      <Card as="section">
        <CardHeader title="Próximas distribuições" subtitle={`Estimativa P50 para as cotas já entregues · 12 meses: ${fmtBRL(t.next12mBRL)}`} />
        {r.calendar.length === 0 ? (
          <p className="px-5 py-4 text-[13px] text-muted">Nenhuma distribuição prevista.</p>
        ) : (
          <ol className="divide-y divide-line">
            {r.calendar.map((row, i) => (
              <li key={`${row.date}-${row.kind}-${i}`} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1 px-5 py-3 text-[13px]">
                <span className="flex min-w-0 items-start gap-3">
                  <CalendarDays className={cx("mt-0.5 size-4 shrink-0", row.kind === "disponivel" ? "text-good" : "text-muted")} aria-hidden />
                  <span className="min-w-0">
                    <span className="block font-medium text-ink">
                      {fmtDate(row.date)} · {row.kind === "disponivel" ? "Disponível agora" : row.kind === "estimada" ? "Estimada" : "Início previsto"}
                    </span>
                    <span className="block text-[12px] text-muted">
                      {row.plants.join(", ")} — {row.note}
                    </span>
                  </span>
                </span>
                <span className={cx("font-semibold tnum", row.kind === "disponivel" ? "text-good" : "text-ink")}>{row.amountBRL === null ? "—" : fmtBRL(row.amountBRL)}</span>
              </li>
            ))}
          </ol>
        )}
      </Card>

      <section aria-labelledby="rel-avisos" className="rounded-xl border border-line bg-surface-2/60 p-4 text-[12px] leading-relaxed text-muted">
        <h2 id="rel-avisos" className="flex items-center gap-1.5 text-[13px] font-semibold text-ink-2">
          <ShieldCheck className="size-4 text-good" aria-hidden /> Avisos legais
        </h2>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          {r.disclaimers.map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Inner({ plants, market }: { plants: AdvisorPlant[]; market: AdvisorMarket }) {
  const data = usePortfolio();
  const { address } = useConnection();
  const { d } = useT();
  const report = useMemo(
    () =>
      buildPortfolioReport({
        mode: data.mode,
        asOf: data.asOf,
        holder: data.mode === "onchain" ? (address ?? null) : null,
        positions: data.positions.map((p) => ({ slug: p.slug, cotas: p.cotas, pendingCotas: p.pendingCotas, investedBRL: p.investedBRL, receivedBRL: p.receivedBRL, claimableBRL: p.claimableBRL })),
        txs: data.txs.map((x) => ({ at: x.at, kind: x.kind, slug: x.slug, amountBRL: x.amountBRL, cotas: x.cotas })),
        plants,
        market,
      }),
    [data.mode, data.asOf, data.positions, data.txs, address, plants, market],
  );

  return (
    <>
      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="font-display text-[28px] leading-tight text-ink">{d.rel.title}</h1>
          <p className="text-[13px] text-muted">{d.rel.sub}</p>
        </div>
        <DownloadButton demo={data.mode === "demo"} />
      </div>
      {data.loading && report.plants.length === 0 ? (
        <div className="glass flex items-center gap-2 rounded-[var(--radius)] p-6 text-[14px] text-muted" role="status">
          <Loader2 className="size-4 animate-spin" aria-hidden /> {d.rel.loading}
        </div>
      ) : (
        <Body r={report} />
      )}
    </>
  );
}

export function ReportPage({ plants, market }: { plants: AdvisorPlant[]; market: AdvisorMarket | null }) {
  return (
    <RequireWallet>
      {market ? (
        <Inner plants={plants} market={market} />
      ) : (
        <Notice tone="warning" title="Dados de mercado indisponíveis">
          Não foi possível carregar os dados das usinas agora. Tente novamente em instantes.
        </Notice>
      )}
    </RequireWallet>
  );
}
