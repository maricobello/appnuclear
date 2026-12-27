/**
 * Prova de que os testes do programa AFERI protegem as regras: remove UMA regra por vez dos contratos
 * e confere que algum teste quebra. Regra que pode sumir sem ninguém reclamar é regra sem teste.
 *
 *   npm run test:mutacoes                 tudo (uns minutos; 3 processos em paralelo)
 *   npm run test:mutacoes -- --so "venda|resgate"   só as que casam com a expressão
 *   npm run test:mutacoes -- --processos 2
 *
 * Trabalha em cópias temporárias: nunca toca nos arquivos do repositório. Se um trecho não for mais
 * encontrado, o contrato mudou e a lista abaixo precisa acompanhar.
 */
import { spawn } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};

const TOKEN = "AferiToken";
const BONUS = "PioneerBonus";
const VAULT = "AferiVault";
const SALE = "AferiSale";
const ROUTER = "AferiRevenueRouter";
const LOCK = "AferiFounderLock";
const PLANT = "UFVPlantToken";
const AUDIT = "aferi/Auditoria";
/** Testes que cada contrato precisa convencer, do mais direto ao mais indireto. */
const TESTS = {
  [TOKEN]: ["aferi/AferiToken", "aferi/AferiSale"],
  [BONUS]: ["aferi/AferiToken", "aferi/AferiRevenueRouter"],
  [VAULT]: ["aferi/AferiVault", AUDIT, "aferi/AferiSale"],
  [SALE]: ["aferi/AferiSale", AUDIT],
  [ROUTER]: ["aferi/AferiRevenueRouter"],
  [LOCK]: ["aferi/AferiFounderLock"],
  [PLANT]: ["UFVPlantToken", AUDIT],
};

/** [contrato, regra que some, trecho original, trecho sabotado] */
const MUTATIONS = [
  // ─── token ──────────────────────────────────────────────────────────────────────────────────
  [TOKEN, "token: teto de emissão", "if (minted > maxSupply) revert MaxSupplyExceeded(minted, maxSupply);", ""],
  [TOKEN, "token: queimado não volta a existir", "        _burn(from, amount);", "        totalMinted -= amount;\n        _burn(from, amount);"],
  [TOKEN, "token: semente uma vez só, antes de tudo", "if (totalMinted != 0) revert AlreadySeeded();", ""],
  [TOKEN, "token: só a venda entrega", "uint256 amount, bool pioneer) external onlySale {", "uint256 amount, bool pioneer) external {"],
  [TOKEN, "token: só o cofre emite a semente", "function mintSeed(uint256 amount) external onlyVault {", "function mintSeed(uint256 amount) external {"],
  [TOKEN, "token: só o cofre emite desempenho", "function mintPerformance(uint256 amount) external onlyVault {", "function mintPerformance(uint256 amount) external {"],
  [TOKEN, "token: só o cofre queima", "function burn(address from, uint256 amount) external onlyVault {", "function burn(address from, uint256 amount) external {"],
  [TOKEN, "token: desempenho cai na trava", "_mintWithinCap(founderLock, amount);", "_mintWithinCap(SEED_HOLDER, amount);"],
  [TOKEN, "token: programa definido uma vez só", "if (sale != address(0)) revert ProgramAlreadySet();", ""],
  [TOKEN, "token: programa com três contratos diferentes", "if (sale_ == vault_ || sale_ == founderLock_ || vault_ == founderLock_) revert InvalidProgram();", ""],
  [TOKEN, "token: recuperação não alcança a trava", "lostWallet == newWallet || lostWallet == founderLock || lostWallet == SEED_HOLDER", "lostWallet == newWallet || lostWallet == SEED_HOLDER"],
  [TOKEN, "token: recuperação não alcança a semente", "lostWallet == newWallet || lostWallet == founderLock || lostWallet == SEED_HOLDER", "lostWallet == newWallet || lostWallet == founderLock"],
  [TOKEN, "token: recuperação só para carteira verificada", "        _requireVerified(newWallet);\n", ""],
  [TOKEN, "recuperação: só o administrador anuncia", "function announceRecovery(address lostWallet, address newWallet) external onlyRole(DEFAULT_ADMIN_ROLE) {", "function announceRecovery(address lostWallet, address newWallet) external {"],
  [TOKEN, "recuperação: só o administrador faz", "function recover(address lostWallet) external onlyRole(DEFAULT_ADMIN_ROLE) {", "function recover(address lostWallet) external {"],
  [TOKEN, "recuperação: sem aviso não há", "if (readyAt == 0 || block.timestamp < readyAt)", "if (block.timestamp < readyAt)"],
  [TOKEN, "recuperação: espera os 7 dias", "if (readyAt == 0 || block.timestamp < readyAt)", "if (readyAt == 0)"],
  [TOKEN, "recuperação: aviso velho não vale", "if (block.timestamp > readyAt + RECOVERY_WINDOW) revert RecoveryExpired(readyAt + RECOVERY_WINDOW);", ""],
  [TOKEN, "recuperação: a segunda chave é o cadastro", "if (identityRegistry.isVerified(lostWallet)) revert StillVerified(lostWallet);", ""],
  [TOKEN, "recuperação: um aviso vale uma vez", "        delete recoveries[lostWallet];\n", ""],
  [TOKEN, "token: envio por engano não toca o bônus", "if (amount > surplus) revert InsufficientSurplus(amount, surplus);", ""],
  [TOKEN, "token: quem envia precisa de cadastro", "if (from != founderLock) _requireVerified(from);", ""],
  [TOKEN, "token: quem recebe precisa de cadastro", "            _requireVerified(to);\n", ""],
  [TOKEN, "token: a trava libera sem cadastro próprio", "if (from != founderLock) _requireVerified(from);", "_requireVerified(from);"],
  [TOKEN, "token: quem vende perde os pontos", "if (from != address(0)) _trimPoints(from, balanceOf(from));", ""],
  [TOKEN, "token: só a rodada pioneira dá pontos", "if (pioneer) _grantPoints(to, amount);", "_grantPoints(to, amount);"],

  // ─── bônus pioneiro ─────────────────────────────────────────────────────────────────────────
  [BONUS, "bônus: quem chega depois não recebe o passado", "        _accrue(account);\n        _pioneers[account].points += points;", "        _pioneers[account].points += points;"],
  [BONUS, "bônus: o que foi ganho antes da venda fica", "        _accrue(account);\n        uint256 lost", "        uint256 lost"],
  [BONUS, "bônus: saque exige cadastro", "        _requireVerified(msg.sender);\n        amount", "        amount"],
  [BONUS, "bônus: não saca duas vezes", "        p.credited = 0;\n", ""],
  [BONUS, "bônus: confere o que chegou", "if (received != amount) revert TransferAmountMismatch(amount, received);", ""],
  [BONUS, "bônus: sem pioneiros não aceita", "if (points == 0) revert NoPioneers();", ""],
  [BONUS, "bônus: carteira perdida fica sem pontos", "        _pioneers[from].points = 0;\n", ""],
  [BONUS, "bônus: carteira perdida fica sem crédito", "        _pioneers[from].credited = 0;\n", ""],
  [BONUS, "bônus: carteira nova é acertada antes de receber", "        _accrue(to);\n", ""],

  // ─── cofre: valor ───────────────────────────────────────────────────────────────────────────
  [VAULT, "cofre: preço de emissão arredonda a favor do cofre", ": Math.mulDiv(tokens, assets, supply, Math.Rounding.Ceil);", ": Math.mulDiv(tokens, assets, supply);"],
  [VAULT, "cofre: o VPT já desconta a taxa do fundador", "tokens = token.totalSupply() + _performanceDue(assets, hurdleAssets());", "tokens = token.totalSupply();"],
  [VAULT, "cofre: taxa de saída arredonda a favor do cofre", "fee = Math.mulDiv(gross, exitFeeBps, BPS, Math.Rounding.Ceil);", "fee = Math.mulDiv(gross, exitFeeBps, BPS);"],
  [VAULT, "cofre: oferta em andamento vale o que foi pago", "if (!offering.finalized()) return cost;", "if (!offering.finalized()) return 0;"],
  [VAULT, "cofre: amortiza", "uint256 remaining = Math.saturatingSub(amortizationPeriod, elapsed);", "uint256 remaining = amortizationPeriod;"],
  [VAULT, "cofre: perda de cotas aparece no valor", "if (held < cotas) cost = Math.mulDiv(cost, held, cotas);", ""],
  [VAULT, "cofre: vale igual antes da entrega das cotas", "if (!settled) held += committed;", ""],
  [VAULT, "cofre: receita creditada conta na hora", "return book + Math.min(p.plant.claimable(address(this)), p.cost);", "return book;"],
  [VAULT, "cofre: receita declarada tem teto", "return book + Math.min(p.plant.claimable(address(this)), p.cost);", "return book + p.plant.claimable(address(this));"],
  [VAULT, "cofre: avaliação do auditor conta", "remaining * appraisal, amortizationPeriod * BPS", "remaining * BPS, amortizationPeriod * BPS"],
  [VAULT, "cofre: usina baixada a zero não é consultada", "if (appraisal == 0) return 0;", ""],
  // ─── cofre: entrada ─────────────────────────────────────────────────────────────────────────
  [VAULT, "cofre: só o administrador semeia", "function seed(uint256 tokens) external onlyRole(DEFAULT_ADMIN_ROLE) nonReentrant {", "function seed(uint256 tokens) external nonReentrant {"],
  [VAULT, "cofre: semente mínima", "if (tokens < MIN_SEED) revert SeedTooSmall(tokens, MIN_SEED);", ""],
  [VAULT, "cofre: só a venda deposita", "if (msg.sender != token.sale()) revert OnlySale();", ""],
  [VAULT, "cofre: confere o que chegou", "if (received != amount) revert TransferAmountMismatch(amount, received);", ""],
  // ─── cofre: usinas ──────────────────────────────────────────────────────────────────────────
  [VAULT, "cofre: só o administrador aprova oferta", "uint64 amortizationStart) external onlyRole(DEFAULT_ADMIN_ROLE) {", "uint64 amortizationStart) external {"],
  [VAULT, "cofre: oferta na mesma moeda", "offering.paymentToken() != usdt || ", ""],
  [VAULT, "cofre: receita na mesma moeda", "plant.payoutToken() != usdt || ", ""],
  [VAULT, "cofre: usina emitida pela própria oferta", " || plant.minter() != address(offering)", ""],
  [VAULT, "cofre: amortização não começa antes do fim da oferta", "amortizationStart < earliest || ", ""],
  [VAULT, "cofre: amortização não começa tarde demais", " || amortizationStart > latest", ""],
  [VAULT, "cofre: aprovação espera o atraso", "a.readyAt == 0 || block.timestamp < a.readyAt", "a.readyAt == 0"],
  [VAULT, "cofre: só compra oferta aprovada", "a.readyAt == 0 || block.timestamp < a.readyAt", "block.timestamp < a.readyAt"],
  [VAULT, "cofre: aprovação retirada vale", "        delete approvals[offering];\n", ""],
  [VAULT, "cofre: só auditor ou administrador retira aprovação", "        _onlyAuditorOrAdmin();\n        if (approvals[offering].readyAt == 0)", "        if (approvals[offering].readyAt == 0)"],
  [VAULT, "cofre: vale a usina conferida na aprovação", "p.plant = a.plant;", "p.plant = UFVPlantToken(address(offering.token()));"],
  [VAULT, "cofre: as cotas protegidas são as da usina aprovada", "_offeringOf[address(a.plant)] = offering;", "_offeringOf[address(offering.token())] = offering;"],
  [VAULT, "cofre: nada é investido antes da primeira venda", "        if (capitalUsedAt == 0) revert NothingSoldYet();\n        Approval memory a", "        Approval memory a"],
  [VAULT, "cofre: só o gestor compra", "uint256 cotas) external onlyRole(MANAGER_ROLE) nonReentrant {", "uint256 cotas) external nonReentrant {"],
  [VAULT, "cofre: não reforça usina baixada", "if (p.cotas != 0 && p.appraisalBps != BPS) revert PositionImpaired();", ""],
  [VAULT, "cofre: máximo por usina", "if (newCost > maxCost) revert PlantLimitExceeded(newCost, maxCost);", ""],
  [VAULT, "cofre: máximo por usina soma as compras", "uint256 newCost = p.cost + cost;", "uint256 newCost = cost;"],
  [VAULT, "cofre: máximo de cada oferta", "if (newCotas > maxCotas) revert OfferingLimitExceeded(newCotas, maxCotas);", ""],
  [VAULT, "caixas: gasta só o que tem", "if (cost > available) revert InsufficientCash(cost, available);", ""],
  [VAULT, "caixas: reserva de energia com o resgate aberto", "uint256 reserve = redemptionsOpenedAt == 0 ? 0 : Math.mulDiv(assets, minCashBps, BPS);", "uint256 reserve = 0;"],
  [VAULT, "caixas: sem reserva enquanto o resgate está fechado", "uint256 reserve = redemptionsOpenedAt == 0 ? 0 : Math.mulDiv(assets, minCashBps, BPS);", "uint256 reserve = Math.mulDiv(assets, minCashBps, BPS);"],
  [VAULT, "caixas: capital é gasto antes da energia", "uint256 fromEnergy = Math.saturatingSub(cost, capital);", "uint256 fromEnergy = Math.min(cost, energy);"],
  [VAULT, "caixas: soma a parte paga com energia", "p.fromEnergy += fromEnergy.toUint128();", "p.fromEnergy = fromEnergy.toUint128();"],
  [VAULT, "caixas: reembolso volta para o caixa de onde saiu", "uint256 toEnergy = p.fromEnergy;", "uint256 toEnergy = 0;"],
  [VAULT, "caixas: receita de usina entra como energia", "energy += received;", "capital += received;"],
  [VAULT, "caixas: dinheiro de comprador entra como capital", "capital += amount;", "energy += amount;"],
  [VAULT, "caixas: conta toda a energia recebida", "            totalEnergyReceived += received;\n", ""],
  [VAULT, "cofre: número máximo de usinas", "if (_offerings.length == MAX_POSITIONS) revert TooManyPositions();", ""],
  [VAULT, "cofre: oferta cobra o preço anunciado", "if (spent != cost) revert TransferAmountMismatch(cost, spent);", ""],
  [VAULT, "cofre: recolher conta o reembolso que terceiros pediram", "if (paid > 0) offering.refund();", "offering.refund();"],
  [VAULT, "cofre: reembolso que não chegou não vira caixa", "if (balance < cash()) revert TransferAmountMismatch(cash(), balance);", ""],
  [VAULT, "cofre: só o auditor avalia", "bytes32 reportHash) external onlyRole(AUDITOR_ROLE) {", "bytes32 reportHash) external {"],
  [VAULT, "cofre: avaliação nunca acima do custo", "if (bps > BPS) revert InvalidAppraisal();", ""],
  [VAULT, "cofre: avaliação exige relatório", "if (reportHash == bytes32(0)) revert MissingReport();", ""],
  [VAULT, "cofre: avaliação parcial só com a oferta encerrada", "if (bps != 0 && bps != BPS && !offering.finalized()) revert OfferingStillOpen();", ""],
  // ─── cofre: resgate ─────────────────────────────────────────────────────────────────────────
  [VAULT, "resgate: exige cadastro", "if (!registry.isVerified(msg.sender)) revert NotVerified(msg.sender);", ""],
  [VAULT, "resgate: respeita a pausa", "if (block.timestamp < redemptionsPausedUntil) revert RedemptionsPaused(redemptionsPausedUntil);", ""],
  [VAULT, "resgate: valor mínimo pedido", "if (amount < minUsdt) revert SlippageExceeded(amount, minUsdt);", ""],
  [VAULT, "resgate: nasce fechado", "if (redemptionsOpenedAt == 0) revert RedemptionsClosed();", ""],
  [VAULT, "resgate: só o administrador abre", "function openRedemptions(bytes32 opinionHash) external onlyRole(DEFAULT_ADMIN_ROLE) {", "function openRedemptions(bytes32 opinionHash) external {"],
  [VAULT, "resgate: abre uma vez só", "if (redemptionsOpenedAt != 0) revert RedemptionsAlreadyOpen();", ""],
  [VAULT, "resgate: abrir exige o parecer", "if (opinionHash == bytes32(0)) revert MissingReport();", ""],
  [VAULT, "resgate: só com dinheiro de energia", "if (amount > energy) revert InsufficientEnergy(amount, energy);", ""],
  [VAULT, "resgate: sai do caixa da energia", "        energy -= amount;\n", "        capital -= amount;\n"],
  [VAULT, "resgate: conta tudo que pagou", "        totalRedeemed += amount;\n", ""],
  [VAULT, "resgate: o máximo de agora ainda cabe depois", "uint256 assets = totalAssets();\n        if (assets == 0) return 0;\n        uint256 supply = token.totalSupply();", "(uint256 assets, uint256 supply) = _value();\n        if (assets == 0) return 0;"],
  [VAULT, "resgate: o máximo de agora respeita a energia", "return Math.min(room, Math.mulDiv(energy, supply * BPS, assets * (BPS - exitFeeBps)));", "return room;"],
  [VAULT, "resgate: fechado ou pausado, o máximo é zero", "if (redemptionsOpenedAt == 0 || block.timestamp < redemptionsPausedUntil) return 0;", ""],
  [VAULT, "resgate: limite por janela", "if (tokens > available) revert RedemptionCapExceeded(tokens, available);", ""],
  [VAULT, "resgate: a janela acumula", "        _windowUsed += tokens;\n", ""],
  [VAULT, "resgate: a janela nova zera", "            _windowUsed = 0;\n", ""],
  [VAULT, "resgate: queima os tokens", "        token.burn(msg.sender, tokens);\n", ""],
  [VAULT, "resgate: o piso desce com o que sai", "_hurdleBasis = Math.saturatingSub(_accrueHurdle(), amount);", "_accrueHurdle();"],
  [VAULT, "resgate: taxa de saída não vira rendimento", "_hurdleBasis = Math.saturatingSub(_accrueHurdle(), amount);", "_hurdleBasis = Math.saturatingSub(_accrueHurdle(), amount + fee);"],
  [VAULT, "pausa: só auditor ou administrador", "if (!hasRole(AUDITOR_ROLE, msg.sender) && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert NotAllowed();", ""],
  [VAULT, "pausa: não se repete", "if (block.timestamp < nextPauseAt) revert PauseNotAvailable(nextPauseAt);", ""],
  // ─── cofre: dinheiro parado ─────────────────────────────────────────────────────────────────
  [VAULT, "parado: espera um ano inteiro", "if (block.timestamp < idleAt) revert CapitalNotIdle(idleAt);", ""],
  [VAULT, "parado: a semente não conta antes da primeira venda", "        if (capitalUsedAt == 0) revert NothingSoldYet();\n        uint256 idleAt", "        uint256 idleAt"],
  [VAULT, "parado: venda recomeça a contagem", "        capitalUsedAt = block.timestamp;\n        _receive(amount);", "        if (capitalUsedAt == 0) capitalUsedAt = block.timestamp;\n        _receive(amount);"],
  [VAULT, "parado: compra de usina recomeça a contagem", "        energy -= fromEnergy;\n        capitalUsedAt = block.timestamp;\n", "        energy -= fromEnergy;\n"],
  [VAULT, "parado: abre o resgate", "        if (redemptionsOpenedAt == 0) redemptionsOpenedAt = block.timestamp;\n", ""],
  [VAULT, "parado: não muda a data de um resgate já aberto", "if (redemptionsOpenedAt == 0) redemptionsOpenedAt = block.timestamp;", "redemptionsOpenedAt = block.timestamp;"],
  [VAULT, "parado: o capital sai de um caixa e entra no outro", "        capital = 0;\n        energy += amount;", "        energy += amount;"],
  [VAULT, "parado: sem capital não há o que liberar", "        if (amount == 0) revert ZeroAmount();\n        capital = 0;", "        capital = 0;"],
  // ─── cofre: desempenho ──────────────────────────────────────────────────────────────────────
  [VAULT, "desempenho: intervalo mínimo", "if (block.timestamp < nextAt) revert PerformanceTooSoon(nextAt);", ""],
  [VAULT, "desempenho: teto do fundador", "return Math.min(Math.mulDiv(fee, token.totalSupply(), assets - fee), performanceCap - performanceMinted);", "return Math.mulDiv(fee, token.totalSupply(), assets - fee);"],
  [VAULT, "desempenho: só acima do piso", "uint256 fee = Math.mulDiv(assets - hurdle, performanceFeeBps, BPS);", "uint256 fee = Math.mulDiv(assets, performanceFeeBps, BPS);"],
  [VAULT, "desempenho: recomeça do novo patamar", "        _hurdleBasis = assets;\n", ""],
  [VAULT, "desempenho: dinheiro novo não é rendimento", "_hurdleBasis = _accrueHurdle() + amount;", "_accrueHurdle();"],
  [VAULT, "desempenho: o piso sobe com o tempo", "return _hurdleBasis + Math.mulDiv(_hurdleBasis, hurdleBps * elapsed, BPS * yearLength);", "return _hurdleBasis;"],
  [VAULT, "desempenho: vira lote na trava", "        IAferiFounderLock(token.founderLock()).register();\n", ""],
  [VAULT, "desempenho: a conta marca a data", "        _hurdleUpdatedAt = block.timestamp;\n    }\n\n    function _onlyAuditorOrAdmin", "    }\n\n    function _onlyAuditorOrAdmin"],
  // ─── cofre: administração ───────────────────────────────────────────────────────────────────
  [VAULT, "cofre: administrador não tira o caixa", "asset == usdt ? cash() + _uncollectedRefunds()", "asset == usdt ? _uncollectedRefunds()"],
  [VAULT, "cofre: administrador não tira reembolso pendente", "asset == usdt ? cash() + _uncollectedRefunds()", "asset == usdt ? cash()"],
  [VAULT, "cofre: administrador não tira cotas", ": _positions[_offeringOf[address(asset)]].cotas;", ": 0;"],
  [VAULT, "cofre: taxa de saída de até 10 %", "r.exitFeeBps > 1_000 || ", ""],
  [VAULT, "cofre: janela de resgate de pelo menos 1 %", "r.redemptionCapBps < 100 || ", ""],
  [VAULT, "cofre: taxa de desempenho de até 30 %", "r.performanceFeeBps > 3_000 || ", ""],

  // ─── venda: faixas e rodadas ────────────────────────────────────────────────────────────────
  [SALE, "venda: ágio de até 30 %", " || t.premiumBps > MAX_PREMIUM_BPS", ""],
  [SALE, "venda: quem chega depois não paga menos ágio", "t.premiumBps < tiers_[i - 1].premiumBps || ", ""],
  [SALE, "venda: exigência de valor nunca cai", " || t.minSharePrice < tiers_[i - 1].minSharePrice", ""],
  [SALE, "venda: a meta existe", " || c.minTargetBps == 0", ""],
  [SALE, "venda: a meta cabe na rodada", "|| c.minTargetBps > BPS ", ""],
  [SALE, "venda: intervalo cobre o prazo de desistência", " || c.minRoundInterval <= c.withdrawalWindow", ""],
  [SALE, "venda: intervalo maior, nunca igual, ao prazo de desistência", "c.minRoundInterval <= c.withdrawalWindow", "c.minRoundInterval < c.withdrawalWindow"],
  [SALE, "venda: só o gestor abre", "function openRound(uint256 tokens) external onlyRole(MANAGER_ROLE) returns", "function openRound(uint256 tokens) external returns"],
  [SALE, "venda: uma rodada por vez", "if (last.closedAt == 0) revert RoundAlreadyOpen();", ""],
  [SALE, "venda: acabou a tabela, acabou a venda", "if (index == _tiers.length) revert SaleFinished();", ""],
  [SALE, "venda: intervalo entre rodadas", "if (block.timestamp < opensAt) revert RoundTooSoon(opensAt);", ""],
  [SALE, "venda: abrir a seguinte fixa o resultado da anterior", "if (index != last.tier || offered != last.offeredBefore) last.confirmed = true;", ""],
  [SALE, "venda: reabrir não transforma falha em sucesso", "if (index != last.tier || offered != last.offeredBefore) last.confirmed = true;", "last.confirmed = true;"],
  [SALE, "venda: outra rodada da mesma faixa também fixa o resultado da anterior", "if (index != last.tier || offered != last.offeredBefore) last.confirmed = true;", "if (index != last.tier) last.confirmed = true;"],
  [SALE, "venda: rodada espera o cofre render", "if (sharePrice < t.minSharePrice) revert SharePriceTooLow(sharePrice, t.minSharePrice);", ""],
  [SALE, "venda: só o gestor fecha antes da hora", "block.timestamp <= deadline && !hasRole(MANAGER_ROLE, msg.sender)", "false"],
  [SALE, "venda: rodada vencida qualquer um fecha", "block.timestamp <= deadline && !hasRole(MANAGER_ROLE, msg.sender)", "!hasRole(MANAGER_ROLE, msg.sender)"],
  [SALE, "venda: fechar tarde conta o prazo, não o dia", "o.closedAt = uint64(Math.min(block.timestamp, deadline));", "o.closedAt = uint64(block.timestamp);"],
  [SALE, "venda: rodada vencida está encerrada", "return block.timestamp > deadline ? deadline : 0;", "return 0;"],
  [SALE, "venda: rodada fechada está encerrada", "        if (o.closedAt != 0) return o.closedAt;\n", ""],
  [SALE, "venda: só a venda do token abre", "if (token.sale() != address(this)) revert NotTheProgramSale();", ""],
  [SALE, "venda: só com o cofre semeado", "if (needed == 0) revert NotSeeded();", ""],
  [SALE, "venda: a tabela inteira cabe no teto", "if (needed > token.maxSupply()) revert ScheduleExceedsCap(needed, token.maxSupply());", ""],
  [SALE, "venda: a conta do teto inclui o fundador", "        needed += vault.performanceCap();\n", ""],
  // ─── venda: tamanho da rodada ───────────────────────────────────────────────────────────────
  [SALE, "oferta: o pedaço mínimo existe", " || c.minOfferBps == 0", ""],
  [SALE, "oferta: o pedaço mínimo cabe na faixa", " || c.minOfferBps > BPS", ""],
  [SALE, "oferta: nenhuma rodada pequena demais", "tokens < minimum || tokens > left", "tokens > left"],
  [SALE, "oferta: nunca passa do que a faixa ainda tem", " || tokens > left", ""],
  [SALE, "oferta: o resto também dá uma rodada", " || left - tokens < minimum", ""],
  [SALE, "oferta: tudo o que resta sempre pode ser oferecido", "if (tokens != left && (tokens < minimum || tokens > left || left - tokens < minimum)) {", "if (tokens < minimum || tokens > left || left - tokens < minimum) {"],
  [SALE, "oferta: a sobra de rodada que valeu não volta para a faixa", "        offered += last.tokens;", "        offered += last.sold;"],
  [SALE, "oferta: soma as rodadas anteriores da faixa", "offeredBefore: offered.toUint128()", "offeredBefore: 0"],
  [SALE, "oferta: meta sobre o que foi oferecido", "return (_openings[id].tokens * minTargetBps) / BPS;", "return (_tiers[_openings[id].tier].tokens * minTargetBps) / BPS;"],
  [SALE, "oferta: limite por carteira sobre o que foi oferecido", "Math.mulDiv(_openings[id].tokens, maxWalletBps, BPS)", "Math.mulDiv(_tiers[_openings[id].tier].tokens, maxWalletBps, BPS)"],
  [SALE, "oferta: não vende mais do que a rodada ofereceu", "return o.tokens - o.sold;", "return _tiers[o.tier].tokens - o.sold;"],
  [SALE, "oferta: todas as rodadas da primeira faixa são de pioneiros", "token.mint(buyer, tokens, o.tier == 0);", "token.mint(buyer, tokens, p.opening == 0);"],
  // ─── venda: meta ────────────────────────────────────────────────────────────────────────────
  [SALE, "meta: sem ela a rodada falha", "if (!reached) return OpeningState.Failed;", ""],
  [SALE, "meta: espera o último prazo de desistência", "return block.timestamp > end + withdrawalWindow ? OpeningState.Succeeded : OpeningState.Confirming;", "return OpeningState.Succeeded;"],
  [SALE, "meta: nada é entregue com a rodada aberta", "if (deliverOnTarget && reached) return OpeningState.Succeeded;", "if (reached) return OpeningState.Succeeded;"],
  [SALE, "meta: a primeira entrega fixa o resultado", "        o.confirmed = true;\n", ""],
  [SALE, "meta: rodada que falhou devolve o dinheiro", "if (state == OpeningState.Failed) return _refund(id, p, Status.Refunded);", ""],
  [SALE, "meta: só entrega rodada confirmada", "if (state != OpeningState.Succeeded) revert RoundNotConfirmed();", ""],
  [SALE, "meta: a tabela só avança se a rodada valeu", "if (_endedAt(last) == 0 || stateOf(n - 1) != OpeningState.Succeeded) return (index, offered);", "if (_endedAt(last) == 0) return (index, offered);"],
  [SALE, "meta: a tabela só avança com a rodada fechada", "if (_endedAt(last) == 0 || stateOf(n - 1) != OpeningState.Succeeded) return (index, offered);", "if (stateOf(n - 1) != OpeningState.Succeeded) return (index, offered);"],
  // ─── venda: compra ──────────────────────────────────────────────────────────────────────────
  [SALE, "venda: preço fixo do começo ao fim da rodada", "total = _cost(tokens, _openings[_openings.length - 1].price);", "total = _cost(tokens, _withPremium(vault.costOf(ONE_TOKEN), currentTier()));"],
  [SALE, "venda: preço vencido não vende", "if (toVault > cost) revert PriceOutdated();", ""],
  [SALE, "venda: custo arredonda para cima", "return Math.mulDiv(tokens, price, ONE_TOKEN, Math.Rounding.Ceil);", "return Math.mulDiv(tokens, price, ONE_TOKEN);"],
  [SALE, "venda: exige cadastro", "if (!registry.isVerified(msg.sender)) revert NotVerified(msg.sender);", ""],
  [SALE, "venda: quem desistiu espera a próxima rodada", "if (_cancelledIn[current][msg.sender]) revert CancelledThisRound();", ""],
  [SALE, "venda: não vende mais do que a rodada tem", "if (tokens > available) revert NotEnoughTokens(tokens, available);", ""],
  [SALE, "venda: compra mínima", "if (tokens < minPurchase && tokens != available) revert BelowMinimum(tokens, minPurchase);", ""],
  [SALE, "venda: o fim da rodada pode ser menor que o mínimo", "tokens < minPurchase && tokens != available", "tokens < minPurchase"],
  [SALE, "venda: limite por carteira", "if (tokens > room) revert WalletLimitExceeded(tokens, room);", ""],
  [SALE, "venda: limite por carteira soma as compras", "        _walletTokens[current][msg.sender] += tokens;\n", ""],
  [SALE, "venda: não vende de graça", "if (cost == 0) revert ZeroAmount();", ""],
  [SALE, "venda: preço máximo pedido", "if (cost > maxCost) revert SlippageExceeded(cost, maxCost);", ""],
  [SALE, "venda: confere o que chegou", "if (received != cost) revert TransferAmountMismatch(cost, received);", ""],
  [SALE, "venda: pausa vale para compras", "external nonReentrant whenNotPaused returns (uint256 id) {", "external nonReentrant returns (uint256 id) {"],
  [SALE, "venda: administrador não toca a custódia", "if (amount > surplus) revert InsufficientSurplus(amount, surplus);", ""],
  // ─── venda: desistência ─────────────────────────────────────────────────────────────────────
  [SALE, "desistência: só o dono da compra", "if (p.buyer != msg.sender) revert NotYourPurchase();", ""],
  [SALE, "desistência: uma vez só", "revert NotYourPurchase();\n        if (p.status != Status.Pending) revert NotPending();\n", "revert NotYourPurchase();\n"],
  [SALE, "desistência: prazo", "            revert CancelWindowClosed(until);\n", ""],
  [SALE, "desistência: também com a entrega parada", " && !deliveryPaused(p.opening)", ""],
  [SALE, "desistência: proteção se ninguém liquidar", "block.timestamp > until && block.timestamp <= _lastDelivery(p.opening)", "block.timestamp > until"],
  [SALE, "desistência: a proteção conta do fechamento", "uint256 end = o.closedAt == 0 ? o.openedAt + maxRoundDuration : o.closedAt;", "uint256 end = o.openedAt + maxRoundDuration;"],
  [SALE, "desistência: a proteção não depende de alguém fechar", "uint256 end = o.closedAt == 0 ? o.openedAt + maxRoundDuration : o.closedAt;", "uint256 end = o.closedAt == 0 ? type(uint64).max : o.closedAt;"],
  [SALE, "desistência: zera o espaço da carteira na rodada", "if (_cancelledIn[id][buyer]) return 0;", ""],
  [SALE, "desistência: marca a carteira", "        _cancelledIn[p.opening][msg.sender] = true;\n", ""],
  [SALE, "devolução: libera os tokens", "        _openings[p.opening].sold -= p.tokens;\n", ""],
  [SALE, "devolução: baixa a custódia", "        escrowed -= amount;\n", ""],
  [SALE, "devolução: uma vez só", "        p.status = reason;\n", ""],
  // ─── venda: entrega ─────────────────────────────────────────────────────────────────────────
  [SALE, "entrega: só depois do prazo da compra", "if (block.timestamp <= until) revert StillCancellable(until);", ""],
  [SALE, "entrega: uma vez só", "        p.status = Status.Settled;\n", ""],
  [SALE, "entrega: nunca dilui (entrega menos tokens)", "            tokens = affordable;\n", ""],
  [SALE, "entrega: sobra do VPT alto volta à rodada", "            o.sold -= uint128(tokens - affordable);\n", ""],
  [SALE, "entrega: paga o menor dos dois preços", "uint256 due = Math.min(paid, _cost(tokens, _withPremium(unit, o.tier)));", "uint256 due = paid;"],
  [SALE, "entrega: para com o cofre caído", "if (_priceDropped(p.opening, unit)) {", "if (false) {"],
  [SALE, "entrega: espera o cofre voltar antes de devolver", "if (block.timestamp <= _lastDelivery(p.opening)) revert SharePriceDropped();", ""],
  [SALE, "entrega: queda de até 3 % passa", "o.price * (BPS - MAX_PRICE_DROP_BPS)", "o.price * BPS"],
  [SALE, "entrega em lote: pula o que já foi concluído", "if (_purchases[ids[i]].status == Status.Pending) _settle(ids[i]);", "_settle(ids[i]);"],
  [SALE, "ágio: tesouraria bloqueada não para a entrega", "if (premium > 0 && !usdt.trySafeTransfer(treasury, premium)) premiumOwed += premium;", "if (premium > 0) usdt.safeTransfer(treasury, premium);"],
  [SALE, "ágio: o que não foi pago fica anotado", "if (premium > 0 && !usdt.trySafeTransfer(treasury, premium)) premiumOwed += premium;", "if (premium > 0) usdt.trySafeTransfer(treasury, premium);"],
  [SALE, "ágio retido: só o administrador saca", "function withdrawPremium(address to) external onlyRole(DEFAULT_ADMIN_ROLE) nonReentrant {", "function withdrawPremium(address to) external nonReentrant {"],
  [SALE, "ágio retido: não sai duas vezes", "        premiumOwed = 0;\n", ""],
  [SALE, "ágio retido: não é sobra", " - escrowed - premiumOwed;", " - escrowed;"],
  [SALE, "entrega: só a primeira faixa é pioneira", "token.mint(buyer, tokens, o.tier == 0);", "token.mint(buyer, tokens, true);"],
  [SALE, "entrega: devolve a diferença", "        if (refunded > 0) usdt.safeTransfer(buyer, refunded);\n", ""],
  [SALE, "lista do que concluir: respeita os prazos", "if (state != OpeningState.Succeeded || block.timestamp <= p.boughtAt + withdrawalWindow) break;", ""],
  [SALE, "lista do que concluir: deixa de fora a entrega parada", "if (_priceDropped(p.opening, unit) && block.timestamp <= _lastDelivery(p.opening)) continue;", ""],
  [SALE, "lista do que concluir: a parada não esconde as outras", "if (_priceDropped(p.opening, unit) && block.timestamp <= _lastDelivery(p.opening)) continue;", "if (_priceDropped(p.opening, unit) && block.timestamp <= _lastDelivery(p.opening)) break;"],
  [SALE, "lista do que concluir: pula o que já foi", "            if (p.status != Status.Pending) continue;\n", ""],

  // ─── trava do fundador ──────────────────────────────────────────────────────────────────────
  [LOCK, "trava: carência", "else if (elapsed >= cliff) amount", "else amount"],
  [LOCK, "trava: lote nunca paga mais que ele mesmo", "if (elapsed >= duration) amount += b.tokens;\n            else if", "if"],
  [LOCK, "trava: desconta o que já saiu", "        amount -= released;\n", ""],
  [LOCK, "trava: registro lembra do que já saiu", "token.balanceOf(address(this)) + released - _registered", "token.balanceOf(address(this)) - _registered"],
  [LOCK, "trava: sem lote vazio", "        if (arrived == 0) return;\n", ""],
  [LOCK, "trava: só o cofre registra lote", "        if (msg.sender != token.vault()) revert OnlyVault();\n", ""],
  [LOCK, "trava: prazo maior que zero", "duration_ == 0 || ", ""],
  [LOCK, "trava: carência cabe no prazo", " || cliff_ > duration_", ""],

  // ─── cotas de usina ─────────────────────────────────────────────────────────────────────────
  [PLANT, "usina: contrato não é recuperado", " || lostWallet.code.length > 23", ""],
  [PLANT, "usina: carteira delegada ainda pode ser recuperada", "lostWallet.code.length > 23", "lostWallet.code.length > 0"],

  // ─── repasse da receita ─────────────────────────────────────────────────────────────────────
  [ROUTER, "repasse: só o operador", "        onlyRole(OPERATOR_ROLE)\n", ""],
  [ROUTER, "repasse: receita maior que zero", "if (gross == 0) revert ZeroAmount();", ""],
  [ROUTER, "repasse: usina paga em USDT", "if (plant.payoutToken() != usdt) revert InvalidPlant();", ""],
  [ROUTER, "repasse: líquido mais taxa cabem na receita", "if (net + fee > gross) revert NetExceedsGross(net + fee, gross);", ""],
  [ROUTER, "repasse: bônus tem prazo", "block.timestamp < pioneerEnd && ", ""],
  [ROUTER, "repasse: sem pioneiros a taxa é da Aferi", " && token.totalPioneerPoints() > 0", ""],
  [ROUTER, "repasse: bônus sai de dentro da taxa", "usdt.safeTransfer(treasury, fee - toPioneers);", "usdt.safeTransfer(treasury, fee);"],
  [ROUTER, "repasse: taxa de até 20 %", "feeBps_ > MAX_FEE_BPS || ", ""],
  [ROUTER, "repasse: bônus nunca maior que a taxa", " || pioneerBps_ > feeBps_", ""],
];

const filter = new RegExp(arg("so", ""), "i");
const queue = MUTATIONS.filter(([, name]) => filter.test(name));
const workers = Math.min(Number(arg("processos", "3")), queue.length || 1);
const source = (dir, contract) => join(dir, "src", contract === PLANT ? "" : "aferi", `${contract}.sol`);

// a lista precisa casar com o código atual, uma vez cada trecho
for (const [contract, name, from] of queue) {
  const count = readFileSync(source(ROOT, contract), "utf8").split(from).length - 1;
  if (count !== 1) throw new Error(`"${name}": o trecho aparece ${count} vezes em ${contract}.sol (esperado: 1)`);
}

function workdir() {
  const dir = mkdtempSync(join(tmpdir(), "aferi-mutacao-"));
  for (const entry of ["src", "test", "config", "scripts", "hardhat.config.ts", "package.json", "tsconfig.json"]) {
    cpSync(join(ROOT, entry), join(dir, entry), { recursive: true });
  }
  for (const entry of ["artifacts", "cache"]) cpSync(join(ROOT, entry), join(dir, entry), { recursive: true });
  symlinkSync(join(ROOT, "node_modules"), join(dir, "node_modules"));
  // sem gerar tipos a cada compilação: os testes só usam os tipos na checagem do TypeScript
  const config = join(dir, "hardhat.config.ts");
  writeFileSync(config, readFileSync(config, "utf8").replace(/typechain:\s*\{/, "typechain: { dontOverrideCompile: true,"));
  return dir;
}

function run(dir, tests) {
  return new Promise((done) => {
    const files = tests.map((t) => `test/${t}.test.ts`);
    const child = spawn("node_modules/.bin/hardhat", ["test", "--bail", ...files], {
      cwd: dir,
      env: { ...process.env, TS_NODE_TRANSPILE_ONLY: "1", FORCE_COLOR: "0" },
    });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => done({ code, out }));
  });
}

const survivors = [];
const broken = [];
let finished = 0;

async function worker() {
  const dir = workdir();
  try {
    for (let m = queue.shift(); m; m = queue.shift()) {
      const [contract, name, from, to] = m;
      const file = source(dir, contract);
      const original = readFileSync(file, "utf8");
      writeFileSync(file, original.replace(from, () => to));
      const { code, out } = await run(dir, TESTS[contract]);
      writeFileSync(file, original);
      finished++;
      const failing = /^\s+\d+ failing/m.test(out);
      if (code === 0) survivors.push(name);
      else if (!failing) broken.push(`${name}\n${out.slice(-1500)}`);
      console.log(`${code === 0 ? "✘ NINGUÉM RECLAMOU" : failing ? "✔ pego" : "? não compilou"}  ${name}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const total = queue.length;
await Promise.all(Array.from({ length: workers }, worker));
console.log(`\n${finished} de ${total} sabotagens testadas; ${survivors.length} sem teste; ${broken.length} não compilaram.`);
if (survivors.length) console.log(`Sem teste:\n  - ${survivors.join("\n  - ")}`);
if (broken.length) console.log(`Não compilaram:\n${broken.join("\n---\n")}`);
process.exit(survivors.length || broken.length ? 1 : 0);
