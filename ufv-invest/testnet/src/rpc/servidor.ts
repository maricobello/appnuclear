import type { Hex } from "viem";
import type { Cadeia } from "../cadeia/cadeia.ts";
import { ERRO, ErroRpc } from "../cadeia/erros.ts";
import type { Metodo } from "./metodos.ts";

/** Pedidos num mesmo lote. */
export const MAX_LOTE = 100;

type Id = string | number | null;
export type Resposta = { jsonrpc: "2.0"; id: Id } & ({ result: unknown } | { error: { code: number; message: string; data?: Hex } });

export function respostaDeErro(id: Id, e: unknown): Resposta {
  if (e instanceof ErroRpc) return { jsonrpc: "2.0", id, error: { code: e.codigo, message: e.message, ...(e.dados && { data: e.dados }) } };
  console.error(e);
  return { jsonrpc: "2.0", id, error: { code: ERRO.interno, message: "internal error: a rede de teste falhou ao atender este pedido" } };
}

/** Envolve a execução de cada pedido: é onde entram os limites de uso (pode recusar lançando um erro). */
export type Medidor = <T>(executar: () => Promise<T>) => Promise<T>;

/**
 * Atende um corpo JSON-RPC (um pedido ou um lote), um pedido de cada vez e na ordem. Devolve `undefined`
 * quando só havia notificações, que não têm resposta.
 */
export async function atender(cadeia: Cadeia, metodos: Record<string, Metodo>, corpo: unknown, medir: Medidor = (f) => f()): Promise<Resposta | Resposta[] | undefined> {
  if (!Array.isArray(corpo)) return atenderUm(cadeia, metodos, corpo, medir);
  if (corpo.length === 0) return respostaDeErro(null, new ErroRpc(ERRO.pedidoInvalido, "invalid request: lote vazio"));
  if (corpo.length > MAX_LOTE) return respostaDeErro(null, new ErroRpc(ERRO.pedidoInvalido, `batch too large: no máximo ${MAX_LOTE} pedidos por lote`));
  const respostas: Resposta[] = [];
  for (const pedido of corpo) {
    const r = await atenderUm(cadeia, metodos, pedido, medir);
    if (r) respostas.push(r);
  }
  return respostas.length ? respostas : undefined;
}

async function atenderUm(cadeia: Cadeia, metodos: Record<string, Metodo>, pedido: unknown, medir: Medidor): Promise<Resposta | undefined> {
  const { id, method, params } = (typeof pedido === "object" && pedido !== null ? pedido : {}) as { id?: unknown; method?: unknown; params?: unknown };
  const identificado: Id = typeof id === "string" || typeof id === "number" ? id : null;
  if (typeof method !== "string") return respostaDeErro(identificado, new ErroRpc(ERRO.pedidoInvalido, "invalid request"));
  try {
    if (!Object.hasOwn(metodos, method)) throw new ErroRpc(ERRO.metodoInexistente, `the method ${method.slice(0, 80)} does not exist/is not available`);
    if (params !== undefined && !Array.isArray(params)) throw new ErroRpc(ERRO.parametros, "invalid params: params deve ser uma lista");
    const result = await medir(async () => metodos[method](cadeia, params ?? []));
    return id === undefined ? undefined : { jsonrpc: "2.0", id: identificado, result: result ?? null };
  } catch (e) {
    return id === undefined ? undefined : respostaDeErro(identificado, e);
  }
}
