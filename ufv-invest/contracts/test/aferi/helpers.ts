import { ethers } from "hardhat";
import { setBalance, time } from "@nomicfoundation/hardhat-network-helpers";
import type { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import type { AferiFounderLock, AferiSale, AferiToken, AferiVault, MockUSDT, UFVOffering, UFVPlantToken } from "../../typechain-types";
import { DAY, ROLES, USDT, deployBase, kyc, now } from "../helpers";

/** Quantidade de AFERI (18 casas). */
export const AFERI = (v: string | number) => ethers.parseUnits(String(v), 18);
export const BPS = 10_000n;
export const WAD = 10n ** 18n;
export const YEAR = 365n * DAY;

export const APPROVALS = ethers.MaxUint256;

/** Divisão inteira para cima, como `Math.mulDiv(…, Ceil)` do contrato. */
export const mulDivUp = (a: bigint, b: bigint, d: bigint) => (a * b + d - 1n) / d;
export const mulDiv = (a: bigint, b: bigint, d: bigint) => (a * b) / d;

/** Carteira cadastrada (KYC) por um século: contratos do programa e carteiras da própria Aferi. */
export async function kycForever(f: Awaited<ReturnType<typeof deployBase>>, addresses: string[]) {
  await kyc(f.registry, f.compliance, addresses.map((address) => ({ address })) as HardhatEthersSigner[], 100n * YEAR);
}

/** Endereço sem dono que guarda a semente do cofre (`SEED_HOLDER`). */
export const SEED_HOLDER = "0x000000000000000000000000000000000000dEaD";

/** Só o token, com signatários comuns no lugar da venda, do cofre e da trava do fundador. */
export async function tokenFixture() {
  const f = await deployBase();
  const [, , , , , , , , , , , , sale, vault, payer, founderLock] = f.signers;
  const token = (await ethers.deployContract("AferiToken", [
    AFERI(1_000_000),
    await f.registry.getAddress(),
    await f.usdt.getAddress(),
    f.admin.address,
  ])) as unknown as AferiToken;
  await token.connect(f.admin).setProgram(sale.address, vault.address, founderLock.address);
  await kyc(f.registry, f.compliance, f.investors);
  await f.usdt.connect(f.admin).mint(payer.address, USDT(10_000_000));
  await f.usdt.connect(payer).approve(await token.getAddress(), APPROVALS);
  return { ...f, token, sale, vault, payer, founderLock };
}

export interface PlantOptions {
  symbol?: string;
  price?: bigint;
  maxSupply?: bigint;
  softCap?: bigint;
  maxPerInvestor?: bigint;
  duration?: bigint;
  withdrawalWindow?: bigint;
  /** moeda da distribuição de receita, quando diferente da moeda da venda */
  payoutToken?: string;
}

/** Usina com oferta aberta agora (estado Active), igual às ofertas reais da plataforma. */
export async function deployPlant(f: Awaited<ReturnType<typeof deployBase>>, o: PlantOptions = {}) {
  const maxSupply = o.maxSupply ?? 10_000n;
  const plant = (await ethers.deployContract("UFVPlantToken", [
    `Cota Usina ${o.symbol ?? "TESTE"}`,
    o.symbol ?? "UFVTST",
    maxSupply,
    await f.registry.getAddress(),
    o.payoutToken ?? (await f.usdt.getAddress()),
    f.admin.address,
  ])) as unknown as UFVPlantToken;
  const t0 = await now();
  const endTime = t0 + (o.duration ?? 30n * DAY);
  const offering = (await ethers.deployContract("UFVOffering", [
    {
      token: await plant.getAddress(),
      paymentToken: await f.usdt.getAddress(),
      treasury: f.treasury.address,
      pricePerCota: o.price ?? USDT(100),
      minCotas: 1n,
      maxCotasPerInvestor: o.maxPerInvestor ?? maxSupply,
      softCapCotas: o.softCap ?? 1n,
      hardCapCotas: maxSupply,
      startTime: t0 + 1n,
      endTime,
      withdrawalWindow: o.withdrawalWindow ?? 5n * DAY,
      admin: f.admin.address,
    },
  ])) as unknown as UFVOffering;
  await plant.connect(f.admin).setMinter(await offering.getAddress());
  await plant.connect(f.admin).grantRole(ROLES.DISTRIBUTOR, f.distributor.address);
  await f.usdt.connect(f.distributor).approve(await plant.getAddress(), APPROVALS);
  return { plant, offering, price: o.price ?? USDT(100), endTime, address: await offering.getAddress() };
}
export type Plant = Awaited<ReturnType<typeof deployPlant>>;

export const VAULT_ROLES = { MANAGER: ethers.id("MANAGER_ROLE"), AUDITOR: ethers.id("AUDITOR_ROLE") } as const;

/** Regras do cofre usadas nos testes: números redondos, para as contas serem fáceis de conferir. */
export const VAULT_RULES = {
  initialSharePrice: USDT(1),
  yearLength: YEAR,
  amortizationYears: 25n,
  maxConstruction: 540n * DAY,
  approvalDelay: 2n * DAY,
  minCashBps: 1_000n,
  maxPlantBps: 2_500n,
  maxOfferingBps: 3_000n,
  exitFeeBps: 300n,
  redemptionCapBps: 500n,
  redemptionWindow: 30n * DAY,
  hurdleBps: 600n,
  performanceFeeBps: 2_000n,
  performancePeriod: 90n * DAY,
  performanceCap: AFERI(100_000),
};
export type VaultRules = typeof VAULT_RULES;

export const SEED = AFERI(1_000);

/** Trava do fundador: cada lote tem 1 ano de carência e termina de sair em 4. */
export const FOUNDER_LOCK = { cliff: YEAR, duration: 4n * YEAR };
const deployLock = async (token: AferiToken, founder: string) =>
  (await ethers.deployContract("AferiFounderLock", [await token.getAddress(), founder, FOUNDER_LOCK.cliff, FOUNDER_LOCK.duration])) as unknown as AferiFounderLock;

/** Token + cofre + trava reais; a venda é um signatário comum que deposita e emite como ela faria. */
export async function deployVault(rules: Partial<VaultRules> = {}, opts: { seed?: boolean } = {}) {
  const f = await deployBase();
  const [, , , , , , , , , , , , sale, manager, auditor, founder, donor] = f.signers;
  const token = (await ethers.deployContract("AferiToken", [
    AFERI(10_000_000),
    await f.registry.getAddress(),
    await f.usdt.getAddress(),
    f.admin.address,
  ])) as unknown as AferiToken;
  const tokenAddress = await token.getAddress();
  const vault = (await ethers.deployContract("AferiVault", [
    { token: tokenAddress, usdt: await f.usdt.getAddress(), registry: await f.registry.getAddress(), admin: f.admin.address, ...VAULT_RULES, ...rules },
  ])) as unknown as AferiVault;
  const vaultAddress = await vault.getAddress();
  const lock = await deployLock(token, founder.address);
  await token.connect(f.admin).setProgram(sale.address, vaultAddress, await lock.getAddress());
  await vault.connect(f.admin).grantRole(VAULT_ROLES.MANAGER, manager.address);
  await vault.connect(f.admin).grantRole(VAULT_ROLES.AUDITOR, auditor.address);

  await kycForever(f, [vaultAddress, ...f.investors.map((i) => i.address), founder.address]);
  for (const w of [f.admin, sale, donor, f.distributor, ...f.investors]) {
    await f.usdt.connect(f.admin).mint(w.address, USDT(100_000_000));
  }
  await f.usdt.connect(f.admin).approve(vaultAddress, APPROVALS);
  await f.usdt.connect(sale).approve(vaultAddress, APPROVALS);
  if (opts.seed !== false) await vault.connect(f.admin).seed(SEED);

  /** Compra liquidada: o cofre recebe exatamente o valor do que é emitido. */
  const buy = async (who: { address: string }, tokens: bigint) => {
    const cost = await vault.costOf(tokens);
    await vault.connect(sale).deposit(cost);
    await token.connect(sale).mint(who.address, tokens, false);
    return cost;
  };
  /** Aprova a oferta (com o atraso) e investe. */
  const approveAndInvest = async (p: Plant, cotas: bigint, amortizationStart: bigint = p.endTime) => {
    await vault.connect(f.admin).approveOffering(p.address, amortizationStart);
    await time.increase((rules.approvalDelay ?? VAULT_RULES.approvalDelay) + 1n);
    await vault.connect(manager).invest(p.address, cotas);
  };
  /** Encerra a oferta com sucesso e entrega as cotas ao cofre. */
  const finishOffering = async (p: Plant) => {
    await time.increaseTo((await p.offering.withdrawalsCloseAt()) + 1n);
    await p.offering.connect(f.admin).finalize();
    await p.offering.settle(100n);
  };
  return { ...f, token, vault, vaultAddress, lock, sale, manager, auditor, founder, donor, buy, approveAndInvest, finishOffering };
}
export type VaultFixture = Awaited<ReturnType<typeof deployVault>>;

/** Cofre semeado, com 99.000 AFERI da Alice: 100.000 USDT no cofre e VPT de 1,00. */
export async function vaultFixture() {
  const f = await deployVault();
  await f.buy(f.alice, AFERI(99_000));
  return f;
}

export interface TierRule {
  tokens: bigint;
  minSharePrice: bigint;
  premiumBps: bigint;
}
/** Tabela de preços: cada faixa pode ser vendida em uma ou mais rodadas. */
export const TIERS: TierRule[] = [
  { tokens: AFERI(100_000), minSharePrice: USDT(1), premiumBps: 500n },
  { tokens: AFERI(50_000), minSharePrice: USDT("1.05"), premiumBps: 1_000n },
  { tokens: AFERI(20_000), minSharePrice: USDT("1.5"), premiumBps: 2_500n },
];
/** Regras de verdade: nada é entregue antes de a rodada fechar com a meta de 2/3 atingida. */
export const SALE_RULES = {
  minPurchase: AFERI(10),
  maxWalletBps: 2_000n,
  minTargetBps: 6_667n,
  minOfferBps: 2_000n,
  withdrawalWindow: 5n * DAY,
  maxRoundDuration: 180n * DAY,
  minRoundInterval: 120n * DAY,
  deliverOnTarget: false,
};
/** Como na rede de teste: cada compra é entregue quando o prazo dela acaba (aqui, com meta simbólica). */
export const QUICK_DELIVERY = { deliverOnTarget: true, minTargetBps: 1n };

/** Programa inteiro com contratos reais: token, cofre, trava e venda. */
export async function deployProgram(
  o: {
    rules?: Partial<VaultRules>; sale?: Partial<typeof SALE_RULES>; tiers?: TierRule[]; maxSupply?: bigint;
    seed?: boolean; open?: boolean; usdt?: MockUSDT;
  } = {},
) {
  const f = await deployBase();
  if (o.usdt) f.usdt = o.usdt;
  const [, , , , , , , , , , , , , manager, auditor, founder, donor] = f.signers;
  const addr = { usdt: await f.usdt.getAddress(), registry: await f.registry.getAddress() };
  const token = (await ethers.deployContract("AferiToken", [o.maxSupply ?? AFERI(300_000), addr.registry, addr.usdt, f.admin.address])) as unknown as AferiToken;
  const vault = (await ethers.deployContract("AferiVault", [
    { token: await token.getAddress(), ...addr, admin: f.admin.address, ...VAULT_RULES, ...o.rules },
  ])) as unknown as AferiVault;
  const lock = await deployLock(token, founder.address);
  const sale = (await ethers.deployContract("AferiSale", [
    { token: await token.getAddress(), vault: await vault.getAddress(), ...addr, treasury: f.treasury.address, admin: f.admin.address, ...SALE_RULES, ...o.sale },
    o.tiers ?? TIERS,
  ])) as unknown as AferiSale;
  const [vaultAddress, saleAddress] = [await vault.getAddress(), await sale.getAddress()];
  await token.connect(f.admin).setProgram(saleAddress, vaultAddress, await lock.getAddress());
  await vault.connect(f.admin).grantRole(VAULT_ROLES.MANAGER, manager.address);
  await vault.connect(f.admin).grantRole(VAULT_ROLES.AUDITOR, auditor.address);
  await sale.connect(f.admin).grantRole(VAULT_ROLES.MANAGER, manager.address);
  await sale.connect(f.admin).grantRole(ROLES.PAUSER, f.pauser.address);
  await kycForever(f, [vaultAddress, founder.address, ...f.investors.map((i) => i.address)]);
  for (const w of [f.admin, donor, f.distributor, ...f.investors]) {
    await f.usdt.connect(f.admin).mint(w.address, USDT(10_000_000));
    await f.usdt.connect(w).approve(saleAddress, APPROVALS);
  }
  await f.usdt.connect(f.admin).approve(vaultAddress, APPROVALS);
  if (o.seed !== false) await vault.connect(f.admin).seed(SEED);
  /** Abre uma rodada com tudo o que resta da faixa atual. */
  const openAll = async () => sale.connect(manager).openRound(await sale.tierLeft());
  if (o.seed !== false && o.open !== false) await openAll();

  /** Compra e liquida depois do prazo de desistência. */
  const buyAndSettle = async (who: HardhatEthersSigner, tokens: bigint) => {
    await sale.connect(who).buy(tokens, APPROVALS);
    const id = (await sale.purchaseCount()) - 1n;
    await time.increase((o.sale?.withdrawalWindow ?? SALE_RULES.withdrawalWindow) + 1n);
    await sale.settle(id);
    return id;
  };
  /** O cofre só investe depois da primeira venda entregue. Aqui ela é de 1 wei, para não mexer nas contas. */
  const firstWei = async () => {
    const asSale = await ethers.getImpersonatedSigner(saleAddress);
    await setBalance(saleAddress, WAD);
    await f.usdt.connect(f.admin).mint(saleAddress, 1n);
    await f.usdt.connect(asSale).approve(vaultAddress, 1n);
    await vault.connect(asSale).deposit(1n);
    await token.connect(asSale).mint(f.erin.address, 1n, false);
  };
  /** Faz o VPT subir com receita de verdade: uma usina entregue que distribui `amount` ao cofre. */
  const earn = async (amount: bigint) => {
    if ((await vault.capitalUsedAt()) === 0n) await firstWei();
    const p = await deployPlant(f, { symbol: "EARN", price: USDT(1), maxSupply: 10n });
    await vault.connect(f.admin).approveOffering(p.address, p.endTime + 540n * DAY);
    await time.increase(2n * DAY + 1n);
    await vault.connect(manager).invest(p.address, 1n);
    await f.usdt.connect(f.erin).approve(p.address, APPROVALS);
    await p.offering.connect(f.erin).commit(1n);
    await time.increaseTo((await p.offering.withdrawalsCloseAt()) + 1n);
    await p.offering.connect(f.admin).finalize();
    await p.offering.settle(10n);
    await p.plant.connect(f.distributor).distribute(amount * 2n, ethers.ZeroHash);
    await vault.collect(p.address); // receita por recolher só conta até o custo da posição
    return p;
  };
  return { ...f, token, vault, vaultAddress, lock, sale, saleAddress, manager, auditor, founder, donor, openAll, buyAndSettle, firstWei, earn };
}
export type ProgramFixture = Awaited<ReturnType<typeof deployProgram>>;
/** Sem taxa de desempenho, para as contas dos testes ficarem redondas (a taxa tem testes próprios). */
export const NO_FEE = { performanceFeeBps: 0n };
export async function programFixture() {
  return deployProgram({ rules: NO_FEE });
}
export async function quickFixture() {
  return deployProgram({ rules: NO_FEE, sale: QUICK_DELIVERY });
}
