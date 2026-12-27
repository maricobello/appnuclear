import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

const ARQUIVO = path.resolve(import.meta.dirname, "../../wrangler.jsonc");

/** A rede do site publicado: o NEXT_PUBLIC_CHAIN_ID do wrangler.jsonc, o único lugar em que ela é escolhida. */
export function redePublicada() {
  const { config, error } = ts.parseConfigFileTextToJson(ARQUIVO, readFileSync(ARQUIVO, "utf8"));
  const rede = config?.vars?.NEXT_PUBLIC_CHAIN_ID;
  if (error || !rede) throw new Error(`não achei vars.NEXT_PUBLIC_CHAIN_ID em ${ARQUIVO}`);
  return rede;
}
