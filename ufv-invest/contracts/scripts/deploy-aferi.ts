/**
 * Publica o programa do token AFERI (token, cofre, trava do fundador, venda e repasse) numa rede que
 * já tem as usinas (deploy.ts). As regras vêm de config/aferi.json. Não abre rodada nenhuma.
 *
 *   npm run deploy:aferi:testnet    # BSC testnet (97), com o relógio acelerado
 *   npm run deploy:aferi:mainnet    # BSC (56): só com registro ou dispensa na CVM e parecer jurídico
 *
 * Variáveis: ADMIN_ADDRESS (na rede principal, um TimelockController de 48 h ou mais com a Safe por
 * trás), AFERI_MANAGER_ADDRESS, AFERI_AUDITOR_ADDRESS, DISTRIBUTOR_ADDRESS (quem repassa a receita),
 * TREASURY_ADDRESS, AFERI_FOUNDER_ADDRESS. Na rede principal todas são obrigatórias, mais
 * AFERI_CVM_REFERENCE e AFERI_LEGAL_OPINION_SHA256. Nas outras, o que faltar fica com quem implanta.
 */
import hre from "hardhat";
import { loadAferiConfig } from "./lib/aferi-config";
import { deployAferi, type AferiRoles } from "./lib/deploy-aferi-core";
import { normalizeAddress } from "./lib/deployer";
import { env, envFlag, requireEnv } from "./lib/env";

const ROLES = {
  admin: "ADMIN_ADDRESS",
  manager: "AFERI_MANAGER_ADDRESS",
  auditor: "AFERI_AUDITOR_ADDRESS",
  operator: "DISTRIBUTOR_ADDRESS",
  treasury: "TREASURY_ADDRESS",
  founder: "AFERI_FOUNDER_ADDRESS",
} as const satisfies Record<keyof AferiRoles, string>;

async function main() {
  const chainId = Number((await hre.ethers.provider.getNetwork()).chainId);
  const mainnet = chainId === 56;
  const [deployer] = await hre.ethers.getSigners();
  const roles = Object.fromEntries(
    Object.entries(ROLES).map(([role, name]) => [role, normalizeAddress(mainnet ? requireEnv(name) : env(name), name) ?? deployer.address]),
  ) as unknown as AferiRoles;

  await deployAferi(hre, {
    config: loadAferiConfig(mainnet ? "mainnet" : "testnet", 18),
    roles,
    legal: mainnet ? { cvmReference: env("AFERI_CVM_REFERENCE") ?? "", opinionSha256: env("AFERI_LEGAL_OPINION_SHA256") ?? "" } : undefined,
    recordFile: env("DEPLOYMENTS_RECORD_FILE"),
    webFile: chainId !== 31337 || envFlag("WRITE_WEB_DEPLOYMENTS") ? env("WEB_DEPLOYMENTS_FILE") : null,
    confirmations: mainnet ? 2 : 1,
  });
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
