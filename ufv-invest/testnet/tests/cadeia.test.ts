import { createBlockHeader } from "@ethereumjs/block";
import { bytesToHex } from "@ethereumjs/util";
import {
  BaseError, ContractFunctionRevertedError, createPublicClient, encodeDeployData, encodeFunctionData, getAddress, keccak256, multicall3Abi, parseEther, parseGwei, stringToBytes, toHex, zeroAddress,
  FeeCapTooLowError, InsufficientFundsError, NonceTooHighError, NonceTooLowError, type Abi, type Hex,
} from "viem";
import { createSiweMessage } from "viem/siwe";
import { beforeEach, describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { REGRAS } from "../src/cadeia/registro.ts";
import { contaDeRotulo, MULTICALL3, OPERADOR, TORNEIRA } from "../src/constantes.ts";
import { artefato, criacaoDe, geneseVazia, implantar, INICIO, montar, montarRede, novaCarteira, rede, type Rede } from "./apoio.ts";

const usdt = artefato("testnet/MockUSDT");
const registro = artefato("IdentityRegistry");
const erroDe = async (p: Promise<unknown>): Promise<BaseError> => p.then(() => Promise.reject(new Error("devia ter falhado")), (e) => e as BaseError);

/** Código do Multicall3 embutido no viem (o mesmo que a gênese usa). */
function codigoDoMulticall3(): Hex {
  const fonte = readFileSync(createRequire(import.meta.url).resolve("viem").replace(/_cjs\/.*$/, "_cjs/constants/contracts.js"), "utf8");
  return /multicall3Bytecode\s*=\s*['"](0x[0-9a-fA-F]+)['"]/.exec(fonte)![1] as Hex;
}

let r: Rede;
beforeEach(() => {
  r = montarRede();
});

describe("identidade da rede", () => {
  it("responde o que as carteiras perguntam ao adicionar a rede", async () => {
    expect(await r.cliente.getChainId()).toBe(202612);
    expect((await r.rpc("net_version")).result).toBe("202612");
    expect((await r.rpc("web3_clientVersion")).result).toMatch(/^AferiTestnet\//);
    expect((await r.rpc("net_listening")).result).toBe(true);
    expect((await r.rpc("eth_syncing")).result).toBe(false);
    expect((await r.rpc("eth_accounts")).result).toEqual([]);
    expect(await r.cliente.getGasPrice()).toBe(parseGwei("1"));
    expect(await r.cliente.estimateMaxPriorityFeePerGas()).toBe(0n);
    const taxas = await r.cliente.getFeeHistory({ blockCount: 4, rewardPercentiles: [25, 75] });
    expect(taxas.baseFeePerGas).toEqual([parseGwei("1"), parseGwei("1")]);
    expect(taxas.reward).toEqual([[0n, 0n]]);
  });

  it("não atende métodos de administração nem os de nó com chaves", async () => {
    for (const m of ["eth_sendTransaction", "eth_sign", "hardhat_setBalance", "hardhat_setCode", "hardhat_impersonateAccount", "evm_mine", "evm_increaseTime", "debug_traceTransaction", "constructor", "__proto__"]) {
      expect((await r.rpc(m, [])).error?.code, m).toBe(-32601);
    }
  });
});

describe("transações", () => {
  it("transfere, cobra o gás e fecha um bloco por transação, com o horário sempre à frente do anterior", async () => {
    const [a, b] = r.contas;
    const destino = novaCarteira().address;
    const antes = await r.cliente.getBalance({ address: a.address });
    const h1 = await r.carteira(a).sendTransaction({ to: destino, value: parseEther("1") });
    const h2 = await r.carteira(b).sendTransaction({ to: destino, value: parseEther("2") });
    const [r1, r2] = [await r.cliente.getTransactionReceipt({ hash: h1 }), await r.cliente.getTransactionReceipt({ hash: h2 })];
    expect([r1.status, r1.blockNumber, r1.gasUsed, r1.effectiveGasPrice]).toEqual(["success", 1n, 21_000n, parseGwei("1")]);
    expect(r2.blockNumber).toBe(2n);
    expect(await r.cliente.getBalance({ address: destino })).toBe(parseEther("3"));
    expect(await r.cliente.getBalance({ address: a.address })).toBe(antes - parseEther("1") - 21_000n * parseGwei("1"));

    const [b1, b2] = [await r.cliente.getBlock({ blockNumber: 1n }), await r.cliente.getBlock({ blockNumber: 2n, includeTransactions: true })];
    expect(b1.timestamp).toBe(BigInt(INICIO + 10));
    expect(b2.timestamp).toBe(BigInt(INICIO + 11)); // mesmo segundo no relógio: o bloco seguinte anda 1 s
    expect(b2.parentHash).toBe(b1.hash);
    expect(b2.transactions[0].hash).toBe(h2);
    expect(await r.cliente.getBlock({ blockHash: b1.hash })).toEqual(b1);
    expect(await r.cliente.getBlock({ blockTag: "finalized" })).toMatchObject({ number: 2n });
    expect((await r.cliente.getBlock({ blockTag: "earliest" })).timestamp).toBe(BigInt(INICIO));
    expect(await r.cliente.getBlockTransactionCount({ blockNumber: 1n })).toBe(1);
    expect((await r.rpc("eth_getBlockByNumber", ["0x99", false])).result).toBeNull();
    expect((await r.rpc("eth_getBlockReceipts", ["0x1"])).result).toHaveLength(1);
    const tx = await r.cliente.getTransaction({ blockNumber: 1n, index: 0 });
    expect(tx).toMatchObject({ hash: h1, from: a.address.toLowerCase(), type: "eip1559", chainId: 202612 });
    // confirmações: o último bloco conta como uma
    expect(await r.cliente.getTransactionConfirmations({ hash: h2 })).toBe(1n);
  });

  it("o hash do bloco é o do cabeçalho que a rede devolve", async () => {
    const token = await implantar(r, r.contas[0], usdt, [r.contas[0].address]);
    await r.carteira(r.contas[0]).writeContract({ address: token, abi: usdt.abi, functionName: "faucet" });
    const b = (await r.rpc("eth_getBlockByNumber", ["latest", false])).result;
    const cabecalho = createBlockHeader(
      {
        parentHash: b.parentHash, uncleHash: b.sha3Uncles, coinbase: b.miner, stateRoot: b.stateRoot, transactionsTrie: b.transactionsRoot, receiptTrie: b.receiptsRoot, logsBloom: b.logsBloom,
        difficulty: b.difficulty, number: b.number, gasLimit: b.gasLimit, gasUsed: b.gasUsed, timestamp: b.timestamp, extraData: b.extraData, mixHash: b.mixHash, nonce: b.nonce,
        baseFeePerGas: b.baseFeePerGas, withdrawalsRoot: b.withdrawalsRoot, blobGasUsed: b.blobGasUsed, excessBlobGas: b.excessBlobGas, parentBeaconBlockRoot: b.parentBeaconBlockRoot,
      },
      { common: REGRAS, skipConsensusFormatValidation: true },
    );
    expect(bytesToHex(cabecalho.hash())).toBe(b.hash);
    expect(BigInt(b.logsBloom)).not.toBe(0n);
  });

  it("aceita legacy, EIP-2930 e EIP-1559", async () => {
    const [a] = r.contas;
    const c = r.carteira(a);
    const to = novaCarteira().address;
    const legacy = await c.sendTransaction({ to, value: 1n, type: "legacy", gasPrice: parseGwei("3") });
    const comLista = await c.sendTransaction({ to, value: 1n, type: "eip2930", gasPrice: parseGwei("1"), accessList: [{ address: to, storageKeys: [toHex(1, { size: 32 })] }] });
    const nova = await c.sendTransaction({ to, value: 1n, maxFeePerGas: parseGwei("5"), maxPriorityFeePerGas: parseGwei("2") });
    expect((await r.cliente.getTransactionReceipt({ hash: legacy })).effectiveGasPrice).toBe(parseGwei("3"));
    expect((await r.cliente.getTransactionReceipt({ hash: comLista })).gasUsed).toBe(21_000n + 2_400n + 1_900n);
    expect((await r.cliente.getTransactionReceipt({ hash: nova })).effectiveGasPrice).toBe(parseGwei("3"));
    expect((await r.cliente.getTransaction({ hash: comLista })).accessList).toEqual([{ address: to.toLowerCase(), storageKeys: [toHex(1, { size: 32 })] }]);
    // a gorjeta vai para a conta da torneira (o coinbase); a taxa base é queimada
    expect(await r.cliente.getBalance({ address: TORNEIRA })).toBe(21_000n * parseGwei("2") * 2n);
  });

  it("confere nonce, saldo, taxa, gás, chainId e tipo, com as mensagens que as carteiras reconhecem", async () => {
    const [a, b] = r.contas;
    const c = r.carteira(a);
    const to = b.address;
    const base = { to, value: 1n, gas: 21_000n, maxFeePerGas: parseGwei("1"), maxPriorityFeePerGas: 0n, type: "eip1559" } as const;
    const assinar = (extra: object, chainId: number = rede.id) => a.signTransaction({ ...base, nonce: 0, chainId, ...extra } as never);
    const enviar = async (bruta: Hex) => (await r.rpc("eth_sendRawTransaction", [bruta])).error;

    const alto = await erroDe(c.sendTransaction({ ...base, nonce: 3 }));
    expect(alto.walk((e) => e instanceof NonceTooHighError)).toBeTruthy();
    const primeira = await assinar({});
    expect(await enviar(primeira)).toBeUndefined();
    const baixo = await erroDe(c.sendTransaction({ ...base, nonce: 0, value: 2n }));
    expect(baixo.walk((e) => e instanceof NonceTooLowError)).toBeTruthy();
    expect((await enviar(primeira))?.message).toMatch(/^nonce too low.*already known/);

    const semSaldo = await erroDe(c.sendTransaction({ ...base, value: parseEther("1001") }));
    expect(semSaldo.walk((e) => e instanceof InsufficientFundsError)).toBeTruthy();
    const taxa = await erroDe(c.sendTransaction({ ...base, maxFeePerGas: 1n }));
    expect(taxa.walk((e) => e instanceof FeeCapTooLowError)).toBeTruthy();
    expect(await enviar(await assinar({ nonce: 1, gas: 20_000n }))).toMatchObject({ code: -32000, message: expect.stringMatching(/^intrinsic gas too low/) });
    expect(await enviar(await assinar({ nonce: 1, gas: 30_000_001n }))).toMatchObject({ message: expect.stringMatching(/^exceeds block gas limit/) });
    expect(await enviar(await assinar({ nonce: 1 }, 97))).toMatchObject({ message: expect.stringMatching(/chain id/) });
    expect(await enviar(await a.signTransaction({ to, value: 1n, gas: 21_000n, gasPrice: parseGwei("1"), nonce: 1, type: "legacy" }))).toMatchObject({ message: expect.stringMatching(/^only replay-protected/) });
    expect(await enviar(`0x03${"00".repeat(20)}`)).toMatchObject({ message: expect.stringMatching(/^transaction type not supported.*blob/) });
    expect(await enviar(`0x04${"00".repeat(20)}`)).toMatchObject({ message: expect.stringMatching(/^transaction type not supported/) });
    expect(await enviar("0x")).toMatchObject({ code: -32000 });
    expect(await enviar("0xc0")).toMatchObject({ code: -32000 });
    expect(await enviar(`${primeira.slice(0, -2)}00` as Hex)).toBeDefined();
    expect((await r.rpc("eth_sendRawTransaction", ["oi"])).error?.code).toBe(-32602);
    // nada disso virou bloco nem mexeu no nonce
    expect(await r.cliente.getBlockNumber()).toBe(1n);
    expect(await r.cliente.getTransactionCount({ address: a.address, blockTag: "pending" })).toBe(1);
  });

  it("inclui a transação que reverte com status 0, cobra o gás e guarda o motivo", async () => {
    const [a, b] = r.contas;
    const endereco = await implantar(r, a, registro, [a.address]);
    const dados = encodeFunctionData({ abi: registro.abi, functionName: "setInvestor", args: [b.address, 76, 0n] });
    const hash = await r.carteira(b).sendTransaction({ to: endereco, data: dados, gas: 200_000n });
    const recibo = await r.cliente.getTransactionReceipt({ hash });
    expect(recibo.status).toBe("reverted");
    expect(recibo.logs).toEqual([]);
    expect(recibo.gasUsed).toBeGreaterThan(21_000n);
    expect(await r.cliente.getBalance({ address: b.address })).toBe(parseEther("1000") - recibo.gasUsed * parseGwei("1"));
    expect(await r.cliente.getTransactionCount({ address: b.address })).toBe(1);
    expect(r.cadeia.registro.porHash(hash)!.recibo!.erro).toMatch(/^0x[0-9a-f]{8}/);
  });

  it("devolve o erro customizado do contrato para o viem decodificar", async () => {
    const [a, b] = r.contas;
    const endereco = await implantar(r, a, registro, [a.address]);
    const pedido = { address: endereco, abi: registro.abi, functionName: "setInvestor", args: [b.address, 76, 0n], account: b } as const;
    for (const e of [await erroDe(r.cliente.simulateContract(pedido)), await erroDe(r.cliente.estimateContractGas(pedido))]) {
      const revertido = e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError;
      expect(revertido?.data?.errorName).toBe("AccessControlUnauthorizedAccount");
      expect(revertido?.data?.args?.[0]).toBe(b.address);
    }
    const cru = await r.rpc("eth_call", [{ from: b.address, to: endereco, data: encodeFunctionData(pedido) }, "latest"]);
    expect(cru.error).toMatchObject({ code: 3, message: "execution reverted" });
    // texto de require/panic entra na mensagem, como no geth
    const texto = criacaoDe(montar(`0x08c379a0 0xe0 MSTORE 0x20 0x04 MSTORE 0x02 0x24 MSTORE 0x6f69${"00".repeat(30)} 0x44 MSTORE 0x64 PUSH0 REVERT`.replace("0x08c379a0 0xe0 MSTORE", `0x08c379a0${"00".repeat(28)} PUSH0 MSTORE`)));
    const comTexto = await implantar(r, a, { abi: [], bytecode: texto });
    expect((await r.rpc("eth_call", [{ to: comTexto }, "latest"])).error).toMatchObject({ code: 3, message: "execution reverted: oi" });
  });
});

describe("implantação, eventos e leituras", () => {
  it("implanta, emite eventos e lê o estado", async () => {
    const [a, b] = r.contas;
    const token = await implantar(r, a, usdt, [a.address]);
    expect((await r.cliente.getCode({ address: token }))!.length).toBeGreaterThan(1000);
    const hash = await r.carteira(a).writeContract({ address: token, abi: usdt.abi, functionName: "mint", args: [b.address, parseEther("10000")] });
    const recibo = await r.cliente.waitForTransactionReceipt({ hash });
    expect(recibo.logs).toHaveLength(1);
    expect(recibo.logs[0]).toMatchObject({ address: token.toLowerCase(), logIndex: 0, transactionHash: hash, blockNumber: recibo.blockNumber });
    expect(await r.cliente.readContract({ address: token, abi: usdt.abi, functionName: "balanceOf", args: [b.address] })).toBe(parseEther("10000"));
    // posição 2 = _totalSupply no ERC20 da OpenZeppelin
    expect(BigInt((await r.cliente.getStorageAt({ address: token, slot: toHex(2) }))!)).toBe(parseEther("10000"));
    expect(await r.cliente.getCode({ address: b.address })).toBeUndefined();
  });

  it("nas leituras, o relógio do contrato é o de agora, mesmo sem bloco novo", async () => {
    const relogio = await implantar(r, r.contas[0], { abi: [], bytecode: criacaoDe(montar("TIMESTAMP PUSH0 MSTORE NUMBER 0x20 MSTORE 0x40 PUSH0 RETURN")) });
    r.relogio.agora += 86_400;
    const { data } = await r.cliente.call({ to: relogio });
    expect(BigInt(`0x${data!.slice(2, 66)}`)).toBe(BigInt(INICIO + 10 + 86_400));
    expect(BigInt(`0x${data!.slice(66)}`)).toBe(1n);
    // relógio atrasado nunca anda para trás do último bloco
    r.relogio.agora = INICIO - 500;
    expect(BigInt(`0x${(await r.cliente.call({ to: relogio })).data!.slice(2, 66)}`)).toBe(BigInt(INICIO + 10));
    const hash = await r.carteira(r.contas[0]).sendTransaction({ to: relogio });
    const { blockNumber } = await r.cliente.getTransactionReceipt({ hash });
    expect((await r.cliente.getBlock({ blockNumber })).timestamp).toBe(BigInt(INICIO + 11));
  });

  it("consulta de estado em bloco antigo responde o estado atual; em bloco que não existe, falha", async () => {
    const [a] = r.contas;
    const to = novaCarteira().address;
    await r.carteira(a).sendTransaction({ to, value: 5n });
    expect(await r.cliente.getBalance({ address: to, blockNumber: 0n })).toBe(5n);
    const { hash } = await r.cliente.getBlock({ blockNumber: 0n });
    expect((await r.rpc("eth_getBalance", [to, { blockHash: hash }])).result).toBe("0x5");
    expect((await r.rpc("eth_getBalance", [to, { blockNumber: "0x1" }])).result).toBe("0x5");
    expect((await r.rpc("eth_getBalance", [to, "0x63"])).error).toMatchObject({ code: -32000, message: "header not found" });
    expect((await r.rpc("eth_getBalance", ["0x12", "latest"])).error?.code).toBe(-32602);
  });

  it("eth_call aceita alteração temporária de estado e não deixa rastro", async () => {
    const [a, b] = r.contas;
    const token = await implantar(r, a, usdt, [a.address]);
    const alvo = novaCarteira().address;
    const saldo = { address: token, abi: usdt.abi, functionName: "balanceOf", args: [alvo] } as const;
    // _balances fica na posição 0: keccak(endereço ‖ 0)
    const posicao = keccak256(`0x${alvo.slice(2).toLowerCase().padStart(64, "0")}${"0".repeat(64)}`);
    expect(await r.cliente.readContract({ ...saldo, stateOverride: [{ address: token, stateDiff: [{ slot: posicao, value: toHex(77, { size: 32 }) }] }] })).toBe(77n);
    expect(await r.cliente.readContract(saldo)).toBe(0n);
    const { data } = await r.cliente.call({ account: b, to: alvo, value: parseEther("5000"), stateOverride: [{ address: b.address, balance: parseEther("9000") }, { address: alvo, code: montar("SELFBALANCE PUSH0 MSTORE 0x20 PUSH0 RETURN") }] });
    expect(BigInt(data!)).toBe(parseEther("5000"));
    expect(await r.cliente.getCode({ address: alvo })).toBeUndefined();
    const semSaldo = await erroDe(r.cliente.call({ account: b, to: alvo, value: parseEther("5000") }));
    expect(semSaldo.walk((e) => e instanceof InsufficientFundsError)).toBeTruthy();
  });

  it("eth_call de um endereço que é contrato funciona, como no geth", async () => {
    const quem = await implantar(r, r.contas[0], { abi: [], bytecode: criacaoDe(montar("CALLER PUSH0 MSTORE 0x20 PUSH0 RETURN")) });
    expect((await r.rpc("eth_call", [{ from: quem, to: quem }, "latest"])).result).toBe(`0x${quem.slice(2).toLowerCase().padStart(64, "0")}`);
  });

  it("o ambiente do contrato confere com o bloco", async () => {
    const programa = "NUMBER PUSH0 MSTORE COINBASE 0x20 MSTORE PREVRANDAO 0x40 MSTORE GASLIMIT 0x60 MSTORE CHAINID 0x80 MSTORE 0x01 NUMBER SUB BLOCKHASH 0xa0 MSTORE BASEFEE 0xc0 MSTORE GASPRICE 0xe0 MSTORE 0x0100 PUSH0 LOG0 STOP";
    const c = await implantar(r, r.contas[0], { abi: [], bytecode: criacaoDe(montar(programa)) });
    const hash = await r.carteira(r.contas[0]).sendTransaction({ to: c, maxFeePerGas: parseGwei("9"), maxPriorityFeePerGas: parseGwei("4") });
    const { logs } = await r.cliente.getTransactionReceipt({ hash });
    const bloco = await r.cliente.getBlock();
    const palavras = logs[0].data.slice(2).match(/.{64}/g)!.map((p) => `0x${p}`);
    // SUB faz topo menos o de baixo: NUMBER - 1
    expect(palavras).toEqual([bloco.number, TORNEIRA, bloco.mixHash, 30_000_000n, 202612n, bloco.parentHash, parseGwei("1"), parseGwei("5")].map((v) => toHex(BigInt(v), { size: 32 })));
  });
});

describe("estimativa de gás: o valor devolvido basta", () => {
  /** Envia com exatamente o gás estimado e confere que passou. */
  async function conferir(pedido: { to?: Hex; data?: Hex; value?: bigint }) {
    const [a] = r.contas;
    const gas = await r.cliente.estimateGas({ account: a, ...pedido } as never);
    const hash = await r.carteira(a).sendTransaction({ ...pedido, gas } as never);
    const recibo = await r.cliente.getTransactionReceipt({ hash });
    expect(recibo.status).toBe("success");
    return { gas, usado: recibo.gasUsed };
  }

  it("transferência simples custa exatamente 21000", async () => {
    expect(await conferir({ to: novaCarteira().address, value: 1n })).toEqual({ gas: 21_000n, usado: 21_000n });
  });

  it("chamada com reembolso: cobre o gasto antes de o reembolso voltar", async () => {
    // 8 posições preenchidas na criação; a chamada zera todas
    const preencher = Array.from({ length: 8 }, (_, i) => `0x01 0x${(i + 1).toString(16)} SSTORE`).join(" ");
    const zerar = Array.from({ length: 8 }, (_, i) => `PUSH0 0x${(i + 1).toString(16)} SSTORE`).join(" ");
    const c = await implantar(r, r.contas[0], { abi: [], bytecode: criacaoDe(montar(`${zerar} STOP`), preencher) });
    expect(BigInt((await r.cliente.getStorageAt({ address: c, slot: "0x8" }))!)).toBe(1n);
    const { gas, usado } = await conferir({ to: c });
    expect(gas).toBeGreaterThan((usado * 5n) / 4n); // o reembolso (1/5) não reduz o limite necessário
    expect(BigInt((await r.cliente.getStorageAt({ address: c, slot: "0x8" }))!)).toBe(0n);
  });

  it("subchamadas profundas: cobre a regra dos 63/64", async () => {
    // chama a si mesmo n vezes; no fundo grava uma posição nova; se alguma chamada falha, tudo reverte
    const c = await implantar(r, r.contas[0], {
      abi: [],
      bytecode: criacaoDe(montar("PUSH0 CALLDATALOAD DUP1 @desce JUMPI 0x01 NUMBER SSTORE STOP :desce 0x01 SWAP1 SUB PUSH0 MSTORE PUSH0 PUSH0 0x20 PUSH0 PUSH0 ADDRESS GAS CALL @ok JUMPI PUSH0 PUSH0 REVERT :ok STOP")),
    });
    const { gas, usado } = await conferir({ to: c, data: toHex(120, { size: 32 }) });
    expect(gas).toBeGreaterThan((usado * 3n) / 2n);
  });

  it("implantação e chamadas reais dos contratos da plataforma", async () => {
    const [a] = r.contas;
    await conferir({ data: encodeDeployData({ ...registro, args: [a.address] }) });
    const endereco = await implantar(r, a, registro, [a.address]);
    const papel = await r.cliente.readContract({ address: endereco, abi: registro.abi, functionName: "COMPLIANCE_ROLE" });
    await conferir({ to: endereco, data: encodeFunctionData({ abi: registro.abi, functionName: "grantRole", args: [papel, a.address] }) });
    const { gas, usado } = await conferir({ to: endereco, data: encodeFunctionData({ abi: registro.abi, functionName: "setInvestor", args: [novaCarteira().address, 76, 1_900_000_000n] }) });
    expect(Number(gas) / Number(usado)).toBeLessThan(1.2);
  });

  it("falha com a reversão, com falta de saldo e com gás impossível", async () => {
    const infinito = await implantar(r, r.contas[0], { abi: [], bytecode: criacaoDe(montar(":volta @volta JUMP")) });
    const invalido = await implantar(r, r.contas[0], { abi: [], bytecode: criacaoDe(montar("INVALID")) });
    const estimar = async (p: object) => (await r.rpc("eth_estimateGas", [{ from: r.contas[0].address, ...p }])).error;
    expect(await estimar({ to: infinito })).toMatchObject({ code: -32000, message: "gas required exceeds allowance (30000000)" });
    expect(await estimar({ to: invalido })).toMatchObject({ code: -32000, message: "invalid opcode" });
    expect(await estimar({ to: infinito, value: toHex(parseEther("2000")) })).toMatchObject({ message: expect.stringMatching(/^insufficient funds/) });
    // o saldo limita o gás quando o preço foi informado
    const pobre = novaCarteira().address;
    expect(await estimar({ from: pobre, to: invalido, maxFeePerGas: toHex(parseGwei("1")) })).toMatchObject({ message: "gas required exceeds allowance (0)" });
    // uma leitura sem fim para no teto de gás
    expect((await r.rpc("eth_call", [{ to: infinito, gas: "0xffffffffff" }])).error?.message).toBe("out of gas");
  });
});

describe("eventos (eth_getLogs)", () => {
  const transferencia = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
  const topico = (e: string) => `0x${e.slice(2).toLowerCase().padStart(64, "0")}` as Hex;

  it("filtra por endereço, lista de endereços, tópicos com null e listas, faixa e hash de bloco", async () => {
    const [a, b, c] = r.contas;
    const [t1, t2] = [await implantar(r, a, usdt, [a.address]), await implantar(r, a, usdt, [a.address])];
    const mint = (address: Hex, para: Hex, v: bigint) => r.carteira(a).writeContract({ address, abi: usdt.abi, functionName: "mint", args: [para, v] });
    await mint(t1, b.address, 1n);
    await mint(t1, c.address, 2n);
    const terceiro = await mint(t2, b.address, 3n);
    const logs = async (f: object) => ((await r.rpc("eth_getLogs", [{ fromBlock: "earliest", toBlock: "latest", ...f }])).result as { data: Hex }[]).map((l) => Number(l.data));
    const emissoes = { topics: [transferencia] };
    expect(await logs({ address: t1, ...emissoes })).toEqual([1, 2]);
    expect(await logs({ address: [t1, t2], ...emissoes })).toEqual([1, 2, 3]);
    expect(await logs(emissoes)).toEqual([1, 2, 3]);
    expect(await logs({ topics: [null, null, topico(b.address)] })).toEqual([1, 3]);
    expect(await logs({ topics: [transferencia, topico(zeroAddress), [topico(b.address), topico(c.address)]] })).toEqual([1, 2, 3]);
    expect(await logs({ address: t2, topics: [[transferencia, topico(a.address)], [], topico(b.address)] })).toEqual([3]);
    expect(await logs({ topics: [topico(b.address)] })).toEqual([]);
    const { blockNumber, blockHash } = await r.cliente.getTransactionReceipt({ hash: terceiro });
    expect(await logs({ ...emissoes, fromBlock: toHex(blockNumber) })).toEqual([3]);
    expect(await logs({ ...emissoes, toBlock: toHex(blockNumber - 1n) })).toEqual([1, 2]);
    expect(((await r.rpc("eth_getLogs", [{ blockHash }])).result as unknown[]).length).toBe(1);
    // sem faixa, vale só o último bloco
    expect(((await r.rpc("eth_getLogs", [{}])).result as unknown[]).length).toBe(1);
    expect((await r.rpc("eth_getLogs", [{ blockHash, fromBlock: "0x1" }])).error?.code).toBe(-32602);
    expect((await r.rpc("eth_getLogs", [{ fromBlock: "0x3", toBlock: "0x1" }])).error?.code).toBe(-32602);
    expect(await logs({ ...emissoes, fromBlock: "0x50", toBlock: "0x60" })).toEqual([]);
    // o que há de novo desde o último bloco visto: nada ainda
    expect((await r.rpc("eth_getLogs", [{ fromBlock: toHex((await r.cliente.getBlockNumber()) + 1n), toBlock: "latest" }])).result).toEqual([]);

    const tipados = await r.cliente.getContractEvents({ address: t1, abi: usdt.abi as Abi, eventName: "Transfer", args: { to: b.address }, fromBlock: 0n });
    expect(tipados.map((l) => (l as unknown as { args: { value: bigint } }).args.value)).toEqual([1n]);
  });

  it("bloco com muitos endereços continua achável e resultado grande demais é recusado", async () => {
    const [a] = r.contas;
    // emite n eventos com um tópico em forma de endereço (0x1000…00 + i)
    const c = await implantar(r, a, {
      abi: [],
      bytecode: criacaoDe(montar("PUSH0 CALLDATALOAD :laco 0x01 SWAP1 SUB DUP1 0x1000000000000000000000000000000000000000 ADD PUSH0 PUSH0 LOG1 DUP1 @laco JUMPI STOP")),
    });
    await r.carteira(a).sendTransaction({ to: c, data: toHex(60, { size: 32 }), gas: 1_000_000n });
    const alvo = `0x${"0".repeat(24)}1${"0".repeat(37)}2a` as Hex;
    const achado = (await r.rpc("eth_getLogs", [{ fromBlock: "0x0", topics: [alvo] }])).result as { logIndex: Hex }[];
    expect(achado.map((l) => Number(l.logIndex))).toEqual([60 - 1 - 0x2a]);
    for (let i = 0; i < 6; i++) await r.carteira(a).sendTransaction({ to: c, data: toHex(2000, { size: 32 }), gas: 10_000_000n });
    expect((await r.rpc("eth_getLogs", [{ address: c, fromBlock: "0x0" }])).error).toMatchObject({ code: -32005, message: expect.stringMatching(/more than 10000 results/) });
  });
});

describe("lote, multicall e assinatura", () => {
  it("atende um lote do viem e respeita o padrão nos casos estranhos", async () => {
    const lote = createPublicClient({ chain: rede, transport: r.transporte(true) });
    const [numero, saldo, id] = await Promise.all([lote.getBlockNumber(), lote.getBalance({ address: r.contas[0].address }), lote.getChainId()]);
    expect([numero, saldo, id]).toEqual([0n, parseEther("1000"), 202612]);
    const enviar = async (corpo: unknown) => {
      const resposta = await r.pedir("/rpc", { method: "POST", body: typeof corpo === "string" ? corpo : JSON.stringify(corpo) });
      return { status: resposta.status, corpo: resposta.status === 204 ? null : ((await resposta.json()) as any) };
    };
    const um = (id: unknown, method: unknown = "eth_blockNumber") => ({ jsonrpc: "2.0", id, method, params: [] });
    expect((await enviar([um(1), um("b", "nada"), um(3)])).corpo).toEqual([
      { jsonrpc: "2.0", id: 1, result: "0x0" },
      { jsonrpc: "2.0", id: "b", error: { code: -32601, message: "the method nada does not exist/is not available" } },
      { jsonrpc: "2.0", id: 3, result: "0x0" },
    ]);
    expect((await enviar([{ jsonrpc: "2.0", method: "eth_blockNumber" }])).status).toBe(204);
    expect((await enviar(Array.from({ length: 101 }, (_, i) => um(i)))).corpo.error.message).toMatch(/batch too large/);
    expect((await enviar([])).corpo.error.code).toBe(-32600);
    expect((await enviar([7])).corpo[0].error.code).toBe(-32600);
    expect((await enviar({ ...um(1), params: {} })).corpo.error.code).toBe(-32602);
    expect(await enviar("{")).toMatchObject({ status: 400, corpo: { error: { code: -32700 } } });
    expect((await enviar("x".repeat(256 * 1024 + 1))).status).toBe(413);
  });

  it("agrega leituras no Multicall3, implantado ou não", async () => {
    const [a, b] = r.contas;
    const genese = geneseVazia({ [a.address]: parseEther("10") });
    const codigo = codigoDoMulticall3();
    const criacao = await montarRede().cliente.call({ data: codigo });
    genese.bytes = [criacao.data!.slice(2)];
    genese.tamanhos = [(criacao.data!.length - 2) / 2];
    genese.contas[MULTICALL3.toLowerCase() as Hex] = [1, "0", 0];
    const m = montarRede({ genese, contas: [a, b] });
    const token = await implantar(m, a, usdt, [a.address]);
    const leituras = [
      { address: token, abi: usdt.abi, functionName: "symbol" },
      { address: token, abi: usdt.abi, functionName: "decimals" },
      { address: token, abi: usdt.abi, functionName: "naoExiste" },
      { address: MULTICALL3, abi: multicall3Abi, functionName: "getEthBalance", args: [a.address] },
    ] as const;
    const resultado: { result?: unknown }[] = await m.cliente.multicall({ contracts: leituras as readonly any[] });
    expect(resultado.map((x) => x.result)).toEqual(["tUSDT", 18, undefined, await m.cliente.getBalance({ address: a.address })]);
    const semImplantar: { result?: unknown }[] = await m.cliente.multicall({ contracts: leituras.slice(0, 2) as readonly any[], deployless: true });
    expect(semImplantar.map((x) => x.result)).toEqual(["tUSDT", 18]);
  });

  it("confere assinatura de carteira comum e login SIWE", async () => {
    const [a, b] = r.contas;
    const signature = await a.signMessage({ message: "oi" });
    expect(await r.cliente.verifyMessage({ address: a.address, message: "oi", signature })).toBe(true);
    expect(await r.cliente.verifyMessage({ address: b.address, message: "oi", signature })).toBe(false);
    const message = createSiweMessage({ address: a.address, chainId: rede.id, domain: "exemplo.com", nonce: "abcdefgh1234", uri: "https://exemplo.com", version: "1" });
    expect(await r.cliente.verifySiweMessage({ message, signature: await a.signMessage({ message }) })).toBe(true);
  });
});

describe("transações da rede", () => {
  const conta = { [OPERADOR]: parseEther("1000") };

  it("saem em nome da conta do sistema, sem assinatura, com hash, bloco e recibo normais", async () => {
    const m = montarRede({ genese: geneseVazia(conta) });
    const destino = novaCarteira().address;
    const bloco = await m.cadeia.enviarDoSistema({ de: "operador da rede", para: destino, valor: 7n });
    expect(await m.cliente.getBalance({ address: destino })).toBe(7n);
    const hash = bloco.tx!.hash;
    const tx = await m.cliente.getTransaction({ hash });
    expect(tx).toMatchObject({ from: OPERADOR.toLowerCase(), nonce: 0, value: 7n, typeHex: "0x7e", blockNumber: 1n });
    const recibo = await m.cliente.waitForTransactionReceipt({ hash });
    expect(recibo).toMatchObject({ status: "success", gasUsed: 21_000n });
    expect(await m.cliente.getBalance({ address: OPERADOR })).toBe(parseEther("1000") - 7n - 21_000n * parseGwei("1"));
    expect((await m.cadeia.enviarDoSistema({ de: "operador da rede", para: destino, valor: 7n })).tx!.hash).not.toBe(hash);
  });

  it("o remetente é um rótulo, nunca um endereço: não há como agir em nome de uma carteira", async () => {
    const vitima = novaCarteira();
    const m = montarRede({ genese: geneseVazia({ ...conta, [vitima.address]: parseEther("5") }) });
    expect(contaDeRotulo("investidor simulado 1")).toBe(getAddress(`0x${keccak256(stringToBytes("aferi-testnet:investidor simulado 1")).slice(-40)}`));
    // mesmo burlando os tipos, o endereço vira só mais um rótulo, de uma conta vazia
    await expect(m.cadeia.enviarDoSistema({ de: vitima.address as never, para: OPERADOR, valor: 1n })).rejects.toThrow(/insufficient funds|enough funds/i);
    expect(await m.cliente.getBalance({ address: vitima.address })).toBe(parseEther("5"));
    for (const metodo of ["eth_sendTransaction", "eth_sendUnsignedTransaction", "personal_sendTransaction", "wallet_sendTransaction"]) {
      expect((await m.rpc(metodo, [{ from: OPERADOR, to: vitima.address, value: "0x1" }])).error?.code, metodo).toBe(-32601);
    }
    expect(await m.cliente.getBlockNumber()).toBe(0n);
  });

  it("uma transação com esse tipo vinda de fora é recusada", async () => {
    const m = montarRede({ genese: geneseVazia(conta) });
    const bloco = await m.cadeia.enviarDoSistema({ de: "operador da rede", para: TORNEIRA, valor: 7n });
    const { codificarTxDoSistema } = await import("../src/cadeia/registro.ts");
    const forjada = codificarTxDoSistema({ ...bloco.tx!, nonce: "0x1" });
    expect((await m.rpc("eth_sendRawTransaction", [forjada])).error?.message).toMatch(/^transaction type not supported/);
    expect(await m.cliente.getTransactionCount({ address: OPERADOR })).toBe(1);
  });
});

describe("persistência", () => {
  it("a rede reaberta sobre o mesmo banco continua de onde parou", async () => {
    const [a, b] = r.contas;
    const token = await implantar(r, a, usdt, [a.address]);
    const hash = await r.carteira(a).writeContract({ address: token, abi: usdt.abi, functionName: "mint", args: [b.address, 9n] });
    const antes = { bloco: await r.cliente.getBlock(), recibo: await r.cliente.getTransactionReceipt({ hash }) };
    const m = montarRede({ banco: r.banco, genese: r.genese, contas: r.contas });
    m.relogio.agora = r.relogio.agora + 100;
    expect(await m.cliente.getBlock()).toEqual(antes.bloco);
    expect(await m.cliente.getTransactionReceipt({ hash })).toEqual(antes.recibo);
    expect(await m.cliente.readContract({ address: token, abi: usdt.abi, functionName: "balanceOf", args: [b.address] })).toBe(9n);
    expect(await m.cliente.getTransactionCount({ address: a.address })).toBe(2);
    await m.carteira(a).writeContract({ address: token, abi: usdt.abi, functionName: "mint", args: [b.address, 1n] });
    expect(await m.cliente.readContract({ address: token, abi: usdt.abi, functionName: "balanceOf", args: [b.address] })).toBe(10n);
  });

  it("gênese com outra versão recomeça a rede do zero", async () => {
    const [a, b] = r.contas;
    await implantar(r, a, usdt, [a.address]);
    const m = montarRede({ banco: r.banco, genese: geneseVazia({ [b.address]: 5n }, "outra"), contas: r.contas });
    expect(await m.cliente.getBlockNumber()).toBe(0n);
    expect(await m.cliente.getBalance({ address: b.address })).toBe(5n);
    expect(await m.cliente.getBalance({ address: a.address })).toBe(0n);
    expect(m.banco.exec("SELECT count(*) AS n FROM codigos")).toEqual([{ n: 0 }]);
  });

  it("contrato destruído na própria criação não deixa conta, código nem armazenamento", async () => {
    const [a] = r.contas;
    const hash = await r.carteira(a).sendTransaction({ data: montar("0x07 0x05 SSTORE CALLER SELFDESTRUCT"), value: 11n, gas: 200_000n });
    const { contractAddress, status } = await r.cliente.getTransactionReceipt({ hash });
    expect(status).toBe("success");
    expect(await r.cliente.getBalance({ address: contractAddress! })).toBe(0n);
    expect(r.banco.exec("SELECT count(*) AS n FROM armazenamento")).toEqual([{ n: 0 }]);
    expect(r.banco.exec("SELECT count(*) AS n FROM contas WHERE endereco = ?", contractAddress!.toLowerCase())).toEqual([{ n: 0 }]);
  });

  it("se a gravação falhar, a transação é recusada e a rede segue como estava", async () => {
    const [a, b] = r.contas;
    const original = r.banco.transacao.bind(r.banco);
    r.banco.transacao = () => {
      throw new Error("cota esgotada");
    };
    const to = novaCarteira().address;
    await erroDe(r.carteira(a).sendTransaction({ to, value: 1n }));
    r.banco.transacao = original;
    expect(await r.cliente.getBlockNumber()).toBe(0n);
    expect(await r.cliente.getBalance({ address: to })).toBe(0n);
    await r.carteira(a).sendTransaction({ to, value: 2n });
    await r.carteira(b).sendTransaction({ to, value: 3n });
    expect(await r.cliente.getBalance({ address: to })).toBe(5n);
  });

  it("pedidos ao mesmo tempo não se misturam", async () => {
    const [a, b, c] = r.contas;
    const token = await implantar(r, a, usdt, [a.address]);
    const alvo = novaCarteira().address;
    const leitura = () => r.cliente.readContract({ address: token, abi: usdt.abi, functionName: "balanceOf", args: [alvo] }) as Promise<bigint>;
    const simular = () => r.cliente.simulateContract({ address: token, abi: usdt.abi, functionName: "mint", args: [alvo, 10n ** 30n], account: a });
    const envios = [a, b, c].map((x) => r.carteira(x).sendTransaction({ to: alvo, value: 1n }));
    const lidos = await Promise.all([simular(), leitura(), simular(), leitura(), r.cliente.getBalance({ address: alvo }), ...envios]);
    expect([lidos[1], lidos[3]]).toEqual([0n, 0n]);
    expect(await r.cliente.getBalance({ address: alvo })).toBe(3n);
    expect(await r.cliente.getBlockNumber()).toBe(4n);
  });
});
