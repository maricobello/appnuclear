import { hexToBytes } from "@ethereumjs/util";
import { bytesToHex, keccak256, numberToHex, type Hex } from "viem";
import { TAXA_BASE } from "./constantes.ts";
import { apagarTabelas, criarTabelas, gravarMeta, lerMeta, VERSAO_DO_ESQUEMA, type Banco } from "./cadeia/banco.ts";
import { gravarConta, HASH_SEM_CODIGO } from "./cadeia/estado.ts";
import { fecharBloco, gravarBloco, HASH_ZERO, txDoSistema, type Bloco } from "./cadeia/registro.ts";

/**
 * Ponto de partida da rede (genese/genese.json, gerado por scripts/genese.ts): o estado inteiro e os
 * blocos da montagem. Fica fora do arquivo o que dá para recalcular: hashes, filtros, nonces e recibos.
 */
export interface Genese {
  /** hash curto do conteúdo: se mudar, a rede publicada recomeça do zero */
  versao: string;
  /** horário do bloco 0, em segundos */
  horario: number;
  /** contas: nonce, saldo em wei e, nos contratos, a posição do código em `tamanhos` */
  contas: Record<Hex, [nonce: number, saldo: string, codigo?: number]>;
  armazenamento: Record<Hex, Record<Hex, Hex>>;
  /** um bloco por transação da montagem, na ordem (só o horário = bloco vazio) */
  blocos: (BlocoDaGenese | { horario: number })[];
  /** sequências de bytes (códigos e dados de transação) emendadas: trecho em hexadecimal ou cópia [início, tamanho] do que já saiu */
  bytes: (string | [inicio: number, tamanho: number])[];
  tamanhos: number[];
}
export interface BlocoDaGenese {
  horario: number;
  de: Hex;
  /** ausente na criação de contrato */
  para?: Hex;
  valor?: string;
  gas: number;
  gasUsado: number;
  /** posição dos dados em `tamanhos` */
  dados: number;
  /** contrato criado */
  contrato?: Hex;
  logs?: [emissor: Hex, topicos: Hex[], dados: Hex][];
}

/** Bloco 0: sem transação, só o ponto de partida. */
export const blocoZero = (horario: number): Bloco => fecharBloco({ numero: 0, pai: HASH_ZERO, horario, gasUsado: 0, linhas: 0 });

/**
 * Deixa o banco pronto para a rede desta gênese. Se a gravada for outra (ou o esquema das tabelas mudou),
 * apaga tudo e recomeça; devolve se recomeçou.
 */
export function prepararBanco(banco: Banco, genese: Genese): boolean {
  const marca = `${genese.versao}/${VERSAO_DO_ESQUEMA}`;
  criarTabelas(banco);
  if (lerMeta(banco, "genese") === marca) return false;
  banco.transacao(() => {
    apagarTabelas(banco);
    criarTabelas(banco);
    carregar(banco, genese);
    gravarMeta(banco, "genese", marca);
  });
  return true;
}

function carregar(banco: Banco, g: Genese) {
  const bytes = desempacotar(g);
  for (const [endereco, [nonce, saldo, codigo]] of Object.entries(g.contas)) {
    let hash = HASH_SEM_CODIGO;
    if (codigo !== undefined) {
      hash = keccak256(bytes[codigo]);
      banco.exec("INSERT OR IGNORE INTO codigos (hash, codigo) VALUES (?, ?)", hash, bytes[codigo]);
    }
    gravarConta(banco, endereco as Hex, nonce, BigInt(saldo), hash);
  }
  for (const [endereco, posicoes] of Object.entries(g.armazenamento)) {
    for (const [chave, valor] of Object.entries(posicoes)) banco.exec("INSERT INTO armazenamento (endereco, chave, valor) VALUES (?, ?, ?)", endereco, chave, valor);
  }

  let ultimo = blocoZero(g.horario);
  gravarBloco(banco, ultimo);
  const nonces = new Map<Hex, bigint>();
  for (const b of g.blocos) {
    const { numero, hash: pai } = ultimo;
    if (!("de" in b)) {
      ultimo = fecharBloco({ numero: numero + 1, pai, horario: b.horario, gasUsado: 0, linhas: 0 });
      gravarBloco(banco, ultimo);
      continue;
    }
    const nonce = nonces.get(b.de) ?? 0n;
    nonces.set(b.de, nonce + 1n);
    const { tx, bruta } = txDoSistema({ nonce, de: b.de, para: b.para ?? null, valor: BigInt(b.valor ?? 0), gas: BigInt(b.gas), dados: bytesToHex(bytes[b.dados]) });
    const logs = (b.logs ?? []).map(([address, topics, data]) => ({ address, topics, data }));
    ultimo = fecharBloco({
      numero: numero + 1,
      pai,
      horario: b.horario,
      gasUsado: b.gasUsado,
      linhas: 0,
      transacao: { tx, bruta, recibo: { status: 1, contrato: b.contrato ?? null, preco: numberToHex(TAXA_BASE), logs } },
    });
    gravarBloco(banco, ultimo);
  }
}

function desempacotar({ bytes, tamanhos }: Genese): Uint8Array[] {
  const tudo = new Uint8Array(tamanhos.reduce((a, b) => a + b, 0));
  let fim = 0;
  for (const parte of bytes) {
    if (typeof parte === "string") {
      const b = hexToBytes(`0x${parte}`);
      tudo.set(b, fim);
      fim += b.length;
    } else {
      tudo.copyWithin(fim, parte[0], parte[0] + parte[1]);
      fim += parte[1];
    }
  }
  let inicio = 0;
  return tamanhos.map((n) => tudo.slice(inicio, (inicio += n)));
}
