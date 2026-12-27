import { spawn } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createPublicClient, createWalletClient, encodeFunctionData, http, maxUint256, numberToHex, parseEther, parseGwei, type Abi, type Address, type BaseError, type ContractFunctionRevertedError, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { createTestHarness } from "wrangler";
import { REDE } from "../src/dados.ts";
import { VIDA } from "../src/vida.ts";
import { artefato, rede } from "../tests/apoio.ts";

/** Uma passada inteira no pacote que vai ao ar: Worker de entrada, Durable Object e SQLite de verdade. */
const servidor = createTestHarness({ root: fileURLToPath(new URL("..", import.meta.url)), workers: [{ configPath: "wrangler.jsonc" }] });
let url: string;
const conta = privateKeyToAccount(generatePrivateKey());
const usdt = artefato("testnet/MockUSDT").abi;
const oferta = artefato("UFVOffering").abi;
const rodada = Object.entries(REDE.contratos).find(([, c]) => c.contrato === "UFVOffering")![0] as Address;

const cliente = () => createPublicClient({ chain: rede, transport: http(url, { batch: true, retryCount: 0 }), pollingInterval: 50, batch: { multicall: true } });
const carteira = () => createWalletClient({ account: conta, chain: rede, transport: http(url, { retryCount: 0 }) });
const saude = async () => (await (await fetch(`${url}/saude`)).json()) as any;
const rpc = async (corpo: unknown) => (await fetch(url, { method: "POST", body: JSON.stringify(corpo) })).json();
/** Despeja o objeto da memória; o que está no SQLite fica. */
const reiniciar = () => servidor.getWorker().evictDurableObject("Rede", { name: "rede" });
/** a conferência que a publicação faz de fora, sem esperar por nada */
const fumaca = () =>
  new Promise<{ codigo: number | null; saida: string }>((ok) => {
    const p = spawn(process.execPath, ["scripts/fumaca.mjs", url], { cwd: fileURLToPath(new URL("..", import.meta.url)), env: { ...process.env, FUMACA_ESPERA: "0", FUMACA_ESPERA_ROBO: "0" } });
    let saida = "";
    for (const s of [p.stdout, p.stderr]) s.on("data", (d) => (saida += d));
    p.on("close", (codigo) => ok({ codigo, saida }));
  });
/** o aporte feito no começo, consultado pelos testes seguintes */
let feito: { hash: Hex; bloco: bigint };

beforeAll(async () => {
  url = (await servidor.listen()).url.origin;
});
afterAll(() => servidor.close());

describe("rede publicada", () => {
  test("nasce com a gênese versionada", async () => {
    const s = await saude();
    expect(s).toMatchObject({ ok: true, chainId: 202612, genese: REDE.genese.versao, bloco: { numero: REDE.genese.blocos.length }, robo: null });
    expect(await cliente().getChainId()).toBe(202612);
    // mesmos blocos (e mesmos hashes) que a montagem produziu no Node
    const { BancoNode } = await import("../scripts/banco-node.ts");
    const { Servico } = await import("../src/servico.ts");
    expect(s.bloco.hash).toBe(new Servico(new BancoNode(), REDE).cadeia.registro.ultimo.hash);
  });

  test("torneira, aprovação e aporte assinados pelo viem, com eventos e leitura agregada", async () => {
    const uso = await fetch(`${url}/torneira`, { method: "POST", body: JSON.stringify({ endereco: conta.address }) });
    expect(uso.status).toBe(200);
    expect(await uso.json()).toMatchObject({ endereco: conta.address, saldos: { gas: "1", tusdt: "10000" }, verificada: true });
    const c = carteira();
    const aprovar = await c.writeContract({ address: REDE.usdt!, abi: usdt, functionName: "approve", args: [rodada, maxUint256] });
    expect((await cliente().waitForTransactionReceipt({ hash: aprovar })).status).toBe("success");
    const cotasVendidas = { address: rodada, abi: oferta, functionName: "cotasSold" } as const;
    const antes = (await cliente().readContract(cotasVendidas)) as bigint;
    const aporte = await c.writeContract({ address: rodada, abi: oferta, functionName: "commit", args: [10n] });
    const recibo = await cliente().waitForTransactionReceipt({ hash: aporte });
    expect(recibo.status).toBe("success");
    // duas leituras no mesmo instante: o viem junta no Multicall3
    const leitor = cliente();
    const [saldo, vendidas] = await Promise.all([
      leitor.readContract({ address: REDE.usdt!, abi: usdt, functionName: "balanceOf", args: [conta.address] }),
      leitor.readContract(cotasVendidas),
    ]);
    expect([saldo, vendidas]).toEqual([parseEther("8180"), antes + 10n]);
    const eventos = await cliente().getContractEvents({ address: rodada, abi: oferta as Abi, eventName: "Committed", args: { investor: conta.address }, fromBlock: 0n });
    expect(eventos.map((e) => e.transactionHash)).toEqual([aporte]);
    feito = { hash: aporte, bloco: recibo.blockNumber };
  });

  test("a torneira recusa a mesma carteira por 12 horas e diz quando volta", async () => {
    const consulta = (await (await fetch(`${url}/torneira?endereco=${conta.address}`)).json()) as any;
    expect(consulta).toMatchObject({ endereco: conta.address, pode: false });
    const recusa = await fetch(`${url}/torneira`, { method: "POST", body: JSON.stringify({ endereco: conta.address }) });
    expect(recusa.status).toBe(429);
    expect(Number(recusa.headers.get("retry-after"))).toBeGreaterThan(43_000);
    expect(await recusa.json()).toMatchObject({ codigo: "carteira_em_espera", proximoUso: consulta.proximoUso });
    const nova = privateKeyToAccount(generatePrivateKey()).address;
    expect(await (await fetch(`${url}/torneira?endereco=${nova}`)).json()).toEqual({ endereco: nova, pode: true, proximoUso: null });
  });

  test("lote com acertos e erros volta na ordem, cada um com a sua resposta", async () => {
    const lote = [
      { id: 1, method: "eth_chainId" },
      { id: "dois", method: "eth_naoExiste" },
      { id: 3, method: "eth_getBalance", params: ["0x12", "latest"] },
      { id: 4, method: "eth_call", params: [{ from: `0x${"12".repeat(20)}`, to: rodada, data: encodeFunctionData({ abi: oferta, functionName: "commit", args: [10n] }) }, "latest"] },
      { id: 5, method: "eth_blockNumber" },
    ].map((p) => ({ jsonrpc: "2.0", ...p }));
    const r = (await rpc(lote)) as any[];
    expect(r.map((x) => x.id)).toEqual([1, "dois", 3, 4, 5]);
    expect(r.map((x) => x.error?.code ?? "ok")).toEqual(["ok", -32601, -32602, 3, "ok"]);
    expect(r[3].error.data).toMatch(/^0x[0-9a-f]{8}/);
    expect((await fetch(url, { method: "POST", body: "{" })).status).toBe(400);
    expect((await rpc(Array.from({ length: 101 }, () => lote[0])) as any).error.code).toBe(-32600);
  });

  test("eventos por faixa de blocos, estimativa que basta e histórico de taxas", async () => {
    const filtro = { address: rodada, topics: [null, `0x${conta.address.slice(2).toLowerCase().padStart(64, "0")}`] };
    const logs = async (faixa: object) => ((await rpc({ jsonrpc: "2.0", id: 1, method: "eth_getLogs", params: [{ ...filtro, ...faixa }] })) as any).result.map((l: any) => l.transactionHash);
    expect(await logs({ fromBlock: numberToHex(feito.bloco), toBlock: numberToHex(feito.bloco) })).toEqual([feito.hash]);
    expect(await logs({ fromBlock: "earliest", toBlock: numberToHex(feito.bloco - 1n) })).toEqual([]);
    expect(await logs({ fromBlock: numberToHex(feito.bloco + 1n), toBlock: "latest" })).toEqual([]);
    expect(await logs({ blockHash: (await cliente().getBlock({ blockNumber: feito.bloco })).hash })).toEqual([feito.hash]);

    const chamada = { address: rodada, abi: oferta, functionName: "withdraw" } as const;
    const gas = await cliente().estimateContractGas({ ...chamada, account: conta });
    const hash = await carteira().writeContract({ ...chamada, gas });
    const recibo = await cliente().waitForTransactionReceipt({ hash });
    expect(recibo.status).toBe("success");
    expect(recibo.gasUsed).toBeLessThanOrEqual(gas);

    const taxas = await cliente().getFeeHistory({ blockCount: 3, rewardPercentiles: [50] });
    expect(taxas.baseFeePerGas).toEqual(Array(4).fill(parseGwei("1")));
    expect(taxas.reward).toEqual([[0n], [0n], [0n]]);
    expect(taxas.gasUsedRatio.every((x) => x > 0 && x < 1)).toBe(true);
  });

  test("explorador: a transação explicada em português e em inglês, sem script", async () => {
    const pagina = await fetch(`${url}/tx/${feito.hash}`);
    expect(pagina.status).toBe(200);
    expect(pagina.headers.get("content-security-policy")).toMatch(/^default-src 'none'; style-src 'unsafe-inline'/);
    const corpo = await pagina.text();
    expect(corpo).toMatch(/<h1>Aporte de 10 cotas na Usina [^<]+ por 1\.820 tUSDT<\/h1>/);
    expect(corpo).toMatch(/\d\d\/\d\d\/\d{4}, \d\d:\d\d:\d\d \(Brasília\)/);
    expect(corpo).not.toMatch(/<script/i);
    expect(await (await fetch(`${url}/tx/${feito.hash}?lang=en`)).text()).toMatch(/<h1>Investment in 10 shares of Usina [^<]+ for 1,820 tUSDT<\/h1>/);
    for (const [caminho, status] of [["/", 200], [`/block/${feito.bloco}`, 200], [`/address/${conta.address}`, 200], [`/address/${rodada}`, 200], ["/tx/0x12", 404]] as const) {
      expect((await fetch(url + caminho)).status, caminho).toBe(status);
    }
    expect(await (await fetch(`${url}/robots.txt`)).text()).toContain("Disallow: /");
  });

  test("erro customizado chega decodificável e método de administração não existe", async () => {
    const erro = (await cliente().simulateContract({ address: rodada, abi: oferta, functionName: "commit", args: [10n] }).catch((e) => e)) as BaseError;
    const revertido = erro.walk((e) => (e as { name?: string }).name === "ContractFunctionRevertedError") as ContractFunctionRevertedError;
    expect(revertido.data?.errorName).toBe("NotVerified");
    const pedir = async (method: string, params: unknown[] = []) => (await (await fetch(`${url}/rpc`, { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json()) as any;
    for (const m of ["eth_sendTransaction", "hardhat_setBalance", "evm_mine"]) expect((await pedir(m, [{ from: conta.address }])).error.code).toBe(-32601);
  });

  test("assinatura de login conferida por chamada sem contrato", async () => {
    const signature = await conta.signMessage({ message: "oi" });
    expect(await cliente().verifyMessage({ address: conta.address, message: "oi", signature })).toBe(true);
  });

  test("a porta de entrada libera origens e recusa corpo grande", async () => {
    const opcoes = await fetch(url, { method: "OPTIONS", headers: { origin: "https://exemplo.com", "access-control-request-method": "POST" } });
    expect([opcoes.status, opcoes.headers.get("access-control-allow-origin")]).toEqual([204, "*"]);
    expect((await fetch(url, { method: "POST", body: "x".repeat(300 * 1024) })).status).toBe(413);
  });

  test("o robô agendado roda e aparece em /saude; sem ele, a fumaça reprova a publicação", async () => {
    const parada = await fumaca();
    expect(parada.codigo, parada.saida).toBe(1);
    expect(parada.saida).toContain("FALHOU  robô: ainda não rodou");
    await servidor.getWorker().scheduled({ cron: "*/5 * * * *" });
    const { robo } = await saude();
    expect(robo.ok, JSON.stringify(robo)).toBe(true);
    expect(robo.tarefas.map((t: any) => t.nome)).toEqual(["abastecer-operador", ...VIDA.map((t) => t.nome)]);
    const viva = await fumaca();
    expect(viva.codigo, viva.saida).toBe(0);
    expect(viva.saida).toContain("Rede no ar.");
  });

  test("o objeto reiniciado continua de onde parou", async () => {
    const antes = await saude();
    await reiniciar();
    expect((await saude()).bloco).toEqual(antes.bloco);
    expect(await cliente().getTransactionCount({ address: conta.address })).toBe(3);
    const hash = await carteira().writeContract({ address: REDE.usdt!, abi: usdt, functionName: "transfer", args: [rodada, 1n] });
    expect((await cliente().waitForTransactionReceipt({ hash })).status).toBe("success");
    expect((await saude()).bloco.numero).toBe(antes.bloco.numero + 1);
  });

  test("com outra gênese no pacote, a rede recomeça do zero", async () => {
    // o que muda de uma publicação para a outra é a marca gravada não bater com a do código
    const sql = await servidor.getWorker().getDurableObjectStorage("Rede", { name: "rede" });
    expect(await sql.exec("UPDATE meta SET valor = 'versao-anterior' WHERE chave = 'genese' RETURNING chave")).toHaveLength(1);
    await reiniciar();
    expect(await saude()).toMatchObject({ ok: true, genese: REDE.genese.versao, bloco: { numero: REDE.genese.blocos.length }, robo: null });
    expect(await cliente().getBalance({ address: conta.address })).toBe(0n);
    expect(await cliente().getTransactionCount({ address: conta.address })).toBe(0);
    expect((await fetch(`${url}/tx/${feito.hash}`)).status).toBe(404);
    expect(await (await fetch(`${url}/torneira?endereco=${conta.address}`)).json()).toMatchObject({ pode: true });
  });
});

test("o que vai ao ar não importa nada do modo de construção", () => {
  const raiz = new URL("../src/", import.meta.url);
  const fontes = readdirSync(raiz, { recursive: true, encoding: "utf8" }).filter((a) => a.endsWith(".ts"));
  expect(fontes.length).toBeGreaterThan(15);
  for (const arquivo of fontes) expect(/from "[^"]*scripts\/|["'`](hardhat|evm)_/.test(readFileSync(new URL(arquivo, raiz), "utf8")), arquivo).toBe(false);
});
