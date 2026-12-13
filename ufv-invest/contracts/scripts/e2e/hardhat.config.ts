/**
 * Configuração do Hardhat para os testes de ponta a ponta do site (ufv-invest/web/e2e).
 *
 * É a configuração normal (../../hardhat.config.ts) mais a rede `e2e`, que aponta para o nó local
 * (`hardhat node` com HARDHAT_CHAIN_ID=97, fingindo ser a BSC testnet) numa porta configurável —
 * a rede embutida `localhost` só conhece a 8545, que pode estar ocupada por outro nó.
 *
 *   HARDHAT_CHAIN_ID=97 npx hardhat --config scripts/e2e/hardhat.config.ts node --port 18545
 *   E2E_RPC_URL=http://127.0.0.1:18545 npx hardhat --config scripts/e2e/hardhat.config.ts \
 *     run scripts/deploy.ts --network e2e
 *
 * As contas são as do próprio nó (destravadas, as contas de teste públicas do Hardhat).
 */
import path from "node:path";
import type { HardhatUserConfig } from "hardhat/config";
import base from "../../hardhat.config";

const config: HardhatUserConfig = {
  ...base,
  // o arquivo fica em scripts/e2e, mas o projeto (contratos, artefatos, cache) é a pasta contracts
  paths: { ...base.paths, root: path.resolve(__dirname, "../..") },
  networks: {
    ...base.networks,
    e2e: {
      url: process.env.E2E_RPC_URL || "http://127.0.0.1:18545",
      chainId: 97,
      accounts: "remote",
      timeout: 60_000,
    },
  },
};

export default config;
