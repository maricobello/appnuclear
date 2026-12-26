import type { Metadata } from "next";
import Link from "@/components/Link";
import { PtOnlyNote } from "@/components/i18n/PtOnlyNote";
import { DeleteLeadButton, LeadsGate, OfferNoticeCard, type OfferPlantRow } from "@/components/admin/LeadsAdmin";
import { Badge, Card, CardHeader, Container, Notice, SectionTitle, Stat, buttonClass, cx } from "@/components/ui";
import { offeringWindow } from "@/components/plant/dashboard/kpis";
import { plants } from "@/data/plants";
import { dateBR, num } from "@/lib/fmt";
import { requireAdmin } from "@/lib/leads/admin";
import { applyFilters, filtersQuery, funnel, isLeadId, newestFirst, parseFilters, sourceOf, type Bucket, type LeadFilters } from "@/lib/leads/funnel";
import { mailerEnabled, teamAddresses } from "@/lib/leads/mailer";
import { getLeadStore, kvBinding } from "@/lib/leads/store";
import { LEAD_TIPOS, type LeadRecord, type LeadSummary } from "@/lib/leads/types";

export const metadata: Metadata = { title: "Leads", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const LIST_MAX = 200;
const TIPO_LABEL: Record<string, string> = { interesse: "Interesse", suporte: "Fale conosco", simulacao: "Simulação" };
const plantName = (slug: string) => plants.find((p) => p.slug === slug)?.name ?? slug;

/**
 * Painel de leads (interno, só em português, fora do menu e dos buscadores). Acesso: sessão SIWE de
 * carteira em ADMIN_WALLETS ou com papel administrativo no registro (lib/leads/admin.ts).
 */
export default async function LeadsPage({ searchParams }: PageProps<"/admin/leads">) {
  const sp = await searchParams;
  const auth = await requireAdmin();
  if (!auth.ok) {
    return (
      <Container className="py-10">
        <PtOnlyNote />
        <SectionTitle as="h1" eyebrow="Operação" title="Leads">
          Contatos de investidores captados pelos formulários do site.
        </SectionTitle>
        <div className="mt-8">
          <LeadsGate status={auth.status} />
        </div>
      </Container>
    );
  }

  const store = getLeadStore();
  const all = await store.list();
  const filters = parseFilters(sp);
  const rows = newestFirst(applyFilters(all, filters));
  const f = funnel(rows);
  const leadParam = Array.isArray(sp.lead) ? sp.lead[0] : sp.lead;
  const detail = isLeadId(leadParam) ? await store.get(leadParam) : null;
  const notices = await Promise.all(plants.map((p) => store.noticesSent(p.slug).catch(() => new Set<string>())));
  const offerRows: OfferPlantRow[] = plants
    .filter((p) => p.status !== "encerrada")
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      confirmados: all.filter((s) => s.confirmadoEm && s.usinas.includes(p.slug)).length,
      avisados: notices[plants.indexOf(p)].size,
      fase: offeringWindow(p.token.offeringStart, p.token.offeringEnd).phase,
    }));
  const origens = [...new Set(all.map((s) => s.origem).filter((o): o is string => Boolean(o)))].sort();
  const fontes = [...new Set(all.map(sourceOf))].sort();
  const kv = kvBinding() !== null;
  const q = filtersQuery(filters);

  return (
    <Container className="py-10">
      <PtOnlyNote />
      <SectionTitle as="h1" eyebrow="Operação" title="Leads">
        Contatos de investidores captados pelos formulários do site: funil, lista, exportação e aviso de abertura de oferta. São dados pessoais (LGPD): use só para responder ao
        pedido e avisar das ofertas.
      </SectionTitle>

      <div className="mt-6 flex flex-wrap gap-2 text-[12px]">
        <Badge tone={kv ? "good" : "warning"}>{kv ? "Base: Cloudflare KV" : "Base: memória da instância (não persiste)"}</Badge>
        <Badge tone={mailerEnabled() ? "good" : "warning"}>{mailerEnabled() ? "E-mail: ligado (Resend)" : "E-mail: desligado — confirmações pendentes"}</Badge>
        <Badge tone={teamAddresses().length ? "good" : "default"}>{teamAddresses().length ? "Aviso à equipe: ligado" : "Aviso à equipe: desligado"}</Badge>
        <Badge tone={process.env.LEADS_WEBHOOK_URL ? "good" : "default"}>{process.env.LEADS_WEBHOOK_URL ? "Webhook do CRM: ligado" : "Webhook do CRM: desligado"}</Badge>
      </div>
      {kv && <p className="mt-2 text-[12px] text-muted">A listagem do KV pode levar até 1 minuto para mostrar um cadastro ou confirmação recente.</p>}

      <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Stat label="Leads" value={num(f.leads)} />
        <Stat label="Confirmados" value={num(f.confirmados)} tone="good" />
        <Stat label="Taxa de confirmação" value={f.leads ? `${num((f.confirmados / f.leads) * 100, 0)}%` : "—"} />
        <Stat label="Confirmação por enviar" value={num(f.aguardandoEnvio)} hint="e-mail desligado ou falhou" />
        <Stat label="Pedidos" value={num(f.pedidos)} hint="envios de formulário" />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <BucketCard title="Por formulário (origem)" rows={f.porOrigem} />
        <BucketCard title="Por fonte (utm_source ou site de origem)" rows={f.porFonte} />
        <BucketCard title="Por usina" rows={f.porUsina} label={plantName} />
        <BucketCard title="Por tipo" rows={f.porTipo} label={(k) => TIPO_LABEL[k] ?? k} />
      </div>

      <Card className="mt-4" as="section">
        <CardHeader title="Novos e confirmados por dia" subtitle="Últimos 30 dias (horário de Brasília), com os filtros aplicados." />
        <DayBars rows={f.porDia} />
      </Card>

      <Card className="mt-8" as="section">
        <CardHeader title="Lista" subtitle={`${num(rows.length)} lead(s) com os filtros${rows.length > LIST_MAX ? ` — mostrando os ${LIST_MAX} mais recentes; o CSV traz todos` : ""}.`} />
        <FilterForm filters={filters} origens={origens} fontes={fontes} csvHref={`/api/admin/leads.csv${q}`} />
        <LeadTable rows={rows.slice(0, LIST_MAX)} query={q} />
      </Card>

      {detail && <LeadDetail lead={detail} back={`/admin/leads${q}`} />}
      {leadParam && !detail && (
        <div className="mt-6">
          <Notice tone="info">Lead não encontrado (excluído, expirado ou ainda não visível na listagem).</Notice>
        </div>
      )}

      <div className="mt-8 max-w-3xl">
        <OfferNoticeCard plants={offerRows} mailer={mailerEnabled()} />
      </div>

      <p className="mt-8 text-[12px] text-muted">
        Retenção: sem confirmação, o cadastro é apagado em 90 dias; confirmado, em 2 anos sem novo contato. Quem clica em “Excluir meus dados” num e-mail sai da base na
        hora. <Link href="/admin" className="underline">Voltar à administração</Link>
      </p>
    </Container>
  );
}

function BucketCard({ title, rows, label = (k) => k }: { title: string; rows: Bucket[]; label?: (k: string) => string }) {
  return (
    <Card as="section">
      <CardHeader title={title} />
      {rows.length ? (
        <table className="w-full text-[13px]">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wide text-muted">
              <th className="px-5 py-2 font-medium">Item</th>
              <th className="px-5 py-2 text-right font-medium">Leads</th>
              <th className="px-5 py-2 text-right font-medium">Confirmados</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 12).map((b) => (
              <tr key={b.key} className="border-t border-line">
                <td className="px-5 py-2 text-ink">{label(b.key)}</td>
                <td className="px-5 py-2 text-right tabular-nums text-ink-2">{num(b.leads)}</td>
                <td className="px-5 py-2 text-right tabular-nums text-ink-2">{num(b.confirmados)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="px-5 py-4 text-[13px] text-muted">Sem dados.</p>
      )}
    </Card>
  );
}

function DayBars({ rows }: { rows: { dia: string; novos: number; confirmados: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.novos));
  return (
    <div className="overflow-x-auto px-5 py-4" tabIndex={0} role="region" aria-label="Gráfico de leads por dia (role para o lado)">
      <div className="flex h-32 min-w-[600px] items-end gap-1" role="img" aria-label="Novos leads e confirmações por dia nos últimos 30 dias">
        {rows.map((r) => (
          <div key={r.dia} className="flex flex-1 flex-col items-center justify-end gap-0.5" title={`${r.dia.split("-").reverse().join("/")}: ${r.novos} novo(s), ${r.confirmados} confirmação(ões)`}>
            <div className="w-full rounded-t bg-brand/70" style={{ height: `${(r.novos / max) * 100}%` }} />
            <div className="w-full rounded-t bg-good/70" style={{ height: `${(Math.min(r.confirmados, max) / max) * 100}%` }} />
          </div>
        ))}
      </div>
      <p className="mt-2 text-[11px] text-muted">
        <span className="mr-1 inline-block size-2 rounded-sm bg-brand/70" /> novos · <span className="mx-1 inline-block size-2 rounded-sm bg-good/70" /> confirmações · de{" "}
        {rows[0]?.dia.split("-").reverse().join("/")} a {rows[rows.length - 1]?.dia.split("-").reverse().join("/")}
      </p>
    </div>
  );
}

const field = "mt-1 block w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-[13px] text-ink";

function FilterForm({ filters, origens, fontes, csvHref }: { filters: LeadFilters; origens: string[]; fontes: string[]; csvHref: string }) {
  return (
    <form method="get" className="grid gap-3 border-b border-line px-5 py-4 text-[12px] sm:grid-cols-3 lg:grid-cols-6">
      <label>
        <span className="text-muted">Tipo</span>
        <select name="tipo" defaultValue={filters.tipo ?? ""} className={field}>
          <option value="">Todos</option>
          {LEAD_TIPOS.map((t) => (
            <option key={t} value={t}>
              {TIPO_LABEL[t]}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span className="text-muted">Usina</span>
        <select name="usina" defaultValue={filters.usina ?? ""} className={field}>
          <option value="">Todas</option>
          {plants.map((p) => (
            <option key={p.slug} value={p.slug}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span className="text-muted">Origem</span>
        <select name="origem" defaultValue={filters.origem ?? ""} className={field}>
          <option value="">Todas</option>
          {origens.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span className="text-muted">Fonte</span>
        <select name="fonte" defaultValue={filters.fonte ?? ""} className={field}>
          <option value="">Todas</option>
          {fontes.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span className="text-muted">E-mail confirmado</span>
        <select name="confirmado" defaultValue={filters.confirmado ?? ""} className={field}>
          <option value="">Todos</option>
          <option value="sim">Sim</option>
          <option value="nao">Não</option>
        </select>
      </label>
      <div className="flex items-end gap-2">
        <button type="submit" className={cx(buttonClass.secondary, "px-3 py-2")}>
          Filtrar
        </button>
        <a href={csvHref} className={cx(buttonClass.outline)} download>
          CSV
        </a>
      </div>
    </form>
  );
}

function LeadTable({ rows, query }: { rows: LeadSummary[]; query: string }) {
  if (!rows.length) return <p className="px-5 py-6 text-[13px] text-muted">Nenhum lead com estes filtros.</p>;
  const link = (id: string) => `/admin/leads${query ? `${query}&` : "?"}lead=${id}`;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[860px] text-[13px]" data-testid="leads-table">
        <thead>
          <tr className="text-left text-[11px] uppercase tracking-wide text-muted">
            <th className="px-5 py-2 font-medium">Último envio</th>
            <th className="px-5 py-2 font-medium">E-mail</th>
            <th className="px-5 py-2 font-medium">Nome</th>
            <th className="px-5 py-2 font-medium">Usinas</th>
            <th className="px-5 py-2 font-medium">Tipos</th>
            <th className="px-5 py-2 font-medium">Origem · fonte</th>
            <th className="px-5 py-2 font-medium">Confirmado</th>
            <th className="px-5 py-2" />
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.id} className="border-t border-line align-top">
              <td className="whitespace-nowrap px-5 py-2 text-ink-2">{dateBR(s.atualizadoEm, true)}</td>
              <td className="px-5 py-2 font-mono text-[12px] text-ink">{s.email}</td>
              <td className="px-5 py-2 text-ink-2">{s.nome ?? "—"}</td>
              <td className="px-5 py-2 text-ink-2">{s.usinas.map(plantName).join(", ") || "—"}</td>
              <td className="px-5 py-2 text-ink-2">{s.tipos.map((t) => TIPO_LABEL[t] ?? t).join(", ")}</td>
              <td className="px-5 py-2 text-ink-2">
                {s.origem ?? "—"} · {sourceOf(s)}
              </td>
              <td className="whitespace-nowrap px-5 py-2">
                {s.confirmadoEm ? <Badge tone="good">{dateBR(s.confirmadoEm)}</Badge> : <Badge tone={s.emailConfirmacao === "enviado" ? "info" : "warning"}>{s.emailConfirmacao === "enviado" ? "aguardando" : "e-mail pendente"}</Badge>}
              </td>
              <td className="px-5 py-2 text-right">
                <Link href={link(s.id)} className="text-brand underline">
                  ver
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function LeadDetail({ lead, back }: { lead: LeadRecord; back: string }) {
  const a = lead.atribuicao;
  const facts: [string, string][] = [
    ["E-mail", lead.email],
    ["Nome", lead.nome ?? "—"],
    ["Telefone", lead.telefone ?? "—"],
    ["Idioma", lead.idioma],
    ["Criado em", dateBR(lead.criadoEm, true)],
    ["Último envio", dateBR(lead.atualizadoEm, true)],
    ["Autorização de contato", dateBR(lead.consentimentoEm, true)],
    ["E-mail confirmado", lead.confirmadoEm ? dateBR(lead.confirmadoEm, true) : "não"],
    ["E-mail de confirmação", `${lead.confirmacao.estado}${lead.confirmacao.envios ? ` (${lead.confirmacao.envios} envio(s))` : ""}`],
    ["Origem (primeiro formulário)", lead.origem ?? "—"],
    ["Primeiro toque", a ? [a.utm_source, a.utm_medium, a.utm_campaign].filter(Boolean).join(" / ") + (a.referrer ? ` (${a.referrer})` : "") || "—" : "—"],
    ["Usinas", lead.usinas.map(plantName).join(", ") || "—"],
    ["Pedidos", num(lead.totalPedidos)],
  ];
  return (
    <Card className="mt-6" as="section">
      <CardHeader title="Detalhe do lead" subtitle={`id ${lead.id}`} right={<Link href={back} className={buttonClass.ghost}>Fechar</Link>} />
      <dl className="grid gap-x-6 gap-y-2 px-5 py-4 text-[13px] sm:grid-cols-2">
        {facts.map(([k, v]) => (
          <div key={k}>
            <dt className="text-muted">{k}</dt>
            <dd className="text-ink">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="border-t border-line px-5 py-4">
        <h3 className="text-[13px] font-semibold text-ink">Últimos pedidos</h3>
        <ul className="mt-2 space-y-3 text-[13px]">
          {[...lead.pedidos].reverse().map((p) => (
            <li key={p.protocolo} className="rounded-lg border border-line p-3">
              <div className="flex flex-wrap gap-2 text-ink-2">
                <span className="font-mono text-ink">{p.protocolo}</span>
                <span>{dateBR(p.em, true)}</span>
                <span>{TIPO_LABEL[p.tipo] ?? p.tipo}</span>
                {p.usina && <span>{plantName(p.usina)}</span>}
                {p.cotas && <span>{num(p.cotas)} cota(s)</span>}
                {p.origem && <span>origem: {p.origem}</span>}
              </div>
              {p.mensagem && <p className="mt-2 whitespace-pre-wrap text-ink">{p.mensagem}</p>}
            </li>
          ))}
        </ul>
      </div>
      <DeleteLeadButton id={lead.id} back={back} />
    </Card>
  );
}
