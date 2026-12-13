import fs from "node:fs";
import path from "node:path";

/**
 * Estado compartilhado entre o global-setup (que sobe o nó Hardhat, implanta os contratos e sobe o
 * Next) e os testes. Fica em e2e/.tmp (fora do git).
 */
export const WEB_DIR = path.resolve(__dirname, "../..");
export const CONTRACTS_DIR = path.resolve(WEB_DIR, "../contracts");
export const TMP_DIR = path.join(WEB_DIR, "e2e/.tmp");
export const STATE_FILE = path.join(TMP_DIR, "state.json");
export const E2E_HARDHAT_CONFIG = "scripts/e2e/hardhat.config.ts";

export type Deployments = {
  identityRegistry: `0x${string}`;
  paymentToken: `0x${string}`;
  paymentTokenDecimals: number;
  plants: Record<string, { token: `0x${string}`; offering: `0x${string}` }>;
};

export type E2EState = {
  rpcUrl: string;
  baseUrl: string;
  chainId: 97;
  /** contas destravadas do nó (contas de teste públicas do Hardhat) */
  accounts: `0x${string}`[];
  deployer: `0x${string}`;
  admin: `0x${string}`;
  relayer: `0x${string}`;
  deployments: Deployments;
  /** snapshot do nó logo após o deploy (cada teste volta a ele) */
  snapshot: string;
  pids: number[];
};

export function readState(): E2EState {
  if (!fs.existsSync(STATE_FILE)) throw new Error(`estado do E2E ausente (${STATE_FILE}): rode pelo playwright (global-setup)`);
  return JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) as E2EState;
}

export function writeState(s: E2EState) {
  fs.mkdirSync(TMP_DIR, { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 2));
}

/** Papéis das contas do nó nos cenários (índices em `accounts`). */
export const ACCOUNT = {
  deployer: 0,
  admin: 1,
  /** investidor da jornada (a); as demais são usadas em repetições do teste */
  investors: [2, 11, 12, 13, 14],
  /** investidores "de fundo" que completam a meta mínima (soft cap) das ofertas */
  seeds: [3, 4, 5, 6, 7, 8, 9],
  claimer: 10,
} as const;
