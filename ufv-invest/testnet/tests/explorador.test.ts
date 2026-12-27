import { encodeFunctionData, maxUint256, parseEther, stringToHex, toHex, zeroAddress, type Address, type Hex } from "viem";
import type { PrivateKeyAccount } from "viem/accounts";
import { beforeAll, describe, expect, it } from "vitest";
import { REDE } from "../src/dados.ts";
import { contaDeRotulo, OPERADOR, TORNEIRA } from "../src/constantes.ts";
import { Leitor } from "../src/explorador/decodificar.ts";
import { html } from "../src/explorador/html.ts";
import { escolherIdioma, haQuantoTempo, numero } from "../src/explorador/idioma.ts";
import { artefato, criacaoDe, implantar, montar, montarRede, novaCarteira, URL_DE_TESTE, type Rede } from "./apoio.ts";

const usdt = artefato("testnet/MockUSDT").abi;
const oferta = artefato("UFVOffering").abi;
const [rodada] = Object.entries(REDE.contratos).find(([, c]) => c.contrato === "UFVOffering")! as [Address, unknown];
const usina = REDE.contratos[(REDE.contratos[rodada] as { cota: Hex }).cota].nome!.replace("Cota ", "");

/** As únicas marcações que o explorador escreve. */
const PERMITIDAS = "doctype html head meta title style body a p header form label input button nav main h1 h2 section ul ol li dl div dt dd code br span time details summary pre footer".split(" ");

let r: Rede;
let ana: PrivateKeyAccount;
const feitas: Record<string, Hex> = {};

const abrir = async (caminho: string, init: RequestInit = {}) => {
  const resposta = await r.pedir(caminho, init);
  return { status: resposta.status, para: resposta.headers.get("location"), cabecalhos: resposta.headers, corpo: await resposta.text() };
};
/** Só o texto da página, com os espaços juntos. */
const texto = async (caminho: string) => {
  const { corpo, status } = await abrir(caminho);
  expect(status, caminho).toBe(200);
  return corpo.replace(/<style>.*?<\/style>/s, "").replace(/<[^>]+>/g, " ").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ");
};

beforeAll(async () => {
  r = montarRede({ dados: REDE });
  ana = novaCarteira();
  await r.pedir("/torneira", { method: "POST", body: JSON.stringify({ endereco: ana.address }) });
  const c = r.carteira(ana);
  feitas.autorizar = await c.writeContract({ address: REDE.usdt!, abi: usdt, functionName: "approve", args: [rodada, maxUint256] });
  feitas.aporte = await c.writeContract({ address: rodada, abi: oferta, functionName: "commit", args: [10n] });
  feitas.zero = await c.sendTransaction({ to: rodada, data: encodeFunctionData({ abi: oferta, functionName: "commit", args: [0n] }), gas: 300_000n });
  feitas.desistencia = await c.writeContract({ address: rodada, abi: oferta, functionName: "withdraw" });
  feitas.envio = await c.sendTransaction({ to: OPERADOR, value: 15n * 10n ** 14n });
  const comprar = (tokens: bigint, maximo: bigint) =>
    c.sendTransaction({ to: REDE.implantacao.aferi.sale, data: encodeFunctionData({ abi: artefato("aferi/AferiSale").abi, functionName: "buy", args: [tokens, maximo] }), gas: 500_000n });
  feitas.pouco = await comprar(1n, maxUint256);
  feitas.caro = await comprar(parseEther("100"), parseEther("1"));
  // contrato de fora que reverte com um texto malicioso
  const malicia = '<script>alert("oi")</script><img src=x onerror=alert(1)>';
  const palavras = stringToHex(malicia).slice(2).padEnd(128, "0").match(/.{64}/g)!;
  const programa = `0x08c379a0${"00".repeat(28)} PUSH0 MSTORE 0x20 0x04 MSTORE 0x${malicia.length.toString(16)} 0x24 MSTORE 0x${palavras[0]} 0x44 MSTORE 0x${palavras[1]} 0x64 MSTORE 0x84 PUSH0 REVERT`;
  const mau = await implantar(r, ana, { abi: [], bytecode: criacaoDe(montar(programa)) });
  feitas.malicia = await c.sendTransaction({ to: mau, data: "0x12345678", gas: 100_000n });
  r.relogio.agora += 180;
});

describe("páginas", () => {
  it("início: últimas transações em português simples, contratos com nome e como adicionar a rede", async () => {
    const t = await texto("/");
    expect(t).toContain("Rede de teste: nada aqui tem valor.");
    expect(t).toContain(`Aporte de 10 cotas na ${usina} por 1.820 tUSDT`);
    expect(t).toContain("Torneira: 10.000 tUSDT para 0x");
    expect(t).toContain("Torneira: 1 TGAS para 0x");
    expect(t).toMatch(/Cadastro de teste de 0x\S+, válido até \d\d\/\d\d\/20\d\d/);
    expect(t).toMatch(/há 2 min · Bloco \d+/);
    expect(t).toContain(`Oferta da ${usina}`);
    expect(t).toContain(`Cotas da ${usina}`);
    expect(t).toContain("tUSDT (dólar de teste)");
    for (const campo of ["Aferi Testnet", "https://aferi-testnet.matheusricobello.workers.dev", "202612", "TGAS"]) expect(t).toContain(campo);
  });

  it("transação: frase, situação, taxas, função, argumentos e eventos", async () => {
    const t = await texto(`/tx/${feitas.aporte}`);
    expect(t).toContain(`Aporte de 10 cotas na ${usina} por 1.820 tUSDT`);
    expect(t).toContain("Concluída");
    expect(t).not.toContain("transação da rede");
    expect(t).toContain(ana.address);
    expect(t).toMatch(/Gás usado \d{3}\.\d{3} de \d{3}\.\d{3}/);
    expect(t).toMatch(/Taxa 0,000\d+ TGAS/);
    expect(t).toMatch(/commit cotas 10 /);
    expect(t).toMatch(/Committed investor 0x\S+ cotas 10 amount 1\.820 tUSDT/);
    expect(t).toMatch(/Transfer from 0x\S+ to 0x\S+ .*value 1\.820 tUSDT/);
    expect(t).toMatch(/\d\d\/\d\d\/20\d\d, \d\d:\d\d:\d\d \(Brasília\), há \d min/);
  });

  it("cada tipo de transação vira uma frase", async () => {
    expect(await texto(`/tx/${feitas.autorizar}`)).toContain(`Autorização para Oferta da ${usina} movimentar tUSDT, sem limite`);
    expect(await texto(`/tx/${feitas.desistencia}`)).toContain(`Desistência do aporte na ${usina}: 1.820 tUSDT de volta`);
    expect(await texto(`/tx/${feitas.envio}`)).toContain("Envio de 0,0015 TGAS para operador da rede");
    const montagem = r.cadeia.registro.bloco(1)!;
    expect(await texto(`/tx/${montagem.tx!.hash}`)).toContain("Criação de contrato: Cadastro de carteiras");
  });

  it("a história inteira da rede é contada em frases, nos dois idiomas", async () => {
    const [pt, en] = [new Leitor(REDE, "pt"), new Leitor(REDE, "en")];
    const contar = (leitor: Leitor) => REDE.genese.blocos.map((_, i) => leitor.frase(r.cadeia.registro.bloco(i + 1)!));
    const frases = { pt: contar(pt), en: contar(en) };
    // "função · contrato" é o que sobra quando ninguém escreveu a frase
    expect([...frases.pt, ...frases.en].filter((f) => / · /.test(f) || /undefined|0x/.test(f))).toEqual([]);
    const esperadas: [RegExp, RegExp][] = [
      [/^Emissão de 1\.000\.000 tUSDT de teste para investidor simulado \d+$/, /^1,000,000 tUSDT of test money issued to simulated investor \d+$/],
      [/^Cadastro de teste de 40 carteiras$/, /^Test registration of 40 wallets$/],
      [/^Reserva inicial do cofre da Aferi: 1\.000 tUSDT$/, /^Initial reserve of the Aferi vault: 1,000 tUSDT$/],
      [new RegExp(`^${usina} aprovada para o cofre da Aferi$`), new RegExp(`^${usina} approved for the Aferi vault$`)],
      [/^Permissão de distribuição de rendimentos em Cotas da U.+ retirada de operador da rede$/, /^Permission for income distribution on U.+ shares removed from network operator$/],
      [/^Resgate do AFERI aberto$/, /^AFERI redemptions opened$/],
      [/^Rodada 1 do AFERI aberta, na faixa 1: 300\.000 AFERI a 1,025 tUSDT cada$/, /^AFERI round 1 opened, in tier 1: 300,000 AFERI at 1\.025 tUSDT each$/],
      [/^Compra de 6\.000 AFERI por 6\.150 tUSDT$/, /^Purchase of 6,000 AFERI for 6,150 tUSDT$/],
      [/^Entrega de \d+ compras de AFERI$/, /^\d+ AFERI purchases delivered$/],
      [/^O cofre da Aferi comprou [\d.]+ cotas da U.+ por [\d.,]+ tUSDT$/, /^The Aferi vault bought [\d,]+ shares of U.+ for [\d.,]+ tUSDT$/],
      [/^Energia da UFV Petrolina I: [\d.,]+ tUSDT aos cotistas$/, /^Energy from UFV Petrolina I: [\d.,]+ tUSDT to shareholders$/],
      [/^O cofre da Aferi recebeu [\d.,]+ tUSDT da UFV Petrolina I$/, /^The Aferi vault received [\d.,]+ tUSDT from UFV Petrolina I$/],
      [/^Resgate de 500 AFERI por [\d.,]+ tUSDT$/, /^Redemption of 500 AFERI for [\d.,]+ tUSDT$/],
    ];
    for (const [emPt, emEn] of esperadas) {
      expect(frases.pt.some((f) => emPt.test(f)), String(emPt)).toBe(true);
      expect(frases.en.some((f) => emEn.test(f)), String(emEn)).toBe(true);
    }
  });

  it("o que quase nunca acontece no programa também tem frase, nos dois idiomas", () => {
    const { token, vault, sale } = REDE.implantacao.aferi;
    const [perdida, nova, tesouraria] = [contaDeRotulo("investidor simulado 1"), contaDeRotulo("investidor simulado 2"), contaDeRotulo("tesouraria da Aferi")];
    const acoes: [Address, string, string, unknown[], string, string][] = [
      [token, "aferi/AferiToken", "announceRecovery", [perdida, nova], "Aviso: em 7 dias, os tokens de investidor simulado 1 poderão ir para investidor simulado 2", "Notice: in 7 days, the tokens of simulated investor 1 may move to simulated investor 2"],
      [token, "aferi/AferiToken", "recover", [perdida], "Tokens da carteira perdida investidor simulado 1 levados para a nova", "Tokens of the lost wallet simulated investor 1 moved to the new one"],
      [vault, "aferi/AferiVault", "releaseIdleCapital", [], "Dinheiro parado no cofre da Aferi liberado para resgates", "Idle money in the Aferi vault released for redemptions"],
      [sale, "aferi/AferiSale", "withdrawPremium", [tesouraria], "Ágio que a venda guardava, enviado para tesouraria da Aferi", "Premium the sale was holding, sent to Aferi treasury"],
    ];
    const modelo = r.cadeia.registro.bloco(1)!;
    for (const [para, caminho, functionName, args, pt, en] of acoes) {
      const input = encodeFunctionData({ abi: artefato(caminho).abi, functionName, args });
      const bloco = { ...modelo, tx: { ...modelo.tx!, to: para.toLowerCase() as Hex, input }, recibo: { ...modelo.recibo!, logs: [], contrato: null } };
      expect(new Leitor(REDE, "pt").frase(bloco)).toBe(pt);
      expect(new Leitor(REDE, "en").frase(bloco)).toBe(en);
    }
  });

  it("programa AFERI: contratos, contas e valores com nome e unidade", async () => {
    const { aferi } = REDE.implantacao;
    const nomes: [Address, string, string][] = [
      [aferi.token, "AFERI (token da Aferi)", "AFERI (Aferi's token)"],
      [aferi.vault, "Cofre da Aferi", "Aferi vault"],
      [aferi.sale, "Venda do AFERI", "AFERI sale"],
      [aferi.router, "Repasse da receita", "Revenue router"],
      [aferi.founderLock, "Trava do fundador", "Founder lock"],
      [contaDeRotulo("tesouraria da Aferi"), "tesouraria da Aferi", "Aferi treasury"],
      [contaDeRotulo("caixa das usinas"), "caixa das usinas", "plants' treasury"],
      [contaDeRotulo("fundador"), "fundador", "founder"],
    ];
    for (const [endereco, pt, en] of nomes) {
      expect(await texto(`/address/${endereco}`)).toContain(`${pt} Endereço`);
      expect(await texto(`/address/${endereco}?lang=en`)).toContain(`${en} `);
    }
    expect(await texto(`/address/${contaDeRotulo("investidor simulado 1")}`)).toMatch(/\d AFERI /);

    const venda = r.cadeia.registro.blocosDe(aferi.sale.toLowerCase() as Hex, Number.MAX_SAFE_INTEGER, 1_000);
    const pagina = async (evento: string) => {
      const leitor = new Leitor(REDE, "pt");
      const b = venda.find((x) => x.recibo!.logs.some((l) => leitor.evento(l)?.nome === evento))!;
      return texto(`/tx/${b.tx!.hash}`);
    };
    expect(await pagina("RoundOpened")).toMatch(/RoundOpened opening 0 tier 0 price 1,025 tUSDT tokens 300\.000 AFERI target 200\.010 AFERI closesAt \d\d\/\d\d\/20\d\d/);
    expect(await pagina("Purchased")).toMatch(/tokens [\d.]+ AFERI paid [\d.]+ tUSDT/);
    expect(await pagina("PurchaseSettled")).toMatch(/toVault [\d.,]+ tUSDT premium [\d.,]+ tUSDT refunded [\d.,]+ tUSDT/);
    const repasse = r.cadeia.registro.blocosDe(aferi.router.toLowerCase() as Hex, Number.MAX_SAFE_INTEGER, 1)[0];
    expect(await texto(`/tx/${repasse.tx!.hash}`)).toMatch(/periodRef \d{4}-\d\d-\d\d gross [\d.,]+ tUSDT net [\d.,]+ tUSDT fee [\d.,]+ tUSDT toPioneers [\d.,]+ tUSDT/);
  });

  it("compra de AFERI recusada: o motivo em linguagem simples", async () => {
    expect(await texto(`/tx/${feitas.pouco}`)).toContain("Motivo menos do que a compra mínima (BelowMinimum: 0,000000000000000001 AFERI, 10 AFERI)");
    expect(await texto(`/tx/${feitas.caro}`)).toContain("Motivo o preço passou do limite que a carteira aceitou (SlippageExceeded: 102,5 tUSDT, 1 tUSDT)");
    expect(await texto(`/tx/${feitas.caro}?lang=en`)).toContain("Reason the price went past the limit the wallet accepted (SlippageExceeded: 102.5 tUSDT, 1 tUSDT)");
  });

  it("reversão: diz o motivo em linguagem simples, com o nome técnico", async () => {
    const t = await texto(`/tx/${feitas.zero}`);
    expect(t).toContain("Revertida");
    expect(t).toContain("Motivo a quantidade não pode ser zero (ZeroAmount)");
    expect(t).toContain("Nenhum evento.");
    expect(await texto("/")).toMatch(/Revertida · /);
  });

  it("transação da própria rede aparece marcada", async () => {
    const uso = r.cadeia.registro.bloco(REDE.genese.blocos.length + 1)!;
    const t = await texto(`/tx/${uso.tx!.hash}`);
    expect(t).toContain("transação da rede");
    expect(t).toContain("sem assinatura de carteira");
    expect(t).toContain("torneira");
  });

  it("carteira: saldos, cadastro e transações", async () => {
    const t = await texto(`/address/${ana.address}`);
    expect(t).toMatch(/Carteira 0x/);
    expect(t).toContain("10.000 tUSDT");
    expect(t).toMatch(/0,99\d+ TGAS/);
    expect(t).toMatch(/verificada até \d\d\/\d\d\/20\d\d/);
    expect(t).toContain("Transações enviadas 9");
    expect(await texto(`/address/${novaCarteira().address}`)).toMatch(/não verificada.*Nenhuma transação ainda\./);
    expect(await texto(`/address/${OPERADOR}`)).toContain("Conta da rede operador da rede");
    const simulado = contaDeRotulo("investidor simulado 7");
    expect(await texto(`/address/${simulado}`)).toMatch(/Conta da rede investidor simulado 7 Endereço do próprio nó, sem chave privada/);
    expect(await texto(`/address/${simulado}?lang=en`)).toContain("Network account simulated investor 7");
    expect(await texto(`/address/${TORNEIRA}`)).toContain("sem chave privada");
    expect(await texto(`/address/${rodada}`)).toMatch(new RegExp(`Contrato Oferta da ${usina}`));
  });

  it("carteira com muitas transações tem páginas", async () => {
    const maisAntigas = (corpo: string) => /href="([^"]*)">Mais antigas</.exec(corpo)?.[1].replace(/&amp;/g, "&");
    const primeira = await abrir(`/address/${OPERADOR}`);
    expect(primeira.corpo.match(/class="frase"/g)).toHaveLength(20);
    let caminho = maisAntigas(primeira.corpo);
    let total = 20;
    while (caminho) {
      const { corpo } = await abrir(caminho);
      total += corpo.match(/class="frase"/g)!.length;
      expect(corpo).toContain("Voltar às mais novas");
      caminho = maisAntigas(corpo);
    }
    expect(total).toBe(r.cadeia.registro.blocosDe(OPERADOR, Number.MAX_SAFE_INTEGER, 1_000).length);
  });

  it("bloco: navegação para os vizinhos, por número ou hash", async () => {
    const ultimo = r.cadeia.registro.ultimo;
    const { corpo } = await abrir(`/block/${ultimo.numero}`);
    expect(corpo).toContain(`href="/block/${ultimo.numero - 1}"`);
    expect(corpo).not.toContain(`href="/block/${ultimo.numero + 1}"`);
    expect((await abrir(`/block/${ultimo.hash}`)).status).toBe(200);
    expect(await texto("/block/0")).toContain("Bloco sem transação.");
  });

  it("busca e atalhos levam à página certa", async () => {
    expect(await abrir(`/token/${REDE.usdt}`)).toMatchObject({ status: 301, para: `/address/${REDE.usdt!.toLowerCase()}` });
    expect((await abrir(`/busca?q=${ana.address}`)).para).toBe(`/address/${ana.address.toLowerCase()}`);
    expect((await abrir(`/busca?q=%20${feitas.aporte}&lang=en`)).para).toBe(`/tx/${feitas.aporte}?lang=en`);
    expect((await abrir("/busca?q=1.234")).para).toBe("/block/1234");
    const { numero: n, hash } = r.cadeia.registro.ultimo;
    expect((await abrir(`/tx/${hash}`)).para).toBe(`/block/${n}`);
  });

  it("o que não existe responde 404 com explicação", async () => {
    for (const caminho of ["/busca?q=sol", "/busca", `/tx/0x${"ab".repeat(32)}`, "/tx/0x12", "/tx", "/address/0x12", "/block/999999", "/block/-1", "/block/abc", "/nada", "/tx/a/b"]) {
      const { status, corpo } = await abrir(caminho);
      expect(status, caminho).toBe(404);
      expect(corpo, caminho).toContain("<h1>Não encontrado</h1>");
    }
  });
});

describe("idioma", () => {
  it("inglês por ?lang=en ou pelo navegador, mantido nos links quando foi escolhido", async () => {
    const { corpo } = await abrir(`/tx/${feitas.aporte}?lang=en`);
    expect(corpo).toContain('<html lang="en">');
    expect(corpo).toContain(`Investment in 10 shares of ${usina} for 1,820 tUSDT`);
    expect(corpo).toContain("Test network: nothing here has any value.");
    expect(corpo).toMatch(/href="\/block\/\d+\?lang=en"/);
    expect(corpo).toContain(`href="/tx/${feitas.aporte}?lang=pt"`);
    const navegador = await abrir("/", { headers: { "accept-language": "en-US,en;q=0.9,pt;q=0.5" } });
    expect(navegador.corpo).toContain("Latest transactions");
    expect(navegador.corpo).not.toContain("?lang=en");
  });

  it("escolhe o idioma e escreve números, valores pequenos e tempo em cada um", () => {
    const pedir = (caminho: string, lingua?: string) => escolherIdioma(new Request(URL_DE_TESTE + caminho, lingua ? { headers: { "accept-language": lingua } } : {})).idioma;
    expect([pedir("/"), pedir("/", "fr-FR,en;q=0.8"), pedir("/", "de"), pedir("/?lang=pt", "en"), pedir("/?lang=xx", "en")]).toEqual(["pt", "en", "pt", "pt", "en"]);
    expect(numero(1820n * 10n ** 18n, 18, "pt")).toBe("1.820");
    expect(numero(1234567_123456789n, 9, "pt")).toBe("1.234.567,123456");
    expect(numero(1234567_120000000n, 9, "en")).toBe("1,234,567.12");
    expect(numero(1n, 18, "pt")).toBe("0,000000000000000001");
    expect([numero(0n, 18, "pt"), numero(-1500, 0, "pt"), numero(999, 0, "en")]).toEqual(["0", "-1.500", "999"]);
    expect([0, 59, 60, 7_200, 86_400, 200_000].map((s) => haQuantoTempo(s, "pt"))).toEqual(["agora", "há 59 s", "há 1 min", "há 2 h", "há 1 dia", "há 2 dias"]);
    expect(haQuantoTempo(200_000, "en")).toBe("2 days ago");
  });
});

describe("segurança", () => {
  it("nada vindo da cadeia ou do endereço da página vira HTML", async () => {
    const { corpo } = await abrir(`/tx/${feitas.malicia}`);
    expect(corpo).toContain("&lt;script&gt;alert(&quot;oi&quot;)&lt;/script&gt;&lt;img src=x onerror=alert(1)&gt;");
    for (const caminho of ["/", `/tx/${feitas.malicia}`, `/tx/${feitas.aporte}`, `/address/${ana.address}`, "/block/1", '/busca?q="><script>alert(1)</script>', '/?lang="><script>', "/nada<script>", `/address/${ana.address}?antes="><script>`]) {
      const marcas = (await abrir(caminho)).corpo.match(/<[^>]*>/g)!;
      expect([...new Set(marcas.map((m) => /^<\/?!?([a-z0-9]*)/i.exec(m)![1]))].filter((m) => !PERMITIDAS.includes(m)), caminho).toEqual([]);
      expect(marcas.filter((m) => /\son\w+\s*=|javascript:/i.test(m)), caminho).toEqual([]);
    }
  });

  it("o modelo escapa tudo o que não saiu dele", () => {
    const dado = `<b title="x" data-y='z'>&</b>`;
    expect(html`<p title="${dado}">${dado}${html`<i>${1n}</i>`}${[1, false, null, undefined, "<"]}</p>`.texto).toBe(
      "<p title=\"&lt;b title=&quot;x&quot; data-y=&#39;z&#39;&gt;&amp;&lt;/b&gt;\">&lt;b title=&quot;x&quot; data-y=&#39;z&#39;&gt;&amp;&lt;/b&gt;<i>1</i>1&lt;</p>",
    );
  });

  it("cabeçalhos: política de conteúdo fechada, sem moldura e sem adivinhar tipo", async () => {
    const { cabecalhos } = await abrir("/");
    expect(cabecalhos.get("content-security-policy")).toMatch(/^default-src 'none'; style-src 'unsafe-inline';.*frame-ancestors 'none'$/);
    expect(cabecalhos.get("x-content-type-options")).toBe("nosniff");
    expect(cabecalhos.get("referrer-policy")).toBe("no-referrer");
    expect(cabecalhos.get("content-type")).toBe("text/html; charset=utf-8");
  });

  it("dados que não seguem a ABI, contrato desconhecido e token de terceiros não derrubam a página", async () => {
    const c = r.carteira(ana);
    const torta = await c.sendTransaction({ to: REDE.usdt!, data: "0xa9059cbb1234", gas: 100_000n });
    expect(await texto(`/tx/${torta}`)).toContain("Chamada a tUSDT (dólar de teste)");
    const outro = await implantar(r, ana, artefato("testnet/MockUSDT"), [ana.address]);
    const envio = await c.writeContract({ address: outro, abi: usdt, functionName: "transfer", args: [zeroAddress.replace(/0$/, "9") as Address, 0n] });
    const t = await texto(`/tx/${envio}`);
    expect(t).toMatch(/transfer · 0x/);
    expect(t).toContain("Contrato fora da lista desta rede");
    const evento = await implantar(r, ana, { abi: [], bytecode: criacaoDe(montar(`0x2a PUSH0 MSTORE ${toHex(7n)} 0x20 PUSH0 LOG1 STOP`)) });
    const cru = await texto(`/tx/${await c.sendTransaction({ to: evento })}`);
    expect(cru).toMatch(/topic 0 0x0+7 data 0x0+2a/);
  });
});
