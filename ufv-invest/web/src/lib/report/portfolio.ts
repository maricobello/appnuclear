/**
 * Relatório Consultivo de Performance da CARTEIRA (PDF) — mesma infraestrutura do relatório de
 * auditoria das usinas: fontes Geist, motor de layout, cabeçalho/rodapé e o JSON canônico anexado
 * com o SHA-256 nos metadados (verificável em /verificar).
 *
 * Determinístico: a data de emissão é `report.asOf`; mesma entrada → mesmos bytes.
 */
import { createHash } from "node:crypto";
import fontkit from "@pdf-lib/fontkit";
import { AFRelationship, PDFDocument, type RGB } from "pdf-lib";
import { REALIZED_NOTE, RISK_LABEL, shortAddress } from "@/lib/advisor/report";
import type { Advice, PerformanceBand, PortfolioReport } from "@/lib/advisor/types";
import { canonicalJson } from "./canonical";
import { hbars } from "./charts";
import { STATUS_LABEL } from "./context";
import { compactDate, displayUrl, fmtBRL, fmtDate, fmtDateTime, fmtNum, fmtPct, fmtPp, shortHash } from "./format";
import { drawLogo, loadFontBytes } from "./index";
import { Layout, type Cell, type Fonts, type Run } from "./layout";
import { C, PAGE } from "./theme";

export const PORTFOLIO_REPORT_TITLE = "Relatório Consultivo de Performance";
export const PORTFOLIO_ATTACHMENT_NAME = "dados-relatorio-carteira.json";

export interface RenderPortfolioOptions {
  /** URL pública do site, sem barra final */
  siteUrl: string;
}

/** JSON canônico do relatório (o que vai anexado) e o seu SHA-256. */
export function portfolioReportHash(report: PortfolioReport): { json: string; hash: string } {
  const json = canonicalJson(report);
  return { json, hash: createHash("sha256").update(json, "utf8").digest("hex") };
}

export function portfolioReportId(report: PortfolioReport, hash: string): string {
  const who = report.mode === "demo" ? "DEMO" : (report.holder ?? "").replace(/^0x/i, "").slice(0, 6).toUpperCase() || "CARTEIRA";
  return `RC-${who}-${compactDate(new Date(report.asOf))}-${hash.slice(0, 6).toUpperCase()}`;
}

const BAND_COLORS: Record<PerformanceBand, { fg: RGB; bg: RGB }> = {
  acima_p50: { fg: C.green, bg: C.greenSoft },
  entre_p90_p50: { fg: C.amberDark, bg: C.amberSoft },
  abaixo_p90: { fg: C.redStrong, bg: C.redSoft },
  sem_historico: { fg: C.muted, bg: C.panel },
};

const BAND_SHORT: Record<PerformanceBand, string> = {
  acima_p50: "≥ P50 (esperado)",
  entre_p90_p50: "Entre P90 e P50",
  abaixo_p90: "Abaixo do P90",
  sem_historico: "Sem histórico",
};

const ADVICE_STYLE: Record<Advice["level"], { accent: RGB; bg: RGB; tag: string }> = {
  alerta: { accent: C.redStrong, bg: C.redSoft, tag: "ALERTA" },
  atencao: { accent: C.amber, bg: C.amberSoft, tag: "ATENÇÃO" },
  info: { accent: C.navy, bg: C.panel, tag: "ORIENTAÇÃO" },
  positivo: { accent: C.green, bg: C.greenSoft, tag: "POSITIVO" },
};

export async function renderPortfolioReport(report: PortfolioReport, opts: RenderPortfolioOptions): Promise<{ bytes: Uint8Array; hash: string; reportId: string }> {
  const now = new Date(report.asOf);
  const siteUrl = (opts.siteUrl || "").replace(/\/+$/, "");
  const { json, hash } = portfolioReportHash(report);
  const reportId = portfolioReportId(report, hash);
  const demo = report.mode === "demo";

  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const fb = await loadFontBytes();
  const fonts: Fonts = {
    regular: await pdf.embedFont(fb.regular, { subset: true, features: { tnum: true } }),
    semibold: await pdf.embedFont(fb.semibold, { subset: true, features: { tnum: true } }),
    bold: await pdf.embedFont(fb.bold, { subset: true, features: { tnum: true } }),
    mono: await pdf.embedFont(fb.mono, { subset: true }),
  };

  pdf.setTitle(`${PORTFOLIO_REPORT_TITLE} — ${demo ? "carteira de demonstração" : `carteira ${shortAddress(report.holder)}`}`, { showInWindowTitleBar: true });
  pdf.setSubject(
    `${PORTFOLIO_REPORT_TITLE} da carteira de cotas de usinas solares: rendimentos, desempenho realizado × projetado (P50/P90), comparação com CDI, poupança, Tesouro e IPCA+, concentração, calendário e parecer.` +
      (demo ? " DEMONSTRAÇÃO com dados fictícios." : ""),
  );
  pdf.setAuthor("Aferi Capital");
  pdf.setCreator("Aferi Capital — assessor de performance da carteira");
  pdf.setProducer("Aferi Capital (pdf-lib)");
  pdf.setLanguage("pt-BR");
  // o primeiro hex de 64 caracteres das palavras-chave é o hash declarado (lido por /verificar)
  pdf.setKeywords([`sha256:${hash}`, "Aferi Capital", "relatório consultivo", "carteira", demo ? "demonstração" : "on-chain", reportId]);
  pdf.setCreationDate(now);
  pdf.setModificationDate(now);
  await pdf.attach(new TextEncoder().encode(json), PORTFOLIO_ATTACHMENT_NAME, {
    mimeType: "application/json",
    description: "Dados canônicos do relatório da carteira — SHA-256 = hash declarado nos metadados",
    creationDate: now,
    modificationDate: now,
    afRelationship: AFRelationship.Data,
  });

  const l = new Layout(pdf, fonts);
  renderCover(l, report, siteUrl, hash);
  renderPerformance(l, report);
  renderBenchmarks(l, report);
  renderRisk(l, report);
  renderCalendar(l, report);
  renderAdvice(l, report);
  renderDisclaimers(l, report);
  drawChrome(l, report, reportId, hash);
  return { bytes: await pdf.save(), hash, reportId };
}

// ─── capa + resumo executivo ────────────────────────────────────────────────────────────────

function renderCover(l: Layout, r: PortfolioReport, siteUrl: string, hash: string): void {
  l.addPage();
  const HERO_H = 150;
  l.rect(0, 0, PAGE.width, HERO_H, { fill: C.navy });
  l.rect(0, HERO_H, PAGE.width, 2.2, { fill: C.amber });
  const x = PAGE.marginX;
  l.text("RELATÓRIO CONSULTIVO DE PERFORMANCE  ·  CARTEIRA", x, 56, { font: "semibold", size: 7.4, color: C.amber });
  l.text("Sua carteira de usinas solares", x, 86, { font: "bold", size: 24, color: C.white });
  const who = r.mode === "demo" ? "Carteira de demonstração (dados fictícios)" : `Carteira ${r.holder ?? "—"}`;
  l.text(who, x, 106, { size: 9, color: C.heroText, width: l.width, truncate: true, font: r.mode === "demo" ? "regular" : "mono" });
  l.text(`Posição em ${fmtDate(r.asOf)}  ·  CDI ${fmtPct(r.market.cdiPct, 2)} a.a.  ·  Selic ${fmtPct(r.market.selicPct, 2)} a.a.`, x, 124, { size: 8, color: C.headerMuted });
  if (r.mode === "demo") l.chip("DEMONSTRAÇÃO · DADOS FICTÍCIOS", PAGE.width - PAGE.marginX, 46, C.navy, C.amber, 7, "right", 0);

  l.y = HERO_H + 22;
  const t = r.totals;
  const next = t.claimableBRL + t.next12mBRL;
  const realizedVs = t.realizedYieldPct !== null && t.yieldP50Pct !== null ? `P50: ${fmtPct(t.yieldP50Pct)} a.a.` : "Disponível após 2 meses de distribuições";
  l.tiles(
    [
      { label: "Valor investido", value: fmtBRL(t.investedBRL, 2), sub: `${fmtNum(t.cotas + t.pendingCotas)} cotas em ${fmtNum(t.plants)} ${t.plants === 1 ? "usina" : "usinas"}`, accent: C.navy },
      { label: "Rendimentos recebidos", value: fmtBRL(t.receivedBRL, 2), sub: t.claimableBRL > 0 ? `+ ${fmtBRL(t.claimableBRL)} disponíveis para saque` : "Distribuições já creditadas", accent: C.green, valueColor: C.green },
      { label: "A receber (12 meses)", value: fmtBRL(next, 2), sub: "Disponível agora + estimativa P50", accent: C.green },
      { label: "Yield realizado", value: t.realizedYieldPct === null ? "—" : `${fmtPct(t.realizedYieldPct)} a.a.`, sub: realizedVs, accent: C.amber },
      { label: "TIR projetada (P50)", value: t.projectedIrrPct === null ? "—" : `${fmtPct(t.projectedIrrPct)} a.a.`, sub: t.projectedIrrPct === null ? "Sem posições" : `${fmtPp(t.projectedIrrPct - r.market.cdiPct)} vs. CDI de hoje`, accent: C.amber },
      { label: "Concentração", value: r.plants.length ? RISK_LABEL[r.concentration.level] : "—", sub: r.concentration.topName ? `Maior posição: ${fmtPct(r.concentration.topWeightPct, 0)}` : "—", accent: C.navy, valueColor: r.concentration.level === "alta" ? C.redStrong : C.navy },
    ],
    { cols: 3, height: 62, gap: 8, valueSize: 16, after: 18 },
  );

  l.subTitle("Resumo executivo", { minSpace: 90 });
  l.bullets(r.summary.map((s) => [{ text: s }] as Run[]), { size: 9, gap: 4, lineHeight: 1.5 });
  l.gap(6);
  const top = r.advice.filter((a) => a.level === "alerta" || a.level === "atencao").slice(0, 2);
  if (top.length) {
    l.subTitle("Pontos de atenção", { minSpace: 70 });
    for (const a of top) adviceCallout(l, a);
  }
  integrityStrip(l, Math.max(l.y + 12, l.bottom - 62), siteUrl, hash);
}

// ─── desempenho por usina ───────────────────────────────────────────────────────────────────

function renderPerformance(l: Layout, r: PortfolioReport): void {
  l.addPage();
  l.sectionTitle(1, "Desempenho por usina", {
    lead: "Rendimento de caixa realizado (distribuições anualizadas ÷ valor investido) comparado com o projetado no cenário esperado (P50) e no conservador (P90, geração com 90 % de chance de ser superada).",
  });
  if (r.plants.length === 0) {
    l.paragraph("Nenhuma posição nesta carteira na data do relatório.", { color: C.muted });
    return;
  }
  const rows: Cell[][] = r.plants.map((p) => {
    const band = BAND_COLORS[p.band];
    return [
      { text: `${p.name}\n${p.municipio}/${p.uf} · ${STATUS_LABEL[p.status] ?? p.status}`, font: "semibold" },
      { text: fmtNum(p.cotas + p.pendingCotas) + (p.pendingCotas > 0 ? `\n(${fmtNum(p.pendingCotas)} em custódia)` : "") },
      fmtBRL(p.investedBRL, 0),
      { text: fmtBRL(p.receivedBRL, 2), color: C.green },
      fmtBRL(p.claimableBRL, 2),
      { text: p.realizedYieldPct === null ? "—" : fmtPct(p.realizedYieldPct), font: "semibold" },
      fmtPct(p.yieldP50Pct),
      p.yieldP90Pct === null ? "—" : fmtPct(p.yieldP90Pct),
      { text: BAND_SHORT[p.band], chip: band, align: "center", size: 7 },
    ];
  });
  const t = r.totals;
  l.table({
    columns: [
      { header: "Usina", width: 2.1 },
      { header: "Cotas", width: 0.75, align: "right" },
      { header: "Investido", width: 0.95, align: "right" },
      { header: "Recebido", width: 0.95, align: "right" },
      { header: "A sacar", width: 0.85, align: "right" },
      { header: "Realizado a.a.", width: 0.85, align: "right" },
      { header: "P50 a.a.", width: 0.7, align: "right" },
      { header: "P90 a.a.", width: 0.7, align: "right" },
      { header: "Situação", width: 1.35, align: "center" },
    ],
    rows,
    footerRows: [
      [
        "Carteira",
        fmtNum(t.cotas + t.pendingCotas),
        fmtBRL(t.investedBRL, 0),
        fmtBRL(t.receivedBRL, 2),
        fmtBRL(t.claimableBRL, 2),
        t.realizedYieldPct === null ? "—" : fmtPct(t.realizedYieldPct),
        t.yieldP50Pct === null ? "—" : fmtPct(t.yieldP50Pct),
        t.yieldP90Pct === null ? "—" : fmtPct(t.yieldP90Pct),
        "",
      ],
    ],
    size: 7.4,
    after: 6,
  });
  l.caption(
    "Yield de caixa ≠ TIR: as distribuições incluem a devolução gradual do capital ao longo do prazo. Usinas em implantação ainda não distribuem; o realizado exige ao menos dois meses de histórico. Valores brutos, antes de impostos do investidor.",
    { after: 14 },
  );

  // ── geração real × esperada ──
  l.subTitle("Geração de energia: real × esperada", { minSpace: 90, right: "MWh no período" });
  const gen = r.plants.filter((p) => p.generation);
  if (gen.length === 0) {
    l.paragraph("Ainda não há dado de geração para as usinas desta carteira (usinas em implantação ou sem medição publicada). A comparação aparece assim que houver o primeiro ano de operação com dado disponível.", { size: 8.4, color: C.muted, after: 6 });
  } else {
    l.table({
      columns: [
        { header: "Usina", width: 2.2 },
        { header: "Base do dado", width: 2.2 },
        { header: "Real (estimada)", width: 1.1, align: "right" },
        { header: "Esperada (P50)", width: 1.1, align: "right" },
        { header: "Desvio", width: 0.8, align: "right" },
      ],
      rows: gen.map((p) => {
        const g = p.generation!;
        return [
          { text: p.name, font: "semibold" },
          g.basis === "satelite" ? `Irradiação medida por satélite (NASA POWER), ${g.year}, ${g.months} ${g.months === 1 ? "mês" : "meses"}` : `Medidor da usina, ${g.year}`,
          fmtNum(g.actualMWh, 0),
          fmtNum(g.expectedMWh, 0),
          { text: `${g.deltaPct > 0 ? "+" : ""}${fmtPct(g.deltaPct)}`, color: g.deltaPct >= -5 ? C.green : g.deltaPct >= -10 ? C.amberDark : C.redStrong, font: "semibold" },
        ];
      }),
      size: 7.6,
      after: 4,
    });
    l.caption("Enquanto a telemetria das usinas não é publicada, a geração \"real\" é estimada aplicando a irradiação efetivamente medida por satélite ao modelo da usina; não é leitura do medidor.", { after: 8 });
  }
}

// ─── benchmarks ─────────────────────────────────────────────────────────────────────────────

function renderBenchmarks(l: Layout, r: PortfolioReport): void {
  l.sectionTitle(2, "Comparação com a renda fixa", {
    minSpace: 260,
    lead: "Taxa anual projetada da carteira (TIR no cenário P50) ao lado das alternativas de renda fixa com os dados de mercado de hoje.",
  });
  const rows = r.benchmarks.projected;
  const chartH = rows.length * 22;
  l.ensure(chartH + 6);
  hbars(
    l,
    { x: l.x0, y: l.y, w: l.width, h: chartH },
    rows.map((b) => ({ label: b.name, value: b.annualPct, color: b.key === "carteira" ? C.amber : b.key === "poupanca" ? C.subtle : C.navy2, valueLabel: `${fmtPct(b.annualPct, 2)} a.a.`, bold: b.key === "carteira" })),
  );
  l.y += chartH + 10;
  l.table({
    columns: [
      { header: "Alternativa", width: 1.9 },
      { header: "Taxa anual", width: 0.8, align: "right" },
      { header: "Carteira −", width: 0.8, align: "right" },
      { header: "Como foi calculado", width: 3.6 },
    ],
    rows: rows.map((b) => [
      { text: b.name, font: b.key === "carteira" ? "bold" : "semibold" },
      `${fmtPct(b.annualPct, 2)}`,
      b.diffPp === null ? { text: b.key === "carteira" ? "referência" : "—", color: C.muted } : { text: fmtPp(b.diffPp), color: b.diffPp >= 0 ? C.green : C.redStrong, font: "semibold" },
      { text: b.note, color: C.muted, size: 6.8 },
    ]),
    size: 7.4,
    after: 10,
  });

  const rc = r.benchmarks.realized;
  if (rc) {
    l.subTitle("No período: distribuições × juros da renda fixa", { minSpace: 110, right: `${fmtNum(rc.days)} dias desde o 1º aporte` });
    l.table({
      columns: [
        { header: "", width: 3 },
        { header: "Valor no período", width: 1.2, align: "right" },
      ],
      rows: [
        [{ text: "Distribuições recebidas + disponíveis (carteira, bruto)", font: "semibold" }, { text: fmtBRL(rc.portfolioBRL), font: "bold", color: C.green }],
        ["Juros de CDB 100 % do CDI sobre os mesmos aportes (bruto)", fmtBRL(rc.cdiGrossBRL)],
        ["Juros de CDB 100 % do CDI, líquido de IR (tabela regressiva)", fmtBRL(rc.cdiNetBRL)],
        ["Rendimento da poupança sobre os mesmos aportes", fmtBRL(rc.poupancaBRL)],
      ],
      noHeader: true,
      size: 7.8,
      after: 4,
    });
    l.caption(`${REALIZED_NOTE} Renda fixa calculada com a taxa de hoje em todo o período.`, { after: 8 });
  }
}

// ─── concentração e risco ───────────────────────────────────────────────────────────────────

function renderRisk(l: Layout, r: PortfolioReport): void {
  const c = r.concentration;
  l.sectionTitle(3, "Concentração e risco", {
    minSpace: 230,
    lead: "Quanto do seu dinheiro depende de uma única usina, de um único estado e de usinas ainda em obra — e o que as simulações dizem sobre o risco de render menos que o CDI.",
  });
  if (r.plants.length === 0) {
    l.paragraph("Sem posições para avaliar.", { color: C.muted });
    return;
  }
  l.tiles(
    [
      { label: "Nível de concentração", value: RISK_LABEL[c.level], sub: `HHI ${fmtNum(c.hhi, 2)} · ${fmtNum(c.effectiveN, 1)} posições efetivas`, accent: c.level === "alta" ? C.redStrong : c.level === "moderada" ? C.amber : C.green },
      { label: "Maior posição", value: fmtPct(c.topWeightPct, 0), sub: c.topName ?? "—", accent: C.navy },
      { label: "Em implantação", value: fmtPct(c.implantacaoPct, 0), sub: "Renda só após o comissionamento", accent: C.amber },
      { label: "Chance TIR < CDI", value: fmtPct(c.probIrrBelowCdiPct, 0), sub: `Monte Carlo · P10 de ${fmtPct(c.irrP10Pct)} a.a.`, accent: C.navy },
    ],
    { cols: 4, height: 58, gap: 8, valueSize: 15, after: 14 },
  );
  const plantRows = r.plants.map((p) => ({ label: p.name, sub: `${p.municipio}/${p.uf}`, value: p.weightPct, color: p.status === "implantacao" ? C.amber : C.navy2, valueLabel: fmtPct(p.weightPct, 1) }));
  const ufRows = c.byUf.map((u) => ({ label: `Estado: ${u.uf}`, value: u.weightPct, color: C.sky, valueLabel: fmtPct(u.weightPct, 1) }));
  const h = (plantRows.length + ufRows.length) * 20;
  l.subTitle("Participação no valor investido", { minSpace: h + 30, right: "âmbar = em implantação" });
  l.ensure(h + 6);
  hbars(l, { x: l.x0, y: l.y, w: l.width, h }, [...plantRows, ...ufRows]);
  l.y += h + 12;
}

// ─── calendário ─────────────────────────────────────────────────────────────────────────────

function renderCalendar(l: Layout, r: PortfolioReport): void {
  l.sectionTitle(4, "Calendário das próximas distribuições", {
    minSpace: 160,
    lead: `Estimativa no cenário P50 para as cotas já entregues. Total estimado para os próximos 12 meses: ${fmtBRL(r.totals.next12mBRL)}.`,
  });
  if (r.calendar.length === 0) {
    l.paragraph("Nenhuma distribuição prevista para esta carteira.", { color: C.muted, after: 6 });
    return;
  }
  const kind = { disponivel: "Disponível agora", estimada: "Estimada", inicio_previsto: "Início previsto" } as const;
  l.table({
    columns: [
      { header: "Data", width: 0.8 },
      { header: "Tipo", width: 0.95 },
      { header: "Valor", width: 0.9, align: "right" },
      { header: "Usinas", width: 2.2 },
      { header: "Observação", width: 2.6 },
    ],
    rows: r.calendar.map((c) => [
      fmtDate(c.date),
      { text: kind[c.kind], font: "semibold", color: c.kind === "disponivel" ? C.green : C.text },
      c.amountBRL === null ? "—" : fmtBRL(c.amountBRL),
      { text: c.plants.join(", "), size: 6.9 },
      { text: c.note, color: C.muted, size: 6.8 },
    ]),
    size: 7.4,
    after: 8,
  });
}

// ─── parecer ────────────────────────────────────────────────────────────────────────────────

function adviceCallout(l: Layout, a: Advice): void {
  const st = ADVICE_STYLE[a.level];
  const body: Run[][] = [[{ text: a.text }]];
  if (a.action) body.push([{ text: `→ ${a.action.label}`, font: "semibold", color: C.sky }]);
  l.callout(body, { title: `${st.tag} · ${a.title}`, accent: st.accent, bg: st.bg, size: 8.2, after: 6 });
}

function renderAdvice(l: Layout, r: PortfolioReport): void {
  l.sectionTitle(5, "Parecer do assessor", {
    minSpace: 160,
    lead: "Observações geradas por regras objetivas a partir dos números acima, em ordem de prioridade. Servem para orientar a sua análise — a decisão é sempre sua.",
  });
  for (const a of r.advice) adviceCallout(l, a);
}

// ─── avisos + integridade ───────────────────────────────────────────────────────────────────

function renderDisclaimers(l: Layout, r: PortfolioReport): void {
  l.gap(6);
  l.callout(
    r.disclaimers.map((d, i) => {
      const [lead, ...rest] = d.split(": ");
      return rest.length ? [{ text: `${lead}: `, font: "semibold" as const, color: i === 0 && r.mode === "demo" ? C.amberDark : C.navy }, { text: rest.join(": ") }] : [{ text: d }];
    }),
    { title: "AVISOS LEGAIS", accent: C.navy, bg: C.panel, size: 7.3, after: 10 },
  );
}

/** Faixa de integridade (hash completo + como verificar); `top` = posição desejada. */
function integrityStrip(l: Layout, top: number, siteUrl: string, hash: string): void {
  const h = 58;
  if (top + h > l.bottom) {
    l.addPage();
    top = l.y;
  }
  const x = l.x0;
  const w = l.width;
  l.rect(x, top, w, h, { fill: C.panel });
  l.rect(x, top, 3, h, { fill: C.navy });
  l.text("INTEGRIDADE DOS DADOS · SHA-256", x + 14, top + 15, { font: "semibold", size: 6.6, color: C.navy });
  l.text(hash, x + 14, top + 31, { font: "mono", size: 8, color: C.text, width: w - 28, truncate: true });
  const verify = `${siteUrl}/verificar`;
  l.text(`O JSON anexado (${PORTFOLIO_ATTACHMENT_NAME}) reproduz o hash acima; confira em ${displayUrl(verify)}.`, x + 14, top + 46, { size: 7.2, color: C.muted, width: w - 28, truncate: true });
  l.link(x, top, w, h, verify);
  l.y = top + h;
}

function drawChrome(l: Layout, r: PortfolioReport, reportId: string, hash: string): void {
  const total = l.pages.length;
  const who = r.mode === "demo" ? "Demonstração" : shortAddress(r.holder);
  l.pages.forEach((page, i) => {
    l.page = page;
    l.rect(0, 0, PAGE.width, PAGE.headerHeight, { fill: C.navy });
    if (i > 0) l.rect(0, PAGE.headerHeight, PAGE.width, 1.6, { fill: C.amber });
    const cy = PAGE.headerHeight / 2;
    drawLogo(l, PAGE.marginX, cy);
    l.text(`${PORTFOLIO_REPORT_TITLE} · ${who}`, PAGE.marginX + 90, cy + 2.6, { size: 7.2, color: C.headerMuted, align: "right", width: PAGE.width - 2 * PAGE.marginX - 90, truncate: true });
    const fy = PAGE.height - 30;
    l.line(PAGE.marginX, fy, PAGE.width - PAGE.marginX, fy, { color: C.border, width: 0.6 });
    l.text(`ID ${reportId}  ·  Emitido em ${fmtDateTime(r.asOf, true)}  ·  SHA-256 ${shortHash(hash)}`, PAGE.marginX, fy + 12, { size: 6.5, color: C.muted, width: PAGE.width - 2 * PAGE.marginX - 120, truncate: true });
    const label = `${i + 1} / ${total}`;
    const pw = l.textWidth(label, "semibold", 7.2);
    l.text(label, PAGE.width - PAGE.marginX - pw, fy + 12, { font: "semibold", size: 7.2, color: C.navy });
    if (r.mode === "demo") l.chip("DEMONSTRAÇÃO", PAGE.width - PAGE.marginX - pw - 8, fy + 5.2, C.amberDark, C.amberSoft, 5.8, "right", 0);
  });
}
