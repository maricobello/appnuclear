/**
 * Armazenamento da rede. O mesmo código roda sobre o SQLite do Durable Object (src/rede.ts) e sobre o
 * `node:sqlite` (scripts/banco-node.ts: testes e montagem da gênese); os dois são síncronos.
 */
export type Valor = string | number | null | Uint8Array;

export interface Banco {
  /** Executa um comando e devolve as linhas (BLOB sempre como Uint8Array). */
  exec<T extends Record<string, Valor>>(sql: string, ...valores: Valor[]): T[];
  /** Tudo ou nada: se `fn` lançar, nenhuma gravação fica. */
  transacao<T>(fn: () => T): T;
}

/** Muda quando o esquema abaixo muda: junto com a gênese, decide se a rede gravada ainda serve. */
export const VERSAO_DO_ESQUEMA = 1;

/**
 * Tabelas enxutas de propósito: o plano grátis conta cada linha gravada (e cada entrada de índice), por
 * isso as chaves são a própria tabela (WITHOUT ROWID) e transação e recibo moram na linha do bloco.
 */
const TABELAS: Record<string, string> = {
  meta: "(chave TEXT PRIMARY KEY, valor TEXT NOT NULL) WITHOUT ROWID",
  contas: "(endereco TEXT PRIMARY KEY, nonce INTEGER NOT NULL, saldo TEXT NOT NULL, codigo TEXT) WITHOUT ROWID",
  codigos: "(hash TEXT PRIMARY KEY, codigo BLOB NOT NULL) WITHOUT ROWID",
  armazenamento: "(endereco TEXT, chave TEXT, valor TEXT NOT NULL, PRIMARY KEY (endereco, chave)) WITHOUT ROWID",
  blocos: "(numero INTEGER PRIMARY KEY, dados TEXT NOT NULL)",
  // hash do bloco ou da transação → número do bloco
  hashes: "(hash TEXT PRIMARY KEY, bloco INTEGER NOT NULL) WITHOUT ROWID",
  // quem aparece em cada bloco: remetente, destino, contrato criado, emissor de evento, endereço em tópico
  presencas: "(endereco TEXT, bloco INTEGER, PRIMARY KEY (endereco, bloco)) WITHOUT ROWID",
  torneira: "(endereco TEXT PRIMARY KEY, quando INTEGER NOT NULL) WITHOUT ROWID",
};

export function criarTabelas(banco: Banco) {
  for (const [nome, colunas] of Object.entries(TABELAS)) banco.exec(`CREATE TABLE IF NOT EXISTS ${nome} ${colunas}`);
}

export function apagarTabelas(banco: Banco) {
  for (const nome of Object.keys(TABELAS)) banco.exec(`DROP TABLE IF EXISTS ${nome}`);
}

export function lerMeta(banco: Banco, chave: string): string | undefined {
  return banco.exec<{ valor: string }>("SELECT valor FROM meta WHERE chave = ?", chave)[0]?.valor;
}

export function gravarMeta(banco: Banco, chave: string, valor: string) {
  banco.exec("INSERT INTO meta (chave, valor) VALUES (?, ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor", chave, valor);
}
