import AxeBuilder from "@axe-core/playwright";
import { alvo } from "./support/alvo";
import { abrir, animacoesConcluidas, expect, test } from "./support/fixtures";

/**
 * Regressão de acessibilidade (axe-core, WCAG 2.0/2.1/2.2 níveis A e AA) nas páginas-chave, no
 * desktop e no celular. Falha só com violação de impacto "serious" ou "critical"; as moderadas e
 * leves viram anotação "aviso" no relatório. O resultado completo vai anexado a cada teste (axe.json).
 *
 * Marcado com @a11y: a execução diária do workflow pula esta parte (--grep-invert @a11y) e a
 * semanal a inclui. Animações reduzidas (prefers-reduced-motion) e espera pelo fim das animações
 * finitas: o contraste é medido no estado final da página, não no meio de um fade.
 */
const PAGINAS = ["/", "/usinas", `/usinas/${alvo.usina}`, `/usinas/${alvo.usina}/investir`, "/simulador", "/como-funciona", "/seguranca", "/sobre", "/verificar", "/privacidade"];
const GRAVES = new Set(["serious", "critical"]);
type Result = Awaited<ReturnType<AxeBuilder["analyze"]>>["violations"][number];

const resumo = (v: Result) =>
  `${v.id} [${v.impact}] ${v.help} — ${v.nodes.length} elemento(s): ${v.nodes
    .slice(0, 4)
    .map((n) => n.target.join(" "))
    .join(" | ")}${v.nodes.length > 4 ? " | …" : ""} (${v.helpUrl})`;

test.describe("acessibilidade", { tag: "@a11y" }, () => {
  test.use({ reducedMotion: "reduce" });

  for (const caminho of PAGINAS) {
    test(`${caminho} sem violação séria ou crítica`, async ({ page }, testInfo) => {
      await abrir(page, caminho);
      // conteúdo recolhido (<details>) também entra na verificação
      await page.locator("main details:not([open])").evaluateAll((ds) => ds.forEach((d) => d.setAttribute("open", "")));
      await animacoesConcluidas(page);
      const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      await testInfo.attach("axe.json", { body: JSON.stringify({ url: r.url, violations: r.violations, incomplete: r.incomplete.map((i) => i.id) }, null, 2), contentType: "application/json" });
      for (const v of r.violations.filter((x) => !GRAVES.has(x.impact ?? ""))) testInfo.annotations.push({ type: "aviso", description: resumo(v) });
      expect(r.violations.filter((x) => GRAVES.has(x.impact ?? "")).map(resumo), "violações sérias/críticas (axe)").toEqual([]);
    });
  }
});
