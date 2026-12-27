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

export interface DadosDaRede {
  genese: Genese;
  /** contratos conhecidos, por endereço em minúsculas */
  contratos: Record<Hex, ContratoDaRede>;
  /** itens de ABI usados para explicar transações e eventos, por contrato */
  abis: Record<string, unknown[]>;
  /** contratos que a torneira usa */
  usdt?: Hex;
  registro?: Hex;
}

const daRede = (implantacoes as Record<string, { paymentToken: Hex; identityRegistry: Hex }>)[CHAIN_ID];

/** A rede publicada: tudo sai dos arquivos gerados por scripts/genese.ts. */
export const REDE: DadosDaRede = {
  genese: genese as unknown as Genese,
  contratos: contratos.contratos as Record<Hex, ContratoDaRede>,
  abis: contratos.abis,
  usdt: daRede.paymentToken,
  registro: daRede.identityRegistry,
};
