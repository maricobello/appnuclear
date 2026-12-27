import type { HardhatRuntimeEnvironment } from "hardhat/types";
import { ZeroAddress, getAddress, type BaseContract, type ContractTransactionResponse } from "ethers";
import type { AferiConfig } from "./aferi-config";
import { createDeployer } from "./deployer";
import {
  DEFAULT_WEB_DEPLOYMENTS_FILE, mergeWebDeployments, readRecord, recordPath, toWebDeployment,
  type AferiRecord, type NetworkRecord,
} from "./deployments";

const DAY = 86_400n;
/** Cadastro (KYC) dos contratos do programa e do fundador: Brasil, por um século. */
const COUNTRY_BR = 76;
const KYC_SECONDS = 36_500n * DAY;

/** Quem faz o quê. Na rede principal, `admin` é a Safe e `auditor` é um terceiro independente. */
export interface AferiRoles {
  /** aprova ofertas, distribui papéis e pausa a venda */
  admin: string;
  /** abre rodadas e compra cotas de ofertas aprovadas */
  manager: string;
  /** reduz o valor de uma usina, com relatório, e pausa o resgate numa emergência */
  auditor: string;
  /** repassa a receita das usinas */
  operator: string;
  /** recebe o ágio e a taxa da Aferi */
  treasury: string;
  /** recebe os tokens de desempenho, pela trava */
  founder: string;
}

export interface LegalClearance {
  /** SHA-256 do parecer jurídico assinado (0x + 64 dígitos) */
  opinionSha256: string;
  /** número do registro ou da dispensa da oferta na CVM */
  cvmReference: string;
}

/**
 * Trava da rede principal. Vender o AFERI de verdade é oferta pública de valor mobiliário: só com
 * registro ou dispensa na CVM e parecer jurídico, e com os prazos que a lei exige.
 */
export function checkMainnetProgram(o: { config: AferiConfig; roles: AferiRoles; deployer: string; legal?: LegalClearance }) {
  const { config: c, roles } = o;
  const fail = (m: string) => {
    throw new Error(`mainnet: ${m}`);
  };
  if (!o.legal?.cvmReference.trim()) fail("sem registro ou dispensa na CVM o programa não pode ser publicado (AFERI_CVM_REFERENCE)");
  if (!/^0x[0-9a-f]{64}$/i.test(o.legal!.opinionSha256)) fail("informe o SHA-256 do parecer jurídico assinado (AFERI_LEGAL_OPINION_SHA256)");
  if (c.year !== 365n * DAY) fail("o ano precisa ter 365 dias (o relógio acelerado é só da rede de teste)");
  if (c.sale.withdrawalWindow < 5n * DAY) fail("o prazo de desistência precisa ter pelo menos 5 dias");
  if (c.sale.maxRoundDuration > 180n * DAY) fail("uma rodada pode durar no máximo 180 dias");
  if (c.sale.minRoundInterval < 120n * DAY) fail("entre uma rodada e outra precisa haver pelo menos 120 dias");
  if (c.sale.minTargetBps < 6_667n) fail("a meta mínima de uma rodada precisa ser de pelo menos 2/3");
  if (c.sale.deliverOnTarget) fail("nada pode ser entregue antes de a rodada fechar (deliverOnTarget é só da rede de teste)");
  if (c.vault.performancePeriod < 180n * DAY) fail("a taxa de desempenho pode ser apurada no máximo a cada 180 dias");
  if (c.vault.approvalDelay < 2n * DAY) fail("a aprovação de ofertas precisa ficar à vista por pelo menos 48 horas");
  const others = [o.deployer, roles.admin, roles.manager, roles.operator, roles.treasury, roles.founder].map((a) => getAddress(a));
  if (others.includes(getAddress(roles.auditor))) fail("o auditor precisa ser independente: não pode acumular outro papel");
}

export interface AferiDeployOptions {
  config: AferiConfig;
  roles: AferiRoles;
  /** obrigatório na rede principal */
  legal?: LegalClearance;
  recordFile?: string;
  /** deployments.json do front; `null` = não grava */
  webFile?: string | null;
  confirmations?: number;
  log?: (msg: string) => void;
}

/**
 * Publica o programa AFERI numa rede que já tem registro de identidade, moeda e usinas (deploy.ts).
 * Pode ser rodado de novo: o que já existe é reaproveitado. NÃO abre rodada nenhuma: isso é do gestor.
 */
export async function deployAferi(hre: HardhatRuntimeEnvironment, opts: AferiDeployOptions): Promise<NetworkRecord> {
  const { ethers } = hre;
  const { config: c, roles } = opts;
  const log = opts.log ?? ((m: string) => console.log(m));
  const [deployer] = await ethers.getSigners();
  if (!deployer) throw new Error("nenhuma conta para deploy: defina DEPLOYER_PRIVATE_KEY no .env");
  const chainId = Number((await ethers.provider.getNetwork()).chainId);
  if (chainId === 56) checkMainnetProgram({ config: c, roles, deployer: deployer.address, legal: opts.legal });

  const recordFile = opts.recordFile ?? recordPath(chainId);
  const record = readRecord(recordFile);
  if (!record?.identityRegistry || !record.paymentToken) throw new Error(`sem registro de identidade e moeda nesta rede (chainId ${chainId}): rode antes o deploy das usinas`);
  const { save, hasCode, wait, deploy, grant, handOff, isOurs, warnPendingTransfers } = createDeployer(hre, {
    deployer: deployer.address, admin: roles.admin, record, recordFile, confirmations: opts.confirmations ?? 1, log,
  });
  const [registryAddress, usdt] = [record.identityRegistry.address, record.paymentToken.address];

  log("Programa AFERI");
  const parts: Partial<AferiRecord> = record.aferi ?? {};
  const ensure = async (key: Exclude<keyof AferiRecord, "legal">, name: string, args: () => unknown[] | Promise<unknown[]>): Promise<BaseContract> => {
    const known = parts[key];
    if (known && (await hasCode(known.address))) {
      log(`  = ${name} reaproveitado ${known.address}`);
      return ethers.getContractAt(name, known.address);
    }
    const d = await deploy(name, await args());
    parts[key] = d.rec;
    record.aferi = parts as AferiRecord;
    save();
    return d.contract;
  };

  // o prazo do bônus pioneiro conta do lançamento
  const launch = async () => BigInt((await ethers.provider.getBlock("latest"))!.timestamp);
  const token = await ensure("token", "AferiToken", () => [c.maxSupply, registryAddress, usdt, deployer.address]);
  const tokenAddress = await token.getAddress();
  const vault = await ensure("vault", "AferiVault", () => [{ token: tokenAddress, usdt, registry: registryAddress, admin: deployer.address, yearLength: c.year, ...c.vault }]);
  const vaultAddress = await vault.getAddress();
  const lock = await ensure("founderLock", "AferiFounderLock", () => [tokenAddress, roles.founder, c.founder.cliffYears * c.year, c.founder.batchYears * c.year]);
  const lockAddress = await lock.getAddress();
  const sale = await ensure("sale", "AferiSale", () => [{ token: tokenAddress, vault: vaultAddress, usdt, registry: registryAddress, treasury: roles.treasury, admin: deployer.address, ...c.sale }, c.rounds]);
  const saleAddress = await sale.getAddress();
  const router = await ensure("router", "AferiRevenueRouter", async () => [
    tokenAddress, usdt, roles.treasury, c.router.feeBps, c.router.pioneerBps, (await launch()) + c.router.pioneerYears * c.year, deployer.address,
  ]);
  const routerAddress = await router.getAddress();
  if (opts.legal) record.aferi!.legal = opts.legal;
  save();

  const program = token as unknown as { sale(): Promise<string>; totalMinted(): Promise<bigint>; setProgram(s: string, v: string, l: string): Promise<ContractTransactionResponse> };
  const current = await program.sale();
  if (current === ZeroAddress) await wait(program.setProgram(saleAddress, vaultAddress, lockAddress), "token ligado à venda, ao cofre e à trava");
  else if (current !== saleAddress) throw new Error(`o token já está ligado a outra venda (${current})`);

  if (await isOurs(vault)) {
    await grant(vault, "Cofre", "MANAGER_ROLE", roles.manager);
    await grant(vault, "Cofre", "AUDITOR_ROLE", roles.auditor);
  }
  if (await isOurs(sale)) {
    await grant(sale, "Venda", "MANAGER_ROLE", roles.manager);
    await grant(sale, "Venda", "PAUSER_ROLE", roles.admin);
  }
  if (await isOurs(router)) await grant(router, "Repasse", "OPERATOR_ROLE", roles.operator);
  for (const [slug, p] of Object.entries(record.plants)) {
    const plant = await ethers.getContractAt("UFVPlantToken", p.token.address);
    if (await isOurs(plant)) await grant(plant, slug, "DISTRIBUTOR_ROLE", routerAddress);
    else log(`  ⚠ ${slug}: a Safe precisa dar DISTRIBUTOR_ROLE ao repasse ${routerAddress}`);
  }

  // o cofre guarda cotas e o fundador recebe tokens: os dois precisam de cadastro
  const registry = await ethers.getContractAt("IdentityRegistry", registryAddress);
  const unverified = [];
  for (const a of [vaultAddress, roles.founder]) if (!(await registry.isVerified(a))) unverified.push(a);
  if (unverified.length) {
    if (await registry.hasRole(await registry.COMPLIANCE_ROLE(), deployer.address)) {
      const until = (await launch()) + KYC_SECONDS;
      await wait(registry.setInvestors(unverified, unverified.map(() => COUNTRY_BR), unverified.map(() => until)), "cadastro do cofre e do fundador");
    } else log(`  ⚠ quem cuida do cadastro precisa registrar: ${unverified.join(", ")}`);
  }

  if ((await program.totalMinted()) === 0n && (await isOurs(vault))) {
    const amount = (c.seed * c.vault.initialSharePrice + 10n ** 18n - 1n) / 10n ** 18n;
    const erc20 = await ethers.getContractAt("MockUSDT", usdt); // ERC-20 comum; `mint` só existe na moeda de teste
    if (record.paymentToken.mock && (await erc20.balanceOf(deployer.address)) < amount) await wait(erc20.mint(deployer.address, amount), "tUSDT para a semente");
    if ((await erc20.balanceOf(deployer.address)) < amount) {
      log(`  ⚠ sem saldo para a semente (${ethers.formatUnits(amount, record.paymentToken.decimals)} USDT): o administrador precisa chamar seed() antes da primeira rodada`);
    } else {
      await wait(erc20.approve(vaultAddress, amount), "semente autorizada");
      await wait((vault as unknown as { seed(t: bigint): Promise<ContractTransactionResponse> }).seed(c.seed), "cofre semeado");
    }
  }

  for (const [contract, label] of [[token, "AferiToken"], [vault, "AferiVault"], [sale, "AferiSale"], [router, "AferiRevenueRouter"]] as const) {
    await handOff(contract, label);
  }
  save();

  if (opts.webFile !== null) mergeWebDeployments(opts.webFile ?? DEFAULT_WEB_DEPLOYMENTS_FILE, chainId, toWebDeployment(record));
  warnPendingTransfers();
  return record;
}
