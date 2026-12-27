import { decodeFunctionResult, encodeFunctionData, getAddress, hexToBigInt, parseAbi, type Hex } from "viem";
import type { Cadeia } from "../cadeia/cadeia.ts";
import { TIPO_DO_SISTEMA, type Bloco } from "../cadeia/registro.ts";
import { CHAIN_ID, MOEDA, NOME_DA_REDE, OPERADOR, rotuloDe, URL_PUBLICA } from "../constantes.ts";
import type { DadosDaRede } from "../dados.ts";
import { Leitor, type Decodificado } from "./decodificar.ts";
import { ESTILO } from "./estilo.ts";
import { html, type Html } from "./html.ts";
import { dataHora, encurtar, escolherIdioma, haQuantoTempo, numero, TEXTOS, type Idioma, type Textos } from "./idioma.ts";

const POR_PAGINA = 20;
const LEITURAS = parseAbi(["function balanceOf(address) view returns (uint256)", "function investorOf(address) view returns (bool, uint16, uint64)", "function isVerified(address) view returns (bool)"]);

/**
 * O explorador: páginas em HTML puro, sem JavaScript, lidas direto da cadeia. Devolve `undefined` quando o
 * endereço não é de uma página dele.
 */
export async function explorar(pedido: Request, cadeia: Cadeia, dados: DadosDaRede): Promise<Response | undefined> {
  const url = new URL(pedido.url);
  const p = new Pagina(pedido, cadeia, dados);
  if (url.pathname === "/") return p.inicio();
  if (url.pathname === "/busca") return p.busca(url.searchParams.get("q") ?? "");
  const [, tipo, valor, sobra] = url.pathname.split("/");
  if (sobra !== undefined || !["tx", "address", "token", "block"].includes(tipo)) return undefined;
  const v = (valor ?? "").toLowerCase();
  if (tipo === "tx" && ehHash(v)) return p.transacao(v);
  if (tipo === "token" && ehEndereco(v)) return p.ir(`/address/${v}`, 301);
  if (tipo === "address" && ehEndereco(v)) return p.endereco(v, Number(url.searchParams.get("antes")) || undefined);
  if (tipo === "block" && (/^\d{1,15}$/.test(v) || ehHash(v))) return p.bloco(ehHash(v) ? cadeia.registro.porHash(v) : cadeia.registro.bloco(Number(v)));
  return p.naoAchei();
}

const ehHash = (v: string): v is Hex => /^0x[0-9a-f]{64}$/.test(v);
const ehEndereco = (v: string): v is Hex => /^0x[0-9a-f]{40}$/.test(v);

/** Página de aviso fora das rotas (limite de uso, por exemplo). */
export function avisar(pedido: Request, qual: "muitosPedidos" | "naoAchei", status: number, cabecalhos: Record<string, string> = {}): Response {
  const { idioma, escolhido } = escolherIdioma(pedido);
  const t = TEXTOS[idioma];
  const explica = qual === "muitosPedidos" ? t.muitosPedidosExplica : t.naoAcheiExplica;
  return montar(pedido, idioma, escolhido, t[qual], html`<h1>${t[qual]}</h1><p>${explica}</p>`, status, cabecalhos);
}

class Pagina {
  private readonly pedido: Request;
  private readonly cadeia: Cadeia;
  private readonly dados: DadosDaRede;
  private readonly idioma: Idioma;
  private readonly escolhido: boolean;
  private readonly t: Textos;
  private readonly leitor: Leitor;

  constructor(pedido: Request, cadeia: Cadeia, dados: DadosDaRede) {
    const { idioma, escolhido } = escolherIdioma(pedido);
    this.pedido = pedido;
    this.cadeia = cadeia;
    this.dados = dados;
    this.idioma = idioma;
    this.escolhido = escolhido;
    this.t = TEXTOS[idioma];
    this.leitor = new Leitor(dados, idioma);
  }

  // ─── páginas ──────────────────────────────────────────────────────────────────────────────

  inicio(): Response {
    const { t, cadeia } = this;
    const { ultimo } = cadeia.registro;
    const recentes: Bloco[] = [];
    for (let n = ultimo.numero; n > 0 && recentes.length < POR_PAGINA && n > ultimo.numero - 200; n--) {
      const b = cadeia.registro.bloco(n)!;
      if (b.tx) recentes.push(b);
    }
    const contratos = Object.keys(this.dados.contratos) as Hex[];
    return this.responder(
      t.titulo,
      html`<h1>${NOME_DA_REDE}</h1>
<p>${t.resumo}</p>
<p class="sub">${t.ultimoBloco}: <a href="${this.rota(`/block/${ultimo.numero}`)}">${this.num(ultimo.numero)}</a>, ${this.ha(ultimo.horario)}</p>
<section aria-labelledby="ultimas"><h2 id="ultimas">${t.ultimasTransacoes}</h2>${this.lista(recentes)}</section>
<section aria-labelledby="contratos"><h2 id="contratos">${t.contratos}</h2>
<ul class="lista cartao">${contratos.map((e) => html`<li>${this.elo(e)}<p><code>${getAddress(e)}</code></p></li>`)}</ul></section>
<section aria-labelledby="adicionar"><h2 id="adicionar">${t.adicionar}</h2><p>${t.adicionarComo}</p>
${this.ficha([
  [t.nomeDaRede, html`<code>${NOME_DA_REDE}</code>`],
  [t.enderecoRpc, html`<code>${URL_PUBLICA}</code>`],
  [t.idDaCadeia, html`<code>${CHAIN_ID}</code>`],
  [t.simbolo, html`<code>${MOEDA.simbolo}</code>`],
  [t.explorar, html`<code>${URL_PUBLICA}</code>`],
])}</section>`,
    );
  }

  transacao(hash: Hex): Response {
    const { t, leitor } = this;
    const b = this.cadeia.registro.porHash(hash);
    // o mesmo índice guarda os hashes de bloco
    if (b && b.tx?.hash !== hash) return this.ir(`/block/${b.numero}`);
    if (!b?.tx || !b.recibo) return this.naoAchei();
    const { tx, recibo } = b;
    const daRede = tx.type === TIPO_DO_SISTEMA;
    const chamada = leitor.chamada(b);
    const frase = leitor.frase(b);
    const conhecido = tx.to !== null && this.dados.contratos[tx.to] !== undefined;
    return this.responder(
      `${t.transacao} ${encurtar(hash)}`,
      html`<p class="sub">${t.transacao}</p><h1>${frase}</h1>
<p>${recibo.status ? html`<span class="selo bom">${t.sucesso}</span>` : html`<span class="selo ruim">${t.revertida}</span>`}${daRede && html` <span class="selo aviso">${t.daRede}</span>`}</p>
${daRede && html`<p class="sub">${t.daRedeExplica}</p>`}
${this.ficha([
  [t.motivo, !recibo.status && (leitor.motivo(b) ?? t.semMotivo)],
  [t.hash, html`<code>${tx.hash}</code>`],
  [t.bloco, html`<a href="${this.rota(`/block/${b.numero}`)}">${this.num(b.numero)}</a>`],
  [t.horario, this.quando(b.horario)],
  [t.de, this.enderecoCompleto(tx.from)],
  [t.para, tx.to && this.enderecoCompleto(tx.to)],
  [t.criou, recibo.contrato && this.enderecoCompleto(recibo.contrato)],
  [t.valor, leitor.moeda(hexToBigInt(tx.value))],
  [t.taxa, leitor.moeda(BigInt(b.gasUsado) * hexToBigInt(recibo.preco))],
  [t.gas, `${this.num(b.gasUsado)} ${t.gasDe} ${this.num(Number(tx.gas))}`],
  [t.nonce, this.num(Number(tx.nonce))],
])}
${tx.to && html`<section aria-labelledby="funcao"><h2 id="funcao">${t.funcao}</h2>${chamada ? this.decodificado(chamada) : html`<p>${tx.input === "0x" ? t.semDados : t.desconhecida}</p>`}${chamada && !conhecido && html`<p class="sub">${t.desconhecida}</p>`}</section>`}
<section aria-labelledby="eventos"><h2 id="eventos">${t.eventos}</h2>
${recibo.logs.length === 0 && html`<p>${t.nenhumEvento}</p>`}
${recibo.logs.slice(0, 50).map((l) => {
  const e = leitor.evento(l);
  return html`<p class="sub">${this.elo(l.address)}</p>${e ? this.decodificado(e) : this.ficha([...l.topics.map((x, i): [string, Html] => [`topic ${i}`, html`<code>${x}</code>`]), ["data", html`<code>${cortar(l.data)}</code>`]])}`;
})}</section>
${tx.input !== "0x" && html`<details><summary>${t.dadosBrutos}: ${this.num(tx.input.length / 2 - 1)} ${t.bytes}</summary><pre>${cortar(tx.input, 4_000)}</pre></details>`}`,
    );
  }

  async endereco(endereco: Hex, antes = Number.MAX_SAFE_INTEGER): Promise<Response> {
    const { t, cadeia, leitor, dados } = this;
    const [saldo, nonce, codigo] = [await cadeia.saldo(endereco), await cadeia.nonce(endereco), await cadeia.codigo(endereco)];
    const contrato = codigo !== "0x";
    const daRede = rotuloDe(endereco) !== undefined;
    const nome = leitor.quem(endereco);
    const saldos = [leitor.moeda(saldo)];
    for (const [token, c] of Object.entries(dados.contratos)) {
      if (!c.simbolo) continue;
      const quanto = await this.ler<bigint>(token as Hex, "balanceOf", endereco);
      if (quanto) saldos.push(c.contrato === "UFVPlantToken" ? `${leitor.cotas(quanto)} · ${leitor.usina(token as Hex)}` : `${numero(quanto, 18, this.idioma)} ${c.simbolo}`);
    }
    let cadastro: string | false = false;
    if (dados.registro && !contrato && !daRede) {
      const [, , ate] = (await this.ler<[boolean, number, bigint]>(dados.registro, "investorOf", endereco)) ?? [];
      cadastro = (await this.ler<boolean>(dados.registro, "isVerified", endereco)) && ate ? `${t.cadastroAte} ${leitor.dia(ate)}` : t.semCadastro;
    }
    const blocos = cadeia.registro.blocosDe(endereco, antes, POR_PAGINA + 1);
    const tipo = daRede ? t.contaDaRede : contrato ? t.contrato : t.carteira;
    return this.responder(
      `${tipo} ${nome}`,
      html`<p class="sub">${tipo}</p><h1>${nome}</h1>
${daRede && html`<p>${t.contaDaRedeExplica}</p>`}
${this.ficha([
  [t.endereco, html`<code>${getAddress(endereco)}</code>`],
  [t.saldos, html`<ul>${saldos.map((s) => html`<li>${s}</li>`)}</ul>`],
  [t.cadastro, cadastro],
  [t.enviadas, !contrato && this.num(Number(nonce))],
])}
<section aria-labelledby="transacoes"><h2 id="transacoes">${t.transacoes}</h2>${blocos.length ? this.lista(blocos.slice(0, POR_PAGINA)) : html`<p>${t.nenhuma}</p>`}
<p class="passos">${antes < Number.MAX_SAFE_INTEGER && html`<a href="${this.rota(`/address/${endereco}`)}">${t.maisNovas}</a>`}
${blocos.length > POR_PAGINA && html`<a href="${this.rota(`/address/${endereco}`, { antes: String(blocos[POR_PAGINA - 1].numero) })}">${t.maisAntigas}</a>`}</p></section>`,
    );
  }

  bloco(b: Bloco | undefined): Response {
    if (!b) return this.naoAchei();
    const { t } = this;
    const { ultimo } = this.cadeia.registro;
    return this.responder(
      `${t.bloco} ${b.numero}`,
      html`<h1>${t.bloco} ${this.num(b.numero)}</h1>
<nav class="passos" aria-label="${t.bloco}">${b.numero > 0 && html`<a rel="prev" href="${this.rota(`/block/${b.numero - 1}`)}">${t.anterior}</a>`}
${b.numero < ultimo.numero && html`<a rel="next" href="${this.rota(`/block/${b.numero + 1}`)}">${t.proximo}</a>`}</nav>
${this.ficha([
  [t.horario, this.quando(b.horario)],
  [t.hash, html`<code>${b.hash}</code>`],
  [t.anterior, html`<code>${b.pai}</code>`],
  [t.gas, this.num(b.gasUsado)],
])}
<section aria-labelledby="transacoes"><h2 id="transacoes">${t.transacao}</h2>${b.tx ? this.lista([b]) : html`<p>${t.semTransacao}</p>`}</section>`,
    );
  }

  busca(q: string): Response {
    const v = q.trim().toLowerCase();
    if (ehEndereco(v)) return this.ir(`/address/${v}`);
    if (ehHash(v)) return this.ir(`/tx/${v}`);
    const n = v.replace(/[.,\s]/g, "");
    if (/^\d{1,15}$/.test(n)) return this.ir(`/block/${Number(n)}`);
    return this.responder(this.t.naoAchei, html`<h1>${this.t.naoAchei}</h1><p>${this.t.buscaInvalida}</p>`, 404);
  }

  naoAchei(): Response {
    return avisar(this.pedido, "naoAchei", 404);
  }

  ir(caminho: string, status = 303): Response {
    return new Response(null, { status, headers: { location: this.rota(caminho) } });
  }

  // ─── pedaços ──────────────────────────────────────────────────────────────────────────────

  private rota = (caminho: string, parametros: Record<string, string> = {}): string => {
    const q = new URLSearchParams({ ...parametros, ...(this.escolhido && { lang: this.idioma }) }).toString();
    return q ? `${caminho}?${q}` : caminho;
  };
  private num = (n: number): string => numero(n, 0, this.idioma);
  private ha = (s: number): Html => html`<time datetime="${new Date(s * 1000).toISOString()}">${haQuantoTempo(this.cadeia.agora() - s, this.idioma)}</time>`;
  private quando = (s: number): Html => html`${dataHora(s, this.idioma)}, ${this.ha(s)}`;
  private elo = (e: Hex): Html => html`<a href="${this.rota(`/address/${e}`)}">${this.leitor.quem(e)}</a>`;
  private enderecoCompleto = (e: Hex): Html => {
    const nome = this.leitor.nome(e);
    return html`<a href="${this.rota(`/address/${e}`)}"><code>${getAddress(e)}</code></a>${nome && html`<br>${nome}`}`;
  };

  /** Tabela de campos; os vazios somem. */
  private ficha(campos: [nome: string, valor: Html | string | false | null | undefined][]): Html {
    return html`<dl class="cartao">${campos.map(([nome, valor]) => valor && html`<div><dt>${nome}</dt><dd>${valor}</dd></div>`)}</dl>`;
  }

  private lista(blocos: Bloco[]): Html {
    const { t } = this;
    return html`<ol class="lista cartao">${blocos.map(
      (b) => html`<li><a class="frase" href="${this.rota(`/tx/${b.tx!.hash}`)}">${this.leitor.frase(b)}</a>
<p>${!b.recibo!.status && html`<span class="ruim">${t.revertida}</span> · `}${this.ha(b.horario)} · ${t.bloco} <a href="${this.rota(`/block/${b.numero}`)}">${this.num(b.numero)}</a> · ${t.de} ${this.elo(b.tx!.from)}</p></li>`,
    )}</ol>`;
  }

  private decodificado({ contrato, nome, args }: Decodificado): Html {
    return html`<div class="cartao"><p><code>${nome}</code></p><dl>${args.map(
      (a) => html`<div><dt>${a.nome}</dt><dd>${a.tipo === "address" ? this.enderecoCompleto((a.valor as Hex).toLowerCase() as Hex) : this.leitor.argumento(a, contrato)}</dd></div>`,
    )}</dl></div>`;
  }

  private async ler<T>(para: Hex, functionName: "balanceOf" | "investorOf" | "isVerified", endereco: Hex): Promise<T | undefined> {
    try {
      const data = await this.cadeia.chamar({ de: OPERADOR, para, dados: encodeFunctionData({ abi: LEITURAS, functionName, args: [endereco] }), valor: 0n });
      return decodeFunctionResult({ abi: LEITURAS, functionName, data }) as T;
    } catch {
      return undefined; // contrato que não responde a esta leitura
    }
  }

  private responder(titulo: string, conteudo: Html, status = 200): Response {
    return montar(this.pedido, this.idioma, this.escolhido, titulo, conteudo, status);
  }
}

const cortar = (h: string, limite = 1_000): string => (h.length > limite ? `${h.slice(0, limite)}…` : h);

const SEGURANCA = {
  "content-type": "text/html; charset=utf-8",
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "cache-control": "no-store",
  vary: "accept-language",
};

function montar(pedido: Request, idioma: Idioma, escolhido: boolean, titulo: string, conteudo: Html, status = 200, cabecalhos: Record<string, string> = {}): Response {
  const t = TEXTOS[idioma];
  const outra = new URL(pedido.url);
  outra.searchParams.set("lang", idioma === "pt" ? "en" : "pt");
  const inicio = escolhido ? `/?lang=${idioma}` : "/";
  const pagina = html`<!doctype html>
<html lang="${idioma === "pt" ? "pt-BR" : "en"}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${titulo} · ${NOME_DA_REDE}</title><style>${ESTILO}</style></head>
<body><a class="pular" href="#conteudo">${t.pular}</a>
<p class="faixa">${t.faixa}</p>
<header class="topo"><a class="marca" href="${inicio}">${NOME_DA_REDE}</a>
<form action="/busca" role="search">${escolhido && html`<input type="hidden" name="lang" value="${idioma}">`}<label for="q">${t.buscaRotulo}</label><input id="q" name="q" placeholder="${t.buscaExemplo}" autocomplete="off" spellcheck="false" required><button>${t.buscar}</button></form>
<nav aria-label="${idioma === "pt" ? "Idioma" : "Language"}"><a hreflang="${idioma === "pt" ? "en" : "pt-BR"}" lang="${idioma === "pt" ? "en" : "pt-BR"}" href="${outra.pathname + outra.search}">${t.outraLingua}</a></nav></header>
<main id="conteudo">${conteudo}</main>
<footer class="rodape"><p>${t.faixa} ${t.rodape}</p></footer></body></html>`;
  return new Response(pagina.texto, { status, headers: { ...SEGURANCA, ...cabecalhos } });
}
