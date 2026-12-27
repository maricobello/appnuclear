import { Account, Address, bytesToHex, equalsBytes, hexToBytes, unpadBytes } from "@ethereumjs/util";
import type { AccountFields, StateManagerInterface } from "@ethereumjs/common";
import { keccak256, type Hex } from "viem";
import type { Banco } from "./banco.ts";

const VAZIO = new Uint8Array(0);
export const HASH_SEM_CODIGO: Hex = "0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470";
/** Acima disto a memória do objeto é aliviada entre uma operação e outra (o banco continua com tudo). */
const MAX_POSICOES_EM_MEMORIA = 50_000;
const MAX_CONTAS_EM_MEMORIA = 20_000;
const MAX_CODIGOS_EM_MEMORIA = 300;

type Passo =
  | { tipo: "conta"; endereco: Hex; antes: Account | null }
  | { tipo: "posicao"; endereco: Hex; chave: Hex; antes: Uint8Array };

/** O que uma transação mudou, pronto para gravar (`null` = apagar). */
export interface Mudancas {
  contas: { endereco: Hex; conta: Account | null }[];
  codigos: { hash: Hex; codigo: Uint8Array }[];
  posicoes: { endereco: Hex; chave: Hex; valor: Hex | null }[];
}

/**
 * Estado atual da rede (contas, código e armazenamento dos contratos) no formato que a EVM espera.
 *
 * Lê do banco sob demanda e guarda em memória. Toda escrita da EVM fica só na memória, anotada num
 * diário que permite desfazer: `checkpoint`/`commit`/`revert` são as subchamadas da própria EVM;
 * `mudancas`, `confirmar` e `desfazer` fecham a operação inteira (transação gravada ou leitura descartada).
 */
export class Estado implements StateManagerInterface {
  private readonly banco: Banco;
  private readonly contas = new Map<Hex, Account | null>();
  private readonly codigos = new Map<Hex, Uint8Array>();
  private readonly posicoes = new Map<Hex, Map<Hex, Uint8Array>>();
  private totalDePosicoes = 0;
  private diario: Passo[] = [];
  private marcas: number[] = [];
  private readonly originais = new Map<string, Uint8Array>();
  /** linhas buscadas no banco (a cota diária do plano grátis conta leituras) */
  linhasLidas = 0;

  constructor(banco: Banco) {
    this.banco = banco;
  }

  // ─── leitura e escrita em memória ─────────────────────────────────────────────────────────

  private lerConta(endereco: Hex): Account | null {
    let conta = this.contas.get(endereco);
    if (conta === undefined) {
      const linha = this.banco.exec<{ nonce: number; saldo: string; codigo: Hex | null }>("SELECT nonce, saldo, codigo FROM contas WHERE endereco = ?", endereco)[0];
      this.linhasLidas++;
      conta = linha ? new Account(BigInt(linha.nonce), BigInt(linha.saldo), undefined, hexToBytes(linha.codigo ?? HASH_SEM_CODIGO)) : null;
      this.contas.set(endereco, conta);
    }
    return conta;
  }

  private escreverConta(endereco: Hex, conta: Account | null) {
    this.diario.push({ tipo: "conta", endereco, antes: this.lerConta(endereco) });
    this.contas.set(endereco, conta);
  }

  private lerCodigo(hash: Hex): Uint8Array {
    if (hash === HASH_SEM_CODIGO) return VAZIO;
    let codigo = this.codigos.get(hash);
    if (!codigo) {
      codigo = this.banco.exec<{ codigo: Uint8Array }>("SELECT codigo FROM codigos WHERE hash = ?", hash)[0]?.codigo;
      this.linhasLidas++;
      if (!codigo) throw new Error(`código ${hash} ausente do banco`);
      this.codigos.set(hash, codigo);
    }
    return codigo;
  }

  private lerPosicao(endereco: Hex, chave: Hex): Uint8Array {
    let doContrato = this.posicoes.get(endereco);
    if (!doContrato) this.posicoes.set(endereco, (doContrato = new Map()));
    let valor = doContrato.get(chave);
    if (valor === undefined) {
      const linha = this.banco.exec<{ valor: Hex }>("SELECT valor FROM armazenamento WHERE endereco = ? AND chave = ?", endereco, chave)[0];
      this.linhasLidas++;
      valor = linha ? hexToBytes(linha.valor) : VAZIO;
      doContrato.set(chave, valor);
      this.totalDePosicoes++;
    }
    return valor;
  }

  private escreverPosicao(endereco: Hex, chave: Hex, valor: Uint8Array) {
    this.diario.push({ tipo: "posicao", endereco, chave, antes: this.lerPosicao(endereco, chave) });
    this.posicoes.get(endereco)!.set(chave, valor);
  }

  // ─── fechamento de uma operação ───────────────────────────────────────────────────────────

  /** O que mudou desde a última confirmação, sem o que voltou ao valor de antes. */
  mudancas(): Mudancas {
    const contas = new Map<Hex, Account | null>();
    const posicoes = new Map<string, Extract<Passo, { tipo: "posicao" }>>();
    for (const p of this.diario) {
      if (p.tipo === "conta") {
        if (!contas.has(p.endereco)) contas.set(p.endereco, p.antes);
      } else if (!posicoes.has(p.endereco + p.chave)) posicoes.set(p.endereco + p.chave, p);
    }
    const m: Mudancas = { contas: [], codigos: [], posicoes: [] };
    for (const [endereco, antes] of contas) {
      const conta = this.lerConta(endereco);
      const mudouCodigo = conta !== null && !(antes && equalsBytes(antes.codeHash, conta.codeHash));
      if (conta === antes || (conta && antes && !mudouCodigo && conta.nonce === antes.nonce && conta.balance === antes.balance)) continue;
      m.contas.push({ endereco, conta });
      const hash = conta ? bytesToHex(conta.codeHash) : HASH_SEM_CODIGO;
      if (mudouCodigo && hash !== HASH_SEM_CODIGO) m.codigos.push({ hash, codigo: this.lerCodigo(hash) });
    }
    for (const { endereco, chave, antes } of posicoes.values()) {
      const valor = this.lerPosicao(endereco, chave);
      if (!equalsBytes(valor, antes)) m.posicoes.push({ endereco, chave, valor: valor.length ? bytesToHex(valor) : null });
    }
    return m;
  }

  /** Grava no banco o que `mudancas` listou (dentro da transação de quem chama). */
  gravar(m: Mudancas) {
    for (const { endereco, conta } of m.contas) {
      if (!conta) this.banco.exec("DELETE FROM contas WHERE endereco = ?", endereco);
      else gravarConta(this.banco, endereco, Number(conta.nonce), conta.balance, bytesToHex(conta.codeHash));
    }
    for (const { hash, codigo } of m.codigos) this.banco.exec("INSERT OR IGNORE INTO codigos (hash, codigo) VALUES (?, ?)", hash, codigo);
    for (const { endereco, chave, valor } of m.posicoes) {
      if (valor === null) this.banco.exec("DELETE FROM armazenamento WHERE endereco = ? AND chave = ?", endereco, chave);
      else this.banco.exec("INSERT INTO armazenamento (endereco, chave, valor) VALUES (?, ?, ?) ON CONFLICT (endereco, chave) DO UPDATE SET valor = excluded.valor", endereco, chave, valor);
    }
  }

  /** A operação valeu: esquece como desfazê-la. */
  confirmar() {
    this.diario = [];
    this.marcas = [];
    this.originais.clear();
    if (this.totalDePosicoes > MAX_POSICOES_EM_MEMORIA) {
      this.posicoes.clear();
      this.totalDePosicoes = 0;
    }
    if (this.contas.size > MAX_CONTAS_EM_MEMORIA) this.contas.clear();
    if (this.codigos.size > MAX_CODIGOS_EM_MEMORIA) this.codigos.clear();
  }

  /** Volta tudo ao que era antes da operação (leituras, estimativas e transações recusadas). */
  desfazer() {
    this.voltarAte(0);
    this.confirmar();
  }

  private voltarAte(marca: number) {
    for (let i = this.diario.length - 1; i >= marca; i--) {
      const p = this.diario[i];
      if (p.tipo === "conta") this.contas.set(p.endereco, p.antes);
      else this.posicoes.get(p.endereco)!.set(p.chave, p.antes);
    }
    this.diario.length = marca;
  }

  // ─── interface que a EVM usa ──────────────────────────────────────────────────────────────

  async checkpoint() {
    this.marcas.push(this.diario.length);
  }
  async commit() {
    this.marcas.pop();
  }
  async revert() {
    this.voltarAte(this.marcas.pop() ?? 0);
  }

  async getAccount(endereco: Address): Promise<Account | undefined> {
    const conta = this.lerConta(endereco.toString());
    // cópia: quem recebe altera os campos antes de devolver com putAccount
    return conta ? copiar(conta) : undefined;
  }
  async putAccount(endereco: Address, conta?: Account) {
    this.escreverConta(endereco.toString(), conta ? copiar(conta) : null);
  }
  async deleteAccount(endereco: Address) {
    const e = endereco.toString();
    if (this.lerConta(e)) await this.clearStorage(endereco);
    this.escreverConta(e, null);
  }
  async modifyAccountFields(endereco: Address, campos: AccountFields) {
    await this.putAccount(endereco, Object.assign((await this.getAccount(endereco)) ?? new Account(), campos));
  }

  async getCode(endereco: Address): Promise<Uint8Array> {
    const conta = this.lerConta(endereco.toString());
    return conta ? this.lerCodigo(bytesToHex(conta.codeHash)) : VAZIO;
  }
  async getCodeSize(endereco: Address): Promise<number> {
    return (await this.getCode(endereco)).length;
  }
  async putCode(endereco: Address, codigo: Uint8Array) {
    const hash = codigo.length ? keccak256(codigo) : HASH_SEM_CODIGO;
    if (codigo.length) this.codigos.set(hash, codigo);
    await this.modifyAccountFields(endereco, { codeHash: hexToBytes(hash) });
  }

  async getStorage(endereco: Address, chave: Uint8Array): Promise<Uint8Array> {
    return this.lerPosicao(endereco.toString(), bytesToHex(chave));
  }
  async putStorage(endereco: Address, chave: Uint8Array, valor: Uint8Array) {
    this.escreverPosicao(endereco.toString(), bytesToHex(chave), unpadBytes(valor));
  }
  async clearStorage(endereco: Address) {
    const e = endereco.toString();
    const chaves = new Set(this.posicoes.get(e)?.keys());
    for (const l of this.banco.exec<{ chave: Hex }>("SELECT chave FROM armazenamento WHERE endereco = ?", e)) chaves.add(l.chave);
    this.linhasLidas += chaves.size;
    for (const chave of chaves) if (this.lerPosicao(e, chave).length) this.escreverPosicao(e, chave, VAZIO);
  }

  /** Valor de cada posição no início da transação: a EVM usa para cobrar e reembolsar o SSTORE. */
  readonly originalStorageCache = {
    get: async (endereco: Address, chave: Uint8Array): Promise<Uint8Array> => {
      const [e, c] = [endereco.toString(), bytesToHex(chave)];
      let valor = this.originais.get(e + c);
      if (!valor) this.originais.set(e + c, (valor = this.lerPosicao(e, c)));
      return valor;
    },
    clear: () => this.originais.clear(),
  };

  clearCaches() {}
  // A rede guarda só o estado atual, sem árvore de Merkle: não há raiz para calcular nem para onde voltar.
  getStateRoot(): Promise<Uint8Array> {
    throw new Error("raiz de estado não existe nesta rede");
  }
  setStateRoot(): Promise<void> {
    throw new Error("raiz de estado não existe nesta rede");
  }
  hasStateRoot(): Promise<boolean> {
    throw new Error("raiz de estado não existe nesta rede");
  }
  shallowCopy(): StateManagerInterface {
    throw new Error("cópia do estado não é usada nesta rede");
  }
}

/** Contas sem código ficam com a coluna `codigo` nula: é o caso de toda carteira. */
export function gravarConta(banco: Banco, endereco: Hex, nonce: number, saldo: bigint, hashDoCodigo: Hex) {
  banco.exec(
    "INSERT INTO contas (endereco, nonce, saldo, codigo) VALUES (?, ?, ?, ?) ON CONFLICT (endereco) DO UPDATE SET nonce = excluded.nonce, saldo = excluded.saldo, codigo = excluded.codigo",
    endereco,
    nonce,
    saldo.toString(),
    hashDoCodigo === HASH_SEM_CODIGO ? null : hashDoCodigo,
  );
}

function copiar(conta: Account): Account {
  return Object.assign(Object.create(Object.getPrototypeOf(conta)), conta);
}
