import type { HardhatRuntimeEnvironment } from "hardhat/types";
import { ZeroAddress, getAddress, type BaseContract, type ContractTransactionResponse } from "ethers";
import { createDeployer, normalizeAddress as norm } from "./deployer";
import { loadPlants, type PlantParams } from "./plants-config";
import {
  BSC_USDT_MAINNET,
  DEFAULT_WEB_DEPLOYMENTS_FILE,
  mergeWebDeployments,
  readRecord,
  recordPath,
  toWebDeployment,
  type NetworkRecord,
} from "./deployments";

/**
 * I-03: na mainnet só o USDT BEP-20 oficial é aceito como token de pagamento, salvo opt-in explícito
 * (`ALLOW_CUSTOM_PAYMENT_TOKEN=true`). Evita apontar a oferta para um token falso/errado por engano.
 */
export function checkPaymentTokenPolicy(chainId: number, paymentToken: string | undefined, allowCustom = false) {
  if (chainId !== 56 || !paymentToken || allowCustom) return;
  if (getAddress(paymentToken) !== getAddress(BSC_USDT_MAINNET)) {
    throw new Error(
      `mainnet: PAYMENT_TOKEN_ADDRESS ${paymentToken} não é o USDT BEP-20 oficial (${BSC_USDT_MAINNET}); ` +
        "use ALLOW_CUSTOM_PAYMENT_TOKEN=true se for intencional",
    );
  }
}

export interface DeployOptions {
  /** admin final (recomendado: Safe). Padrão: deployer. */
  admin?: string;
  /** DISTRIBUTOR_ROLE nos tokens. Padrão: admin. */
  distributor?: string;
  /** COMPLIANCE_ROLE no IdentityRegistry (KYC). Não recebe nenhum papel nos tokens. Padrão: admin. */
  compliance?: string;
  /**
   * Carteiras adicionais com COMPLIANCE_ROLE (ex.: o relayer do site que aprova o KYC de demonstração
   * na testnet). Também não recebem nenhum papel nos tokens.
   */
  extraCompliance?: string[];
  /** tesouraria que recebe a captação (obrigatória na mainnet). Padrão em testes: admin. */
  treasury?: string;
  /** endereço do token de pagamento (senão: MockUSDT em testnet/local, USDT oficial na mainnet) */
  paymentToken?: string;
  /** só estas usinas */
  only?: string[];
  /** ignora o registro existente e implanta tudo de novo */
  forceRedeploy?: boolean;
  /** permite admin EOA (sem código) na mainnet — NÃO recomendado */
  allowEoaAdminOnMainnet?: boolean;
  /** permite token de pagamento diferente do USDT oficial na mainnet — NÃO recomendado */
  allowCustomPaymentToken?: boolean;
  plantsFile?: string;
  /** registro detalhado da rede; `null` = não grava */
  recordFile?: string | null;
  /** deployments.json do front; `null` = não grava */
  webFile?: string | null;
  confirmations?: number;
  log?: (msg: string) => void;
}

export interface DeployResult {
  record: NetworkRecord;
  recordFile?: string;
  webFile?: string;
}

export async function deployAll(hre: HardhatRuntimeEnvironment, opts: DeployOptions = {}): Promise<DeployResult> {
  const { ethers } = hre;
  const log = opts.log ?? ((m: string) => console.log(m));
  const confirmations = opts.confirmations ?? 1;

  const [deployer] = await ethers.getSigners();
  if (!deployer) throw new Error("nenhuma conta para deploy: defina DEPLOYER_PRIVATE_KEY no .env");
  const chainId = Number((await ethers.provider.getNetwork()).chainId);
  const isMainnet = chainId === 56;
  const isLocal = chainId === 31337;

  const admin = norm(opts.admin, "ADMIN_ADDRESS") ?? deployer.address;
  const distributor = norm(opts.distributor, "DISTRIBUTOR_ADDRESS") ?? admin;
  const compliance = norm(opts.compliance, "COMPLIANCE_ADDRESS") ?? admin;
  const extraCompliance = (opts.extraCompliance ?? []).map((a, i) => norm(a, `EXTRA_COMPLIANCE_ADDRESSES[${i}]`)!);
  const treasuryDefault = norm(opts.treasury, "TREASURY_ADDRESS");

  checkPaymentTokenPolicy(chainId, opts.paymentToken, opts.allowCustomPaymentToken);
  if (isMainnet) {
    if (!opts.admin) throw new Error("mainnet: defina ADMIN_ADDRESS (Safe multisig)");
    if (!treasuryDefault) throw new Error("mainnet: defina TREASURY_ADDRESS");
    const code = await ethers.provider.getCode(admin);
    if (code === "0x" && !opts.allowEoaAdminOnMainnet) {
      throw new Error(`mainnet: ADMIN_ADDRESS ${admin} não é um contrato (Safe). Use uma Safe multisig.`);
    }
  }

  const balance = await ethers.provider.getBalance(deployer.address);
  log(`rede ${hre.network.name} (chainId ${chainId}) · deployer ${deployer.address} · saldo ${ethers.formatEther(balance)} BNB`);
  log(`admin ${admin} · distribuidor ${distributor} · compliance ${[compliance, ...extraCompliance].join(", ")}`);

  const recordFile = opts.recordFile === null ? undefined : (opts.recordFile ?? recordPath(chainId));
  const previous = !opts.forceRedeploy && recordFile ? readRecord(recordFile) : undefined;
  const record: NetworkRecord = {
    chainId,
    network: hre.network.name,
    deployer: deployer.address,
    admin,
    distributor,
    compliance,
    updatedAt: new Date().toISOString(),
    identityRegistry: previous?.identityRegistry,
    paymentToken: previous?.paymentToken,
    ...(previous?.aferi && { aferi: previous.aferi }),
    plants: { ...(previous?.plants ?? {}) },
    pendingAdminTransfers: [...(previous?.pendingAdminTransfers ?? [])],
  };
  const { save, hasCode, wait, deploy, grant, handOff, isOurs, warnPendingTransfers } = createDeployer(hre, {
    deployer: deployer.address, admin, record, recordFile, confirmations, log,
  });
  /** M-02: o emissor do token é definido uma única vez (setMinter) — idempotente na retomada. */
  const setMinter = async (c: BaseContract, label: string, minter: string) => {
    const t = c as unknown as {
      minter(): Promise<string>;
      setMinter(a: string): Promise<ContractTransactionResponse>;
    };
    const current = await t.minter();
    if (current === ZeroAddress) await wait(t.setMinter(minter), `${label}: emissor (setMinter) → ${minter}`);
    else if (getAddress(current) !== getAddress(minter)) throw new Error(`${label}: emissor já definido como ${current}`);
  };

  // ─── IdentityRegistry ─────────────────────────────────────────────────────────────────────
  log("IdentityRegistry");
  let registry: BaseContract;
  if (record.identityRegistry && (await hasCode(record.identityRegistry.address))) {
    registry = await ethers.getContractAt("IdentityRegistry", record.identityRegistry.address);
    log(`  = reaproveitado ${record.identityRegistry.address}`);
  } else {
    const d = await deploy("IdentityRegistry", [deployer.address]);
    registry = d.contract;
    record.identityRegistry = d.rec;
    // usinas e programa antigos apontam para o registro antigo: não dá para misturar
    record.plants = {};
    delete record.aferi;
    save();
  }
  const registryAddress = await registry.getAddress();
  if (await isOurs(registry)) {
    await grant(registry, "IdentityRegistry", "COMPLIANCE_ROLE", compliance);
    for (const extra of extraCompliance) await grant(registry, "IdentityRegistry", "COMPLIANCE_ROLE", extra);
  }

  // ─── Token de pagamento ───────────────────────────────────────────────────────────────────
  log("Token de pagamento");
  let paymentAddress: string;
  let mock = false;
  const explicitPayment = norm(opts.paymentToken, "PAYMENT_TOKEN_ADDRESS");
  if (explicitPayment) {
    paymentAddress = explicitPayment;
  } else if (isMainnet) {
    paymentAddress = BSC_USDT_MAINNET;
  } else if (record.paymentToken?.mock && (await hasCode(record.paymentToken.address))) {
    paymentAddress = record.paymentToken.address;
    mock = true;
    log(`  = MockUSDT reaproveitado ${paymentAddress}`);
  } else {
    const d = await deploy("MockUSDT", [deployer.address]);
    paymentAddress = d.rec.address;
    mock = true;
    record.paymentToken = { ...d.rec, decimals: 18, symbol: "tUSDT", mock: true };
  }
  if (!mock) {
    if (!(await hasCode(paymentAddress))) throw new Error(`token de pagamento ${paymentAddress} sem código nesta rede`);
    const erc20 = await ethers.getContractAt("MockUSDT", paymentAddress); // só usa decimals/symbol (ERC-20)
    const [decimals, symbol] = await Promise.all([erc20.decimals(), erc20.symbol()]);
    if (isMainnet && (Number(decimals) !== 18 || symbol !== "USDT")) {
      throw new Error(`token de pagamento inesperado na mainnet: ${symbol} (${decimals} casas)`);
    }
    if (record.paymentToken?.address !== paymentAddress) {
      // ofertas e programa antigos usam outro token
      record.plants = {};
      delete record.aferi;
    }
    record.paymentToken = { address: paymentAddress, args: [], decimals: Number(decimals), symbol, mock: false };
  }
  const paymentDecimals = record.paymentToken!.decimals;
  log(`  ${record.paymentToken!.symbol} ${paymentAddress} (${paymentDecimals} casas)`);
  save();

  // ─── Usinas ───────────────────────────────────────────────────────────────────────────────
  const latest = await ethers.provider.getBlock("latest");
  const nowSec = BigInt(latest!.timestamp);
  const plants: PlantParams[] = loadPlants({ nowSec, paymentDecimals, file: opts.plantsFile, only: opts.only });

  for (const p of plants) {
    log(`Usina ${p.slug} (${p.symbol})`);
    const existing = record.plants[p.slug];
    if (existing && (await hasCode(existing.token.address)) && (await hasCode(existing.offering.address))) {
      log(`  = já implantada (token ${existing.token.address}, oferta ${existing.offering.address}); use FORCE_REDEPLOY=true para refazer`);
      // retomada: uma execução anterior pode ter caído entre o registro da usina e o hand-off (ou
      // rodado sem ADMIN_ADDRESS). handOff é idempotente — sem isso o deployer ficaria admin para sempre.
      await handOff(await ethers.getContractAt("UFVPlantToken", existing.token.address), `${p.symbol} (token)`);
      await handOff(await ethers.getContractAt("UFVOffering", existing.offering.address), `${p.symbol} (oferta)`);
      save();
      continue;
    }
    const treasury = norm(p.treasury, `treasury de ${p.slug}`) ?? treasuryDefault ?? admin;

    const tokenD = await deploy("UFVPlantToken", [p.name, p.symbol, p.maxSupply, registryAddress, paymentAddress, deployer.address]);
    const tokenAddress = tokenD.rec.address;
    const config = {
      token: tokenAddress,
      paymentToken: paymentAddress,
      treasury,
      pricePerCota: p.pricePerCota,
      minCotas: p.minCotas,
      maxCotasPerInvestor: p.maxCotasPerInvestor,
      softCapCotas: p.softCapCotas,
      hardCapCotas: p.hardCapCotas,
      startTime: p.startTime,
      endTime: p.endTime,
      withdrawalWindow: p.withdrawalWindow,
      admin: deployer.address,
    };
    const offeringD = await deploy("UFVOffering", [config]);

    await setMinter(tokenD.contract, `${p.symbol}`, offeringD.rec.address);
    // com o programa AFERI publicado, a receita entra pelo repasse, que separa a taxa e o bônus dos pioneiros
    await grant(tokenD.contract, `${p.symbol}`, "DISTRIBUTOR_ROLE", record.aferi?.router.address ?? distributor);
    await grant(tokenD.contract, `${p.symbol}`, "PAUSER_ROLE", admin);
    // M-03: documentos (hash dos relatórios de auditoria) só com o admin/Safe — nunca com o KYC
    await grant(tokenD.contract, `${p.symbol}`, "DOCUMENT_ROLE", admin);
    await grant(offeringD.contract, `Oferta ${p.symbol}`, "PAUSER_ROLE", admin);

    record.plants[p.slug] = {
      token: tokenD.rec,
      offering: offeringD.rec,
      params: {
        name: p.name,
        symbol: p.symbol,
        maxSupply: p.maxSupply.toString(),
        pricePerCotaUSDT: p.pricePerCotaUSDT,
        pricePerCota: p.pricePerCota.toString(),
        minCotas: p.minCotas.toString(),
        maxCotasPerInvestor: p.maxCotasPerInvestor.toString(),
        softCapCotas: p.softCapCotas.toString(),
        hardCapCotas: p.hardCapCotas.toString(),
        startTime: new Date(Number(p.startTime) * 1000).toISOString(),
        endTime: new Date(Number(p.endTime) * 1000).toISOString(),
        withdrawalWindowSeconds: p.withdrawalWindow.toString(),
        treasury,
      },
    };
    save();

    await handOff(tokenD.contract, `${p.symbol} (token)`);
    await handOff(offeringD.contract, `${p.symbol} (oferta)`);
    save();
  }

  await handOff(registry, "IdentityRegistry");
  save();

  // ─── deployments.json do front ────────────────────────────────────────────────────────────
  let webFile: string | undefined;
  if (opts.webFile !== null) {
    webFile = opts.webFile ?? DEFAULT_WEB_DEPLOYMENTS_FILE;
    mergeWebDeployments(webFile, chainId, toWebDeployment(record));
    log(`front: ${webFile} atualizado (chainId ${chainId})`);
  } else if (isLocal) {
    log("front: deployments.json NÃO atualizado (rede local; use WRITE_WEB_DEPLOYMENTS=true para forçar)");
  }

  warnPendingTransfers();
  return { record, recordFile, webFile };
}
