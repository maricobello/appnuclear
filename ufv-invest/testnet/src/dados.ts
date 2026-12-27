import type { Hex } from "viem";
import contratos from "../genese/contratos.json" with { type: "json" };
import implantacoes from "../genese/deployments.json" with { type: "json" };
import genese from "../genese/genese.json" with { type: "json" };
import { CHAIN_ID } from "./constantes.ts";
import type { Genese } from "./genese.ts";

/** O que o explorador sabe de um contrato da rede (genese/contratos.json). */
export interface ContratoDaRede {
  contrato: string;
  nome?: string;
  simbolo?: string;
  /** nas ofertas, o endereço da cota que ela vende */
  cota?: Hex;
}

/** Endereços publicados na rede, no mesmo formato do deployments.json do site. */
export interface Implantacao {
  identityRegistry: Hex;
  paymentToken: Hex;
  plants: Record<string, { token: Hex; offering: Hex }>;
  aferi: Record<"token" | "vault" | "founderLock" | "sale" | "router", Hex>;
}

export interface DadosDaRede {
  genese: Genese;
  /** contratos conhecidos, por endereço em minúsculas */
  contratos: Record<Hex, ContratoDaRede>;
  /** itens de ABI usados para explicar transações e eventos, por contrato */
  abis: Record<string, unknown[]>;
  /** contratos que a torneira usa */
  usdt?: Hex;
  registro?: Hex;
  /** usinas e programa AFERI, que o robô movimenta */
  implantacao?: Implantacao;
}

/** O que scripts/genese.ts produz: um arquivo de genese/ para cada campo. */
export interface Montagem {
  genese: Genese;
  contratos: Pick<DadosDaRede, "contratos" | "abis">;
  implantacoes: Record<string, Implantacao>;
}

export function dadosDaRede({ genese, contratos, implantacoes }: Montagem) {
  const implantacao = implantacoes[CHAIN_ID];
  return { genese, ...contratos, usdt: implantacao.paymentToken, registro: implantacao.identityRegistry, implantacao } satisfies DadosDaRede;
}

/** A rede publicada. */
export const REDE = dadosDaRede({ genese, contratos, implantacoes } as unknown as Montagem);
