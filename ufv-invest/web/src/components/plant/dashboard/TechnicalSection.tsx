import { ChevronDown } from "lucide-react";
import { Card, SourceDot } from "@/components/ui";
import { IrradianceChart } from "@/components/plant/Charts";
import { brl, dateBR, MONTHS, num, pct } from "@/lib/fmt";
import { getT } from "@/i18n/server";
import type { PlantAnalysis } from "@/lib/types";
import { DashSection } from "./Section";

function dms(v: number, pos: string, neg: string) {
  const a = Math.abs(v);
  const d = Math.floor(a);
  const m = Math.floor((a - d) * 60);
  const s = ((a - d) * 60 - m) * 60;
  return `${d}°${String(m).padStart(2, "0")}′${s.toFixed(1).replace(".", ",")}″ ${v >= 0 ? pos : neg}`;
}

/**
 * Dados técnicos e método (conteúdo detalhado em português, marcado com lang="pt-BR"): projeto,
 * local e recurso solar, fontes consultadas, premissas econômicas e método do modelo.
 */
export async function TechnicalSection({ a, index }: { a: PlantAnalysis; index: string }) {
  const { locale, d } = await getT();
  const { plant, generation: g, finance: f, resource, location } = a;
  const t = plant.tech;
  return (
    <DashSection id="tecnico" index={index} title={d.pd.nav.tecnico} lead={d.pd.tec.lead}>
      {locale !== "pt" && <p className="mb-4 rounded-lg bg-surface-2 px-3 py-2 text-[13px] text-ink-2">{d.pg.fullPtNote}</p>}
      <div lang="pt-BR">
      <div className="space-y-6">
        <Card>
          <div className="border-b border-line px-5 py-4">
            <h3 className="text-[15px] font-semibold text-ink">Projeto técnico</h3>
            <p className="mt-0.5 text-[13px] text-muted">Equipamentos, orientação e perdas do sistema</p>
          </div>
          <div className="grid gap-6 p-5 md:grid-cols-2">
            <dl className="space-y-3 text-[14px]">
              {(
                [
                  ["Módulos", `${num(t.module.count)} × ${t.module.model} · ${pct(t.module.efficiencyPct)} · γ ${num(t.module.gammaPmaxPctPerC, 2)}%/°C`],
                  ["Inversores", `${t.inverter.count} × ${t.inverter.model} · ${pct(t.inverter.euroEfficiencyPct)} (europeia)`],
                  ["Potência", `${num(t.dcKWp)} kWp (CC) · ${num(t.acKW)} kW (CA) · razão ${num(t.dcKWp / t.acKW, 2)}`],
                  ["Estrutura", t.mounting === "fixed" ? `Fixa, inclinação ${t.tiltDeg}°, voltada ao Norte · albedo ${num(t.albedo, 2)}` : `Seguidor de um eixo N-S, ±${t.trackerMaxAngleDeg ?? 55}° · albedo ${num(t.albedo, 2)}`],
                  ["Degradação", `${pct(t.degradation.firstYearPct)} no 1º ano, depois ${pct(t.degradation.annualPct, 2)}/ano`],
                  ["Modalidade", `${t.modalidade === "geracao-compartilhada" ? "Geração compartilhada (GD — Lei 14.300/2022)" : t.modalidade} · acesso solicitado em ${plant.finance.accessRequestYear}`],
                  ["Comissionamento", dateBR(t.commissioning)],
                  ["Área", `${num(t.landAreaHa, 1)} ha`],
                ] as const
              ).map(([k, v]) => (
                <div key={k}>
                  <dt className="text-[12px] text-muted">{k}</dt>
                  <dd className="text-ink">{v}</dd>
                </div>
              ))}
            </dl>
            <div className="overflow-x-auto">
              <table className="w-full text-[13px] tnum">
                <caption className="mb-2 text-left text-[13px] font-medium text-ink-2">Cascata de perdas (ano 1)</caption>
                <thead className="text-muted">
                  <tr className="border-b border-line">
                    <th className="py-1.5 text-left font-medium">Etapa</th>
                    <th className="py-1.5 text-right font-medium">Δ</th>
                    <th className="py-1.5 text-right font-medium">MWh</th>
                  </tr>
                </thead>
                <tbody>
                  {g.lossWaterfall.map((l) => (
                    <tr key={l.label} className="border-b border-line/50">
                      <td className="py-1.5 pr-2">{l.label}</td>
                      <td className={`py-1.5 text-right ${l.pct < 0 ? "text-good" : l.pct > 0 ? "text-ink-2" : "text-muted"}`}>{l.pct === 0 ? "—" : pct(-l.pct, 1, true)}</td>
                      <td className="py-1.5 text-right">{num(l.energyMWhAfter)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </Card>

        <Card>
          <div className="border-b border-line px-5 py-4">
            <h3 className="text-[15px] font-semibold text-ink">Local e recurso solar</h3>
            <p className="mt-0.5 text-[13px] text-muted">Dados do município (IBGE) e climatologia de satélite (NASA POWER)</p>
          </div>
          <div className="grid gap-6 p-5 md:grid-cols-2">
            <div>
              <IrradianceChart ghi={resource.monthly.ghiKWhM2Day} />
              <p className="mt-2 text-[13px] text-muted">
                Irradiação anual {num(resource.annualGhiKWhM2)} kWh/m² · variabilidade interanual {pct(resource.interannualCvPct)}
                {resource.annualSeries?.length ? ` (${resource.annualSeries.length} anos)` : ""}.
              </p>
            </div>
            <dl className="grid grid-cols-2 content-start gap-x-4 gap-y-3 text-[14px]">
              <div>
                <dt className="text-[12px] text-muted">Município</dt>
                <dd>
                  {location.municipio}/{location.uf}
                </dd>
              </div>
              <div>
                <dt className="text-[12px] text-muted">Código IBGE</dt>
                <dd className="tnum">{location.ibgeCode}</dd>
              </div>
              {location.regiaoImediata && (
                <div>
                  <dt className="text-[12px] text-muted">Região imediata</dt>
                  <dd>{location.regiaoImediata}</dd>
                </div>
              )}
              {location.populacao != null && (
                <div>
                  <dt className="text-[12px] text-muted">População{location.populacaoAno ? ` (${location.populacaoAno})` : ""}</dt>
                  <dd className="tnum">{num(location.populacao)}</dd>
                </div>
              )}
              {location.pibPerCapitaBRL != null && (
                <div>
                  <dt className="text-[12px] text-muted">PIB per capita{location.pibAno ? ` (${location.pibAno})` : ""}</dt>
                  <dd className="tnum">{brl(location.pibPerCapitaBRL, 0)}</dd>
                </div>
              )}
              <div>
                <dt className="text-[12px] text-muted">Coordenadas</dt>
                <dd className="tnum text-[13px]">
                  {dms(plant.location.lat, "N", "S")}
                  <br />
                  {dms(plant.location.lon, "L", "O")}
                </dd>
              </div>
              {location.elevationM != null && (
                <div>
                  <dt className="text-[12px] text-muted">Altitude</dt>
                  <dd className="tnum">{num(location.elevationM)} m</dd>
                </div>
              )}
              <div>
                <dt className="text-[12px] text-muted">Distribuidora</dt>
                <dd>
                  {plant.location.distribuidora} · {plant.location.submercado}
                </dd>
              </div>
            </dl>
          </div>
          {/* tabela larga: no celular rola na horizontal, então a área precisa receber foco pelo teclado */}
          <div className="overflow-x-auto border-t border-line px-5 py-4" tabIndex={0} role="region" aria-label="Tabela mensal: irradiação, temperatura e geração">
            <table className="w-full min-w-[640px] text-[12px] tnum">
              <thead className="text-muted">
                <tr>
                  <th className="py-1 text-left font-medium">Mês</th>
                  {MONTHS.map((m) => (
                    <th key={m} className="py-1 text-right font-medium">
                      {m}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="py-1 text-muted">GHI kWh/m²/dia</td>
                  {resource.monthly.ghiKWhM2Day.map((v, i) => (
                    <td key={i} className="py-1 text-right">
                      {num(v, 2)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-1 text-muted">Temp. média °C</td>
                  {resource.monthly.tempC.map((v, i) => (
                    <td key={i} className="py-1 text-right">
                      {num(v, 1)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-1 text-muted">Geração MWh</td>
                  {g.monthly.map((m) => (
                    <td key={m.month} className="py-1 text-right">
                      {num(m.energyMWh)}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </Card>

        <details className="glass group rounded-[var(--radius)]">
          <summary className="flex cursor-pointer list-none items-start justify-between gap-3 px-5 py-4">
            <span className="min-w-0">
              <span className="block text-[15px] font-semibold text-ink">Fontes de dados, premissas e método</span>
              <span className="mt-0.5 block text-[13px] text-muted">{`Análise gerada em ${dateBR(a.generatedAt, true)} · SHA-256 ${a.dataHash.slice(0, 16)}…`}</span>
            </span>
            <ChevronDown className="mt-1 size-4 shrink-0 text-muted transition group-open:rotate-180" aria-hidden />
          </summary>
          <div className="space-y-6 border-t border-line p-5">
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Tabela das fontes de dados consultadas">
              <table className="w-full min-w-[560px] text-[13px]">
                <thead className="text-muted">
                  <tr className="border-b border-line">
                    <th className="py-1.5 text-left font-medium">Fonte</th>
                    <th className="py-1.5 text-left font-medium">Status</th>
                    <th className="py-1.5 text-left font-medium">Consulta</th>
                  </tr>
                </thead>
                <tbody>
                  {a.provenance.map((p, i) => (
                    <tr key={`${p.id}-${i}`} className="border-b border-line/50 align-top">
                      <td className="py-2 pr-3">
                        <div className="text-ink">{p.name}</div>
                        {p.note && <div className="max-w-[560px] break-words text-[12px] text-muted">{p.note}</div>}
                      </td>
                      <td className="py-2 pr-3">
                        <SourceDot status={p.status} />
                      </td>
                      <td className="py-2 text-muted tnum">{dateBR(p.fetchedAt, true)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="grid gap-6 md:grid-cols-2">
              <div>
                <h4 className="text-[14px] font-semibold text-ink">Premissas econômicas</h4>
                <dl className="mt-2 divide-y divide-line/60 text-[13px]">
                  {f.assumptions.map((x) => (
                    <div key={x.label} className="flex justify-between gap-4 py-1.5">
                      <dt className="text-muted">{x.label}</dt>
                      <dd className="text-right text-ink-2 tnum">{x.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              <div>
                <h4 className="text-[14px] font-semibold text-ink">Método do modelo de geração</h4>
                <ul className="mt-2 list-disc space-y-1.5 pl-5 text-[13px] text-muted">
                  {g.method.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </details>
      </div>
      </div>
    </DashSection>
  );
}
