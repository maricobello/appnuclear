// Extrai o fluxo por usina do modelo real (prontuario/modelo.ts, tabela atual 4 %/8 %) -> plants_model.json
// Rodar a partir de ufv-invest/web: ./node_modules/.bin/vitest run --config ../estrategia/tokenomics/dump/vitest.config.mts
// `it` vem de globals: true (a config não importa vitest)
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { applySchedule, plantBase } from "@/lib/prontuario/modelo";
import { CURRENT_SCHEDULE } from "@/lib/prontuario/premissas";
import { analysisFixturesBySlug } from "../../../web/tests/fixtures/analysis.fixture";
it("dump", () => {
  const out: any = {};
  for (const [slug, a] of Object.entries(analysisFixturesBySlug) as any) {
    const b = plantBase(a);
    const o = applySchedule(b, a.plant.token.totalCotas, CURRENT_SCHEDULE);
    out[slug] = { name: a.plant.name, dcKWp: a.plant.tech.dcKWp, cotas: a.plant.token.totalCotas, price: a.plant.token.cotaPriceBRL,
      capex: b.capex, investment: o.investment, ipca: b.ipcaPct, disc: b.discountRatePct, irr: o.irrNominalPct, irrReal: o.irrRealPct, payback: o.paybackYears, moic: o.moic,
      revenue: o.years.map((y:any)=>y.revenue), mgmt: o.years.map((y:any)=>y.management), dist: o.years.map((y:any)=>y.distribution), structuring: o.structuringFee };
  }
  writeFileSync(fileURLToPath(new URL("../plants_model.json", import.meta.url)), JSON.stringify(out, null, 1));
});
