import type { Banco } from "./cadeia/banco.ts";
import { Cadeia } from "./cadeia/cadeia.ts";
import { ERRO, ErroRpc } from "./cadeia/erros.ts";
import { CHAIN_ID, MOEDA, NOME_DA_REDE } from "./constantes.ts";
import type { DadosDaRede } from "./dados.ts";
import { avisar, explorar } from "./explorador/paginas.ts";
import { prepararBanco } from "./genese.ts";
import { ErroDeLimite, Limites } from "./limites.ts";
import { rodarRobo, ultimaExecucao, type ResultadoDoRobo } from "./robo.ts";
import { METODOS } from "./rpc/metodos.ts";
import { atender, respostaDeErro, type Medidor } from "./rpc/servidor.ts";
import { lerCarteira, Recusa, Torneira } from "./torneira.ts";

/** Corpo máximo de um pedido. */
export const MAX_CORPO = 256 * 1024;
/**
 * Gás que um pedido (um lote, na prática) pode executar antes de ter o resto recusado. O Durable Object é
 * derrubado se um pedido passar de 30 s de processador; 30 milhões de gás levam cerca de 1 s.
 */
export const TRABALHO_POR_PEDIDO = 100_000_000n;

export const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "*",
  "access-control-expose-headers": "Retry-After",
  "access-control-max-age": "86400",
};

/**
 * Tudo o que a rede atende por HTTP, sobre um banco qualquer: o Durable Object (src/rede.ts) entrega o
 * dele e os testes, o do Node.
 */
export class Servico {
  readonly cadeia: Cadeia;
  private readonly banco: Banco;
  private readonly dados: DadosDaRede;
  private readonly limites: Limites;
  private readonly torneira: Torneira;
  private fila: Promise<unknown> = Promise.resolve();

  constructor(banco: Banco, dados: DadosDaRede, relogio = () => Math.floor(Date.now() / 1000)) {
    prepararBanco(banco, dados.genese);
    this.banco = banco;
    this.dados = dados;
    this.cadeia = new Cadeia(banco, relogio);
    this.limites = new Limites(relogio);
    this.torneira = new Torneira(banco, this.cadeia, dados);
  }

  async atender(pedido: Request, ip: string): Promise<Response> {
    const { pathname, searchParams } = new URL(pedido.url);
    const rota = `${pedido.method === "HEAD" ? "GET" : pedido.method} ${pathname}`;
    const medir = this.medidor(ip);
    try {
      if (pedido.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
      if (rota === "POST /" || rota === "POST /rpc") return await this.rpc(pedido, ip, medir);
      if (rota === "POST /torneira") {
        const corpo = await lerJson(pedido);
        return await medir(async () => json(await this.torneira.usar(corpo, ip)));
      }
      if (rota === "GET /torneira") {
        return await medir(async () => {
          const endereco = lerCarteira(searchParams.get("endereco"));
          const proximoUso = this.torneira.proximoUso(endereco);
          return json({ endereco, pode: proximoUso === 0, proximoUso: proximoUso || null });
        });
      }
      if (rota === "GET /saude") return await medir(() => this.saude());
      if (rota.startsWith("GET ")) return (await medir(async () => explorar(pedido, this.cadeia, this.dados))) ?? avisar(pedido, "naoAchei", 404);
      return json({ erro: "Endereço ou método inexistente.", codigo: "inexistente" }, 404);
    } catch (e) {
      const pagina = rota.startsWith("GET ") && !["/torneira", "/saude"].includes(pathname);
      if (pagina && e instanceof ErroDeLimite) return avisar(pedido, "muitosPedidos", 429, { "retry-after": String(e.espera) });
      return this.falha(e);
    }
  }

  rodarRobo(): Promise<ResultadoDoRobo> {
    return this.umaPorVez(() => rodarRobo(this.banco, { cadeia: this.cadeia, dados: this.dados }));
  }

  /**
   * Roda uma operação por vez, do começo ao fim, para a conta do que cada uma gastou não se misturar com a das
   * outras. Quem chama já leu o corpo do pedido: aqui dentro ninguém espera pela rede.
   */
  private umaPorVez<T>(operacao: () => Promise<T>): Promise<T> {
    const vez = this.fila.then(operacao);
    this.fila = vez.catch(() => {});
    return vez;
  }

  /** Confere os limites antes de cada operação de um pedido e cobra do IP, depois, o que ela gastou. */
  private medidor(ip: string): Medidor {
    const { cadeia, limites } = this;
    let doPedido = 0n;
    return (executar) =>
      this.umaPorVez(async () => {
        limites.conferir(ip);
        if (doPedido > TRABALHO_POR_PEDIDO) throw new ErroDeLimite("rate limit exceeded: lote pesado demais; divida em pedidos menores", 1);
        const [antes, gravadas, lidas] = [cadeia.gasExecutado, cadeia.linhasGravadas, cadeia.linhasLidas];
        try {
          return await executar();
        } finally {
          const gas = cadeia.gasExecutado - antes;
          doPedido += gas;
          limites.cobrar(ip, { gas: Number(gas), gravadas: cadeia.linhasGravadas - gravadas, lidas: cadeia.linhasLidas - lidas });
        }
      });
  }

  private async rpc(pedido: Request, ip: string, medir: Medidor): Promise<Response> {
    let corpo: unknown;
    try {
      corpo = await lerJson(pedido);
      this.limites.conferir(ip);
    } catch (e) {
      const id = (corpo as { id?: string | number } | undefined)?.id ?? null;
      const [status, extras] = e instanceof ErroDeLimite ? [429, { "retry-after": String(e.espera) }] : [e instanceof CorpoGrande ? 413 : 400, {}];
      return json(respostaDeErro(id, e), status, extras);
    }
    // o saldo pode acabar enquanto o pedido espera a vez; num lote, cada item leva a sua própria recusa
    let espera = 0;
    const resposta = await atender(this.cadeia, METODOS, corpo, (executar) =>
      medir(executar).catch((e) => {
        if (e instanceof ErroDeLimite) espera = e.espera;
        throw e;
      }),
    );
    if (!resposta) return new Response(null, { status: 204, headers: CORS });
    return espera && !Array.isArray(resposta) ? json(resposta, 429, { "retry-after": String(espera) }) : json(resposta);
  }

  private async saude(): Promise<Response> {
    const { ultimo } = this.cadeia.registro;
    const contratos = [];
    for (const [endereco, { contrato, nome }] of Object.entries(this.dados.contratos)) {
      contratos.push({ endereco, contrato, ...(nome && { nome }), presente: (await this.cadeia.codigo(endereco as `0x${string}`)) !== "0x" });
    }
    const ok = contratos.every((c) => c.presente);
    return json(
      {
        ok,
        rede: NOME_DA_REDE,
        chainId: CHAIN_ID,
        moeda: MOEDA,
        genese: this.dados.genese.versao,
        desde: this.dados.genese.horario,
        agora: this.cadeia.agora(),
        bloco: { numero: ultimo.numero, horario: ultimo.horario, hash: ultimo.hash },
        linhasGravadasHoje: this.cadeia.linhasHoje(),
        robo: ultimaExecucao(this.banco),
        contratos,
      },
      ok ? 200 : 503,
    );
  }

  private falha(e: unknown): Response {
    if (e instanceof Recusa) {
      const espera = e.podeEm && Math.max(1, e.podeEm - this.cadeia.agora());
      return json({ erro: e.message, codigo: e.codigo, ...(e.podeEm && { proximoUso: e.podeEm }) }, e.status, espera ? { "retry-after": String(espera) } : {});
    }
    if (e instanceof ErroDeLimite) return json({ erro: `Muitos pedidos da sua conexão. Tente de novo em ${e.espera} s.`, codigo: "muitos_pedidos" }, 429, { "retry-after": String(e.espera) });
    if (e instanceof ErroRpc) return json({ erro: e.message, codigo: "pedido_invalido" }, e instanceof CorpoGrande ? 413 : 400);
    console.error(e);
    return json({ erro: "A rede de teste falhou ao atender este pedido. Tente de novo.", codigo: "falha_interna" }, 500);
  }
}

class CorpoGrande extends ErroRpc {}

/** Lê o corpo sem passar do limite, mesmo quando o tamanho não veio declarado. */
async function lerJson(pedido: Request): Promise<unknown> {
  const grande = () => new CorpoGrande(ERRO.pedidoInvalido, `request too large: o corpo passa de ${MAX_CORPO / 1024} KiB`);
  if (Number(pedido.headers.get("content-length") ?? 0) > MAX_CORPO) throw grande();
  const bytes = await pedido.arrayBuffer();
  if (bytes.byteLength > MAX_CORPO) throw grande();
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new ErroRpc(ERRO.json, "parse error: o corpo não é um JSON válido");
  }
}

export function json(dados: unknown, status = 200, extras: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(dados), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...CORS, ...extras } });
}
