import fs from "node:fs";
import type { Reporter, TestCase, TestResult } from "@playwright/test/reporter";
import { alvo } from "./alvo";

/**
 * Reporter da regressão ao vivo: junta o que passou mas merece atenção — anotações "aviso"
 * (violação de acessibilidade moderada/leve, recurso de terceiro que falhou, /api/saude
 * degradado), "saude" e testes pulados com motivo (ex.: 1102 do Workers Free) — e imprime no fim.
 * No GitHub Actions, grava a mesma lista no resumo do job ($GITHUB_STEP_SUMMARY).
 */
const TIPOS = new Set(["aviso", "saude", "skip"]);
const MAX = 60;

export default class RelatorioAvisos implements Reporter {
  private itens = new Map<string, string>();

  onTestEnd(test: TestCase, result: TestResult) {
    for (const a of result.annotations) {
      if (!TIPOS.has(a.type) || !a.description) continue;
      const chave = `${a.type}|${a.description}`;
      if (this.itens.has(chave)) continue;
      const projeto = test.parent.project()?.name ?? "";
      const rotulo = a.type === "skip" ? "pulado" : a.type;
      this.itens.set(chave, `- **${rotulo}** · ${projeto} · ${test.title}: ${a.description.replace(/\s+/g, " ")}`);
    }
  }

  onEnd() {
    if (!this.itens.size) return;
    const linhas = [...this.itens.values()];
    const corpo = linhas.slice(0, MAX).join("\n") + (linhas.length > MAX ? `\n- … e mais ${linhas.length - MAX} (veja o relatório HTML)` : "");
    console.log(`\nAvisos da regressão ao vivo em ${alvo.baseURL}:\n${corpo}\n`);
    const resumo = process.env.GITHUB_STEP_SUMMARY;
    if (resumo) fs.appendFileSync(resumo, `\n#### Avisos da regressão ao vivo — ${alvo.baseURL}\n\n${corpo}\n`);
  }
}
