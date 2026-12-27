import { parseEther } from "viem";
import { beforeEach, describe, expect, it } from "vitest";
import { LINHAS_PUBLICAS_POR_DIA } from "../src/cadeia/cadeia.ts";
import { contaDeRotulo, OPERADOR, TORNEIRA } from "../src/constantes.ts";
import { REDE } from "../src/dados.ts";
import { agrupar, BALDES } from "../src/limites.ts";
import { abastecerOperador, rodarRobo, ultimaExecucao, type Tarefa } from "../src/robo.ts";
import { criacaoDe, geneseVazia, implantar, montar, montarRede, novaCarteira, type Rede } from "./apoio.ts";

let r: Rede;
beforeEach(() => {
  r = montarRede();
});
const chamar = async (rede: Rede, corpo: unknown, ip?: string) => {
  const resposta = await rede.pedir("/", { method: "POST", body: JSON.stringify(corpo) }, ip);
  return { status: resposta.status, espera: resposta.headers.get("retry-after"), corpo: (await resposta.json()) as any };
};

describe("limites de uso", () => {
  const pedido = (method: string, params: unknown[] = [], id = 1) => ({ jsonrpc: "2.0", id, method, params });

  it("cobra pelo gás das leituras, responde 429 com Retry-After e volta a atender com o tempo", async () => {
    const infinito = await implantar(r, r.contas[0], { abi: [], bytecode: criacaoDe(montar(":volta @volta JUMP")) });
    const pesada = pedido("eth_call", [{ to: infinito }, "latest"]);
    // cada uma gasta 30 milhões de gás = 300 unidades; o balde tem 3.000
    let feitas = 0;
    while (feitas < 40 && (await chamar(r, pesada)).status === 200) feitas++;
    expect(feitas).toBeGreaterThanOrEqual(9);
    expect(feitas).toBeLessThanOrEqual(11);
    const recusa = await chamar(r, pedido("eth_chainId", [], 9));
    expect(recusa).toMatchObject({ status: 429, corpo: { id: 9, error: { code: -32005 } } });
    expect(Number(recusa.espera)).toBeGreaterThan(0);
    expect((await r.pedir("/saude")).status).toBe(429);
    // outra conexão não é afetada
    expect((await chamar(r, pedido("eth_chainId"), "198.51.100.7")).status).toBe(200);
    r.relogio.agora += Number(recusa.espera);
    expect((await chamar(r, pedido("eth_chainId"))).status).toBe(200);
  });

  it("um lote pesado demais tem só o começo atendido: o objeto cai se passar de 30 s num pedido", async () => {
    const infinito = await implantar(r, r.contas[0], { abi: [], bytecode: criacaoDe(montar(":volta @volta JUMP")) });
    const { status, corpo } = await chamar(r, Array.from({ length: 20 }, (_, i) => pedido("eth_call", [{ to: infinito }, "latest"], i)));
    expect(status).toBe(200);
    expect(corpo.map((x: any) => x.id)).toEqual(Array.from({ length: 20 }, (_, i) => i));
    // 30 milhões de gás cada: o quarto passa de 100 milhões
    expect(corpo.slice(0, 4).map((x: any) => x.error.message)).toEqual(Array(4).fill("out of gas"));
    expect(corpo.slice(4).every((x: any) => x.error.code === -32005 && /divida em pedidos menores/.test(x.error.message))).toBe(true);
    // a conexão ainda tinha saldo: outro pedido passa
    expect((await chamar(r, pedido("eth_chainId"))).status).toBe(200);
  });

  it("pedidos simultâneos: cada conexão paga só pelo que pediu", async () => {
    const infinito = await implantar(r, r.contas[0], { abi: [], bytecode: criacaoDe(montar(":volta @volta JUMP")) });
    const pesada = pedido("eth_call", [{ to: infinito }, "latest"]);
    const leve = pedido("eth_call", [{ to: r.contas[1].address }, "latest"]);
    const [abusador, vizinho] = ["198.51.100.1", "198.51.100.2"];
    const respostas = await Promise.all(Array.from({ length: 14 }, async () => [await chamar(r, pesada, abusador), await chamar(r, leve, vizinho)]));
    expect(respostas.some(([a]) => a.status === 429)).toBe(true);
    expect(respostas.every(([, v]) => v.status === 200)).toBe(true);
    // o vizinho segue com o saldo quase inteiro: ainda faz várias leituras pesadas dele
    let feitas = 0;
    while (feitas < 20 && (await chamar(r, pesada, vizinho)).status === 200) feitas++;
    expect(feitas).toBeGreaterThanOrEqual(9);
  });

  it("quem manda o corpo devagar não segura a fila dos outros", async () => {
    let terminar = () => {};
    const lento = new ReadableStream({ start: (c) => void (terminar = () => (c.enqueue(new TextEncoder().encode("{}")), c.close())) });
    const m = montarRede({ dados: REDE });
    const parado = m.pedir("/torneira", { method: "POST", body: lento, duplex: "half" } as RequestInit);
    expect((await chamar(m, pedido("eth_chainId"))).status).toBe(200);
    terminar();
    expect((await parado).status).toBe(400);
  });

  it("função que gasta mais processador do que gás pesa mais na conta, sem mudar o gás da rede", async () => {
    const chamada = { de: r.contas[0].address, dados: "0x", valor: 0n } as const;
    const custa = async (para: `0x${string}`) => {
      const antes = r.cadeia.gasExecutado;
      await r.cadeia.chamar({ ...chamada, para });
      return r.cadeia.gasExecutado - antes;
    };
    expect(await custa(`0x${"1".padStart(40, "0")}`)).toBe(21_000n + 5n * 3_000n); // ecrecover
    expect(await custa(`0x${"4".padStart(40, "0")}`)).toBe(21_000n + 15n); // cópia, sem peso
    const estimado = await r.cliente.estimateGas({ account: r.contas[0], to: `0x${"1".padStart(40, "0")}`, data: "0x00" });
    expect(estimado).toBeLessThan(30_000n);
  });

  it("a estimativa de uma chamada pesada para cedo e ainda assim basta", async () => {
    // 1 milhão de voltas do blake2f e só dá certo se sobrarem 20 milhões de gás
    const exigente = await implantar(r, r.contas[0], {
      abi: [],
      bytecode: criacaoDe(montar(`0x000f4240${"00".repeat(28)} PUSH0 MSTORE 0x40 0x1000 0xd5 PUSH0 0x09 GAS STATICCALL POP 0x01312d00 GAS GT @basta JUMPI PUSH0 PUSH0 REVERT :basta STOP`)),
    });
    const antes = r.cadeia.gasExecutado;
    const gas = await r.cliente.estimateGas({ account: r.contas[0], to: exigente });
    expect(r.cadeia.gasExecutado - antes).toBeLessThan(90_000_000n);
    const hash = await r.carteira(r.contas[0]).sendTransaction({ to: exigente, gas });
    expect((await r.cliente.getTransactionReceipt({ hash })).status).toBe("success");
  });

  it("limita as linhas gravadas por conexão, que saem da cota diária da rede", async () => {
    // preenche 100 posições novas por transação
    const c = await implantar(r, r.contas[0], { abi: [], bytecode: criacaoDe(montar("0x64 :laco 0x01 SWAP1 SUB 0x01 DUP2 NUMBER 0x0100 MUL ADD SSTORE DUP1 @laco JUMPI STOP")) });
    let recusada: string | undefined;
    let enviadas = 0;
    while (!recusada && enviadas < 80) {
      const e = await r.carteira(r.contas[0]).sendTransaction({ to: c, gas: 3_000_000n }).then(() => undefined, (x) => x.details as string);
      if (e) recusada = e;
      else enviadas++;
      r.relogio.agora += 60; // o balde de processador se recupera; o de linhas, quase nada
    }
    expect(recusada).toMatch(/rate limit exceeded/);
    expect(enviadas).toBeGreaterThan(40);
    expect(enviadas).toBeLessThan(55);
    expect(r.cadeia.linhasGravadas).toBeGreaterThan(BALDES.linhas.capacidade - 200);
  });

  it("o total do dia da rede tem teto, com folga para o robô, e zera à meia-noite UTC", async () => {
    const m = montarRede({ genese: geneseVazia({ [r.contas[0].address]: parseEther("10"), [OPERADOR]: parseEther("10") }), contas: r.contas });
    m.cadeia.contarLinhas(LINHAS_PUBLICAS_POR_DIA);
    await m.cadeia.enviarDoSistema({ de: "operador da rede", para: TORNEIRA, valor: 1n });
    expect(m.cadeia.linhasHoje()).toBeGreaterThanOrEqual(LINHAS_PUBLICAS_POR_DIA);
    const erro = await m.carteira(m.contas[0]).sendTransaction({ to: TORNEIRA, value: 1n }).then(() => undefined, (x) => x.details as string);
    expect(erro).toMatch(/limite diário de gravações/);
    await m.cadeia.enviarDoSistema({ de: "operador da rede", para: TORNEIRA, valor: 1n });
    m.relogio.agora += 86_400;
    await m.carteira(m.contas[0]).sendTransaction({ to: TORNEIRA, value: 1n });
    expect(m.cadeia.linhasHoje()).toBeLessThan(20);
  });

  it("trata um bloco /64 de IPv6 como uma conexão só", () => {
    expect(agrupar("2001:db8:1:2:aaaa::1")).toBe(agrupar("2001:DB8:1:2:bbbb:cccc:dddd:eeee"));
    expect(agrupar("2001:db8::1")).toBe("2001:db8:0:0");
    expect(agrupar("2001:db8:1:3::1")).not.toBe(agrupar("2001:db8:1:2::1"));
    expect(agrupar("192.0.2.1")).toBe("192.0.2.1");
    expect(agrupar("::ffff:192.0.2.1")).toBe("::ffff:192.0.2.1");
  });
});

describe("linhas gravadas por operação", () => {
  it("a conta da rede bate com o que foi mesmo gravado", async () => {
    const contar = () =>
      ["contas", "codigos", "armazenamento", "blocos", "hashes", "presencas"].reduce((n, t) => n + r.banco.exec<{ n: number }>(`SELECT count(*) AS n FROM ${t}`)[0].n, 0);
    const antes = contar();
    // só cria linhas novas: conta de destino, posições e história
    await implantar(r, r.contas[0], { abi: [], bytecode: criacaoDe("0x00", "0x01 0x01 SSTORE 0x01 0x02 SSTORE") });
    // a conta do remetente já existia e foi atualizada: é a única gravação que não vira linha nova
    expect(r.cadeia.linhasGravadas).toBe(contar() - antes + 1);
  });
});

describe("robô e saúde", () => {
  it("a falha de uma tarefa não impede as outras e o resultado aparece em /saude", async () => {
    const m = montarRede({ dados: REDE });
    const quebrada: Tarefa = { nome: "quebrada", executar: () => Promise.reject(new Error("sem sol")) };
    await rodarRobo(m.banco, { cadeia: m.cadeia, dados: REDE }, [quebrada, abastecerOperador]);
    const saude = (await (await m.pedir("/saude")).json()) as any;
    expect(saude).toMatchObject({
      ok: true,
      chainId: 202612,
      genese: REDE.genese.versao,
      desde: REDE.genese.horario,
      bloco: { numero: REDE.genese.blocos.length },
      robo: { inicio: m.relogio.agora, ok: false, tarefas: [{ nome: "quebrada", ok: false, resumo: "sem sol" }, { nome: "abastecer-operador", ok: true, resumo: "saldo em dia" }] },
    });
    expect(saude.contratos).toHaveLength(Object.keys(REDE.contratos).length);
    expect(saude.contratos.every((c: any) => c.presente)).toBe(true);
    expect(ultimaExecucao(m.banco)?.ok).toBe(false);
  });

  it("completa o gás do operador só quando falta, sem repetir", async () => {
    const m = montarRede({ genese: geneseVazia({ [TORNEIRA]: parseEther("1000000"), [OPERADOR]: parseEther("1") }) });
    expect((await m.servico.rodarRobo()).tarefas[0]).toEqual({ nome: "abastecer-operador", ok: true, resumo: "saldo completado com 100.000 TGAS" });
    expect(await m.cliente.getBalance({ address: OPERADOR })).toBe(parseEther("100001"));
    expect((await m.servico.rodarRobo()).tarefas[0].resumo).toBe("saldo em dia");
    expect(await m.cliente.getBlockNumber()).toBe(1n);
  });

  it("sem nada a fazer, não cria transação e só grava a linha do resultado", async () => {
    const m = montarRede({ dados: { ...REDE, implantacao: undefined } });
    await m.servico.rodarRobo();
    const mudancas = () => m.banco.exec<{ n: number }>("SELECT total_changes() AS n")[0].n;
    const [antes, linhas] = [mudancas(), m.cadeia.linhasGravadas];
    m.relogio.agora += 300;
    expect(await m.servico.rodarRobo()).toMatchObject({ inicio: m.relogio.agora, ok: true });
    expect(mudancas() - antes).toBe(1);
    expect(m.cadeia.linhasGravadas - linhas).toBe(1);
    expect(m.cadeia.registro.ultimo.numero).toBe(REDE.genese.blocos.length);
  });

  it("uma tarefa age em nome de um investidor simulado, pelo rótulo", async () => {
    const investidor = contaDeRotulo("investidor simulado 1");
    const m = montarRede({ genese: geneseVazia({ [investidor]: parseEther("1") }) });
    const tarefa: Tarefa = {
      nome: "gorjeta",
      executar: async ({ cadeia }) => {
        await cadeia.enviarDoSistema({ de: "investidor simulado 1", para: TORNEIRA, valor: 5n });
        return "feita";
      },
    };
    expect(await rodarRobo(m.banco, { cadeia: m.cadeia, dados: REDE }, [tarefa])).toMatchObject({ ok: true });
    const { transactions } = await m.cliente.getBlock({ includeTransactions: true });
    expect(transactions[0]).toMatchObject({ from: investidor.toLowerCase(), value: 5n, typeHex: "0x7e" });
  });

  it("avisa quando falta contrato", async () => {
    const m = montarRede({ dados: { ...REDE, contratos: { ...REDE.contratos, [novaCarteira().address.toLowerCase()]: { contrato: "Sumido" } } } });
    const resposta = await m.pedir("/saude");
    expect(resposta.status).toBe(503);
    expect(((await resposta.json()) as any).ok).toBe(false);
  });
});

describe("HTTP", () => {
  it("libera qualquer origem e responde OPTIONS", async () => {
    const opcoes = await r.pedir("/", { method: "OPTIONS" });
    expect([opcoes.status, opcoes.headers.get("access-control-allow-origin"), opcoes.headers.get("access-control-allow-headers")]).toEqual([204, "*", "*"]);
    const resposta = await r.pedir("/rpc", { method: "POST", body: "{}" });
    expect(resposta.headers.get("access-control-allow-origin")).toBe("*");
    expect((await r.pedir("/nada")).status).toBe(404);
    expect((await r.pedir("/", { method: "DELETE" })).status).toBe(404);
  });
});
