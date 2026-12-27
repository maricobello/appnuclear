import "server-only";
import { createPublicClient, type Address, type PublicClient, type Transport } from "viem";
import { plants } from "@/data/plants";
import pkg from "../../../package.json";
import { chainName, IS_AFERI_TESTNET, MULTICALL3_ADDRESS, RPC_URLS, TARGET_CHAIN_ID, type SupportedChainId } from "./chains";
import { allContracts, deploymentsSource, rawDeployments } from "./deployments";
import { validateDeployments } from "./deploymentsSchema";
import { targetChain } from "./network";
import { RELAYER_LOW_BALANCE_WEI, relayerInfo, type RelayerInfo } from "./relayer";
import { rpcHttp } from "./rpc";

/**
 * Diagnóstico da integração com a BNB Chain (rota GET /api/saude). Não expõe segredos: URLs de RPC
 * aparecem só como origem (esquema + host — chaves de API costumam ir no caminho ou na query) e o
 * relayer só pelo endereço público.
 */

export type RpcCheck = {
  /** origem do RPC (sem caminho/query: podem conter chave de API) */
  url: string;
  ok: boolean;
  chainId: number | null;
  chainIdOk: boolean;
  blockNumber: string | null;
  blockTimestamp: number | null;
  /** atraso do último bloco em relação ao relógio do servidor (s) */
  lagSeconds: number | null;
  latencyMs: number;
  error?: string;
};

export type ContractCheck = { name: string; address: Address; hasCode: boolean | null };

export type HealthReport = {
  status: "ok" | "degraded" | "down";
  checkedAt: string;
  problems: string[];
  network: { chainId: SupportedChainId; name: string; deployed: boolean; deploymentsSource: "arquivo" | "e2e"; deploymentsValid: boolean; deploymentsIssues: string[] };
  rpcs: RpcCheck[];
  multicall3: { address: Address; present: boolean | null };
  contracts: ContractCheck[];
  relayer: (Omit<RelayerInfo, "registry"> & { lowBalance: boolean | null }) | { enabled: false; applicable: false };
  version: { app: string; commit: string | null; ref: string | null; environment: string; node: string };
};

export type HealthDeps = {
  urls?: readonly string[];
  /** transporte de cada RPC (testes injetam um `custom()` do viem) */
  transportFor?: (url: string) => Transport;
  timeoutMs?: number;
  now?: () => number;
  relayer?: (client: PublicClient | undefined) => Promise<RelayerInfo>;
  contracts?: { name: string; address: Address }[];
  deployments?: unknown;
};

/** atraso máximo aceitável do último bloco (a BSC produz um a cada < 3 s; a rede da Aferi, só quando há transação) */
export const MAX_BLOCK_LAG_S = IS_AFERI_TESTNET ? Infinity : 60;

export function redactRpcUrl(u: string): string {
  try {
    const url = new URL(u);
    const hidden = (url.pathname && url.pathname !== "/") || url.search || url.username ? "/…" : "";
    return `${url.protocol}//${url.host}${hidden}`;
  } catch {
    return "(url inválida)";
  }
}

/** Ofertas abertas do catálogo (as que precisam estar no deployments.json de uma rede implantada). */
export const openOfferingSlugs = () => plants.filter((p) => p.status !== "encerrada").map((p) => p.slug);

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${what}: tempo esgotado (${ms} ms)`)), ms);
    p.then(
      (v) => (clearTimeout(t), resolve(v)),
      (e) => (clearTimeout(t), reject(e)),
    );
  });
}

function shortError(e: unknown): string {
  // erros do viem: `details` traz a causa original (ex.: ECONNREFUSED, 403) e `shortMessage` o resumo
  const anyE = e as { details?: string; shortMessage?: string; message?: string };
  const msg = anyE?.details && anyE.details !== anyE.shortMessage ? anyE.details : (anyE?.shortMessage ?? anyE?.message ?? String(e));
  return msg.split("\n")[0].slice(0, 160);
}

export async function checkHealth(deps: HealthDeps = {}): Promise<HealthReport> {
  const chainId = TARGET_CHAIN_ID;
  const urls = deps.urls ?? RPC_URLS[chainId];
  const timeoutMs = deps.timeoutMs ?? 3_000;
  const now = deps.now ?? (() => Date.now());
  const transportFor = deps.transportFor ?? ((u: string) => rpcHttp(u, { timeoutMs, batch: true }));
  const clientFor = (u: string) => createPublicClient({ chain: targetChain, transport: transportFor(u) }) as PublicClient;
  const problems: string[] = [];

  // ─── RPCs (em paralelo) ───────────────────────────────────────────────────────────────────
  const rpcs = await Promise.all(
    urls.map(async (u): Promise<RpcCheck & { client?: PublicClient }> => {
      const started = now();
      const base = { url: redactRpcUrl(u), chainId: null, chainIdOk: false, blockNumber: null, blockTimestamp: null, lagSeconds: null };
      try {
        const client = clientFor(u);
        const [id, block] = await withTimeout(Promise.all([client.getChainId(), client.getBlock({ blockTag: "latest" })]), timeoutMs, "RPC");
        const ts = Number(block.timestamp);
        const lag = Math.max(0, Math.round(now() / 1000 - ts));
        const chainIdOk = id === chainId;
        return {
          ...base,
          ok: chainIdOk && lag <= MAX_BLOCK_LAG_S,
          chainId: id,
          chainIdOk,
          blockNumber: block.number?.toString() ?? null,
          blockTimestamp: ts,
          lagSeconds: lag,
          latencyMs: now() - started,
          ...(chainIdOk ? (lag > MAX_BLOCK_LAG_S ? { error: `último bloco atrasado ${lag} s` } : {}) : { error: `chainId ${id}, esperado ${chainId}` }),
          client: chainIdOk ? client : undefined,
        };
      } catch (e) {
        return { ...base, ok: false, latencyMs: now() - started, error: shortError(e) };
      }
    }),
  );
  for (const r of rpcs) if (!r.ok) problems.push(`RPC ${r.url}: ${r.error ?? "falhou"}`);
  // cliente para as demais verificações: o primeiro RPC na rede certa (mesmo que atrasado)
  const primary = rpcs.find((r) => r.ok)?.client ?? rpcs.find((r) => r.client)?.client;
  const anyOk = rpcs.some((r) => r.ok);

  // ─── deployments.json ─────────────────────────────────────────────────────────────────────
  const raw = deps.deployments ?? rawDeployments();
  const validation = validateDeployments(raw, openOfferingSlugs(), plants.map((p) => p.slug));
  if (!validation.ok) problems.push(...validation.issues.map((i) => `deployments.json: ${i}`));
  const contractsList = deps.contracts ?? allContracts(chainId);
  const deployed = contractsList.length > 0;

  // ─── bytecode: Multicall3 + contratos ─────────────────────────────────────────────────────
  const codeOf = async (address: Address): Promise<boolean | null> => {
    if (!primary) return null;
    try {
      const code = await withTimeout(primary.getCode({ address }), timeoutMs, "getCode");
      return Boolean(code && code !== "0x");
    } catch {
      return null;
    }
  };
  const [multicallPresent, ...codes] = await Promise.all([codeOf(MULTICALL3_ADDRESS), ...contractsList.map((c) => codeOf(c.address))]);
  if (multicallPresent === false) problems.push(`Multicall3 ausente em ${MULTICALL3_ADDRESS}`);
  const contracts: ContractCheck[] = contractsList.map((c, i) => ({ ...c, hasCode: codes[i] }));
  for (const c of contracts) if (c.hasCode === false) problems.push(`contrato sem bytecode: ${c.name} (${c.address})`);

  // ─── relayer de KYC (só na BSC testnet) ────────────────────────────────────────────────────────
  let relayer: HealthReport["relayer"] = { enabled: false, applicable: false };
  if (chainId === 97) {
    try {
      const info = await withTimeout((deps.relayer ?? relayerInfo)(primary), timeoutMs, "relayer");
      const balance = info.balanceWei !== null ? BigInt(info.balanceWei) : null;
      const lowBalance = balance === null ? null : balance < RELAYER_LOW_BALANCE_WEI;
      relayer = { enabled: info.enabled, address: info.address, hasRole: info.hasRole, balanceWei: info.balanceWei, lowBalance };
      if (info.enabled && deployed && info.hasRole === false) problems.push("relayer de KYC sem COMPLIANCE_ROLE no registro");
      if (info.enabled && lowBalance) problems.push("relayer de KYC com saldo baixo para gás");
    } catch (e) {
      problems.push(`relayer: ${shortError(e)}`);
    }
  }

  const status: HealthReport["status"] = !anyOk ? "down" : problems.length ? "degraded" : "ok";
  return {
    status,
    checkedAt: new Date(now()).toISOString(),
    problems,
    network: {
      chainId,
      name: chainName,
      deployed,
      deploymentsSource,
      deploymentsValid: validation.ok,
      deploymentsIssues: validation.ok ? [] : validation.issues,
    },
    rpcs: rpcs.map((r) => {
      const out: RpcCheck & { client?: PublicClient } = { ...r };
      delete out.client;
      return out;
    }),
    multicall3: { address: MULTICALL3_ADDRESS, present: multicallPresent },
    contracts,
    relayer,
    version: {
      app: pkg.version,
      commit: process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.GITHUB_SHA ?? process.env.GIT_COMMIT_SHA ?? process.env.CF_PAGES_COMMIT_SHA ?? null,
      ref: process.env.VERCEL_GIT_COMMIT_REF ?? process.env.GITHUB_REF_NAME ?? process.env.CF_PAGES_BRANCH ?? null,
      environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "desconhecido",
      node: process.version,
    },
  };
}

// ─── cache curto (a rota /api/saude é pública e pode ser chamada por monitores) ─────────────────
export const HEALTH_TTL_MS = 10_000;
let cache: { at: number; report: Promise<HealthReport> } | null = null;

/** Relatório com cache de HEALTH_TTL_MS; chamadas simultâneas compartilham a mesma verificação. */
export async function cachedHealth(deps?: HealthDeps): Promise<HealthReport & { cached: boolean; cacheAgeSeconds: number }> {
  const now = Date.now();
  const hit = Boolean(cache && now - cache.at < HEALTH_TTL_MS);
  if (!hit) {
    const report = checkHealth(deps);
    cache = { at: now, report };
    // falha inesperada não fica presa no cache
    report.catch(() => {
      if (cache?.report === report) cache = null;
    });
  }
  const current = cache!;
  const report = await current.report;
  return { ...report, cached: hit, cacheAgeSeconds: Math.round((now - current.at) / 1000) };
}

/** só para testes */
export function resetHealthCache() {
  cache = null;
}
