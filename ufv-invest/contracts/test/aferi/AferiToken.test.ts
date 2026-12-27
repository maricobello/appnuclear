import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture, time } from "@nomicfoundation/hardhat-network-helpers";
import { DAY, USDT, now } from "../helpers";
import { AFERI, SEED_HOLDER, tokenFixture } from "./helpers";

describe("AferiToken", () => {
  describe("um token só, escasso e sem emissão livre", () => {
    it("nasce com nome, símbolo, 18 casas, teto fixo e nada emitido", async () => {
      const { token } = await loadFixture(tokenFixture);
      expect(await token.name()).to.equal("Aferi Capital");
      expect(await token.symbol()).to.equal("AFERI");
      expect(await token.decimals()).to.equal(18);
      expect(await token.maxSupply()).to.equal(AFERI(1_000_000));
      expect(await token.totalSupply()).to.equal(0);
      expect(await token.totalMinted()).to.equal(0);
    });

    it("só a venda e o cofre emitem; nem o administrador emite", async () => {
      const { token, admin, vault, sale, alice, founderLock } = await loadFixture(tokenFixture);
      await expect(token.connect(admin).mint(alice.address, 1n, false)).to.be.revertedWithCustomError(token, "OnlySale");
      await expect(token.connect(vault).mint(alice.address, 1n, false)).to.be.revertedWithCustomError(token, "OnlySale");
      await expect(token.connect(admin).mintPerformance(1n)).to.be.revertedWithCustomError(token, "OnlyVault");
      await expect(token.connect(sale).mintPerformance(1n)).to.be.revertedWithCustomError(token, "OnlyVault");
      await expect(token.connect(admin).mintSeed(1n)).to.be.revertedWithCustomError(token, "OnlyVault");
      await token.connect(sale).mint(alice.address, AFERI(10), false);
      expect(await token.balanceOf(alice.address)).to.equal(AFERI(10));
      await token.connect(vault).mintPerformance(AFERI(5));
      expect(await token.balanceOf(founderLock.address)).to.equal(AFERI(5));
    });

    it("a semente só nasce antes de qualquer outra emissão e fica sem dono para sempre", async () => {
      const { token, admin, vault, sale, alice, bob } = await loadFixture(tokenFixture);
      await expect(token.connect(vault).mintSeed(0n)).to.be.revertedWithCustomError(token, "ZeroAmount");
      await token.connect(vault).mintSeed(AFERI(100));
      expect(await token.balanceOf(SEED_HOLDER)).to.equal(AFERI(100));
      await expect(token.connect(vault).mintSeed(1n)).to.be.revertedWithCustomError(token, "AlreadySeeded");
      await expect(token.connect(admin).announceRecovery(SEED_HOLDER, bob.address)).to.be.revertedWithCustomError(token, "InvalidRecovery");
      await token.connect(sale).mint(alice.address, AFERI(1), false);
      await expect(token.connect(vault).mintSeed(1n)).to.be.revertedWithCustomError(token, "AlreadySeeded");
    });

    it("a trava do fundador recebe, libera para carteira verificada e não pode ser furada pelo administrador", async () => {
      const { token, admin, vault, founderLock, bob, outsider } = await loadFixture(tokenFixture);
      await token.connect(vault).mintPerformance(AFERI(5));
      await expect(token.connect(admin).announceRecovery(founderLock.address, bob.address)).to.be.revertedWithCustomError(token, "InvalidRecovery");
      await expect(token.connect(founderLock).transfer(outsider.address, 1n)).to.be.revertedWithCustomError(token, "NotVerified").withArgs(outsider.address);
      await token.connect(founderLock).transfer(bob.address, AFERI(2));
      expect(await token.balanceOf(bob.address)).to.equal(AFERI(2));
    });

    it("a venda, o cofre e a trava são definidos uma única vez, e só pelo administrador", async () => {
      const { registry, usdt, admin, alice, sale, vault, founderLock } = await loadFixture(tokenFixture);
      const [s, v, l] = [sale.address, vault.address, founderLock.address];
      const zero = ethers.ZeroAddress;
      const t = await ethers.deployContract("AferiToken", [1n, await registry.getAddress(), await usdt.getAddress(), admin.address]);
      await expect(t.connect(alice).setProgram(s, v, l)).to.be.revertedWithCustomError(t, "AccessControlUnauthorizedAccount");
      for (const args of [[zero, v, l], [s, zero, l], [s, v, zero]] as const) {
        await expect(t.connect(admin).setProgram(...args)).to.be.revertedWithCustomError(t, "ZeroAddress");
      }
      for (const args of [[s, s, l], [s, v, v], [s, v, s]] as const) {
        await expect(t.connect(admin).setProgram(...args)).to.be.revertedWithCustomError(t, "InvalidProgram");
      }
      await expect(t.connect(admin).setProgram(s, v, l)).to.emit(t, "ProgramSet").withArgs(s, v, l);
      await expect(t.connect(admin).setProgram(alice.address, v, l)).to.be.revertedWithCustomError(t, "ProgramAlreadySet");
      expect([await t.sale(), await t.vault(), await t.founderLock()]).to.deep.equal([s, v, l]);
    });

    it("recusa teto zero e endereços vazios na criação", async () => {
      const { registry, usdt, admin, token } = await loadFixture(tokenFixture);
      const r = await registry.getAddress();
      const u = await usdt.getAddress();
      const f = await ethers.getContractFactory("AferiToken");
      await expect(f.deploy(0n, r, u, admin.address)).to.be.revertedWithCustomError(token, "InvalidMaxSupply");
      await expect(f.deploy(1n, ethers.ZeroAddress, u, admin.address)).to.be.revertedWithCustomError(token, "ZeroAddress");
      await expect(f.deploy(1n, r, ethers.ZeroAddress, admin.address)).to.be.revertedWithCustomError(token, "ZeroAddress");
    });

    it("o teto vale sobre tudo que já foi emitido: token queimado não volta a existir", async () => {
      const { token, sale, vault, alice } = await loadFixture(tokenFixture);
      await token.connect(sale).mint(alice.address, AFERI(1_000_000), false);
      await token.connect(vault).burn(alice.address, AFERI(400_000));
      expect(await token.totalSupply()).to.equal(AFERI(600_000));
      expect(await token.totalMinted()).to.equal(AFERI(1_000_000));
      await expect(token.connect(sale).mint(alice.address, 1n, false))
        .to.be.revertedWithCustomError(token, "MaxSupplyExceeded")
        .withArgs(AFERI(1_000_000) + 1n, AFERI(1_000_000));
      await expect(token.connect(vault).mintPerformance(1n)).to.be.revertedWithCustomError(token, "MaxSupplyExceeded");
    });

    it("só o cofre queima, e emissão ou queima de zero é recusada", async () => {
      const { token, sale, vault, alice, admin } = await loadFixture(tokenFixture);
      await token.connect(sale).mint(alice.address, AFERI(10), false);
      await expect(token.connect(alice).burn(alice.address, 1n)).to.be.revertedWithCustomError(token, "OnlyVault");
      await expect(token.connect(admin).burn(alice.address, 1n)).to.be.revertedWithCustomError(token, "OnlyVault");
      await expect(token.connect(vault).burn(alice.address, 0n)).to.be.revertedWithCustomError(token, "ZeroAmount");
      await expect(token.connect(sale).mint(alice.address, 0n, false)).to.be.revertedWithCustomError(token, "ZeroAmount");
      await expect(token.connect(vault).mintPerformance(0n)).to.be.revertedWithCustomError(token, "ZeroAmount");
    });
  });

  describe("só entre carteiras com cadastro aprovado", () => {
    it("transfere entre duas carteiras verificadas", async () => {
      const { token, sale, alice, bob } = await loadFixture(tokenFixture);
      await token.connect(sale).mint(alice.address, AFERI(10), false);
      await expect(token.connect(alice).transfer(bob.address, AFERI(4))).to.changeTokenBalances(token, [alice, bob], [-AFERI(4), AFERI(4)]);
    });

    it("recusa se qualquer uma das pontas não tem cadastro ou se ele venceu", async () => {
      const { token, sale, alice, bob, outsider } = await loadFixture(tokenFixture);
      await token.connect(sale).mint(alice.address, AFERI(10), false);
      await token.connect(sale).mint(outsider.address, AFERI(10), false);
      await expect(token.connect(alice).transfer(outsider.address, 1n)).to.be.revertedWithCustomError(token, "NotVerified").withArgs(outsider.address);
      await expect(token.connect(outsider).transfer(alice.address, 1n)).to.be.revertedWithCustomError(token, "NotVerified").withArgs(outsider.address);
      await time.increase(366n * DAY);
      await expect(token.connect(alice).transfer(bob.address, 1n)).to.be.revertedWithCustomError(token, "NotVerified").withArgs(alice.address);
    });
  });

  describe("pontos de pioneiro", () => {
    it("só nascem junto com o token, na venda marcada como pioneira", async () => {
      const { token, sale, alice, bob } = await loadFixture(tokenFixture);
      await expect(token.connect(sale).mint(alice.address, AFERI(100), true)).to.emit(token, "PioneerPointsGranted").withArgs(alice.address, AFERI(100));
      await token.connect(sale).mint(bob.address, AFERI(100), false);
      expect(await token.pioneerPoints(alice.address)).to.equal(AFERI(100));
      expect(await token.pioneerPoints(bob.address)).to.equal(0);
      expect(await token.totalPioneerPoints()).to.equal(AFERI(100));
    });

    it("quem vende perde os pontos do que vendeu; quem compra não herda e eles não voltam", async () => {
      const { token, sale, alice, bob } = await loadFixture(tokenFixture);
      await token.connect(sale).mint(alice.address, AFERI(100), true);
      await expect(token.connect(alice).transfer(bob.address, AFERI(30))).to.emit(token, "PioneerPointsLost").withArgs(alice.address, AFERI(30));
      expect(await token.pioneerPoints(alice.address)).to.equal(AFERI(70));
      expect(await token.pioneerPoints(bob.address)).to.equal(0);
      expect(await token.totalPioneerPoints()).to.equal(AFERI(70));
      await token.connect(bob).transfer(alice.address, AFERI(30));
      expect(await token.balanceOf(alice.address)).to.equal(AFERI(100));
      expect(await token.pioneerPoints(alice.address)).to.equal(AFERI(70));
    });

    it("tokens comprados depois saem primeiro: os pontos só caem quando o saldo fica menor que eles", async () => {
      const { token, sale, alice, bob } = await loadFixture(tokenFixture);
      await token.connect(sale).mint(alice.address, AFERI(100), true);
      await token.connect(sale).mint(alice.address, AFERI(50), false);
      await token.connect(alice).transfer(bob.address, AFERI(50));
      expect(await token.pioneerPoints(alice.address)).to.equal(AFERI(100));
      await token.connect(alice).transfer(bob.address, AFERI(1));
      expect(await token.pioneerPoints(alice.address)).to.equal(AFERI(99));
    });

    it("resgate (queima) também tira os pontos; transferir para si mesmo não tira", async () => {
      const { token, sale, vault, alice } = await loadFixture(tokenFixture);
      await token.connect(sale).mint(alice.address, AFERI(100), true);
      await token.connect(alice).transfer(alice.address, AFERI(100));
      expect(await token.pioneerPoints(alice.address)).to.equal(AFERI(100));
      await token.connect(vault).burn(alice.address, AFERI(25));
      expect(await token.pioneerPoints(alice.address)).to.equal(AFERI(75));
    });
  });

  describe("bônus pioneiro em USDT", () => {
    it("divide na proporção dos pontos e cada um saca o seu", async () => {
      const { token, usdt, sale, payer, alice, bob, carol } = await loadFixture(tokenFixture);
      await token.connect(sale).mint(alice.address, AFERI(300), true);
      await token.connect(sale).mint(bob.address, AFERI(100), true);
      await token.connect(sale).mint(carol.address, AFERI(5_000), false);
      await expect(token.connect(payer).distributeBonus(USDT(400))).to.emit(token, "BonusDistributed").withArgs(payer.address, USDT(400));
      expect(await token.bonusOf(alice.address)).to.equal(USDT(300));
      expect(await token.bonusOf(bob.address)).to.equal(USDT(100));
      expect(await token.bonusOf(carol.address)).to.equal(0);
      await expect(token.connect(alice).claimBonus()).to.changeTokenBalances(usdt, [token, alice], [-USDT(300), USDT(300)]);
      await expect(token.connect(alice).claimBonus()).to.be.revertedWithCustomError(token, "NothingToClaim");
      await expect(token.connect(carol).claimBonus()).to.be.revertedWithCustomError(token, "NothingToClaim");
      expect(await token.totalBonusDistributed()).to.equal(USDT(400));
      expect(await token.totalBonusClaimed()).to.equal(USDT(300));
      expect(await token.bonusClaimed(alice.address)).to.equal(USDT(300));
    });

    it("o que já foi creditado fica com quem estava lá; o próximo pagamento segue os pontos que sobraram", async () => {
      const { token, sale, payer, alice, bob, carol } = await loadFixture(tokenFixture);
      await token.connect(sale).mint(alice.address, AFERI(100), true);
      await token.connect(sale).mint(bob.address, AFERI(100), true);
      await token.connect(payer).distributeBonus(USDT(200));
      await token.connect(alice).transfer(carol.address, AFERI(100));
      expect(await token.bonusOf(alice.address)).to.equal(USDT(100));
      await token.connect(payer).distributeBonus(USDT(200));
      expect(await token.bonusOf(alice.address)).to.equal(USDT(100));
      expect(await token.bonusOf(bob.address)).to.equal(USDT(300));
      expect(await token.bonusOf(carol.address)).to.equal(0);
    });

    it("quem vira pioneiro depois não recebe o que foi pago antes", async () => {
      const { token, sale, payer, alice, bob } = await loadFixture(tokenFixture);
      await token.connect(sale).mint(alice.address, AFERI(100), true);
      await token.connect(payer).distributeBonus(USDT(50));
      await token.connect(sale).mint(bob.address, AFERI(100), true);
      expect(await token.bonusOf(bob.address)).to.equal(0);
      await token.connect(payer).distributeBonus(USDT(50));
      expect(await token.bonusOf(alice.address)).to.equal(USDT(75));
      expect(await token.bonusOf(bob.address)).to.equal(USDT(25));
    });

    it("recusa pagar bônus sem pioneiros, valor zero e USDT que chega a menos", async () => {
      const { token, registry, admin, sale, vault, payer, alice, founderLock } = await loadFixture(tokenFixture);
      await expect(token.connect(payer).distributeBonus(USDT(1))).to.be.revertedWithCustomError(token, "NoPioneers");
      await token.connect(sale).mint(alice.address, AFERI(1), true);
      await expect(token.connect(payer).distributeBonus(0n)).to.be.revertedWithCustomError(token, "ZeroAmount");

      const fee = await ethers.deployContract("FeeOnTransferERC20");
      const t = await ethers.deployContract("AferiToken", [AFERI(10), await registry.getAddress(), await fee.getAddress(), admin.address]);
      await t.connect(admin).setProgram(sale.address, vault.address, founderLock.address);
      await t.connect(sale).mint(alice.address, AFERI(1), true);
      await fee.mint(payer.address, 1_000_000n);
      await fee.connect(payer).approve(await t.getAddress(), 1_000_000n);
      await expect(t.connect(payer).distributeBonus(1_000_000n)).to.be.revertedWithCustomError(t, "TransferAmountMismatch");
    });

    it("não paga carteira com cadastro vencido, mas guarda o que é dela", async () => {
      const { token, sale, payer, alice, registry, compliance } = await loadFixture(tokenFixture);
      await token.connect(sale).mint(alice.address, AFERI(1), true);
      await token.connect(payer).distributeBonus(USDT(10));
      await registry.connect(compliance).removeInvestor(alice.address);
      await expect(token.connect(alice).claimBonus()).to.be.revertedWithCustomError(token, "NotVerified").withArgs(alice.address);
      expect(await token.bonusOf(alice.address)).to.equal(USDT(10));
    });

    it("ninguém trava a rodada pagando bônus quando quase não há pontos", async () => {
      // ataque: 1º pioneiro fica com 1 wei de pontos e deposita bônus; o acumulador dispara e, se a
      // conta estourasse, toda compra pioneira seguinte ficaria presa na liquidação
      const { token, usdt, admin, sale, payer, alice, bob, carol } = await loadFixture(tokenFixture);
      await token.connect(sale).mint(alice.address, AFERI(10), true);
      await token.connect(alice).transfer(carol.address, AFERI(10) - 1n);
      expect(await token.totalPioneerPoints()).to.equal(1n);
      await usdt.connect(admin).mint(payer.address, USDT(100_000_000_000));
      await token.connect(payer).distributeBonus(USDT(100_000_000_000));
      await token.connect(sale).mint(bob.address, AFERI(900_000), true);
      expect(await token.bonusOf(bob.address)).to.equal(0);
      expect(await token.bonusOf(alice.address)).to.equal(USDT(100_000_000_000));
      await token.connect(payer).distributeBonus(USDT(1_000));
      expect(await token.bonusOf(bob.address)).to.be.closeTo(USDT(1_000), 1_000_000n);
    });

    it("o arredondamento nunca paga mais do que entrou", async () => {
      const { token, sale, payer, alice, bob, carol } = await loadFixture(tokenFixture);
      for (const w of [alice, bob, carol]) await token.connect(sale).mint(w.address, 1n, true);
      await token.connect(payer).distributeBonus(100n);
      await token.connect(payer).distributeBonus(100n);
      const sum = (await token.bonusOf(alice.address)) + (await token.bonusOf(bob.address)) + (await token.bonusOf(carol.address));
      expect(sum).to.be.at.most(200n);
      expect(sum).to.be.at.least(197n);
    });
  });

  describe("carteira perdida e tokens enviados por engano", () => {
    it("o administrador move saldo, pontos e bônus pendente para a carteira nova verificada", async () => {
      const { token, usdt, admin, sale, payer, alice, bob, carol, registry, compliance } = await loadFixture(tokenFixture);
      await token.connect(sale).mint(alice.address, AFERI(100), true);
      await token.connect(sale).mint(bob.address, AFERI(100), true);
      await token.connect(payer).distributeBonus(USDT(200));
      await token.connect(alice).claimBonus();
      await token.connect(payer).distributeBonus(USDT(100));

      const readyAt = (await now()) + 1n + 7n * DAY;
      await time.setNextBlockTimestamp(readyAt - 7n * DAY);
      await expect(token.connect(admin).announceRecovery(alice.address, carol.address))
        .to.emit(token, "RecoveryAnnounced")
        .withArgs(alice.address, carol.address, readyAt, admin.address);
      await registry.connect(compliance).removeInvestor(alice.address);
      await time.increaseTo(readyAt);
      await expect(token.connect(admin).recover(alice.address))
        .to.emit(token, "WalletRecovered")
        .withArgs(alice.address, carol.address, AFERI(100), AFERI(100), USDT(50), admin.address);
      expect(await token.balanceOf(alice.address)).to.equal(0);
      expect(await token.balanceOf(carol.address)).to.equal(AFERI(100));
      expect(await token.pioneerPoints(alice.address)).to.equal(0);
      expect(await token.pioneerPoints(carol.address)).to.equal(AFERI(100));
      expect(await token.totalPioneerPoints()).to.equal(AFERI(200));
      expect(await token.bonusOf(alice.address)).to.equal(0);
      expect(await token.bonusOf(carol.address)).to.equal(USDT(50));
      await expect(token.connect(carol).claimBonus()).to.changeTokenBalance(usdt, carol, USDT(50));
      await token.connect(payer).distributeBonus(USDT(100));
      expect(await token.bonusOf(carol.address)).to.equal(USDT(50));
    });

    it("precisa de duas chaves e de tempo: aviso de 7 dias e a carteira perdida fora do cadastro", async () => {
      const { token, admin, sale, alice, bob, registry, compliance } = await loadFixture(tokenFixture);
      await token.connect(sale).mint(alice.address, AFERI(100), true);
      await expect(token.connect(admin).recover(alice.address)).to.be.revertedWithCustomError(token, "RecoveryNotReady").withArgs(0n);
      await token.connect(admin).announceRecovery(alice.address, bob.address);
      const readyAt = (await now()) + 7n * DAY;
      await time.setNextBlockTimestamp(readyAt - 1n);
      await expect(token.connect(admin).recover(alice.address)).to.be.revertedWithCustomError(token, "RecoveryNotReady").withArgs(readyAt);
      // o administrador sozinho não basta: quem cuida do cadastro precisa ter tirado a carteira
      await expect(token.connect(admin).recover(alice.address)).to.be.revertedWithCustomError(token, "StillVerified").withArgs(alice.address);
      await registry.connect(compliance).removeInvestor(alice.address);
      await token.connect(admin).recover(alice.address);
      expect(await token.balanceOf(bob.address)).to.equal(AFERI(100));
      await expect(token.connect(admin).recover(alice.address)).to.be.revertedWithCustomError(token, "RecoveryNotReady").withArgs(0n);
    });

    it("aviso velho não vale, e anunciar de novo recomeça o prazo", async () => {
      const { token, admin, sale, alice, bob, carol, registry, compliance } = await loadFixture(tokenFixture);
      await token.connect(sale).mint(alice.address, AFERI(100), true);
      await registry.connect(compliance).removeInvestor(alice.address);
      await token.connect(admin).announceRecovery(alice.address, bob.address);
      const expiresAt = (await now()) + 37n * DAY;
      await time.setNextBlockTimestamp(expiresAt + 1n);
      await expect(token.connect(admin).recover(alice.address)).to.be.revertedWithCustomError(token, "RecoveryExpired").withArgs(expiresAt);
      await token.connect(admin).announceRecovery(alice.address, carol.address);
      await expect(token.connect(admin).recover(alice.address)).to.be.revertedWithCustomError(token, "RecoveryNotReady");
      await time.increase(37n * DAY - 10n);
      await token.connect(admin).recover(alice.address);
      expect(await token.balanceOf(carol.address)).to.equal(AFERI(100));
    });

    it("só o administrador anuncia e recupera, para destino válido e com algo a recuperar", async () => {
      const { token, admin, sale, alice, bob, outsider, registry, compliance } = await loadFixture(tokenFixture);
      await token.connect(sale).mint(alice.address, AFERI(100), true);
      await registry.connect(compliance).removeInvestor(alice.address);
      await expect(token.connect(alice).announceRecovery(alice.address, bob.address)).to.be.revertedWithCustomError(token, "AccessControlUnauthorizedAccount");
      await expect(token.connect(admin).announceRecovery(alice.address, alice.address)).to.be.revertedWithCustomError(token, "InvalidRecovery");
      await expect(token.connect(admin).announceRecovery(ethers.ZeroAddress, bob.address)).to.be.revertedWithCustomError(token, "ZeroAddress");
      await expect(token.connect(admin).announceRecovery(alice.address, ethers.ZeroAddress)).to.be.revertedWithCustomError(token, "ZeroAddress");
      await token.connect(admin).announceRecovery(alice.address, outsider.address);
      await token.connect(admin).announceRecovery(outsider.address, bob.address);
      await time.increase(7n * DAY);
      await expect(token.connect(alice).recover(alice.address)).to.be.revertedWithCustomError(token, "AccessControlUnauthorizedAccount");
      await expect(token.connect(admin).recover(alice.address)).to.be.revertedWithCustomError(token, "NotVerified").withArgs(outsider.address);
      await expect(token.connect(admin).recover(outsider.address)).to.be.revertedWithCustomError(token, "NothingToRecover");
    });

    it("devolve tokens enviados por engano sem nunca tocar o bônus reservado", async () => {
      const { token, usdt, admin, sale, payer, alice, bob } = await loadFixture(tokenFixture);
      await token.connect(sale).mint(alice.address, AFERI(1), true);
      await token.connect(payer).distributeBonus(USDT(10));
      const u = await usdt.getAddress();
      await expect(token.connect(admin).rescueTokens(u, bob.address, 1n)).to.be.revertedWithCustomError(token, "InsufficientSurplus").withArgs(1n, 0n);
      await usdt.connect(payer).transfer(await token.getAddress(), USDT(3));
      await expect(token.connect(alice).rescueTokens(u, bob.address, 1n)).to.be.revertedWithCustomError(token, "AccessControlUnauthorizedAccount");
      await expect(token.connect(admin).rescueTokens(u, ethers.ZeroAddress, 1n)).to.be.revertedWithCustomError(token, "ZeroAddress");
      await expect(token.connect(admin).rescueTokens(u, bob.address, 0n)).to.be.revertedWithCustomError(token, "ZeroAmount");
      await expect(token.connect(admin).rescueTokens(u, bob.address, USDT(3))).to.changeTokenBalance(usdt, bob, USDT(3));
      expect(await token.bonusOf(alice.address)).to.equal(USDT(10));
    });
  });
});
