#!/usr/bin/env node
/**
 * Regressão ao vivo (playwright.live.config.ts) contra um servidor LOCAL — prova a suíte e o próprio
 * código sem depender do site publicado. Dois servidores possíveis:
 *
 *   npm run build && npm run test:live:local          # `next start` com o build de .next/
 *   npm run cf:build && npm run test:live:worker      # o Worker de .open-next/, no workerd (wrangler dev)
 *   npm run test:live:local -- --grep-invert @a11y    # argumentos seguem para o Playwright
 *
 * O segundo é o pacote exato que vai para a Cloudflare, no mesmo motor de lá (sem o limite de CPU do
 * plano e sem tocar no site publicado): é a porta de saída antes de publicar (cloudflare.yml).
 *
 * - porta: LIVE_PORT (padrão 3322 ou, no Worker, 3422; se ocupada, a próxima livre);
 * - SESSION_SECRET: o do ambiente ou um aleatório só para esta execução (nunca impresso). No Worker é
 *   sempre aleatório: ele vai na linha de comando do wrangler, onde um segredo real não pode ir;
 * - o servidor é derrubado no fim (o grupo de processos inteiro), também em Ctrl+C;
 * - o log do servidor fica em test-results/ (next-start-live.log ou worker-live.log).
 */
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const npx = process.platform === "win32" ? "npx.cmd" : "npx";
const log = (m) => console.log(`[ao-vivo-local] ${m}`);
const WORKER = process.argv.includes("--worker");
const argsPlaywright = process.argv.slice(2).filter((a) => a !== "--worker");

function sair(msg) {
  console.error(`[ao-vivo-local] ${msg}`);
  process.exit(1);
}

const next = path.join(WEB, ".next");
if (WORKER) {
  if (!fs.existsSync(path.join(WEB, ".open-next/worker.js"))) sair("não há Worker em .open-next/: rode `npm run cf:build` antes.");
} else if (!fs.existsSync(path.join(next, "BUILD_ID"))) sair("não há build de produção em .next/: rode `npm run build` antes.");
else if (fs.existsSync(path.join(next, "e2e-build.json"))) sair("o .next/ atual é o build do E2E (aponta para um nó Hardhat local): rode `npm run build` antes.");
else if (fs.existsSync(path.join(next, "standalone"))) sair("o .next/ atual veio do `npm run cf:build` (saída standalone do OpenNext): rode `npm run build` antes.");

async function portaLivre(inicial) {
  for (let p = inicial; p < inicial + 50; p++) {
    const livre = await new Promise((ok) => {
      const s = net.createServer();
      s.once("error", () => ok(false));
      s.listen(p, "127.0.0.1", () => s.close(() => ok(true)));
    });
    if (livre) return p;
  }
  sair(`nenhuma porta livre a partir de ${inicial}`);
}

const porta = await portaLivre(Number(process.env.LIVE_PORT ?? (WORKER ? 3422 : 3322)));
const base = `http://localhost:${porta}`;
fs.mkdirSync(path.join(WEB, "test-results"), { recursive: true });
const arquivoLog = path.join(WEB, "test-results", WORKER ? "worker-live.log" : "next-start-live.log");
const fd = fs.openSync(arquivoLog, "w");
const aleatorio = crypto.randomBytes(32).toString("hex");
const nome = WORKER ? "Worker (wrangler dev)" : "next start";
// KV, cache e o resto do estado local do Worker: pasta própria, apagada no fim
const estado = WORKER ? fs.mkdtempSync(path.join(os.tmpdir(), "aferi-worker-")) : null;
const comando = WORKER
  ? ["wrangler", "dev", "--local", "--port", String(porta), "--inspector-port", String(await portaLivre(porta + 100)), "--persist-to", estado, "--var", `SESSION_SECRET:${aleatorio}`, "--log-level", "warn", "--show-interactive-dev-session=false"]
  : ["next", "start", "--port", String(porta)];
const servidor = spawn(npx, comando, {
  cwd: WEB,
  // grupo próprio: no fim derruba npx → next-server (ou wrangler → workerd) de uma vez
  detached: true,
  stdio: ["ignore", fd, fd],
  env: {
    ...process.env,
    NODE_ENV: "production",
    NEXT_TELEMETRY_DISABLED: "1",
    WRANGLER_SEND_METRICS: "false",
    SESSION_SECRET: process.env.SESSION_SECRET || aleatorio,
  },
});

let derrubado = false;
function derrubar() {
  if (derrubado || !servidor.pid) return;
  derrubado = true;
  try {
    process.kill(-servidor.pid, "SIGTERM");
  } catch {
    /* já terminou */
  }
  try {
    if (estado) fs.rmSync(estado, { recursive: true, force: true, maxRetries: 5 });
  } catch {
    /* o workerd ainda pode estar gravando; sobra uma pasta temporária, sem mudar o resultado */
  }
}
process.on("exit", derrubar);
for (const sinal of ["SIGINT", "SIGTERM"]) {
  process.on(sinal, () => {
    derrubar();
    process.exit(130);
  });
}

// espera o servidor responder (sem pausa fixa: tenta a cada 300 ms, até 90 s)
const t0 = Date.now();
for (;;) {
  if (servidor.exitCode !== null) sair(`o ${nome} terminou (código ${servidor.exitCode}); veja ${arquivoLog}`);
  // folga no tempo: o primeiro pedido ao Worker carrega o pacote inteiro
  const ok = await fetch(`${base}/api/auth/session`, { signal: AbortSignal.timeout(30_000) })
    .then((r) => r.status < 500)
    .catch(() => false);
  if (ok) break;
  if (Date.now() - t0 > 90_000) {
    derrubar();
    sair(`o servidor não respondeu em 90 s; veja ${arquivoLog}`);
  }
  await new Promise((r) => setTimeout(r, 300));
}
log(`${nome} em ${base} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);

const pw = spawn(npx, ["playwright", "test", "-c", "playwright.live.config.ts", ...argsPlaywright], {
  cwd: WEB,
  stdio: "inherit",
  env: { ...process.env, BASE_URL: base },
});
const codigo = await new Promise((ok) => pw.on("close", (c) => ok(c ?? 1)));
derrubar();
process.exit(codigo);
