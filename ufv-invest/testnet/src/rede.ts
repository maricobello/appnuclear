import { DurableObject } from "cloudflare:workers";
import type { Banco, Valor } from "./cadeia/banco.ts";
import { REDE } from "./dados.ts";
import { Servico } from "./servico.ts";

/** O armazenamento da rede sobre o SQLite do Durable Object. */
class BancoDoObjeto implements Banco {
  private readonly storage: DurableObjectStorage;
  constructor(storage: DurableObjectStorage) {
    this.storage = storage;
  }

  exec<T extends Record<string, Valor>>(sql: string, ...valores: Valor[]): T[] {
    const linhas = this.storage.sql.exec(sql, ...valores).toArray();
    // aqui um BLOB volta como ArrayBuffer
    for (const l of linhas) for (const coluna in l) if (l[coluna] instanceof ArrayBuffer) (l as Record<string, unknown>)[coluna] = new Uint8Array(l[coluna]);
    return linhas as unknown as T[];
  }

  transacao<T>(fn: () => T): T {
    return this.storage.transactionSync(fn);
  }
}

/** A rede inteira mora neste objeto: há um só, chamado "rede". */
export class Rede extends DurableObject {
  private readonly servico: Servico;

  constructor(ctx: DurableObjectState, env: object) {
    super(ctx, env);
    this.servico = new Servico(new BancoDoObjeto(ctx.storage), REDE);
  }

  override fetch(pedido: Request): Promise<Response> {
    return this.servico.atender(pedido, pedido.headers.get("cf-connecting-ip") ?? "local");
  }

  rodarRobo() {
    return this.servico.rodarRobo();
  }
}
