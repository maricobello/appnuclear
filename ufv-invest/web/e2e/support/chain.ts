import fs from "node:fs";
import path from "node:path";
import { createPublicClient, createWalletClient, defineChain, http, parseEther, parseUnits, stringToHex, type Abi, type Address } from "viem";
import { erc20Abi, identityRegistryAbi, mockUsdtAbi, offeringAbi, plantTokenAbi } from "../../src/lib/web3/abi";
import { KYC_COUNTRIES } from "../../src/lib/countries";
import { ACCOUNT, TMP_DIR, type E2EState } from "./env";

/**
 * Atalhos para preparar o estado da rede nos testes (direto no nó Hardhat, sem a interface):
 * KYC, USDT, aportes de "investidores de fundo", viagem no tempo, encerramento e distribuição.
 * As transações saem das contas destravadas do nó (eth_sendTransaction), sem chave privada.
 */
export function localChain(rpcUrl: string) {
  return defineChain({
    id: 97,
    name: "BSC Testnet (Hardhat local)",
    nativeCurrency: { name: "tBNB", symbol: "tBNB", decimals: 18 },
    rpcUrls: { default: { http: [rpcUrl] } },
    contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } },
  });
}

export async function rpc<T = unknown>(rpcUrl: string, method: string, params: unknown[] = []): Promise<T> {
  const res = await fetch(rpcUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = (await res.json()) as { result?: T; error?: { message: string } };
  if (j.error) throw new Error(`${method}: ${j.error.message}`);
  return j.result as T;
}

const SNAPSHOT_FILE = path.join(TMP_DIR, "snapshot.txt");

export class Chain {
  readonly pub;
  constructor(readonly s: E2EState) {
    this.pub = createPublicClient({ chain: localChain(s.rpcUrl), transport: http(s.rpcUrl) });
  }

  rpc<T = unknown>(method: string, params: unknown[] = []) {
    return rpc<T>(this.s.rpcUrl, method, params);
  }

  account(i: number): Address {
    return this.s.accounts[i];
  }

  /** Volta o nó ao estado logo após o deploy (e já tira um novo snapshot para o próximo teste). */
  async reset() {
    const current = fs.existsSync(SNAPSHOT_FILE) ? fs.readFileSync(SNAPSHOT_FILE, "utf8").trim() : this.s.snapshot;
    const ok = await this.rpc<boolean>("evm_revert", [current]);
    if (!ok) throw new Error(`não foi possível voltar ao snapshot ${current}`);
    fs.writeFileSync(SNAPSHOT_FILE, await this.rpc<string>("evm_snapshot"));
  }

  async now(): Promise<number> {
    return Number((await this.pub.getBlock({ blockTag: "latest" })).timestamp);
  }

  /** Avança o relógio do nó e minera um bloco; devolve o novo timestamp (s). */
  async warpTo(ts: number): Promise<number> {
    await this.rpc("evm_setNextBlockTimestamp", [ts]);
    await this.rpc("evm_mine");
    return this.now();
  }

  async warp(seconds: number) {
    return this.warpTo((await this.now()) + seconds);
  }

  async send(from: Address, address: Address, abi: Abi, functionName: string, args: readonly unknown[] = []) {
    const w = createWalletClient({ chain: localChain(this.s.rpcUrl), transport: http(this.s.rpcUrl), account: from });
    const hash = await w.writeContract({ address, abi, functionName, args } as never);
    const rc = await this.pub.waitForTransactionReceipt({ hash });
    if (rc.status !== "success") throw new Error(`${functionName} revertida`);
    return rc;
  }

  read<T>(address: Address, abi: Abi, functionName: string, args: readonly unknown[] = []): Promise<T> {
    return this.pub.readContract({ address, abi, functionName, args } as never) as Promise<T>;
  }

  plant(slug: string) {
    const p = this.s.deployments.plants[slug];
    if (!p) throw new Error(`usina não implantada no E2E: ${slug}`);
    return p;
  }

  // ─── operações ──────────────────────────────────────────────────────────────────────────

  /** KYC pelo operador de compliance (admin): o mesmo efeito do relayer, sem passar pelo site. */
  async kyc(who: Address) {
    await this.send(this.s.admin, this.s.deployments.identityRegistry, identityRegistryAbi as Abi, "setInvestor", [who, KYC_COUNTRIES.BR, BigInt((await this.now()) + 365 * 86_400)]);
  }

  async usdt(to: Address, amount: string) {
    await this.send(this.s.deployer, this.s.deployments.paymentToken, mockUsdtAbi as Abi, "mint", [to, parseUnits(amount, this.s.deployments.paymentTokenDecimals)]);
  }

  async usdtBalance(who: Address) {
    return this.read<bigint>(this.s.deployments.paymentToken, erc20Abi as Abi, "balanceOf", [who]);
  }

  /** KYC + USDT + approve + commit de `cotas` na oferta. */
  async invest(who: Address, slug: string, cotas: number) {
    const { offering } = this.plant(slug);
    const price = await this.read<bigint>(offering, offeringAbi as Abi, "pricePerCota");
    const cost = price * BigInt(cotas);
    await this.kyc(who);
    await this.send(this.s.deployer, this.s.deployments.paymentToken, mockUsdtAbi as Abi, "mint", [who, cost]);
    await this.send(who, this.s.deployments.paymentToken, erc20Abi as Abi, "approve", [offering, cost]);
    await this.send(who, offering, offeringAbi as Abi, "commit", [BigInt(cotas)]);
  }

  /** Completa a meta mínima (soft cap) com os investidores de fundo, no limite por investidor. */
  async reachSoftCap(slug: string, alreadyCommitted = 0) {
    const { offering } = this.plant(slug);
    const soft = Number(await this.read<bigint>(offering, offeringAbi as Abi, "softCapCotas"));
    const cap = Number(await this.read<bigint>(offering, offeringAbi as Abi, "maxCotasPerInvestor"));
    let missing = soft - alreadyCommitted;
    for (const i of ACCOUNT.seeds) {
      if (missing <= 0) break;
      const n = Math.min(cap, missing);
      await this.invest(this.account(i), slug, n);
      missing -= n;
    }
    if (missing > 0) throw new Error(`contas de fundo insuficientes para a meta de ${slug}`);
  }

  /** Viaja para depois do fim da captação + prazo de desistência (oferta pronta para finalize). */
  async pastWithdrawalWindow(slug: string) {
    const { offering } = this.plant(slug);
    const closesAt = Number(await this.read<bigint>(offering, offeringAbi as Abi, "withdrawalsCloseAt"));
    return this.warpTo(Math.max(await this.now(), closesAt) + 3_600);
  }

  async finalizeAndSettle(slug: string, by: Address) {
    const { offering } = this.plant(slug);
    await this.send(by, offering, offeringAbi as Abi, "finalize");
    await this.send(by, offering, offeringAbi as Abi, "settle", [100n]);
  }

  /** Deposita rendimentos (papel DISTRIBUTOR = admin). */
  async distribute(slug: string, amount: string, period = "2027-01") {
    const { token } = this.plant(slug);
    const value = parseUnits(amount, this.s.deployments.paymentTokenDecimals);
    await this.usdt(this.s.admin, amount);
    await this.send(this.s.admin, this.s.deployments.paymentToken, erc20Abi as Abi, "approve", [token, value]);
    await this.send(this.s.admin, token, plantTokenAbi as Abi, "distribute", [value, stringToHex(period, { size: 32 })]);
  }

  async setBalance(who: Address, eth: string) {
    await this.rpc("hardhat_setBalance", [who, `0x${parseEther(eth).toString(16)}`]);
  }
}
