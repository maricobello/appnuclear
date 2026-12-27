/**
 * Monta o pacote da Cloudflare em .open-next/ (`npm run cf:build`): fontes dos PDFs, build do OpenNext e, por
 * último, a análise das usinas.
 *
 * A rede vem do wrangler.jsonc e vale para o build inteiro, mesmo que o ambiente diga outra. O navegador usa a
 * que entra no build, e o servidor, a do wrangler.jsonc: com duas fontes, um site poderia sair com cada metade
 * numa rede, ou trocar de rede por causa de um fluxo antigo no GitHub.
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { redePublicada } from "./rede.mjs";

const rede = redePublicada();
console.log(`rede do site: ${rede} (wrangler.jsonc)`);
for (const [comando, ...args] of [
  [process.execPath, "scripts/cloudflare/copiar-fontes.mjs"],
  ["npx", "opennextjs-cloudflare", "build"],
  [process.execPath, "scripts/analises/gerar.mjs"],
]) {
  const { status, error } = spawnSync(comando, args, {
    cwd: path.resolve(import.meta.dirname, "../.."),
    stdio: "inherit",
    env: { ...process.env, NEXT_PUBLIC_CHAIN_ID: rede },
  });
  if (error) throw error;
  if (status !== 0) process.exit(status ?? 1);
}
