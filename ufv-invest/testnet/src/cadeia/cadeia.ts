import { createBlock, type Block } from "@ethereumjs/block";
import { createLegacyTx, createTxFromRLP, type TypedTransaction } from "@ethereumjs/tx";
import { Account, Address, bytesToHex, hexToBytes } from "@ethereumjs/util";
import { applyStateOverride, createVM, runTx, type VM } from "@ethereumjs/vm";
import { decodeErrorResult, numberToHex, pad, type Hex } from "viem";
import { CHAIN_ID, contaDeRotulo, TAXA_BASE, TETO_DE_GAS, TORNEIRA, type Rotulo } from "../constantes.ts";
import type { Banco } from "./banco.ts";
import { ERRO, ErroRpc } from "./erros.ts";
import { Estado } from "./estado.ts";
import { fecharBloco, gravarBloco, presencasDoBloco, REGRAS, Registro, sorteioDoBloco, txDoSistema, type Bloco, type Evento, type ListaDeAcesso, type Recibo, type Transacao } from "./registro.ts";

/** Pedido de leitura ou estimativa (`eth_call`, `eth_estimateGas`), já validado. */
export interface Chamada {
  de: Hex;
  para: Hex | null;
  dados: Hex;
  valor: bigint;
  gas?: bigint;
  /** preço visto pelo contrato (`tx.gasprice`); sem ele, a taxa base da leitura também é zero, como no geth */
  preco?: bigint;
  /** o máximo que o remetente aceita pagar por gás: limita a estimativa ao que o saldo cobre */
  precoMaximo?: bigint;
  acessos?: ListaDeAcesso;
  /** alterações temporárias de estado, válidas só nesta leitura (state override) */
  alteracoes?: unknown;
}

/** Transação sem assinatura; quem envia é decidido à parte. */
interface SemRemetente {
  para: Hex | null;
  dados?: Hex;
  valor?: bigint;
  gas?: bigint;
}

interface Simulacao {
  retorno: Uint8Array;
  erro: string | undefined;
  gasUsado: bigint;
  /** gás que o limite precisa cobrir antes de o reembolso voltar */
  gasBruto: bigint;
}

/** Linhas que as transações públicas podem gravar por dia; o plano grátis para em 100 mil e o resto fica para o robô. */
export const LINHAS_PUBLICAS_POR_DIA = 90_000;
/** Uma linha do SQLite do Durable Object vai até 2 MB, e o bloco inteiro mora numa. */
const MAX_TAMANHO_DO_BLOCO = 1_800_000;
/** Depois de executar tanto gás, a estimativa para de refinar: o Durable Object tem 30 s por pedido. */
const TRABALHO_DA_ESTIMATIVA = 60_000_000n;
/**
 * Quantas vezes mais processador que gás estas funções pré-compiladas gastam em JavaScript (medido no
 * workerd): ecrecover, soma, multiplicação e pareamento da bn254 e blake2f. Só pesa nos limites de uso; o
 * gás cobrado na rede é o padrão.
 */
const PESO: Record<string, bigint> = { 1: 5n, 6: 3n, 7: 4n, 8: 3n, 9: 15n };
const UM_DIA = 86_400;

const endereco = (h: Hex) => new Address(hexToBytes(h));
const minimo = (a: bigint, b: bigint) => (a < b ? a : b);
const recusar = (mensagem: string) => new ErroRpc(ERRO.recusado, mensagem);

/**
 * A rede: executa transações e leituras sobre o estado guardado no banco. Cada transação aceita vira um
 * bloco na hora. Tudo passa por uma fila: uma operação por vez, do começo ao fim.
 */
export class Cadeia {
  protected readonly banco: Banco;
  protected readonly estado: Estado;
  readonly registro: Registro;
  /** segundos desde 1970 */
  protected readonly relogio: () => number;
  private vm: Promise<VM> | undefined;
  private fila: Promise<unknown> = Promise.resolve();
  /** gás executado (com o peso das funções caras) e linhas gravadas desde que a rede acordou: base dos limites de uso */
  gasExecutado = 0n;
  linhasGravadas = 0;
  private linhasAvulsas = 0;

  constructor(banco: Banco, relogio: () => number = () => Math.floor(Date.now() / 1000)) {
    this.banco = banco;
    this.relogio = relogio;
    this.estado = new Estado(banco);
    this.registro = new Registro(banco);
  }

  get linhasLidas() {
    return this.estado.linhasLidas + this.registro.linhasLidas;
  }

  /** Horário que um contrato enxerga agora: o relógio, nunca antes do último bloco. */
  agora(): number {
    return Math.max(this.relogio(), this.registro.ultimo.horario);
  }

  /** Linhas gravadas hoje (dia UTC), contadas bloco a bloco. */
  linhasHoje(horario = this.agora()): number {
    const { ultimo } = this.registro;
    return Math.floor(ultimo.horario / UM_DIA) === Math.floor(horario / UM_DIA) ? ultimo.linhas : 0;
  }

  /** Soma à conta do dia linhas gravadas fora de um bloco (elas entram no total do próximo). */
  contarLinhas(quantas: number) {
    this.linhasGravadas += quantas;
    this.linhasAvulsas += quantas;
  }

  // ─── leituras diretas do estado ───────────────────────────────────────────────────────────

  saldo(de: Hex): Promise<bigint> {
    return this.naFila(async () => (await this.conta(de)).balance);
  }
  nonce(de: Hex): Promise<bigint> {
    return this.naFila(async () => (await this.conta(de)).nonce);
  }
  codigo(de: Hex): Promise<Hex> {
    return this.naFila(async () => bytesToHex(await this.estado.getCode(endereco(de))));
  }
  posicao(de: Hex, chave: Hex): Promise<Hex> {
    return this.naFila(async () => pad(bytesToHex(await this.estado.getStorage(endereco(de), hexToBytes(pad(chave))))));
  }
  /** Só para quem já está dentro da fila. */
  private async conta(de: Hex): Promise<Account> {
    return (await this.estado.getAccount(endereco(de))) ?? new Account();
  }

  // ─── leituras que executam contrato ───────────────────────────────────────────────────────

  /** Executa sem gravar nada e devolve o retorno (`eth_call`). */
  chamar(c: Chamada): Promise<Hex> {
    return this.naFila(async () => {
      const { ultimo } = this.registro;
      const bloco = this.ambiente(ultimo.numero, this.agora(), ultimo.pai, c.preco);
      const r = await this.simular(c, minimo(c.gas ?? TETO_DE_GAS, TETO_DE_GAS), bloco);
      if (r.erro) throw falhaDeExecucao(r);
      return bytesToHex(r.retorno);
    });
  }

  /**
   * Limite de gás que basta para a transação. Todo valor devolvido foi executado com sucesso: a busca
   * parte do gás gasto e sobe até caber a regra dos 63/64 e o que só é reembolsado no fim. Sobra uma
   * margem de 10% para o que muda entre a estimativa e o bloco (o relógio, por exemplo).
   */
  estimar(c: Chamada): Promise<bigint> {
    return this.naFila(async () => {
      let teto = minimo(c.gas ?? TETO_DE_GAS, TETO_DE_GAS);
      if (c.precoMaximo) {
        const { balance: saldo } = await this.conta(c.de);
        if (saldo < c.valor) throw semFundos(c.de, saldo, c.valor);
        teto = minimo(teto, (saldo - c.valor) / c.precoMaximo);
      }
      const { ultimo } = this.registro;
      const bloco = this.ambiente(ultimo.numero + 1, Math.max(this.relogio(), ultimo.horario + 1), ultimo.hash, c.preco);
      const tentar = (gas: bigint) => this.simular(c, gas, bloco);

      const antes = this.gasExecutado;
      const noTeto = await tentar(teto);
      if (noTeto.erro === "out of gas") throw recusar(`gas required exceeds allowance (${teto})`);
      if (noTeto.erro) throw falhaDeExecucao(noTeto);
      // transferência simples: o custo é fixo
      if (noTeto.gasUsado === 21_000n && c.dados === "0x") return 21_000n;

      let baixo = noTeto.gasUsado - 1n;
      let alto = teto;
      const palpite = ((noTeto.gasBruto + 2_300n) * 64n) / 63n;
      // chamada pesada demais para repetir: vale o último limite que bastou
      const cabeMais = () => this.gasExecutado - antes < TRABALHO_DA_ESTIMATIVA;
      if (palpite < alto && cabeMais()) {
        if ((await tentar(palpite)).erro) baixo = palpite;
        else alto = palpite;
      }
      while ((alto - baixo) * 1000n > alto * 15n && cabeMais()) {
        const meio = minimo((alto + baixo) / 2n, baixo * 2n);
        if ((await tentar(meio)).erro) baixo = meio;
        else alto = meio;
      }
      return minimo((alto * 110n) / 100n, teto);
    });
  }

  /** Roda a chamada com este limite de gás e desfaz tudo em seguida. */
  private async simular(c: Chamada, gas: bigint, bloco: Block): Promise<Simulacao> {
    const dados = hexToBytes(c.dados);
    const intrinseco = gasIntrinseco(dados, c.para === null, c.acessos);
    if (gas < intrinseco) return { retorno: new Uint8Array(), erro: "out of gas", gasUsado: intrinseco, gasBruto: intrinseco };
    const { evm } = await this.maquina();
    try {
      if (c.alteracoes) {
        const r = await applyStateOverride(this.estado, c.alteracoes);
        if (!r.ok) throw new ErroRpc(ERRO.parametros, `invalid state override: ${r.reason}`);
      }
      const { balance: saldo } = await this.conta(c.de);
      if (saldo < c.valor) throw semFundos(c.de, saldo, c.valor);
      evm.journal.cleanJournal();
      for (const e of [...evm.precompiles.keys(), c.de, c.para, TORNEIRA]) if (e) evm.journal.addAlwaysWarmAddress(e.toLowerCase());
      for (const { address, storageKeys } of c.acessos ?? []) {
        evm.journal.addAlwaysWarmAddress(address.toLowerCase());
        for (const chave of storageKeys) evm.journal.addAlwaysWarmSlot(address.slice(2).toLowerCase(), chave.slice(2).toLowerCase());
      }
      const { execResult } = await evm.runCall({
        block: bloco,
        caller: endereco(c.de),
        to: c.para ? endereco(c.para) : undefined,
        data: dados,
        value: c.valor,
        gasLimit: gas - intrinseco,
        gasPrice: c.preco ?? 0n,
      });
      const gasBruto = intrinseco + execResult.executionGasUsed;
      const gasUsado = gasBruto - minimo(execResult.gasRefund ?? 0n, gasBruto / 5n);
      this.gasExecutado += gasBruto;
      return { retorno: execResult.returnValue, erro: execResult.exceptionError?.error, gasUsado, gasBruto };
    } catch (e) {
      throw this.quebrou(e);
    } finally {
      evm.journal.cleanJournal();
      this.estado.desfazer();
    }
  }

  // ─── transações ───────────────────────────────────────────────────────────────────────────

  /** Transação assinada vinda de fora (`eth_sendRawTransaction`): confere, executa e fecha o bloco. */
  enviar(bruta: Hex): Promise<Bloco> {
    return this.naFila(async () => {
      const { tx, de } = decodificar(bruta);
      const conta = await this.conta(de);
      const hash = bytesToHex(tx.hash());
      if (tx.nonce !== conta.nonce) {
        const repetida = this.registro.porHash(hash) ? " (already known: esta transação já está na rede)" : "";
        const relacao = tx.nonce > conta.nonce ? "high" : "low";
        const dica = relacao === "high" ? "; se a rede de teste foi reiniciada, limpe os dados de atividade da carteira" : "";
        throw recusar(`nonce too ${relacao}: address ${de}, tx: ${tx.nonce} state: ${conta.nonce}${repetida}${dica}`);
      }
      const precoMaximo = "maxFeePerGas" in tx ? tx.maxFeePerGas : tx.gasPrice;
      if (precoMaximo < TAXA_BASE) throw recusar(`max fee per gas less than block base fee: address ${de}, maxFeePerGas: ${precoMaximo}, baseFee: ${TAXA_BASE}`);
      if (tx.gasLimit > TETO_DE_GAS) throw recusar(`exceeds block gas limit: have ${tx.gasLimit}, max ${TETO_DE_GAS}`);
      const custo = tx.gasLimit * precoMaximo + tx.value;
      if (conta.balance < custo) throw semFundos(de, conta.balance, custo);
      if (this.linhasHoje() >= LINHAS_PUBLICAS_POR_DIA) {
        throw new ErroRpc(ERRO.limite, "limite diário de gravações da rede de teste atingido; ela volta a aceitar transações às 00:00 UTC");
      }
      return this.incluir(tx, (preco) => ({ tx: descrever(tx, hash, de, preco), bruta }));
    });
  }

  /**
   * Transação da própria rede, sem assinatura: só o código do nó chama este método (torneira e robô). Quem
   * envia é escolhido pelo RÓTULO de uma conta do sistema, nunca por endereço, então por aqui não há como
   * agir em nome da carteira de alguém, nem por engano. Paga gás e segue as regras das outras transações.
   */
  enviarDoSistema({ de, ...t }: { de: Rotulo } & SemRemetente): Promise<Bloco> {
    return this.semAssinatura({ ...t, de: contaDeRotulo(de) });
  }

  /** Executa em nome de um endereço qualquer. Fora daqui, só a montagem da gênese (scripts/) alcança. */
  protected semAssinatura(t: { de: Hex } & SemRemetente): Promise<Bloco> {
    return this.naFila(async () => {
      const { nonce } = await this.conta(t.de);
      const { valor = 0n, dados = "0x", gas = TETO_DE_GAS } = t;
      const tx = createLegacyTx({ nonce, gasPrice: TAXA_BASE, gasLimit: gas, to: t.para ?? undefined, value: valor, data: dados }, { common: REGRAS, freeze: false });
      const de = endereco(t.de);
      tx.getSenderAddress = () => de;
      const para = t.para ? (t.para.toLowerCase() as Hex) : null;
      return this.incluir(tx, () => txDoSistema({ nonce, de: de.toString(), para, valor, gas, dados }));
    });
  }

  private async incluir(tx: TypedTransaction, montar: (preco: bigint) => { tx: Transacao; bruta: Hex }): Promise<Bloco> {
    const { ultimo } = this.registro;
    const minimoDeGas = tx.getIntrinsicGas();
    if (tx.gasLimit < minimoDeGas) throw recusar(`intrinsic gas too low: have ${tx.gasLimit}, want ${minimoDeGas}`);
    const horario = Math.max(this.relogio(), ultimo.horario + 1);
    const vm = await this.maquina();
    try {
      const r = await runTx(vm, { tx, block: this.ambiente(ultimo.numero + 1, horario, ultimo.hash) });
      // o runTx só limpa as contas vazias que tocou no começo da transação seguinte
      await vm.evm.journal.cleanup();
      this.gasExecutado += r.totalGasSpent;
      const erro = r.execResult.exceptionError;
      const preco = r.amountSpent / r.totalGasSpent;
      const recibo: Recibo = {
        status: erro ? 0 : 1,
        contrato: r.createdAddress && !erro ? r.createdAddress.toString() : null,
        preco: numberToHex(preco),
        logs: r.receipt.logs.map(([de, topicos, dados]): Evento => ({ address: bytesToHex(de), topics: topicos.map((t) => bytesToHex(t)), data: bytesToHex(dados) })),
        ...(erro?.error === "revert" && r.execResult.returnValue.length && { erro: bytesToHex(r.execResult.returnValue) }),
      };
      const bloco = fecharBloco({ numero: ultimo.numero + 1, pai: ultimo.hash, horario, gasUsado: Number(r.totalGasSpent), linhas: 0, transacao: { ...montar(preco), recibo } });
      this.gravar(bloco);
      return bloco;
    } catch (e) {
      throw this.quebrou(e);
    } finally {
      this.estado.desfazer();
    }
  }

  /** Grava de uma vez o bloco e tudo o que ele mudou. */
  protected gravar(bloco: Bloco) {
    const mudancas = this.estado.mudancas();
    const linhas = mudancas.contas.length + mudancas.codigos.length + mudancas.posicoes.length + presencasDoBloco(bloco).length + (bloco.tx ? 3 : 2);
    bloco.linhas = this.linhasHoje(bloco.horario) + this.linhasAvulsas + linhas;
    if (JSON.stringify(bloco).length > MAX_TAMANHO_DO_BLOCO) throw recusar("oversized data: os eventos desta transação não cabem num bloco da rede de teste");
    this.banco.transacao(() => {
      this.estado.gravar(mudancas);
      gravarBloco(this.banco, bloco);
    });
    this.estado.confirmar();
    this.registro.ultimo = bloco;
    this.linhasGravadas += linhas;
    this.linhasAvulsas = 0;
  }

  // ─── bastidores ───────────────────────────────────────────────────────────────────────────

  protected naFila<T>(operacao: () => Promise<T>): Promise<T> {
    const vez = this.fila.then(operacao);
    this.fila = vez.catch(() => {});
    return vez;
  }

  private maquina(): Promise<VM> {
    return (this.vm ??= this.montarMaquina());
  }

  private async montarMaquina(): Promise<VM> {
    const vm = await createVM({
      common: REGRAS,
      stateManager: this.estado,
      blockchain: {
        getBlock: async (n) => ({ hash: () => hexToBytes(this.registro.bloco(n)!.hash) }),
        putBlock: async () => {},
        shallowCopy: () => {
          throw new Error("cópia da cadeia não é usada nesta rede");
        },
      },
    });
    const { precompiles } = vm.evm;
    for (const [numero, peso] of Object.entries(PESO)) {
      const chave = numero.padStart(40, "0");
      const original = precompiles.get(chave)!;
      precompiles.set(chave, async (entrada) => {
        const r = await original(entrada);
        this.gasExecutado += r.executionGasUsed * (peso - 1n);
        return r;
      });
    }
    return vm;
  }

  /** Falha do motor (não do contrato): descarta a máquina, que pode ter ficado pela metade, e explica. */
  private quebrou(e: unknown): unknown {
    if (e instanceof ErroRpc) return e;
    this.vm = undefined;
    return recusar(`a execução não pôde ser concluída: ${e instanceof Error ? e.message : String(e)}`);
  }

  private ambiente(numero: number, horario: number, pai: Hex, preco: bigint | undefined = TAXA_BASE): Block {
    return createBlock(
      { header: { number: numero, timestamp: horario, coinbase: TORNEIRA, gasLimit: TETO_DE_GAS, baseFeePerGas: preco === 0n ? 0n : TAXA_BASE, mixHash: sorteioDoBloco(pai) } },
      { common: REGRAS, skipConsensusFormatValidation: true },
    );
  }
}

// ─── funções puras ──────────────────────────────────────────────────────────────────────────

/** Gás cobrado antes de executar qualquer coisa: base, criação de contrato, dados e lista de acesso (regras do Cancun). */
function gasIntrinseco(dados: Uint8Array, cria: boolean, acessos: ListaDeAcesso = []): bigint {
  let gas = 21_000;
  if (cria) gas += 32_000 + 2 * Math.ceil(dados.length / 32);
  for (const b of dados) gas += b === 0 ? 4 : 16;
  for (const { storageKeys } of acessos) gas += 2_400 + 1_900 * storageKeys.length;
  return BigInt(gas);
}

/** Lê e confere a transação assinada; o que não vale sai com a mensagem que as carteiras reconhecem. */
function decodificar(bruta: Hex): { tx: TypedTransaction; de: Hex } {
  const tipo = Number.parseInt(bruta.slice(2, 4), 16);
  if (tipo === 3) throw recusar("transaction type not supported: esta rede não aceita transações com blob (tipo 3)");
  if (tipo < 0xc0 && tipo !== 1 && tipo !== 2) throw recusar(`transaction type not supported: tipo ${tipo}; use legacy, EIP-2930 ou EIP-1559`);
  let tx: TypedTransaction;
  let de: Hex;
  try {
    tx = createTxFromRLP(hexToBytes(bruta), { common: REGRAS });
    de = tx.getSenderAddress().toString();
  } catch (e) {
    const motivo = e instanceof Error ? e.message : String(e);
    if (/chain ID/i.test(motivo)) throw recusar(`invalid sender: invalid chain id for signer: esta rede é a ${CHAIN_ID}`);
    if (/maxPriorityFeePerGas/.test(motivo)) throw recusar("max priority fee per gas higher than max fee per gas");
    if (/initcode/i.test(motivo)) throw recusar("max initcode size exceeded: o código de criação passa de 49152 bytes");
    throw recusar(`invalid transaction: ${motivo}`);
  }
  // sem o chainId na assinatura (antes da EIP-155), a transação valeria também em outra rede
  if (tx.type === 0 && (tx.v === 27n || tx.v === 28n)) throw recusar("only replay-protected (EIP-155) transactions allowed over RPC");
  return { tx, de };
}

/** Transação assinada no formato do JSON-RPC. */
function descrever(tx: TypedTransaction, hash: Hex, de: Hex, preco: bigint): Transacao {
  return {
    type: numberToHex(tx.type),
    hash,
    chainId: numberToHex(CHAIN_ID),
    nonce: numberToHex(tx.nonce),
    from: de,
    to: tx.to ? tx.to.toString() : null,
    value: numberToHex(tx.value),
    gas: numberToHex(tx.gasLimit),
    input: bytesToHex(tx.data),
    gasPrice: numberToHex(preco),
    ...("maxFeePerGas" in tx && { maxFeePerGas: numberToHex(tx.maxFeePerGas), maxPriorityFeePerGas: numberToHex(tx.maxPriorityFeePerGas) }),
    ...("accessList" in tx && {
      accessList: tx.accessList.map(([de, chaves]) => ({ address: bytesToHex(de), storageKeys: chaves.map((c) => bytesToHex(c)) })),
      yParity: numberToHex(tx.v!),
    }),
    v: numberToHex(tx.v!),
    r: numberToHex(tx.r!),
    s: numberToHex(tx.s!),
  };
}

function semFundos(de: Hex, saldo: bigint, custo: bigint): ErroRpc {
  return recusar(`insufficient funds for gas * price + value: address ${de} have ${saldo} want ${custo}`);
}

const PANICOS: Record<number, string> = {
  0x01: "assert(false)",
  0x11: "arithmetic underflow or overflow",
  0x12: "division or modulo by zero",
  0x21: "enum overflow",
  0x31: "popping on an empty array",
  0x32: "out-of-bounds access of an array or bytesN",
  0x41: "out of memory",
};

/** Texto de `Error(string)` ou `Panic(uint256)`; erro customizado de contrato não tem texto. */
export function motivoDaReversao(dados: Hex): string | undefined {
  try {
    const { errorName, args } = decodeErrorResult({ data: dados });
    if (errorName === "Error") return String(args[0]);
    return `panic: ${PANICOS[Number(args[0])] ?? "unknown code"} (${numberToHex(args[0] as bigint)})`;
  } catch {
    return undefined;
  }
}

function falhaDeExecucao({ erro, retorno }: Simulacao): ErroRpc {
  if (erro !== "revert") return recusar(erro ?? "execution failed");
  const dados = bytesToHex(retorno);
  const motivo = motivoDaReversao(dados);
  return new ErroRpc(ERRO.revertido, motivo ? `execution reverted: ${motivo}` : "execution reverted", dados);
}
