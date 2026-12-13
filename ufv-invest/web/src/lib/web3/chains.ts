/** Constantes de rede compartilhadas entre servidor e cliente (sem dependência do wagmi/viem). */

export type SupportedChainId = 56 | 97;
export const SUPPORTED_CHAIN_IDS: readonly SupportedChainId[] = [56, 97];

export const TARGET_CHAIN_ID: SupportedChainId = Number(process.env.NEXT_PUBLIC_CHAIN_ID ?? 97) === 56 ? 56 : 97;

/**
 * Multicall3 no endereço canônico (o mesmo em todas as redes EVM, inclusive BSC 56/97). O viem/wagmi
 * agrega as leituras (`useReadContracts`, `readContract` em lote) numa única chamada a ele.
 */
export const MULTICALL3_ADDRESS = "0xcA11bde05977b3631167028862bE2a173976CA11" as const;

/** RPCs públicos padrão (em ordem de preferência); o configurado por variável de ambiente vem antes. */
export const DEFAULT_RPC_URLS: Record<SupportedChainId, readonly string[]> = {
  56: ["https://bsc-dataseed.bnbchain.org", "https://bsc-rpc.publicnode.com"],
  97: ["https://data-seed-prebsc-1-s1.bnbchain.org:8545", "https://bsc-testnet-rpc.publicnode.com"],
};

/** Nó local (Hardhat/Anvil) — usado nos testes de ponta a ponta. */
export function isLoopbackUrl(u: string): boolean {
  try {
    const h = new URL(u).hostname;
    return h === "localhost" || h === "127.0.0.1" || h === "[::1]" || h === "::1";
  } catch {
    return false;
  }
}

function validHttpUrl(u: string | undefined): string | undefined {
  const v = u?.trim();
  if (!v) return undefined;
  try {
    const p = new URL(v).protocol;
    return p === "https:" || p === "http:" ? v : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Lista de RPCs de uma rede: o configurado (se válido) + os públicos, sem repetição.
 * Um RPC de loopback (nó local) é usado SOZINHO: cair do nó de teste para a testnet real
 * misturaria estados diferentes da "mesma" rede.
 */
export function buildRpcList(configured: string | undefined, defaults: readonly string[]): string[] {
  const custom = validHttpUrl(configured);
  if (custom && isLoopbackUrl(custom)) return [custom];
  return [...new Set([custom, ...defaults].filter(Boolean) as string[])];
}

export const RPC_URLS: Record<SupportedChainId, string[]> = {
  56: buildRpcList(process.env.NEXT_PUBLIC_BSC_RPC_URL, DEFAULT_RPC_URLS[56]),
  97: buildRpcList(process.env.NEXT_PUBLIC_BSC_TESTNET_RPC_URL, DEFAULT_RPC_URLS[97]),
};

/** Só o nó local está configurado para a rede alvo (ambiente de teste E2E, nunca produção real). */
export const localRpcOnly = RPC_URLS[TARGET_CHAIN_ID].every(isLoopbackUrl);

/** URL pública: configurada → domínio de produção da Vercel → URL do deploy (preview) → local */
export const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.NEXT_PUBLIC_VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.NEXT_PUBLIC_VERCEL_PROJECT_PRODUCTION_URL}` : undefined) ??
  (process.env.NEXT_PUBLIC_VERCEL_URL ? `https://${process.env.NEXT_PUBLIC_VERCEL_URL}` : undefined) ??
  "http://localhost:3000";

export const chainName = TARGET_CHAIN_ID === 56 ? "BNB Smart Chain" : "BNB Smart Chain Testnet";

export function explorerUrl(kind: "address" | "tx" | "token", value: string, chainId: number = TARGET_CHAIN_ID) {
  const base = chainId === 56 ? "https://bscscan.com" : "https://testnet.bscscan.com";
  return `${base}/${kind}/${value}`;
}

/** Carteiras recomendadas, por rdns EIP-6963, com nota de segurança exibida no seletor */
export const walletNotes: Record<string, { label: string; note: string; recommended?: boolean }> = {
  "io.rabby": { label: "Rabby", note: "Simula cada transação antes de assinar e alerta contratos suspeitos. Funciona com Ledger/Trezor.", recommended: true },
  "io.metamask": { label: "MetaMask", note: "Padrão do mercado; conecte uma Ledger/Trezor para a máxima segurança.", recommended: true },
  "com.binance.wallet": { label: "Binance Wallet", note: "Carteira Web3 da Binance (autocustódia, MPC). Nativa da BNB Chain.", recommended: true },
  "com.trustwallet.app": { label: "Trust Wallet", note: "Suporta BNB Chain nativamente." },
  "com.okex.wallet": { label: "OKX Wallet", note: "Suporta BNB Chain." },
  "app.phantom": { label: "Phantom", note: "Focada em Solana; para a BNB Chain prefira Rabby, MetaMask ou Binance Wallet." },
};
