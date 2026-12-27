import type { Hex } from "viem";

/**
 * Erro que vai para quem chamou, no formato do JSON-RPC. As mensagens começam com o texto usado pelo
 * geth ("nonce too low", "insufficient funds…"): carteiras e bibliotecas reconhecem o erro por ele.
 */
export class ErroRpc extends Error {
  readonly codigo: number;
  readonly dados?: Hex;
  constructor(codigo: number, mensagem: string, dados?: Hex) {
    super(mensagem);
    this.codigo = codigo;
    this.dados = dados;
  }
}

export const ERRO = {
  json: -32700,
  pedidoInvalido: -32600,
  metodoInexistente: -32601,
  parametros: -32602,
  interno: -32603,
  recusado: -32000,
  limite: -32005,
  revertido: 3,
} as const;
