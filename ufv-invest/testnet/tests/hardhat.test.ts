import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { encodeDeployData, encodeFunctionData, getContractAddress, keccak256, parseEther, parseGwei, stringToBytes, toHex, zeroHash, type Abi, type Address, type Hex } from "viem";
import { afterAll, beforeAll, expect, it } from "vitest";
import { CHAIN_ID, TORNEIRA } from "../src/constantes.ts";
import { artefato, criacaoDe, INICIO, montar, montarRede, novaCarteira } from "./apoio.ts";

/**
 * A mesma sequência de transações assinadas nesta rede e no nó do Hardhat, com os mesmos horários: tudo o
 * que um contrato ou uma carteira enxerga tem de sair igual (gás, eventos, saldos, código, armazenamento).
 */
let no: ChildProcess;
let porta: number;

async function hardhat(method: string, params: unknown[] = []): Promise<any> {
  const r = await fetch(`http://127.0.0.1:${porta}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const { result, error } = (await r.json()) as any;
  if (error) throw Object.assign(new Error(error.message), { data: typeof error.data === "string" ? error.data : error.data?.data });
  return result;
}

beforeAll(async () => {
  porta = await new Promise((ok) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as { port: number };
      s.close(() => ok(port));
    });
  });
  const contratos = fileURLToPath(new URL("../../contracts/", import.meta.url));
  no = spawn(process.execPath, ["node_modules/hardhat/internal/cli/cli.js", "node", "--hostname", "127.0.0.1", "--port", String(porta)], {
    cwd: contratos,
    env: { ...process.env, HARDHAT_CHAIN_ID: String(CHAIN_ID), DEPLOYER_PRIVATE_KEY: "", HARDHAT_DISABLE_TELEMETRY_PROMPT: "true" },
    stdio: ["ignore", "ignore", "inherit"],
  });
  for (let i = 0; ; i++) {
    try {
      expect(Number(await hardhat("eth_chainId"))).toBe(CHAIN_ID);
      break;
    } catch (e) {
      if (i > 150 || no.exitCode !== null) throw e;
      await new Promise((ok) => setTimeout(ok, 200));
    }
  }
});
afterAll(() => {
  no?.kill();
});

it("mesmos recibos, saldos, código, armazenamento e erros que o nó do Hardhat", async () => {
  const contas = [novaCarteira(), novaCarteira(), novaCarteira()];
  const [adm, ana, bia] = contas;
  const r = montarRede({ contas });
  await hardhat("hardhat_setCoinbase", [TORNEIRA]);
  for (const c of contas) await hardhat("hardhat_setBalance", [c.address, toHex(parseEther("1000"))]);

  const nonces = new Map<Address, number>();
  let horario = INICIO;
  let passos = 0;
  /** manda a mesma transação aos dois e compara os recibos */
  async function enviar(conta: typeof adm, tx: { to?: Address; data?: Hex; value?: bigint; gas?: bigint }) {
    const nonce = nonces.get(conta.address) ?? 0;
    nonces.set(conta.address, nonce + 1);
    horario += 60;
    const bruta = await conta.signTransaction({ ...tx, nonce, chainId: CHAIN_ID, type: "eip1559", gas: tx.gas ?? 6_000_000n, maxFeePerGas: parseGwei("3"), maxPriorityFeePerGas: parseGwei("1") });
    r.relogio.agora = horario;
    await hardhat("evm_setNextBlockTimestamp", [toHex(horario)]);
    await hardhat("hardhat_setNextBlockBaseFeePerGas", [toHex(parseGwei("1"))]);
    const hash = keccak256(bruta);
    expect((await r.rpc("eth_sendRawTransaction", [bruta])).result).toBe(hash);
    // o Hardhat devolve erro quando a transação reverte, mas a inclui do mesmo jeito
    await hardhat("eth_sendRawTransaction", [bruta]).catch(() => {});
    const [nosso, deles] = [(await r.rpc("eth_getTransactionReceipt", [hash])).result, await hardhat("eth_getTransactionReceipt", [hash])];
    const essencial = ({ logs, blockHash: _b, ...resto }: any) => ({ ...resto, logs: logs.map(({ blockHash: _h, blockTimestamp: _t, ...l }: any) => l) });
    expect(essencial(nosso), `passo ${passos}`).toEqual(essencial(deles));
    passos++;
    return nosso as { status: Hex; contractAddress: Address };
  }

  const usdt = artefato("testnet/MockUSDT");
  const registro = artefato("IdentityRegistry");
  const cota = artefato("UFVPlantToken");
  const oferta = artefato("UFVOffering");
  const implantar = async (c: { abi: Abi; bytecode: Hex }, args: unknown[] = []) => (await enviar(adm, { data: encodeDeployData({ ...c, args }) })).contractAddress;
  const chamar = (conta: typeof adm, to: Address, abi: Abi, functionName: string, args: unknown[] = []) => enviar(conta, { to, data: encodeFunctionData({ abi, functionName, args }) });
  const papel = (nome: string) => keccak256(stringToBytes(nome));

  await enviar(ana, { to: novaCarteira().address, value: parseEther("3") });
  const tUsdt = await implantar(usdt, [adm.address]);
  const kyc = await implantar(registro, [adm.address]);
  await chamar(adm, kyc, registro.abi, "grantRole", [papel("COMPLIANCE_ROLE"), adm.address]);
  for (const c of [ana, bia]) {
    await chamar(adm, kyc, registro.abi, "setInvestor", [c.address, 76, BigInt(INICIO + 300 * 86_400)]);
    await chamar(adm, tUsdt, usdt.abi, "mint", [c.address, parseEther("100000")]);
  }
  await chamar(ana, tUsdt, usdt.abi, "faucet");
  const token = await implantar(cota, ["Usina de Teste", "UTESTE", 1000n, kyc, tUsdt, adm.address]);
  const preco = parseEther("182");
  const rodada = await implantar(oferta, [
    { token, paymentToken: tUsdt, treasury: adm.address, pricePerCota: preco, minCotas: 1n, maxCotasPerInvestor: 600n, softCapCotas: 100n, hardCapCotas: 1000n, startTime: BigInt(INICIO), endTime: BigInt(INICIO + 30 * 86_400), withdrawalWindow: BigInt(7 * 86_400), admin: adm.address },
  ]);
  await chamar(adm, token, cota.abi, "setMinter", [rodada]);
  for (const c of [ana, bia]) await chamar(c, tUsdt, usdt.abi, "approve", [rodada, 2n ** 256n - 1n]);
  await chamar(ana, rodada, oferta.abi, "commit", [120n]);
  await chamar(bia, rodada, oferta.abi, "commit", [30n]);
  await chamar(bia, rodada, oferta.abi, "commit", [5n]);
  await chamar(bia, rodada, oferta.abi, "withdraw"); // devolve: zera posições e recebe reembolso de gás
  expect((await chamar(bia, rodada, oferta.abi, "commit", [0n])).status).toBe("0x0"); // reverte e é incluída
  expect((await enviar(ana, { to: rodada, data: encodeFunctionData({ abi: oferta.abi, functionName: "commit", args: [1n] }), gas: 60_000n })).status).toBe("0x0"); // acaba o gás
  horario += 40 * 86_400;
  await chamar(adm, rodada, oferta.abi, "finalize");
  await chamar(ana, rodada, oferta.abi, "claimTokens");
  await chamar(adm, token, cota.abi, "grantRole", [papel("DISTRIBUTOR_ROLE"), adm.address]);
  await chamar(adm, tUsdt, usdt.abi, "approve", [token, 2n ** 256n - 1n]);
  await chamar(adm, token, cota.abi, "distribute", [parseEther("50"), zeroHash]);
  await chamar(ana, token, cota.abi, "claim");

  // casos de motor: autodestruição na criação, armazenamento transitório, criação que falha, chamada com valor
  await enviar(bia, { data: montar("0x07 0x05 SSTORE CALLER SELFDESTRUCT"), value: 11n });
  const transitorio = (await enviar(bia, { data: criacaoDe(montar("0x01 TLOAD PUSH0 SSTORE 0x2a 0x01 TSTORE 0x01 TLOAD 0x02 SSTORE STOP")) })).contractAddress;
  await enviar(bia, { to: transitorio });
  await enviar(bia, { to: transitorio });
  expect((await enviar(bia, { data: montar("PUSH0 PUSH0 REVERT") })).status).toBe("0x0");
  await enviar(bia, { data: criacaoDe("0xef00") }); // código começando em 0xEF é proibido (EIP-3541)
  await enviar(bia, { to: `0x${"00".repeat(19)}02`, data: "0x1234", value: 5n }); // precompilado com valor
  await enviar(bia, { to: `0x${"ab".repeat(20)}`, value: 0n }); // tocar conta vazia não a cria

  // estado final: contas, código e todas as posições de armazenamento gravadas aqui
  const numero = (await r.rpc("eth_blockNumber")).result;
  expect(numero).toBe(await hardhat("eth_blockNumber"));
  const linhas = r.banco.exec<{ endereco: Hex; codigo: Hex | null }>("SELECT endereco, codigo FROM contas");
  expect(linhas.length).toBeGreaterThan(10);
  for (const { endereco } of linhas) {
    for (const m of ["eth_getBalance", "eth_getTransactionCount", "eth_getCode"]) expect((await r.rpc(m, [endereco, "latest"])).result, `${m} ${endereco}`).toBe(await hardhat(m, [endereco, "latest"]));
  }
  const posicoes = r.banco.exec<{ endereco: Hex; chave: Hex }>("SELECT endereco, chave FROM armazenamento");
  expect(posicoes.length).toBeGreaterThan(40);
  for (const { endereco, chave } of posicoes) {
    expect((await r.rpc("eth_getStorageAt", [endereco, chave, "latest"])).result).toBe(await hardhat("eth_getStorageAt", [endereco, chave, "latest"]));
  }

  // leituras: mesmo retorno e mesmos bytes de erro; eventos iguais pelos mesmos filtros
  const leitura = { from: bia.address, to: rodada, data: encodeFunctionData({ abi: oferta.abi, functionName: "commitmentOf", args: [ana.address] }) };
  expect((await r.rpc("eth_call", [leitura, "latest"])).result).toBe(await hardhat("eth_call", [leitura, "latest"]));
  const falha = { ...leitura, data: encodeFunctionData({ abi: oferta.abi, functionName: "commit", args: [1n] }) };
  const deles = await hardhat("eth_call", [falha, "latest"]).catch((e) => e.data);
  expect((await r.rpc("eth_call", [falha, "latest"])).error?.data).toBe(deles);
  const topicoDaAna = `0x${ana.address.slice(2).toLowerCase().padStart(64, "0")}`;
  for (const f of [{ address: rodada }, { address: [tUsdt, token] }, { topics: [null, topicoDaAna] }, { topics: [null, null, topicoDaAna] }]) {
    const filtro = { fromBlock: "0x0", toBlock: "latest", ...f };
    const enxuto = (l: any[]) => l.map(({ blockHash: _b, blockTimestamp: _t, ...x }) => x);
    const nossos = enxuto((await r.rpc("eth_getLogs", [filtro])).result);
    expect(nossos.length).toBeGreaterThan(0);
    expect(nossos).toEqual(enxuto(await hardhat("eth_getLogs", [filtro])));
  }
  // endereço de contrato previsível, como em qualquer rede EVM
  expect(tUsdt).toBe(getContractAddress({ from: adm.address, nonce: 0n }).toLowerCase());
  expect(passos).toBeGreaterThan(30);
});
