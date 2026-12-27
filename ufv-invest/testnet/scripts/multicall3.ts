import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Hex } from "viem";

/** Código de criação do Multicall3, tirado do próprio viem (lá ele serve às chamadas "deployless"). */
export function criacaoDoMulticall3(): Hex {
  const viem = createRequire(import.meta.url).resolve("viem");
  const fonte = readFileSync(viem.replace(/_cjs[\\/].*$/, "_cjs/constants/contracts.js"), "utf8");
  const codigo = /multicall3Bytecode\s*=\s*['"](0x[0-9a-fA-F]+)['"]/.exec(fonte)?.[1];
  if (!codigo) throw new Error("bytecode do Multicall3 não encontrado no viem");
  return codigo as Hex;
}
