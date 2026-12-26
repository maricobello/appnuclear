/**
 * Tradução dos rótulos que o modelo financeiro (lib/finance) devolve em português — variáveis do
 * tornado e nomes dos comparativos — para o idioma da interface. Rótulo desconhecido passa intacto.
 */
import type { ClientDict as Dict } from "@/i18n/dicts";
import { sensitivityKey } from "./kpis";

export function sensitivityLabel(variable: string, d: Dict): string {
  const k = sensitivityKey(variable);
  return k ? d.pd.sens[k] : variable;
}

const BENCHMARKS: [string, keyof Dict["pd"]["bm"]][] = [
  ["UFV (distribuições reinvestidas", "ufvCdi"],
  ["UFV", "ufv"],
  ["CDI", "cdi"],
  ["Tesouro IPCA", "ipca"],
  ["Poupança", "poup"],
];

/** Chave do comparativo (a ordem importa: o prefixo mais específico vem antes). */
export function benchmarkKey(name: string): keyof Dict["pd"]["bm"] | null {
  return BENCHMARKS.find(([prefix]) => name.startsWith(prefix))?.[1] ?? null;
}

export function benchmarkLabel(name: string, d: Dict): string {
  const k = benchmarkKey(name);
  return k ? d.pd.bm[k] : name;
}
