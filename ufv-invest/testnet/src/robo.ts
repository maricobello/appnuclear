import { parseEther } from "viem";
import { OPERADOR } from "./constantes.ts";
import { gravarMeta, lerMeta, type Banco } from "./cadeia/banco.ts";
import type { Cadeia } from "./cadeia/cadeia.ts";
import { Contratos } from "./contratos.ts";
import type { DadosDaRede } from "./dados.ts";
import { VIDA } from "./vida.ts";

export interface ContextoDoRobo {
  cadeia: Cadeia;
  dados: DadosDaRede;
  contratos: Contratos;
  /** o pouco que não dá para ler da rede; some quando ela recomeça, então nada pode depender dela para estar certo */
  memoria: { ler: (chave: string) => string | undefined; gravar: (chave: string, valor: string) => void };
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

/**
 * Roda as tarefas, na ordem; a falha de uma não impede as outras. O resultado fica gravado para /saude.
 * Numa rede sem usinas e sem programa (os testes têm uma), só o operador é abastecido.
 */
export async function rodarRobo(
  banco: Banco,
  { cadeia, dados }: Pick<ContextoDoRobo, "cadeia" | "dados">,
  tarefas: Tarefa[] = dados.implantacao ? [abastecerOperador, ...VIDA] : [abastecerOperador],
): Promise<ResultadoDoRobo> {
  const memoria: ContextoDoRobo["memoria"] = {
    ler: (chave) => lerMeta(banco, `robo/${chave}`),
    gravar: (chave, valor) => {
      cadeia.contarLinhas(1);
      gravarMeta(banco, `robo/${chave}`, valor);
    },
  };
  const contexto: ContextoDoRobo = { cadeia, dados, contratos: new Contratos(cadeia, dados.abis), memoria };
  const inicio = cadeia.agora();
  const feitas: ResultadoDoRobo["tarefas"] = [];
  for (const { nome, executar } of tarefas) {
    try {
      feitas.push({ nome, ok: true, resumo: await executar(contexto) });
    } catch (e) {
      feitas.push({ nome, ok: false, resumo: e instanceof Error ? e.message : String(e) });
    }
  }
  const resultado = { inicio, ok: feitas.every((t) => t.ok), tarefas: feitas };
  cadeia.contarLinhas(1);
  gravarMeta(banco, "robo", JSON.stringify(resultado));
  return resultado;
}

export function ultimaExecucao(banco: Banco): ResultadoDoRobo | null {
  return JSON.parse(lerMeta(banco, "robo") ?? "null");
}
