#!/usr/bin/env node
/**
 * Regressão ao vivo (playwright.live.config.ts) contra um `next start` LOCAL do build de produção
 * que está em .next/ — prova a suíte e o próprio código sem depender do site publicado.
 *
 *   npm run build && npm run test:live:local
 *   npm run test:live:local -- --grep-invert @a11y     # argumentos seguem para o Playwright
 *
 * - porta: LIVE_PORT (padrão 3322; se ocupada, a próxima livre);
 * - SESSION_SECRET: o do ambiente ou um aleatório só para esta execução (nunca impresso);
 * - o servidor é derrubado no fim (o grupo de processos inteiro), também em Ctrl+C;
 * - o log do servidor fica em test-results/next-start-live.log.
 */
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const npx = process.platform === "win32" ? "npx.cmd" : "npx";
const log = (m) => console.log(`[ao-vivo-local] ${m}`);

function sair(msg) {
  console.error(`[ao-vivo-local] ${msg}`);
  process.exit(1);
}

const next = path.join(WEB, ".next");
if (!fs.existsSync(path.join(next, "BUILD_ID"))) sair("não há build de produção em .next/: rode `npm run build` antes.");
if (fs.existsSync(path.join(next, "e2e-build.json"))) sair("o .next/ atual é o build do E2E (aponta para um nó Hardhat local): rode `npm run build` antes.");
if (fs.existsSync(path.join(next, "standalone"))) sair("o .next/ atual veio do `npm run cf:build` (saída standalone do OpenNext): rode `npm run build` antes.");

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

const porta = await portaLivre(Number(process.env.LIVE_PORT ?? 3322));
const base = `http://localhost:${porta}`;
fs.mkdirSync(path.join(WEB, "test-results"), { recursive: true });
const arquivoLog = path.join(WEB, "test-results/next-start-live.log");
const fd = fs.openSync(arquivoLog, "w");
const servidor = spawn(npx, ["next", "start", "--port", String(porta)], {
  cwd: WEB,
  // grupo próprio: no fim derruba npx → next-server de uma vez
  detached: true,
  stdio: ["ignore", fd, fd],
  env: {
    ...process.env,
    NODE_ENV: "production",
    NEXT_TELEMETRY_DISABLED: "1",
    SESSION_SECRET: process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex"),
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
  if (servidor.exitCode !== null) sair(`o next start terminou (código ${servidor.exitCode}); veja ${arquivoLog}`);
  const ok = await fetch(`${base}/api/auth/session`, { signal: AbortSignal.timeout(5_000) })
    .then((r) => r.status < 500)
    .catch(() => false);
  if (ok) break;
  if (Date.now() - t0 > 90_000) {
    derrubar();
    sair(`o servidor não respondeu em 90 s; veja ${arquivoLog}`);
  }
  await new Promise((r) => setTimeout(r, 300));
}
log(`next start em ${base} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);

const pw = spawn(npx, ["playwright", "test", "-c", "playwright.live.config.ts", ...process.argv.slice(2)], {
  cwd: WEB,
  stdio: "inherit",
  env: { ...process.env, BASE_URL: base },
});
const codigo = await new Promise((ok) => pw.on("close", (c) => ok(c ?? 1)));
derrubar();
process.exit(codigo);
