import { createServer, type Server } from "node:http";
import { Address, bytesToHex, hexToBytes } from "@ethereumjs/util";
import { numberToHex, type Hex } from "viem";
import { Cadeia } from "../src/cadeia/cadeia.ts";
import { ERRO, ErroRpc } from "../src/cadeia/erros.ts";
import type { Estado } from "../src/cadeia/estado.ts";
import { fecharBloco } from "../src/cadeia/registro.ts";
import { OPERADOR, TORNEIRA } from "../src/constantes.ts";
import type { Genese } from "../src/genese.ts";
import { prepararBanco } from "../src/genese.ts";
import { lerChamada, lerDados, lerEndereco, lerQuantidade, METODOS, type Metodo } from "../src/rpc/metodos.ts";
import { atender } from "../src/rpc/servidor.ts";
import { BancoNode } from "./banco-node.ts";

/**
 * MODO DE CONSTRUÇÃO: a mesma cadeia do Worker, num servidor HTTP local, com os poderes que a montagem da
 * gênese precisa: aceitar transação de qualquer remetente sem assinatura, mexer no relógio, dar saldo e
 * código a um endereço. Mora em scripts/ de propósito: nada daqui entra no pacote publicado.
 */
export class CadeiaEmConstrucao extends Cadeia {
  /** Horário do próximo bloco, quando um script o escolheu; senão, um segundo depois do último. */
  private proximo = 0;

  constructor(banco: BancoNode) {
    super(banco, () => Math.max(this.proximo, this.registro.ultimo.horario + 1));
  }

  /** Muda o estado direto, sem transação nem bloco. */
  ajustar(mudar: (estado: Estado) => Promise<void>): Promise<void> {
    return this.naFila(async () => {
      await mudar(this.estado);
      const mudancas = this.estado.mudancas();
      this.banco.transacao(() => this.estado.gravar(mudancas));
      this.estado.confirmar();
    });
  }

  /** Na montagem, os scripts do Hardhat escolhem qualquer remetente. */
  enviarSemAssinatura(t: Parameters<Cadeia["semAssinatura"]>[0]) {
    return this.semAssinatura(t);
  }

  marcarHorario(horario: number) {
    if (horario <= this.registro.ultimo.horario) throw new ErroRpc(ERRO.parametros, `o horário ${horario} não é depois do último bloco (${this.registro.ultimo.horario})`);
    this.proximo = horario;
  }

  avancar(segundos: number) {
    this.proximo = this.relogio() + segundos;
  }

  /** Blocos vazios, para o relógio andar. */
  minerar(quantos = 1, intervalo = 1): Promise<void> {
    if (quantos > MAX_BLOCOS_VAZIOS) throw new ErroRpc(ERRO.parametros, `a gênese guarda cada bloco: no máximo ${MAX_BLOCOS_VAZIOS} vazios por vez (para passar o tempo, use evm_increaseTime)`);
    return this.naFila(async () => {
      for (let n = 0; n < quantos; n++) {
        const { ultimo } = this.registro;
        const horario = n === 0 ? this.relogio() : ultimo.horario + Math.max(1, intervalo);
        this.gravar(fecharBloco({ numero: ultimo.numero + 1, pai: ultimo.hash, horario, gasUsado: 0, linhas: 0 }));
      }
    });
  }
}

const MAX_BLOCOS_VAZIOS = 100;
const alvo = (v: unknown) => new Address(hexToBytes(lerEndereco(v)));
const segundos = (v: unknown) => (typeof v === "number" ? v : Number(lerQuantidade(v, "horário")));

const METODOS_DE_CONSTRUCAO: Record<string, (cadeia: CadeiaEmConstrucao, params: unknown[]) => unknown> = {
  // o nome faz os utilitários de teste do Hardhat aceitarem a rede (time.increase e afins)
  web3_clientVersion: () => "AferiTestnet-HardhatNetwork/construcao",
  eth_accounts: () => [OPERADOR, TORNEIRA].map((e) => e.toLowerCase()),
  eth_sendTransaction: async (c, [pedido]) => {
    const t = lerChamada(pedido);
    // uma transação que reverteria falha aqui, com o erro do contrato, e não entra na história da rede
    const gas = t.gas ?? (await c.estimar(t));
    await c.chamar({ ...t, gas });
    return (await c.enviarSemAssinatura({ de: t.de, para: t.para, dados: t.dados, valor: t.valor, gas })).tx!.hash;
  },
  evm_setNextBlockTimestamp: (c, [horario]) => {
    c.marcarHorario(segundos(horario));
    return String(segundos(horario));
  },
  evm_increaseTime: (c, [quanto]) => {
    c.avancar(segundos(quanto));
    return numberToHex(segundos(quanto));
  },
  evm_mine: async (c, [horario]) => {
    if (horario !== undefined) c.marcarHorario(segundos(horario));
    await c.minerar();
    return "0x0";
  },
  // o que `mine` e `time.increase` do Hardhat chamam
  hardhat_mine: async (c, [quantos, intervalo]) => {
    await c.minerar(quantos === undefined ? 1 : segundos(quantos), intervalo === undefined ? 1 : segundos(intervalo));
    return true;
  },
  hardhat_setBalance: async (c, [endereco, saldo]) => {
    await c.ajustar((e) => e.modifyAccountFields(alvo(endereco), { balance: lerQuantidade(saldo, "saldo") }));
    return true;
  },
  hardhat_setCode: async (c, [endereco, codigo]) => {
    await c.ajustar((e) => e.putCode(alvo(endereco), hexToBytes(lerDados(codigo))));
    return true;
  },
  // qualquer remetente já é aceito
  hardhat_impersonateAccount: () => true,
  hardhat_stopImpersonatingAccount: () => true,
};

export interface Construcao {
  cadeia: CadeiaEmConstrucao;
  banco: BancoNode;
  url: string;
  fechar: () => Promise<void>;
}

/** Sobe o nó em modo de construção, só para a própria máquina. */
export async function abrirConstrucao(inicial: Genese, porta: number): Promise<Construcao> {
  const banco = new BancoNode();
  prepararBanco(banco, inicial);
  const cadeia = new CadeiaEmConstrucao(banco);
  const metodos = { ...METODOS, ...METODOS_DE_CONSTRUCAO } as Record<string, Metodo>;
  const servidor: Server = createServer(async (pedido, resposta) => {
    const partes: Buffer[] = [];
    for await (const p of pedido) partes.push(p as Buffer);
    let corpo: unknown = null;
    try {
      corpo = JSON.parse(Buffer.concat(partes).toString("utf8"));
    } catch {
      // segue com null: vira "invalid request"
    }
    resposta.setHeader("content-type", "application/json").end(JSON.stringify(await atender(cadeia, metodos, corpo)));
  });
  await new Promise<void>((ok, falha) => servidor.once("error", falha).listen(porta, "127.0.0.1", ok));
  const { port } = servidor.address() as { port: number };
  return {
    cadeia,
    banco,
    url: `http://127.0.0.1:${port}`,
    fechar: () =>
      new Promise((ok) => {
        servidor.close(() => ok());
        servidor.closeAllConnections();
      }),
  };
}

/** Bytes do código de um contrato já no banco. */
export const codigoGravado = (banco: BancoNode, hash: Hex): Hex => bytesToHex(banco.exec<{ codigo: Uint8Array }>("SELECT codigo FROM codigos WHERE hash = ?", hash)[0].codigo);
