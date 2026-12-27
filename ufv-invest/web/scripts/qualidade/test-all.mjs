#!/usr/bin/env node
/**
 * Regressão completa local, em ordem, parando na primeira falha (docs/qualidade.md):
 *
 *   npm run test:all                       # tudo
 *   npm run test:all -- --de e2e           # retoma a partir de uma etapa
 *   npm run test:all -- --so lint,unit     # só as etapas indicadas
 *   npm run test:all -- --pular cf-build   # todas menos estas
 *   npm run test:all -- --listar           # mostra as etapas e sai
 *
 * Mesmas etapas da execução completa do workflow .github/workflows/regressao.yml, menos as que
 * dependem do site publicado (regressão ao vivo no espelho/Vercel: `npm run test:live`). Precisa de
 * `npm ci` em web/, ../contracts e ../testnet e do Chromium do Playwright (`npx playwright install chromium`).
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CONTRACTS = path.resolve(WEB, "../contracts");
const TESTNET = path.resolve(WEB, "../testnet");
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const npx = process.platform === "win32" ? "npx.cmd" : "npx";

/** [id, descrição, comando, argumentos, opções] — a ordem importa (os builds sobrescrevem .next/) */
const ETAPAS = [
  ["lint", "ESLint", npm, ["run", "lint"]],
  ["typecheck", "tipos (next typegen + tsc)", npm, ["run", "typecheck"]],
  ["unit", "testes unitários (vitest) com cobertura", npx, ["vitest", "run", "--coverage", "--exclude", "tests/abi-drift.test.ts"]],
  ["contracts", "contratos (Hardhat)", npm, ["test"], { cwd: CONTRACTS }],
  ["abi", "drift de ABI (front × contratos compilados)", npx, ["vitest", "run", "tests/abi-drift.test.ts"], { env: { ABI_DRIFT_REQUIRED: "1" } }],
  ["rede-tipos", "rede de teste: tipos", npm, ["run", "typecheck"], { cwd: TESTNET }],
  ["genese", "rede de teste: gênese versionada × contratos compilados", npm, ["run", "genese:conferir"], { cwd: TESTNET }],
  ["rede", "rede de teste: cadeia, RPC, torneira, robô e explorador", npm, ["test"], { cwd: TESTNET }],
  ["rede-worker", "rede de teste no motor da Cloudflare", npm, ["run", "test:worker"], { cwd: TESTNET }],
  ["e2e-rede", "navegador com a rede de teste (torneira e token)", npm, ["run", "test:rede"]],
  ["e2e", "E2E com capturas (Playwright + nó Hardhat local)", npm, ["run", "test:e2e"], { env: { E2E_SCREENSHOTS: "1" } }],
  ["cf-build", "build OpenNext para a Cloudflare (npm run cf:build)", npm, ["run", "cf:build"]],
  ["captacao", "captação de investidores no Worker (formulário, KV, e-mails, painel, exclusão)", npm, ["run", "test:worker"]],
  ["live-worker", "regressão ao vivo + acessibilidade no Worker do cf-build", npm, ["run", "test:live:worker"]],
  ["build", "build de produção (npm run build)", npm, ["run", "build"], { env: { NEXT_PUBLIC_CHAIN_ID: process.env.NEXT_PUBLIC_CHAIN_ID ?? "97" } }],
  ["live-local", "regressão ao vivo + acessibilidade contra o build local", npm, ["run", "test:live:local"]],
];
const IDS = ETAPAS.map((e) => e[0]);

function opcao(nome) {
  const i = process.argv.indexOf(nome);
  if (i < 0) return null;
  const v = process.argv[i + 1];
  if (!v || v.startsWith("--")) sair(`${nome} precisa de um valor (${IDS.join(", ")})`);
  return v.split(",").map((s) => s.trim());
}

function sair(msg) {
  console.error(`[test:all] ${msg}`);
  process.exit(2);
}

if (process.argv.includes("--listar")) {
  for (const [id, desc] of ETAPAS) console.log(`${id.padEnd(11)} ${desc}`);
  process.exit(0);
}

const de = opcao("--de");
const so = opcao("--so");
const pular = opcao("--pular");
for (const id of [...(de ?? []), ...(so ?? []), ...(pular ?? [])]) if (!IDS.includes(id)) sair(`etapa desconhecida: ${id} (use: ${IDS.join(", ")})`);

let etapas = ETAPAS;
if (de) etapas = etapas.slice(IDS.indexOf(de[0]));
if (so) etapas = etapas.filter((e) => so.includes(e[0]));
if (pular) etapas = etapas.filter((e) => !pular.includes(e[0]));
if (etapas.length === 0) sair("nenhuma etapa selecionada");
for (const [pasta, ids] of [
  [CONTRACTS, ["contracts", "abi", "genese", "rede", "rede-worker", "e2e-rede", "e2e"]],
  [TESTNET, ["rede-tipos", "genese", "rede", "rede-worker", "e2e-rede"]],
]) {
  if (etapas.some((e) => ids.includes(e[0])) && !fs.existsSync(path.join(pasta, "node_modules"))) sair(`faltam dependências: rode \`npm ci\` em ${path.relative(process.cwd(), pasta) || pasta}`);
}

const fmt = (ms) => (ms >= 60_000 ? `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s` : `${(ms / 1000).toFixed(1)} s`);
const feitas = [];
const t0 = Date.now();
for (const [id, desc, cmd, args, op = {}] of etapas) {
  console.log(`\n\x1b[1m▶ [${feitas.length + 1}/${etapas.length}] ${id}: ${desc}\x1b[0m\n  $ ${[cmd, ...args].join(" ")}${op.cwd ? `   (em ${path.relative(WEB, op.cwd)})` : ""}\n`);
  const ti = Date.now();
  const r = spawnSync(cmd, args, { cwd: op.cwd ?? WEB, stdio: "inherit", env: { ...process.env, ...op.env } });
  const ok = r.status === 0;
  feitas.push({ id, ok, ms: Date.now() - ti });
  if (!ok) break;
}

console.log("\n─── resumo ─────────────────────────────────────────");
for (const f of feitas) console.log(`  ${f.ok ? "ok   " : "FALHA"}  ${f.id.padEnd(11)} ${fmt(f.ms)}`);
for (const [id] of etapas.slice(feitas.length)) console.log(`  -      ${id.padEnd(11)} não rodou`);
const falha = feitas.find((f) => !f.ok);
console.log(`  total ${fmt(Date.now() - t0)}${falha ? ` — parou em "${falha.id}" (retome com: npm run test:all -- --de ${falha.id})` : " — tudo verde"}`);
process.exit(falha ? 1 : 0);
