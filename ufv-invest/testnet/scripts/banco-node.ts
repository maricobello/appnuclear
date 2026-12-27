import { DatabaseSync, type StatementSync } from "node:sqlite";
import type { Banco, Valor } from "../src/cadeia/banco.ts";

/** O armazenamento da rede sobre o SQLite do Node: usado nos testes e na montagem da gênese. */
export class BancoNode implements Banco {
  private readonly db: DatabaseSync;
  private readonly prontos = new Map<string, StatementSync>();

  constructor(arquivo = ":memory:") {
    this.db = new DatabaseSync(arquivo);
  }

  exec<T extends Record<string, Valor>>(sql: string, ...valores: Valor[]): T[] {
    let comando = this.prontos.get(sql);
    if (!comando) this.prontos.set(sql, (comando = this.db.prepare(sql)));
    return comando.all(...valores) as T[];
  }

  transacao<T>(fn: () => T): T {
    this.db.exec("BEGIN");
    try {
      const r = fn();
      this.db.exec("COMMIT");
      return r;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  fechar() {
    this.db.close();
  }
}
