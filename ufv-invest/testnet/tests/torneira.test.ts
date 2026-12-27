import { encodeFunctionData, maxUint256, parseEther } from "viem";
import { beforeEach, describe, expect, it } from "vitest";
import { BancoNode } from "../scripts/banco-node.ts";
import { OPERADOR, TORNEIRA } from "../src/constantes.ts";
import { REDE } from "../src/dados.ts";
import { duracao, INTERVALO_POR_CARTEIRA, USOS_POR_DIA, USOS_POR_IP_POR_HORA } from "../src/torneira.ts";
import { artefato, implantar, montarRede, novaCarteira, type Rede } from "./apoio.ts";

const usdt = artefato("testnet/MockUSDT");
const registro = artefato("IdentityRegistry");
const oferta = artefato("UFVOffering");

let r: Rede;
beforeEach(() => {
  r = montarRede({ dados: REDE });
});

const usar = async (corpo: unknown, ip = "192.0.2.1", rede = r) => {
  const resposta = await rede.pedir("/torneira", { method: "POST", body: typeof corpo === "string" ? corpo : JSON.stringify(corpo) }, ip);
  return { status: resposta.status, espera: resposta.headers.get("retry-after"), ...((await resposta.json()) as any) };
};
const consultar = async (endereco: string) => {
  const resposta = await r.pedir(`/torneira?endereco=${endereco}`);
  return { status: resposta.status, ...((await resposta.json()) as any) };
};

describe("torneira", () => {
  it("em um pedido, deixa a carteira pronta para investir", async () => {
    const carteira = novaCarteira();
    const antes = r.cadeia.registro.ultimo.numero;
    const uso = await usar({ endereco: carteira.address });
    expect(uso).toMatchObject({ status: 200, endereco: carteira.address, saldos: { gas: "1", tusdt: "10000" }, verificada: true, proximoUso: r.relogio.agora + INTERVALO_POR_CARTEIRA });
    expect(uso.transacoes.map((t: any) => t.etapa)).toEqual(["gas", "tusdt", "cadastro"]);
    expect(r.cadeia.registro.ultimo.numero).toBe(antes + 3);
    for (const { etapa, hash } of uso.transacoes) {
      const tx = await r.cliente.getTransaction({ hash });
      expect([tx.from, tx.typeHex]).toEqual([(etapa === "gas" ? TORNEIRA : OPERADOR).toLowerCase(), "0x7e"]);
      expect((await r.cliente.getTransactionReceipt({ hash })).status).toBe("success");
    }
    const [cadastrada, pais, validade] = (await r.cliente.readContract({ address: REDE.registro!, abi: registro.abi, functionName: "investorOf", args: [carteira.address] })) as [boolean, number, bigint];
    expect([cadastrada, pais]).toEqual([true, 76]);
    expect(Number(validade) - r.relogio.agora).toBeGreaterThan(179 * 86_400);

    // e investe de verdade: aprova e aporta 10 cotas numa oferta da gênese
    const [rodada] = Object.entries(REDE.contratos).find(([, c]) => c.contrato === "UFVOffering")!;
    const c = r.carteira(carteira);
    await c.writeContract({ address: REDE.usdt!, abi: usdt.abi, functionName: "approve", args: [rodada, maxUint256] });
    const hash = await c.writeContract({ address: rodada as `0x${string}`, abi: oferta.abi, functionName: "commit", args: [10n] });
    expect((await r.cliente.getTransactionReceipt({ hash })).status).toBe("success");
    expect(await r.cliente.readContract({ address: REDE.usdt!, abi: usdt.abi, functionName: "balanceOf", args: [carteira.address] })).toBe(parseEther("8180"));
  });

  it("uma vez a cada 12 h por carteira; na segunda, só completa o que falta", async () => {
    const { address: endereco } = novaCarteira();
    expect(await consultar(endereco)).toEqual({ status: 200, endereco, pode: true, proximoUso: null });
    await usar({ endereco });
    const proximoUso = r.relogio.agora + INTERVALO_POR_CARTEIRA;
    expect(await consultar(endereco.toLowerCase())).toEqual({ status: 200, endereco, pode: false, proximoUso });
    r.relogio.agora += 3_600;
    const recusa = await usar({ endereco: endereco.toLowerCase() });
    expect(recusa).toMatchObject({ status: 429, codigo: "carteira_em_espera", proximoUso });
    expect(recusa.erro).toContain("em 11 h.");
    expect(Number(recusa.espera)).toBeLessThanOrEqual(11 * 3_600);
    r.relogio.agora = proximoUso;
    const segunda = await usar({ endereco });
    expect(segunda.transacoes.map((t: any) => t.etapa)).toEqual(["tusdt"]);
    expect(segunda.saldos).toEqual({ gas: "1", tusdt: "20000" });
  });

  it("recusa endereço inválido, de contrato ou da própria rede", async () => {
    const errado = novaCarteira().address;
    const trocado = errado.replace(/[a-f]/, (l) => l.toUpperCase()).replace(/[A-F](?=[^A-F]*$)/, (l) => l.toLowerCase());
    for (const endereco of [undefined, null, 7, "", "0x123", errado.slice(0, -1), trocado === errado ? "0x" : trocado, `0x${"0".repeat(40)}`, `0x${"0".repeat(39)}1`, OPERADOR, TORNEIRA, REDE.usdt, "<script>"]) {
      expect(await usar({ endereco }), String(endereco)).toMatchObject({ status: 400, codigo: "endereco_invalido" });
    }
    for (const corpo of ["", "{", "[]", "null", '"0x"']) expect((await usar(corpo)).status, corpo).toBe(400);
    expect((await consultar("0x12")).status).toBe(400);
    expect(await r.cliente.getBlockNumber()).toBe(BigInt(REDE.genese.blocos.length));
  });

  it("ninguém escolhe remetente, valor nem destino: campos a mais são ignorados", async () => {
    const { address: endereco } = novaCarteira();
    const uso = await usar({ endereco, de: OPERADOR, from: OPERADOR, valor: "999", para: REDE.registro, dados: "0x1234" });
    expect(uso.saldos).toEqual({ gas: "1", tusdt: "10000" });
  });

  it("limita por conexão na hora e no total do dia, dizendo quando volta", async () => {
    for (let i = 0; i < USOS_POR_IP_POR_HORA; i++) expect((await usar({ endereco: novaCarteira().address })).status).toBe(200);
    const recusa = await usar({ endereco: novaCarteira().address });
    expect(recusa).toMatchObject({ status: 429, codigo: "ip_em_espera" });
    expect((await usar({ endereco: novaCarteira().address }, "192.0.2.2")).status).toBe(200);
    r.relogio.agora += 3_601;
    expect((await usar({ endereco: novaCarteira().address })).status).toBe(200);

    r.banco.exec("UPDATE meta SET valor = ? WHERE chave = 'torneira'", JSON.stringify({ dia: Math.floor(r.relogio.agora / 86_400), usos: USOS_POR_DIA }));
    const cheia = await usar({ endereco: novaCarteira().address }, "192.0.2.3");
    expect(cheia).toMatchObject({ status: 429, codigo: "limite_do_dia" });
    expect(cheia.proximoUso % 86_400).toBe(0);
    r.relogio.agora = cheia.proximoUso;
    expect((await usar({ endereco: novaCarteira().address }, "192.0.2.3")).status).toBe(200);
  });

  it("dois pedidos ao mesmo tempo para a mesma carteira rendem um uso só", async () => {
    const { address: endereco } = novaCarteira();
    const usos = await Promise.all([usar({ endereco }), usar({ endereco }, "192.0.2.9")]);
    expect(usos.map((u) => u.status).sort()).toEqual([200, 429]);
    expect(await r.cliente.readContract({ address: REDE.usdt!, abi: usdt.abi, functionName: "balanceOf", args: [endereco] })).toBe(parseEther("10000"));
  });

  it("se a rede falhar no meio, a carteira não perde a vez", async () => {
    const { address: endereco } = novaCarteira();
    const enviar = r.cadeia.enviarDoSistema.bind(r.cadeia);
    r.cadeia.enviarDoSistema = () => Promise.reject(new Error("falha de teste"));
    const calado = console.error;
    console.error = () => {};
    expect((await usar({ endereco })).status).toBe(500);
    console.error = calado;
    r.cadeia.enviarDoSistema = enviar;
    expect((await usar({ endereco })).status).toBe(200);
  });

  it("o intervalo da carteira sobrevive ao reinício do objeto", async () => {
    const { address: endereco } = novaCarteira();
    await usar({ endereco });
    const m = montarRede({ dados: REDE, banco: r.banco });
    m.relogio.agora = r.relogio.agora + 60;
    expect((await usar({ endereco }, "192.0.2.1", m)).codigo).toBe("carteira_em_espera");
  });

  it("numa rede sem os contratos, diz que não está disponível", async () => {
    expect(await usar({ endereco: novaCarteira().address }, "192.0.2.1", montarRede())).toMatchObject({ status: 503, codigo: "indisponivel" });
  });

  it("nenhum IP é gravado no banco", async () => {
    await usar({ endereco: novaCarteira().address }, "203.0.113.77");
    const tabelas = (r.banco as BancoNode).exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'");
    expect(tabelas.length).toBeGreaterThan(5);
    for (const { name } of tabelas) expect(JSON.stringify(r.banco.exec(`SELECT * FROM ${name}`))).not.toContain("203.0.113.77");
  });

  it("escreve a espera por extenso", () => {
    expect([30, 60, 61, 3_600, 5_430, 43_200].map(duracao)).toEqual(["menos de 1 min", "menos de 1 min", "2 min", "1 h", "1 h 31 min", "12 h"]);
  });
});

describe("a gênese versionada", () => {
  it("traz seis ofertas abertas e uma encerrada, administradas pelo operador, e o Multicall3 no lugar certo", async () => {
    const lista = Object.entries(REDE.contratos);
    expect(lista.filter(([, c]) => c.contrato === "UFVOffering")).toHaveLength(7);
    const encerrada = REDE.implantacao.plants["ufv-petrolina-1"].offering.toLowerCase();
    for (const [endereco, c] of lista) {
      expect((await r.cliente.getCode({ address: endereco as `0x${string}` }))?.length, c.contrato).toBeGreaterThan(100);
      if (c.contrato !== "UFVOffering") continue;
      const estado = await r.cliente.readContract({ address: endereco as `0x${string}`, abi: oferta.abi, functionName: "state" });
      expect(estado).toBe(endereco === encerrada ? 4 : 1);
      expect(await r.cliente.readContract({ address: endereco as `0x${string}`, abi: oferta.abi, functionName: "owner" })).toBe(OPERADOR);
    }
    const multicall = await r.cliente.multicall({ contracts: lista.filter(([, c]) => c.simbolo).map(([address]) => ({ address, abi: usdt.abi, functionName: "symbol" })) as any[], allowFailure: false });
    expect(multicall).toEqual(["tUSDT", "AFHAZ1", "AFVVD1", "AFSDR1", "AFSCE1", "UFVJAN1", "UFVBJL1", "UFVPET1", "AFERI"]);
    // a história da montagem está nos eventos
    const verificadas = await r.cliente.getContractEvents({ address: REDE.registro!, abi: registro.abi, fromBlock: 0n });
    expect(verificadas.length).toBeGreaterThan(0);
  });

  it("um contrato novo de outra pessoa funciona ao lado dos da rede", async () => {
    const carteira = novaCarteira();
    await usar({ endereco: carteira.address });
    const meu = await implantar(r, carteira, usdt, [carteira.address]);
    const dados = encodeFunctionData({ abi: usdt.abi, functionName: "mint", args: [carteira.address, 5n] });
    await r.carteira(carteira).sendTransaction({ to: meu, data: dados });
    expect(await r.cliente.readContract({ address: meu, abi: usdt.abi, functionName: "balanceOf", args: [carteira.address] })).toBe(5n);
  });
});
