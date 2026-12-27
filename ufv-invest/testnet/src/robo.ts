import { parseEther } from "viem";
import { OPERADOR } from "./constantes.ts";
import { gravarMeta, lerMeta, type Banco } from "./cadeia/banco.ts";
import type { Cadeia } from "./cadeia/cadeia.ts";
import type { DadosDaRede } from "./dados.ts";

export interface ContextoDoRobo {
  cadeia: Cadeia;
  dados: DadosDaRede;
}

/**
 * Tarefa do robô, que roda a cada 5 minutos (288 vezes por dia). Tem de ser idempotente: olha o estado da
 * rede e só age se ainda faltar algo. Quando não há o que fazer, tem de ficar só nas leituras. Age em nome
 * das contas do sistema, pelo rótulo: `cadeia.enviarDoSistema({ de: "investidor simulado 1", … })`.
 * Devolve uma frase curta com o que fez (aparece em /saude).
 */
export interface Tarefa {
  nome: string;
  executar: (c: ContextoDoRobo) => Promise<string>;
}

export interface ResultadoDoRobo {
  /** segundos desde 1970 */
  inicio: number;
  ok: boolean;
  tarefas: { nome: string; ok: boolean; resumo: string }[];
}

/** O operador paga o gás das transações da rede; a conta da torneira tem de sobra e completa o saldo dele. */
export const abastecerOperador: Tarefa = {
  nome: "abastecer-operador",
  async executar({ cadeia }) {
    const [minimo, recarga] = [parseEther("10000"), parseEther("100000")];
    if ((await cadeia.saldo(OPERADOR)) >= minimo) return "saldo em dia";
    await cadeia.enviarDoSistema({ de: "torneira", para: OPERADOR, valor: recarga });
    return "saldo completado com 100.000 TGAS";
  },
};

/** Na ordem em que rodam. */
export const TAREFAS: Tarefa[] = [abastecerOperador];

/** Roda todas as tarefas; a falha de uma não impede as outras. O resultado fica gravado para /saude. */
export async function rodarRobo(banco: Banco, contexto: ContextoDoRobo, tarefas = TAREFAS): Promise<ResultadoDoRobo> {
  const inicio = contexto.cadeia.agora();
  const feitas: ResultadoDoRobo["tarefas"] = [];
  for (const { nome, executar } of tarefas) {
    try {
      feitas.push({ nome, ok: true, resumo: await executar(contexto) });
    } catch (e) {
      feitas.push({ nome, ok: false, resumo: e instanceof Error ? e.message : String(e) });
    }
  }
  const resultado = { inicio, ok: feitas.every((t) => t.ok), tarefas: feitas };
  contexto.cadeia.contarLinhas(1);
  gravarMeta(banco, "robo", JSON.stringify(resultado));
  return resultado;
}

export function ultimaExecucao(banco: Banco): ResultadoDoRobo | null {
  return JSON.parse(lerMeta(banco, "robo") ?? "null");
}
