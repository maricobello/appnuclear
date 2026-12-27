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
/** Testes que cada contrato precisa convencer, do mais direto ao mais indireto. */
const TESTS = {
  [TOKEN]: [TOKEN, SALE],
  [BONUS]: [TOKEN, ROUTER],
  [VAULT]: [VAULT, SALE],
  [SALE]: [SALE],
  [ROUTER]: [ROUTER],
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
  [VAULT, "cofre: preço de emissão arredonda a favor do cofre", ": Math.mulDiv(tokens, totalAssets(), supply, Math.Rounding.Ceil);", ": Math.mulDiv(tokens, totalAssets(), supply);"],
  [VAULT, "cofre: taxa de saída arredonda a favor do cofre", "fee = Math.mulDiv(gross, exitFeeBps, BPS, Math.Rounding.Ceil);", "fee = Math.mulDiv(gross, exitFeeBps, BPS);"],
  [VAULT, "cofre: oferta em andamento vale o que foi pago", "if (!offering.finalized()) return cost;", "if (!offering.finalized()) return 0;"],
  [VAULT, "cofre: amortiza", "uint256 remaining = Math.saturatingSub(amortizationPeriod, elapsed);", "uint256 remaining = amortizationPeriod;"],
  [VAULT, "cofre: perda de cotas aparece no valor", "if (held < cotas) cost = Math.mulDiv(cost, held, cotas);", ""],
  [VAULT, "cofre: vale igual antes da entrega das cotas", "if (!settled) held += committed;", ""],
  [VAULT, "cofre: receita creditada conta na hora", "return book + p.plant.claimable(address(this));", "return book;"],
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
  [VAULT, "cofre: só o gestor compra", "uint256 cotas) external onlyRole(MANAGER_ROLE) nonReentrant {", "uint256 cotas) external nonReentrant {"],
  [VAULT, "cofre: não reforça usina baixada", "if (p.cotas != 0 && p.appraisalBps != BPS) revert PositionImpaired();", ""],
  [VAULT, "cofre: máximo por usina", "if (newCost > maxCost) revert PlantLimitExceeded(newCost, maxCost);", ""],
  [VAULT, "cofre: máximo por usina soma as compras", "uint256 newCost = p.cost + cost;", "uint256 newCost = cost;"],
  [VAULT, "cofre: máximo de cada oferta", "if (newCotas > maxCotas) revert OfferingLimitExceeded(newCotas, maxCotas);", ""],
  [VAULT, "cofre: colchão em USDT", "if (cash < cost + minCash) revert CashCushionBreached(cash > cost ? cash - cost : 0, minCash);", ""],
  [VAULT, "cofre: número máximo de usinas", "if (_offerings.length == MAX_POSITIONS) revert TooManyPositions();", ""],
  [VAULT, "cofre: oferta cobra o preço anunciado", "if (spent != cost) revert TransferAmountMismatch(cost, spent);", ""],
  [VAULT, "cofre: recolher conta o reembolso que terceiros pediram", "if (paid > 0) offering.refund();", "offering.refund();"],
  [VAULT, "cofre: reembolso que não chegou não vira caixa", "if (balance < cash) revert TransferAmountMismatch(cash, balance);", ""],
  [VAULT, "cofre: só o auditor avalia", "bytes32 reportHash) external onlyRole(AUDITOR_ROLE) {", "bytes32 reportHash) external {"],
  [VAULT, "cofre: avaliação nunca acima do custo", "if (bps > BPS) revert InvalidAppraisal();", ""],
  [VAULT, "cofre: avaliação exige relatório", "if (reportHash == bytes32(0)) revert MissingReport();", ""],
  [VAULT, "cofre: avaliação parcial só com a oferta encerrada", "if (bps != 0 && bps != BPS && !offering.finalized()) revert OfferingStillOpen();", ""],
  // ─── cofre: resgate ─────────────────────────────────────────────────────────────────────────
  [VAULT, "resgate: exige cadastro", "if (!registry.isVerified(msg.sender)) revert NotVerified(msg.sender);", ""],
  [VAULT, "resgate: respeita a pausa", "if (block.timestamp < redemptionsPausedUntil) revert RedemptionsPaused(redemptionsPausedUntil);", ""],
  [VAULT, "resgate: valor mínimo pedido", "if (amount < minUsdt) revert SlippageExceeded(amount, minUsdt);", ""],
  [VAULT, "resgate: não paga além do caixa", "if (amount > cash) revert InsufficientCash(amount, cash);", ""],
  [VAULT, "resgate: limite por janela", "if (tokens > available) revert RedemptionCapExceeded(tokens, available);", ""],
  [VAULT, "resgate: a janela acumula", "        _windowUsed += tokens;\n", ""],
  [VAULT, "resgate: a janela nova zera", "            _windowUsed = 0;\n", ""],
  [VAULT, "resgate: queima os tokens", "        token.burn(msg.sender, tokens);\n", ""],
  [VAULT, "resgate: taxa de saída não vira rendimento", "Math.mulDiv(hurdle, tokens, supply) + fee;", "Math.mulDiv(hurdle, tokens, supply);"],
  [VAULT, "resgate: o piso sai junto com os tokens", "hurdle - Math.mulDiv(hurdle, tokens, supply) + fee;", "hurdle + fee;"],
  [VAULT, "pausa: só auditor ou administrador", "if (!hasRole(AUDITOR_ROLE, msg.sender) && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) revert NotAllowed();", ""],
  [VAULT, "pausa: não se repete", "if (block.timestamp < nextPauseAt) revert PauseNotAvailable(nextPauseAt);", ""],
  // ─── cofre: desempenho ──────────────────────────────────────────────────────────────────────
  [VAULT, "desempenho: intervalo mínimo", "if (block.timestamp < nextAt) revert PerformanceTooSoon(nextAt);", ""],
  [VAULT, "desempenho: teto do fundador", "performanceFeeBps, BPS);\n        minted = Math.min(Math.mulDiv(fee, token.totalSupply(), assets - fee), room);", "performanceFeeBps, BPS);\n        minted = Math.mulDiv(fee, token.totalSupply(), assets - fee);"],
  [VAULT, "desempenho: só acima do piso", "uint256 fee = Math.mulDiv(assets - hurdle, performanceFeeBps, BPS);", "uint256 fee = Math.mulDiv(assets, performanceFeeBps, BPS);"],
  [VAULT, "desempenho: recomeça do novo patamar", "        _hurdleBasis = assets;\n", ""],
  [VAULT, "desempenho: dinheiro novo não é rendimento", "_hurdleBasis = _accrueHurdle() + amount;", "_accrueHurdle();"],
  [VAULT, "desempenho: o piso sobe com o tempo", "return _hurdleBasis + Math.mulDiv(_hurdleBasis, hurdleBps * elapsed, BPS * yearLength);", "return _hurdleBasis;"],
  [VAULT, "desempenho: a conta marca a data", "        _hurdleUpdatedAt = block.timestamp;\n    }\n\n    function _onlyAuditorOrAdmin", "    }\n\n    function _onlyAuditorOrAdmin"],
  // ─── cofre: administração ───────────────────────────────────────────────────────────────────
  [VAULT, "cofre: administrador não tira o caixa", "asset == usdt ? cash + _uncollectedRefunds()", "asset == usdt ? _uncollectedRefunds()"],
  [VAULT, "cofre: administrador não tira reembolso pendente", "asset == usdt ? cash + _uncollectedRefunds()", "asset == usdt ? cash"],
  [VAULT, "cofre: administrador não tira cotas", ": _positions[_offeringOf[address(asset)]].cotas;", ": 0;"],
  [VAULT, "cofre: taxa de saída de até 10 %", "r.exitFeeBps > 1_000 || ", ""],
  [VAULT, "cofre: janela de resgate de pelo menos 1 %", "r.redemptionCapBps < 100 || ", ""],
  [VAULT, "cofre: taxa de desempenho de até 30 %", "r.performanceFeeBps > 3_000 || ", ""],

  // ─── venda ──────────────────────────────────────────────────────────────────────────────────
  [SALE, "venda: ágio de até 30 %", " || r.premiumBps > MAX_PREMIUM_BPS", ""],
  [SALE, "venda: quem chega depois não paga menos ágio", "r.premiumBps < rounds_[i - 1].premiumBps || ", ""],
  [SALE, "venda: exigência de valor nunca cai", " || r.minSharePrice < rounds_[i - 1].minSharePrice", ""],
  [SALE, "venda: só o gestor abre", "function openRound() external onlyRole(MANAGER_ROLE) {", "function openRound() external {"],
  [SALE, "venda: uma rodada por vez", "if (isOpen) revert RoundAlreadyOpen();", ""],
  [SALE, "venda: intervalo entre rodadas", "if (block.timestamp < opensAt) revert RoundTooSoon(opensAt);", ""],
  [SALE, "venda: rodada espera o cofre render", "if (price < r.minSharePrice) revert SharePriceTooLow(price, r.minSharePrice);", ""],
  [SALE, "venda: ninguém fecha a rodada de graça", "deliveredIn[index] < total && ", "soldIn[index] < total && "],
  [SALE, "venda: só o gestor fecha antes da hora", " && !hasRole(MANAGER_ROLE, msg.sender)) {", " && false) {"],
  [SALE, "venda: rodada vencida qualquer um fecha", "if (!_expired() && deliveredIn", "if (deliveredIn"],
  [SALE, "venda: rodada vencida não vende", "if (!isOpen || _expired()) revert RoundNotOpen();", "if (!isOpen) revert RoundNotOpen();"],
  [SALE, "venda: exige cadastro", "if (!registry.isVerified(msg.sender)) revert NotVerified(msg.sender);", ""],
  [SALE, "venda: quem desistiu espera a próxima rodada", "if (_cancelledIn[index][msg.sender]) revert CancelledThisRound();", ""],
  [SALE, "venda: não vende mais do que a rodada tem", "if (tokens > available) revert NotEnoughTokens(tokens, available);", ""],
  [SALE, "venda: compra mínima", "if (tokens < minPurchase && tokens != available) revert BelowMinimum(tokens, minPurchase);", ""],
  [SALE, "venda: o fim da rodada pode ser menor que o mínimo", "tokens < minPurchase && tokens != available", "tokens < minPurchase"],
  [SALE, "venda: limite por carteira", "if (tokens > room) revert WalletLimitExceeded(tokens, room);", ""],
  [SALE, "venda: limite por carteira soma as compras", "        _walletTokens[index][msg.sender] += tokens;\n", ""],
  [SALE, "venda: não entrega de graça", "if (cost == 0) revert ZeroAmount();", ""],
  [SALE, "venda: preço máximo pedido", "if (cost > maxCost) revert SlippageExceeded(cost, maxCost);", ""],
  [SALE, "venda: confere o que chegou", "if (received != cost) revert TransferAmountMismatch(cost, received);", ""],
  [SALE, "venda: pausa vale para compras", "external nonReentrant whenNotPaused returns (uint256 id) {", "external nonReentrant returns (uint256 id) {"],
  [SALE, "desistência: só o dono da compra", "if (p.buyer != msg.sender) revert NotYourPurchase();", ""],
  [SALE, "desistência: uma vez só", "        if (p.status != Status.Pending) revert NotPending();\n        uint256 until = uint256(p.boughtAt) + withdrawalWindow;\n        if (block.timestamp > until &&", "        uint256 until = uint256(p.boughtAt) + withdrawalWindow;\n        if (block.timestamp > until &&"],
  [SALE, "desistência: prazo", "if (block.timestamp > until && block.timestamp <= until + SETTLEMENT_GRACE) revert CancelWindowClosed(until);", ""],
  [SALE, "desistência: proteção se ninguém liquidar", "if (block.timestamp > until && block.timestamp <= until + SETTLEMENT_GRACE)", "if (block.timestamp > until)"],
  [SALE, "desistência: libera os tokens", "        soldIn[p.round] -= p.tokens;\n", ""],
  [SALE, "desistência: zera o espaço da carteira na rodada", "if (!isOpen || _cancelledIn[currentRound][buyer]) return 0;", "if (!isOpen) return 0;"],
  [SALE, "desistência: marca a carteira", "        _cancelledIn[p.round][msg.sender] = true;\n", ""],
  [SALE, "desistência: baixa a custódia", "        escrowed -= refunded;\n", ""],
  [SALE, "liquidação: só depois do prazo", "if (block.timestamp <= until) revert StillCancellable(until);", ""],
  [SALE, "liquidação: uma vez só", "        if (p.status != Status.Pending) revert NotPending();\n        uint256 until = uint256(p.boughtAt) + withdrawalWindow;\n        if (block.timestamp <= until)", "        uint256 until = uint256(p.boughtAt) + withdrawalWindow;\n        if (block.timestamp <= until)"],
  [SALE, "liquidação: nunca dilui (entrega menos tokens)", "            tokens = affordable;\n", ""],
  [SALE, "liquidação: sobra do VPT alto volta à rodada", "            soldIn[index] -= tokens - affordable;\n", ""],
  [SALE, "liquidação: paga o menor dos dois preços", "uint256 due = Math.min(paid, _withPremium(toVault, index));", "uint256 due = paid;"],
  [SALE, "liquidação: marca o que foi entregue", "        deliveredIn[index] += tokens;\n", ""],
  [SALE, "liquidação: só a primeira rodada é pioneira", "token.mint(buyer, tokens, index == 0);", "token.mint(buyer, tokens, true);"],
  [SALE, "liquidação: devolve a diferença", "        if (refunded > 0) usdt.safeTransfer(buyer, refunded);\n", ""],
  [SALE, "venda: lista do que liquidar respeita o prazo", "if (block.timestamp <= uint256(p.boughtAt) + withdrawalWindow) break;", ""],
  [SALE, "venda: lista do que liquidar pula o que já foi", "if (p.status == Status.Pending) ids[found++] = id;", "ids[found++] = id;"],
  [SALE, "venda: administrador não toca a custódia", "if (amount > surplus) revert InsufficientSurplus(amount, surplus);", ""],
  [SALE, "venda: só a venda do token abre", "if (token.sale() != address(this)) revert NotTheProgramSale();", ""],
  [SALE, "venda: só com o cofre semeado", "if (needed == 0) revert NotSeeded();", ""],
  [SALE, "venda: a tabela inteira cabe no teto", "if (needed > token.maxSupply()) revert ScheduleExceedsCap(needed, token.maxSupply());", ""],
  [SALE, "venda: a conta do teto inclui o fundador", "        needed += vault.performanceCap();\n", ""],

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
const source = (dir, contract) => join(dir, "src", "aferi", `${contract}.sol`);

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
    const files = tests.map((t) => `test/aferi/${t}.test.ts`);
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
