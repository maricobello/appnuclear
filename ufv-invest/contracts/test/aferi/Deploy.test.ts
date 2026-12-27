import { expect } from "chai";
import hre, { ethers } from "hardhat";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadFixture, time } from "@nomicfoundation/hardhat-network-helpers";
import { loadAferiConfig, parseDuration } from "../../scripts/lib/aferi-config";
import { distributeRevenue, loadAddresses } from "../../scripts/lib/admin";
import { checkAdminTimelock, checkMainnetProgram, deployAferi, type AferiRoles } from "../../scripts/lib/deploy-aferi-core";
import { deployAll } from "../../scripts/lib/deploy-core";
import { DAY, ROLES, USDT } from "../helpers";
import { AFERI, SEED_HOLDER, VAULT_ROLES } from "./helpers";

const OPERATOR = ethers.id("OPERATOR_ROLE");
const quiet = () => {};

describe("Regras do programa AFERI (config/aferi.json)", () => {
  it("as faixas, a semente e os tokens do fundador somam exatamente o teto de emissão", () => {
    const c = loadAferiConfig("mainnet", 18);
    const sold = c.tiers.reduce((s, r) => s + r.tokens, 0n);
    expect(sold + c.seed + c.vault.performanceCap).to.equal(c.maxSupply);
  });

  it("quem chega depois paga sempre mais: ágio e valor exigido do cofre só sobem", () => {
    const { tiers } = loadAferiConfig("mainnet", 18);
    for (const [i, t] of tiers.entries()) {
      if (i === 0) continue;
      expect(t.premiumBps).to.be.greaterThan(tiers[i - 1].premiumBps);
      expect(t.minSharePrice).to.be.greaterThan(tiers[i - 1].minSharePrice);
    }
  });

  it("a rede de teste muda só o relógio (1 dia vale 1 mês) e a hora da entrega", () => {
    const [real, fast] = [loadAferiConfig("mainnet", 18), loadAferiConfig("testnet", 18)];
    expect(real.year).to.equal(365n * DAY);
    expect(fast.year).to.equal(12n * DAY);
    expect(fast.sale.withdrawalWindow).to.equal(600n);
    const withoutClock = ({ year: _y, vault, sale, ...rest }: typeof real) => ({
      ...rest,
      vault: { ...vault, maxConstruction: 0n, approvalDelay: 0n, redemptionWindow: 0n, performancePeriod: 0n },
      sale: { ...sale, withdrawalWindow: 0n, maxRoundDuration: 0n, minRoundInterval: 0n, deliverOnTarget: false },
    });
    expect([real.sale.deliverOnTarget, fast.sale.deliverOnTarget]).to.deep.equal([false, true]);
    expect(withoutClock(fast)).to.deep.equal(withoutClock(real));
  });

  it("o fundador apura a taxa no máximo uma vez por ano", () => {
    for (const profile of ["mainnet", "testnet"] as const) {
      const c = loadAferiConfig(profile, 18);
      expect(c.vault.performancePeriod, profile).to.equal(c.year);
    }
  });

  it("durações: dias, horas e minutos; o resto é recusado", () => {
    expect([parseDuration("5d"), parseDuration("48h"), parseDuration("10m")]).to.deep.equal([432_000n, 172_800n, 600n]);
    for (const bad of ["5", "5 dias", "-1d", "", "1.5d"]) expect(() => parseDuration(bad), bad).to.throw("duração inválida");
  });
});

describe("Deploy do programa AFERI (scripts/lib/deploy-aferi-core)", () => {
  const plant = (slug: string, symbol: string) => ({ slug, name: `Cota ${slug}`, symbol, maxSupply: 1000, softCapCotas: 100, startTime: "+0d", endTime: "+80d" });
  const TWO = [plant("ufv-um", "UM"), plant("ufv-dois", "DOIS")];
  const paths = (dir: string) => ({ recordFile: path.join(dir, "record.json"), webFile: path.join(dir, "web.json"), plantsFile: path.join(dir, "plants.json") });
  async function publishPlants(dir: string, plants: typeof TWO) {
    const treasury = (await ethers.getSigners())[5].address;
    fs.writeFileSync(paths(dir).plantsFile, JSON.stringify({ defaults: { pricePerCotaUSDT: "182", minCotas: 1, withdrawalWindowDays: 5 }, plants }));
    await deployAll(hre, { treasury, ...paths(dir), log: quiet });
  }
  async function plantsOnly() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aferi-deploy-"));
    await publishPlants(dir, TWO); // na primeira publicação o administrador das usinas ainda é quem implanta
    return dir;
  }
  /** Rede só com as usinas. A cada teste a rede volta no tempo, mas os arquivos não: por isso a cópia. */
  async function setup() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aferi-deploy-"));
    fs.cpSync(await loadFixture(plantsOnly), dir, { recursive: true });
    const [deployer, safe, manager, auditor, operator, treasury, founder] = await ethers.getSigners();
    const roles: AferiRoles = { admin: safe.address, manager: manager.address, auditor: auditor.address, operator: operator.address, treasury: treasury.address, founder: founder.address };
    const { recordFile, webFile } = paths(dir);
    return { deployer, safe, manager, auditor, operator, treasury, founder, roles, files: { recordFile, webFile }, dir };
  }
  const plantToken = async (files: { webFile: string }, slug: string) => {
    const web = JSON.parse(fs.readFileSync(files.webFile, "utf8"))["31337"];
    return ethers.getContractAt("UFVPlantToken", web.plants[slug].token);
  };

  it("liga token, cofre, venda, repasse e trava, dá cada papel a uma pessoa e grava os endereços", async () => {
    const f = await setup();
    const config = loadAferiConfig("mainnet", 18);
    const record = await deployAferi(hre, { config, roles: f.roles, ...f.files, log: quiet });
    const web = JSON.parse(fs.readFileSync(f.files.webFile, "utf8"))["31337"];
    expect(Object.keys(web.aferi)).to.have.members(["token", "vault", "sale", "router", "founderLock"]);
    expect(Object.keys(web.plants)).to.deep.equal(["ufv-um", "ufv-dois"]); // o que já estava lá continua

    const token = await ethers.getContractAt("AferiToken", web.aferi.token);
    const vault = await ethers.getContractAt("AferiVault", web.aferi.vault);
    const sale = await ethers.getContractAt("AferiSale", web.aferi.sale);
    const router = await ethers.getContractAt("AferiRevenueRouter", web.aferi.router);
    const lock = await ethers.getContractAt("AferiFounderLock", web.aferi.founderLock);
    const registry = await ethers.getContractAt("IdentityRegistry", web.identityRegistry);

    expect([await token.sale(), await token.vault(), await token.founderLock()]).to.deep.equal([web.aferi.sale, web.aferi.vault, web.aferi.founderLock]);
    expect([await sale.token(), await sale.vault(), await vault.token(), await router.token()]).to.deep.equal([web.aferi.token, web.aferi.vault, web.aferi.token, web.aferi.token]);
    for (const c of [sale, vault, router]) expect(await c.usdt()).to.equal(web.paymentToken);
    for (const c of [sale, router]) expect(await c.treasury()).to.equal(f.treasury.address);

    // regras do arquivo, conferidas nos contratos
    expect(await token.maxSupply()).to.equal(AFERI(10_000_000));
    expect([await vault.yearLength(), await vault.approvalDelay(), await vault.exitFeeBps(), await vault.hurdleBps(), await vault.performanceCap()])
      .to.deep.equal([365n * DAY, 2n * DAY, 300n, 750n, AFERI(899_000)]);
    expect([await vault.minCashBps(), await vault.maxPlantBps(), await vault.maxOfferingBps()]).to.deep.equal([500n, 3_000n, 5_000n]);
    expect([await sale.tierCount(), await sale.withdrawalWindow(), await sale.maxWalletBps(), await sale.minTargetBps(), await sale.minOfferBps(), await sale.minPurchase(), await sale.deliverOnTarget()])
      .to.deep.equal([7n, 5n * DAY, 200n, 6_667n, 2_000n, AFERI(10), false]);
    expect(await sale.tier(4)).to.deep.equal([AFERI(1_200_000), USDT("1.5"), 2_000n]);
    expect([await router.feeBps(), await router.pioneerBps()]).to.deep.equal([800n, 35n]);
    expect([await lock.token(), await lock.beneficiary(), await lock.cliff(), await lock.duration()]).to.deep.equal([web.aferi.token, f.founder.address, 365n * DAY, 1_460n * DAY]);
    expect(await router.pioneerEnd()).to.be.closeTo(BigInt(await time.latest()) + 3_650n * DAY, 120n);

    // o cofre nasce semeado e com cadastro próprio, para poder receber cotas
    expect(await token.balanceOf(SEED_HOLDER)).to.equal(AFERI(1_000));
    expect(await vault.capital()).to.equal(USDT(1_000));
    expect(await registry.isVerified(web.aferi.vault)).to.equal(true);
    // nem rodada nem resgate abrem pelo script
    expect([await sale.openingCount(), await vault.redemptionsOpenedAt()]).to.deep.equal([0n, 0n]);

    // cada papel com a sua pessoa, e quem implantou sem nenhum papel de operação
    const holders: [typeof vault | typeof sale | typeof router, string, string][] = [
      [vault, VAULT_ROLES.MANAGER, f.roles.manager], [vault, VAULT_ROLES.AUDITOR, f.roles.auditor],
      [sale, VAULT_ROLES.MANAGER, f.roles.manager], [router, OPERATOR, f.roles.operator],
      [sale, ROLES.PAUSER, f.roles.manager], [sale, ROLES.PAUSER, f.roles.auditor], // quem consegue agir na hora
    ];
    for (const [c, role, who] of holders) {
      expect(await c.hasRole(role, who)).to.equal(true);
      expect(await c.hasRole(role, f.deployer.address)).to.equal(false);
    }
    for (const p of Object.values(web.plants) as { token: string }[]) {
      expect(await (await ethers.getContractAt("UFVPlantToken", p.token)).hasRole(ROLES.DISTRIBUTOR, web.aferi.router)).to.equal(true);
    }
    for (const c of [token, vault, sale, router]) expect((await c.pendingDefaultAdmin())[0]).to.equal(f.safe.address);
    expect(record.pendingAdminTransfers.map((p) => p.contract)).to.include.members(["AferiToken", "AferiVault", "AferiSale", "AferiRevenueRouter"]);

    // rodar de novo não publica nada outra vez
    const again = await deployAferi(hre, { config, roles: f.roles, ...f.files, log: quiet });
    expect(again.aferi).to.deep.equal(record.aferi);
    expect(await vault.cash()).to.equal(USDT(1_000));

    // depois do atraso a Safe assume, e o programa abre a primeira rodada
    await time.increase(2n * DAY + 1n);
    for (const c of [token, vault, sale, router]) await c.connect(f.safe).acceptDefaultAdminTransfer();
    const closesAt = (await time.latest()) + 1 + 180 * 86_400;
    await expect(sale.connect(f.manager).openRound(AFERI(300_000))).to.emit(sale, "RoundOpened").withArgs(0n, 0n, USDT("1.025"), AFERI(300_000), AFERI(200_010), closesAt);
  });

  it("a receita das usinas só entra pelo repasse, inclusive na usina publicada depois do programa", async () => {
    const f = await setup();
    const record = await deployAferi(hre, { config: loadAferiConfig("mainnet", 18), roles: f.roles, ...f.files, log: quiet });
    await publishPlants(f.dir, [...TWO, plant("ufv-tres", "TRES")]);
    for (const slug of ["ufv-um", "ufv-dois", "ufv-tres"]) {
      const plant = await plantToken(f.files, slug);
      expect(await plant.hasRole(ROLES.DISTRIBUTOR, record.aferi!.router.address), slug).to.equal(true);
      expect(await plant.hasRole(ROLES.DISTRIBUTOR, f.deployer.address), slug).to.equal(false); // senão a taxa e o bônus seriam pulados
    }
  });

  it("o script de receita usa o repasse, e pede a receita bruta", async () => {
    const f = await setup();
    await deployAferi(hre, { config: loadAferiConfig("mainnet", 18), roles: f.roles, ...f.files, log: quiet });
    const a = await loadAddresses(hre, f.files);
    expect((await loadAddresses(hre, { recordFile: path.join(f.dir, "vazio.json"), webFile: f.files.webFile })).router).to.equal(a.router);
    const usdt = await ethers.getContractAt("MockUSDT", a.paymentToken);
    const registry = await ethers.getContractAt("IdentityRegistry", a.identityRegistry);
    const buyer = f.founder; // já tem cadastro
    expect(await registry.isVerified(buyer.address)).to.equal(true);
    const offering = await ethers.getContractAt("UFVOffering", a.plants["ufv-um"].offering);
    await usdt.mint(buyer.address, USDT(1_000_000));
    await usdt.connect(buyer).approve(a.plants["ufv-um"].offering, ethers.MaxUint256);
    await offering.connect(buyer).commit(100n);
    await time.increaseTo((await offering.withdrawalsCloseAt()) + 1n);
    await offering.finalize();
    await offering.settle(10n);
    await usdt.mint(f.operator.address, USDT(1_000));

    const run = (o: { gross?: string; signer?: typeof f.operator }) =>
      distributeRevenue(hre, a, { plant: "ufv-um", amount: "700", period: "2027-03", signer: f.operator, log: quiet, ...o });
    await expect(run({})).to.be.rejectedWith("GROSS");
    await expect(run({ gross: "1000", signer: f.deployer })).to.be.rejectedWith("OPERATOR_ROLE");
    const before = await usdt.balanceOf(f.treasury.address);
    await run({ gross: "1000" });
    expect(await (await plantToken(f.files, "ufv-um")).claimable(buyer.address)).to.equal(USDT(700));
    expect((await usdt.balanceOf(f.treasury.address)) - before).to.equal(USDT(80)); // 8 % do bruto; ainda não há pioneiros
    await expect(run({ gross: "1000" })).to.be.rejectedWith("já recebeu");
  });

  it("rodar de novo com regras diferentes das publicadas para, em vez de fingir que mudou", async () => {
    const f = await setup();
    const config = loadAferiConfig("mainnet", 18);
    const first = await deployAferi(hre, { config, roles: f.roles, ...f.files, log: quiet });
    const nonce = await ethers.provider.getTransactionCount(f.deployer.address);
    const changed: [string, typeof config, AferiRoles][] = [
      ["AferiVault", { ...config, vault: { ...config.vault, exitFeeBps: 200n } }, f.roles],
      ["AferiSale", { ...config, tiers: config.tiers.map((t, i) => (i === 4 ? { ...t, premiumBps: 1_900n } : t)) }, f.roles],
      ["AferiRevenueRouter", { ...config, router: { ...config.router, pioneerBps: 40n } }, f.roles],
      ["AferiFounderLock", config, { ...f.roles, founder: f.operator.address }],
      ["AferiToken", { ...config, maxSupply: AFERI(9_000_000) }, f.roles],
    ];
    for (const [name, c, roles] of changed) {
      await expect(deployAferi(hre, { config: c, roles, ...f.files, log: quiet }), name).to.be.rejectedWith(`${name} já foi publicado com outras regras`);
    }
    expect(await ethers.provider.getTransactionCount(f.deployer.address)).to.equal(nonce); // nenhuma transação saiu
    expect((await deployAferi(hre, { config, roles: f.roles, ...f.files, log: quiet })).aferi).to.deep.equal(first.aferi);
  });

  it("precisa das usinas já publicadas na mesma rede", async () => {
    const f = await setup();
    const config = loadAferiConfig("mainnet", 18);
    await expect(deployAferi(hre, { config, roles: f.roles, recordFile: path.join(f.dir, "vazio.json"), webFile: null, log: quiet })).to.be.rejectedWith("rode antes o deploy das usinas");
  });
});

describe("Trava da rede principal", () => {
  const person = (n: number) => ethers.getAddress(`0x${n.toString(16).padStart(40, "0")}`);
  const roles: AferiRoles = { admin: person(1), manager: person(2), auditor: person(3), operator: person(4), treasury: person(5), founder: person(6) };
  const legal = { opinionSha256: `0x${"ab".repeat(32)}`, cvmReference: "CVM/SRE/2027/0001" };
  const config = loadAferiConfig("mainnet", 18);
  const deployer = person(9);

  it("sem registro ou dispensa na CVM e sem parecer jurídico, não publica", () => {
    checkMainnetProgram({ config, roles, deployer, legal });
    expect(() => checkMainnetProgram({ config, roles, deployer })).to.throw("CVM");
    expect(() => checkMainnetProgram({ config, roles, deployer, legal: { ...legal, cvmReference: " " } })).to.throw("CVM");
    expect(() => checkMainnetProgram({ config, roles, deployer, legal: { ...legal, opinionSha256: "0x1234" } })).to.throw("parecer");
  });

  it("não aceita o relógio acelerado nem prazos menores que os da lei", () => {
    expect(() => checkMainnetProgram({ config: loadAferiConfig("testnet", 18), roles, deployer, legal })).to.throw("365 dias");
    const short = (sale: Partial<typeof config.sale>) => ({ ...config, sale: { ...config.sale, ...sale } });
    expect(() => checkMainnetProgram({ config: short({ withdrawalWindow: 4n * DAY }), roles, deployer, legal })).to.throw("desistência");
    expect(() => checkMainnetProgram({ config: short({ minRoundInterval: 119n * DAY }), roles, deployer, legal })).to.throw("120 dias");
    expect(() => checkMainnetProgram({ config: short({ maxRoundDuration: 181n * DAY }), roles, deployer, legal })).to.throw("180 dias");
    expect(() => checkMainnetProgram({ config: { ...config, vault: { ...config.vault, approvalDelay: DAY } }, roles, deployer, legal })).to.throw("48 horas");
    expect(() => checkMainnetProgram({ config: { ...config, vault: { ...config.vault, performancePeriod: 364n * DAY } }, roles, deployer, legal })).to.throw("uma vez por ano");
  });

  it("não aceita meta menor que 2/3 nem entrega antes de a rodada fechar", () => {
    const sale = (change: Partial<typeof config.sale>) => ({ ...config, sale: { ...config.sale, ...change } });
    expect(() => checkMainnetProgram({ config: sale({ minTargetBps: 6_666n }), roles, deployer, legal })).to.throw("2/3");
    expect(() => checkMainnetProgram({ config: sale({ deliverOnTarget: true }), roles, deployer, legal })).to.throw("antes de a rodada fechar");
  });

  it("o administrador é um timelock de 48 horas, nunca a conta que publica nem uma carteira comum", async () => {
    expect(() => checkMainnetProgram({ config, roles: { ...roles, admin: deployer }, deployer, legal })).to.throw("a conta que publica");
    const [safe] = await ethers.getSigners();
    const timelock = async (delay: bigint) => (await ethers.deployContract("TimelockController", [delay, [safe.address], [safe.address], ethers.ZeroAddress])).getAddress();
    await checkAdminTimelock(hre, await timelock(2n * DAY));
    const usdt = await ethers.deployContract("MockUSDT", [safe.address]);
    for (const bad of [safe.address, await usdt.getAddress(), await timelock(2n * DAY - 1n)]) {
      await expect(checkAdminTimelock(hre, bad), bad).to.be.rejectedWith("48 horas");
    }
  });

  it("o auditor é independente: não acumula com nenhum outro papel", () => {
    for (const who of ["admin", "manager", "operator", "treasury", "founder"] as const) {
      expect(() => checkMainnetProgram({ config, roles: { ...roles, auditor: roles[who] }, deployer, legal }), who).to.throw("auditor");
    }
    expect(() => checkMainnetProgram({ config, roles: { ...roles, auditor: deployer }, deployer, legal })).to.throw("auditor");
  });
});
