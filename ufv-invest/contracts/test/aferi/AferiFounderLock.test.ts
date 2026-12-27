import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture, time } from "@nomicfoundation/hardhat-network-helpers";
import type { AferiFounderLock, AferiToken } from "../../typechain-types";
import { deployBase } from "../helpers";
import { AFERI, FOUNDER_LOCK, YEAR, kycForever } from "./helpers";

/** Token de verdade ligado a uma trava de verdade; venda e cofre são carteiras comuns. */
async function lockFixture() {
  const f = await deployBase();
  const [, , , , , , , , , , , , sale, vault, founder] = f.signers;
  const token = (await ethers.deployContract("AferiToken", [
    AFERI(1_000_000), await f.registry.getAddress(), await f.usdt.getAddress(), f.admin.address,
  ])) as unknown as AferiToken;
  const lock = (await ethers.deployContract("AferiFounderLock", [
    await token.getAddress(), founder.address, FOUNDER_LOCK.cliff, FOUNDER_LOCK.duration,
  ])) as unknown as AferiFounderLock;
  await token.connect(f.admin).setProgram(sale.address, vault.address, await lock.getAddress());
  await kycForever(f, [founder.address, f.alice.address]);
  /** Emite um lote, como o cofre faz, e devolve o instante em que ele começou. */
  const batch = async (amount: bigint) => {
    await token.connect(vault).mintPerformance(amount);
    await lock.connect(vault).register();
    return BigInt(await time.latest());
  };
  return { ...f, token, lock, vault, founder, batch };
}

describe("AferiFounderLock", () => {
  it("cada lote tem carência de 1 ano e sai em linha reta até completar 4", async () => {
    const f = await loadFixture(lockFixture);
    const start = await f.batch(AFERI(400));
    await time.setNextBlockTimestamp(start + YEAR - 1n);
    await expect(f.lock.release()).to.be.revertedWithCustomError(f.lock, "NothingToRelease");
    await time.increaseTo(start + YEAR);
    expect(await f.lock.releasable()).to.equal(AFERI(100));
    await time.increaseTo(start + 2n * YEAR);
    expect(await f.lock.releasable()).to.equal(AFERI(200));
    await time.increaseTo(start + 4n * YEAR);
    expect(await f.lock.releasable()).to.equal(AFERI(400));
    await time.increaseTo(start + 50n * YEAR);
    expect(await f.lock.releasable()).to.equal(AFERI(400));
  });

  it("lote novo não pega carona no antigo: o que nasce no ano 10 espera como todos", async () => {
    const f = await loadFixture(lockFixture);
    const first = await f.batch(AFERI(400));
    await time.increaseTo(first + 10n * YEAR);
    const second = await f.batch(AFERI(1_000));
    expect(await f.lock.releasable()).to.equal(AFERI(400));
    await time.increaseTo(second + YEAR);
    expect(await f.lock.releasable()).to.equal(AFERI(650));
    expect((await f.lock.batches()).map((b) => [b.tokens, b.start])).to.deep.equal([[AFERI(400), first], [AFERI(1_000), second]]);
  });

  it("qualquer um aciona a liberação, e ela só paga ao fundador", async () => {
    const f = await loadFixture(lockFixture);
    const start = await f.batch(AFERI(400));
    await time.setNextBlockTimestamp(start + 2n * YEAR);
    const tx = f.lock.connect(f.outsider).release();
    await expect(tx).to.changeTokenBalances(f.token, [f.lock, f.founder], [-AFERI(200), AFERI(200)]);
    await expect(tx).to.emit(f.lock, "Released").withArgs(AFERI(200));
    expect(await f.lock.released()).to.equal(AFERI(200));
    await time.setNextBlockTimestamp(start + 3n * YEAR);
    await expect(f.lock.release()).to.changeTokenBalance(f.token, f.founder, AFERI(100));
    await time.increaseTo(start + 9n * YEAR);
    await f.lock.release();
    expect(await f.token.balanceOf(f.founder.address)).to.equal(AFERI(400));
    await expect(f.lock.release()).to.be.revertedWithCustomError(f.lock, "NothingToRelease");
  });

  it("registrar sem token novo não cria lote vazio nem reinicia prazo", async () => {
    const f = await loadFixture(lockFixture);
    const start = await f.batch(AFERI(400));
    await time.increaseTo(start + 2n * YEAR);
    await f.lock.release();
    await f.lock.connect(f.vault).register();
    expect((await f.lock.batches()).length).to.equal(1);
    expect(await f.lock.releasable()).to.be.lessThan(AFERI("0.01"));
  });

  it("só o cofre registra lotes: ninguém enche a lista para encarecer a liberação", async () => {
    const f = await loadFixture(lockFixture);
    for (const w of [f.outsider, f.founder, f.admin]) await expect(f.lock.connect(w).register()).to.be.revertedWithCustomError(f.lock, "OnlyVault");
  });

  it("não libera para carteira sem cadastro vigente", async () => {
    const f = await loadFixture(lockFixture);
    const start = await f.batch(AFERI(400));
    await time.increaseTo(start + 2n * YEAR);
    await f.registry.connect(f.compliance).removeInvestor(f.founder.address);
    await expect(f.lock.release()).to.be.revertedWithCustomError(f.token, "NotVerified").withArgs(f.founder.address);
  });

  it("recusa endereço vazio e prazo menor que a carência", async () => {
    const f = await loadFixture(lockFixture);
    const factory = await ethers.getContractFactory("AferiFounderLock");
    const token = await f.token.getAddress();
    await expect(factory.deploy(ethers.ZeroAddress, f.founder.address, YEAR, 4n * YEAR)).to.be.revertedWithCustomError(f.lock, "ZeroAddress");
    await expect(factory.deploy(token, ethers.ZeroAddress, YEAR, 4n * YEAR)).to.be.revertedWithCustomError(f.lock, "ZeroAddress");
    await expect(factory.deploy(token, f.founder.address, YEAR, YEAR - 1n)).to.be.revertedWithCustomError(f.lock, "InvalidSchedule");
    await expect(factory.deploy(token, f.founder.address, 0n, 0n)).to.be.revertedWithCustomError(f.lock, "InvalidSchedule");
  });
});
