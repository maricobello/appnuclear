import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * "Drift" de ABI: src/lib/web3/abi.ts (gerado por contracts/scripts/export-abi.ts) precisa ser
 * idêntico ao que sai dos contratos compilados agora. Se alguém muda um contrato e esquece o
 * `npm run export:abi`, o front passaria a codificar chamadas/decodificar erros com a ABI velha.
 *
 * Compila os contratos (incremental: rápido quando já compilados), exporta para um arquivo
 * temporário e compara byte a byte. Precisa de `npm ci` em ../contracts; sem isso o teste é pulado
 * localmente e FALHA na CI (ABI_DRIFT_REQUIRED=1).
 */
const contracts = path.resolve(__dirname, "../../contracts");
const hardhatBin = path.join(contracts, "node_modules/.bin/hardhat");
const tsNodeBin = path.join(contracts, "node_modules/.bin/ts-node");
const available = fs.existsSync(hardhatBin) && fs.existsSync(tsNodeBin);
const required = process.env.ABI_DRIFT_REQUIRED === "1";

describe("ABI do front × contratos compilados", () => {
  it.runIf(required && !available)("dependências dos contratos instaladas (exigido na CI)", () => {
    expect(available, `rode npm ci em ${contracts}`).toBe(true);
  });

  it.runIf(available)(
    "src/lib/web3/abi.ts está igual à ABI exportada da compilação atual",
    () => {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "aferi-abi-"));
      const out = path.join(tmp, "abi.ts");
      try {
        const env = { ...process.env, ABI_OUT_FILE: out };
        execFileSync(hardhatBin, ["compile", "--quiet"], { cwd: contracts, env, stdio: "pipe" });
        execFileSync(tsNodeBin, ["scripts/export-abi.ts"], { cwd: contracts, env, stdio: "pipe" });
        const fresh = fs.readFileSync(out, "utf8");
        const current = fs.readFileSync(path.resolve(__dirname, "../src/lib/web3/abi.ts"), "utf8");
        expect(current === fresh, "ABI desatualizada: rode `npm run export:abi` em ufv-invest/contracts e versione src/lib/web3/abi.ts").toBe(true);
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    },
    240_000,
  );
});
