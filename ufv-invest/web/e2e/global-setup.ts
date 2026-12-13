import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { getAddress, type Address } from "viem";
import { roles, identityRegistryAbi } from "../src/lib/web3/abi";
import { Chain, rpc } from "./support/chain";
import { ACCOUNT, CONTRACTS_DIR, E2E_HARDHAT_CONFIG, TMP_DIR, WEB_DIR, writeState, type Deployments, type E2EState } from "./support/env";

/**
 * Prepara o ambiente dos testes de ponta a ponta:
 *  1. nó Hardhat local com HARDHAT_CHAIN_ID=97 (se passa pela BSC testnet);
 *  2. Multicall3 no endereço canônico (hardhat_setCode), como na BSC real;
 *  3. deploy completo com contracts/scripts/deploy.ts (as 6 ofertas do config/plants.json, com datas
 *     relativas ao relógio do nó), admin final = conta 1 (transferência de admin pendente, como na
 *     testnet), endereços gravados num arquivo temporário — o src/data/deployments.json versionado
 *     não é tocado;
 *  4. build + `next start` apontando para o nó (NEXT_PUBLIC_E2E_DEPLOYMENTS: ponto de injeção que só
 *     vale com RPC de loopback na testnet — ver src/lib/web3/deployments.ts);
 *  5. relayer de KYC (chave derivada do SESSION_SECRET de teste) com COMPLIANCE_ROLE e saldo;
 *  6. snapshot do nó: cada teste volta a ele.
 *
 * Variáveis: E2E_RPC_PORT (18545), E2E_WEB_PORT (13100), E2E_SKIP_BUILD=1 (reaproveita o .next de
 * um build E2E anterior com as mesmas portas), E2E_KEEP=1 (não derruba nó/servidor no final).
 */
const children: ChildProcess[] = [];

async function freePort(preferred: number): Promise<number> {
  for (let p = preferred; p < preferred + 50; p++) {
    const ok = await new Promise<boolean>((resolve) => {
      const s = net.createServer();
      s.once("error", () => resolve(false));
      s.listen(p, "127.0.0.1", () => s.close(() => resolve(true)));
    });
    if (ok) return p;
  }
  throw new Error(`nenhuma porta livre a partir de ${preferred}`);
}

async function waitFor(what: string, fn: () => Promise<boolean>, timeoutMs: number, proc?: ChildProcess) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (proc && proc.exitCode !== null) throw new Error(`${what}: o processo terminou (código ${proc.exitCode})`);
    if (await fn().catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${what}: não respondeu em ${timeoutMs / 1000} s`);
}

function start(name: string, cmd: string, args: string[], cwd: string, env: NodeJS.ProcessEnv): ChildProcess {
  const log = fs.openSync(path.join(TMP_DIR, `${name}.log`), "w");
  // processo líder do próprio grupo: o teardown derruba o grupo todo (npx → node → filhos)
  const p = spawn(cmd, args, { cwd, env, stdio: ["ignore", log, log], detached: true });
  children.push(p);
  return p;
}

function run(name: string, cmd: string, args: string[], cwd: string, env: NodeJS.ProcessEnv) {
  const t0 = Date.now();
  const r = spawnSync(cmd, args, { cwd, env, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  fs.writeFileSync(path.join(TMP_DIR, `${name}.log`), `${r.stdout ?? ""}\n${r.stderr ?? ""}`);
  if (r.status !== 0) throw new Error(`${name} falhou (código ${r.status}); veja e2e/.tmp/${name}.log\n${(r.stderr || r.stdout || "").slice(-3000)}`);
  console.log(`[e2e] ${name}: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}

export default async function globalSetup() {
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
  fs.mkdirSync(TMP_DIR, { recursive: true });
  try {
    await setup();
  } catch (e) {
    for (const c of children) killGroup(c.pid);
    throw e;
  }
}

function multicall3CreationCode(): string {
  const file = require.resolve("viem").replace(/_cjs[\\/]index\.js$/, "_cjs/constants/contracts.js");
  const m = /multicall3Bytecode\s*=\s*['"](0x[0-9a-fA-F]+)['"]/.exec(fs.readFileSync(file, "utf8"));
  if (!m) throw new Error(`bytecode do Multicall3 não encontrado em ${file}`);
  return m[1];
}

export function killGroup(pid?: number) {
  if (!pid) return;
  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    /* já terminou */
  }
}

async function setup() {
  const rpcPort = await freePort(Number(process.env.E2E_RPC_PORT ?? 18545));
  const webPort = await freePort(Number(process.env.E2E_WEB_PORT ?? 13100));
  const rpcUrl = `http://127.0.0.1:${rpcPort}`;
  const baseUrl = `http://localhost:${webPort}`;
  const npx = process.platform === "win32" ? "npx.cmd" : "npx";
  const contractsEnv = { ...process.env, HARDHAT_CHAIN_ID: "97", E2E_RPC_URL: rpcUrl };

  // ─── 1. nó Hardhat (chainId 97) ──────────────────────────────────────────────────────────
  const node = start("hardhat-node", npx, ["hardhat", "--config", E2E_HARDHAT_CONFIG, "node", "--hostname", "127.0.0.1", "--port", String(rpcPort)], CONTRACTS_DIR, contractsEnv);
  await waitFor("nó Hardhat", async () => (await rpc<string>(rpcUrl, "eth_chainId")) === "0x61", 90_000, node);
  const accounts = (await rpc<string[]>(rpcUrl, "eth_accounts")).map((a) => getAddress(a)) as Address[];

  // ─── 2. Multicall3 canônico ──────────────────────────────────────────────────────────────
  // o bytecode de criação do Multicall3 vem do viem (constante interna, usada nas chamadas
  // "deployless"); um eth_call de criação devolve o código de execução
  const runtime = await rpc<string>(rpcUrl, "eth_call", [{ data: multicall3CreationCode() }, "latest"]);
  if (!runtime || runtime.length < 1000) throw new Error("Multicall3: código de execução inesperado");
  await rpc(rpcUrl, "hardhat_setCode", ["0xcA11bde05977b3631167028862bE2a173976CA11", runtime]);

  // ─── 3. deploy (datas das ofertas relativas ao relógio do nó) ────────────────────────────
  const block = await rpc<{ timestamp: string }>(rpcUrl, "eth_getBlockByNumber", ["latest", false]);
  const now = Number(block.timestamp) * 1000;
  const plantsCfg = JSON.parse(fs.readFileSync(path.join(CONTRACTS_DIR, "config/plants.json"), "utf8")) as { plants: { startTime: string; endTime: string }[] };
  for (const p of plantsCfg.plants) {
    p.startTime = new Date(now - 3_600_000).toISOString();
    p.endTime = new Date(now + 30 * 86_400_000).toISOString();
  }
  const plantsFile = path.join(TMP_DIR, "plants.json");
  const webDeploymentsFile = path.join(TMP_DIR, "deployments.json");
  fs.writeFileSync(plantsFile, JSON.stringify(plantsCfg, null, 2));
  const admin = accounts[ACCOUNT.admin];
  run("deploy", npx, ["hardhat", "--config", E2E_HARDHAT_CONFIG, "run", "scripts/deploy.ts", "--network", "e2e"], CONTRACTS_DIR, {
    ...contractsEnv,
    ADMIN_ADDRESS: admin,
    PLANTS_FILE: plantsFile,
    WEB_DEPLOYMENTS_FILE: webDeploymentsFile,
    DEPLOYMENTS_RECORD_FILE: path.join(TMP_DIR, "deployments-record.json"),
    FORCE_REDEPLOY: "true",
    // um .env local de quem roda os testes não pode mudar o deploy (o dotenv não sobrescreve)
    DEPLOYER_PRIVATE_KEY: "",
    DISTRIBUTOR_ADDRESS: "",
    COMPLIANCE_ADDRESS: "",
    EXTRA_COMPLIANCE_ADDRESSES: "",
    TREASURY_ADDRESS: "",
    PAYMENT_TOKEN_ADDRESS: "",
    PLANTS: "",
    WRITE_WEB_DEPLOYMENTS: "",
  });
  const webDeployments = JSON.parse(fs.readFileSync(webDeploymentsFile, "utf8")) as { "97": Deployments };

  // ─── 4. Next (build + start) apontando para o nó ─────────────────────────────────────────
  const webEnv: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: "production",
    NEXT_TELEMETRY_DISABLED: "1",
    NEXT_PUBLIC_CHAIN_ID: "97",
    NEXT_PUBLIC_BSC_TESTNET_RPC_URL: rpcUrl,
    NEXT_PUBLIC_SITE_URL: baseUrl,
    NEXT_PUBLIC_E2E_DEPLOYMENTS: JSON.stringify(webDeployments),
    NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID: "",
    // segredo de TESTE (não é segredo real): também define a chave do relayer de KYC
    SESSION_SECRET: "e2e-session-secret-somente-para-testes-locais-0000",
    KYC_RELAYER_PRIVATE_KEY: "",
    KYC_WEBHOOK_URL: "",
    ADMIN_WALLETS: "",
  };
  const stamp = path.join(WEB_DIR, ".next/e2e-build.json");
  const stampValue = JSON.stringify({ rpcUrl, baseUrl, deployments: webDeployments });
  const reuse = process.env.E2E_SKIP_BUILD === "1" && fs.existsSync(stamp) && fs.readFileSync(stamp, "utf8") === stampValue;
  if (!reuse) {
    run("next-build", npx, ["next", "build"], WEB_DIR, webEnv);
    fs.writeFileSync(stamp, stampValue);
  } else {
    console.log("[e2e] reaproveitando o build E2E (.next)");
  }
  const web = start("next-start", npx, ["next", "start", "--port", String(webPort)], WEB_DIR, webEnv);
  await waitFor("servidor Next", async () => (await fetch(`${baseUrl}/api/auth/session`)).ok, 90_000, web);

  // ─── 5. relayer de KYC: endereço público vem do próprio site ─────────────────────────────
  const info = (await (await fetch(`${baseUrl}/api/kyc/relayer`)).json()) as { enabled: boolean; address: Address | null };
  if (!info.enabled || !info.address) throw new Error("relayer de KYC desativado no servidor E2E");
  const state: E2EState = {
    rpcUrl,
    baseUrl,
    chainId: 97,
    accounts,
    deployer: accounts[ACCOUNT.deployer],
    admin,
    relayer: info.address,
    deployments: webDeployments["97"],
    snapshot: "",
    pids: children.map((c) => c.pid!).filter(Boolean),
  };
  const chain = new Chain(state);
  // o deployer ainda é o admin do registro (a transferência para a conta 1 está pendente)
  await chain.send(state.deployer, state.deployments.identityRegistry, identityRegistryAbi, "grantRole", [roles.COMPLIANCE_ROLE, info.address]);
  await chain.setBalance(info.address, "10");

  // ─── 6. snapshot ─────────────────────────────────────────────────────────────────────────
  state.snapshot = await rpc<string>(rpcUrl, "evm_snapshot");
  fs.writeFileSync(path.join(TMP_DIR, "snapshot.txt"), state.snapshot);
  writeState(state);
  process.env.E2E_BASE_URL = baseUrl;
  console.log(`[e2e] nó ${rpcUrl} · site ${baseUrl} · ${Object.keys(state.deployments.plants).length} ofertas implantadas`);
}
