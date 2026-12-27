import { getAddress, isAddress, type Address } from "viem";
import raw from "@/data/deployments.json";
import { localRpcOnly, TARGET_CHAIN_ID, type SupportedChainId } from "./chains";

/**
 * Endereços dos contratos implantados (gerado pelo script de deploy em contracts/).
 * É a ÚNICA fonte de endereços que o app usa para transações — nunca endereços vindos de
 * parâmetros de URL, API ou entrada do usuário (allowlist contra phishing/troca de contrato).
 * O formato é validado com zod em lib/web3/deploymentsSchema.ts (teste + rota /api/saude).
 */
export type NetworkDeployment = {
  identityRegistry?: string;
  paymentToken?: string;
  paymentTokenDecimals?: number;
  plants?: Record<string, { token?: string; offering?: string }>;
  /** programa do token AFERI (só nas redes em que ele foi implantado) */
  aferi?: Record<(typeof AFERI_CONTRACTS)[number], string>;
};
const AFERI_CONTRACTS = ["token", "vault", "sale", "router", "founderLock"] as const;

/**
 * Ponto de injeção dos testes de ponta a ponta (web/e2e): NEXT_PUBLIC_E2E_DEPLOYMENTS (JSON no mesmo
 * formato, gerado pelo deploy num nó Hardhat local) substitui o arquivo versionado. Por segurança só
 * vale quando TODAS as condições abaixo se cumprem — num site real nenhuma delas é verdadeira:
 *  - rede alvo = testnet (97), nunca a rede principal;
 *  - o único RPC configurado é de loopback (127.0.0.1/localhost): o navegador de um usuário real
 *    não alcançaria esse nó, então não há como apontar visitantes para contratos arbitrários;
 *  - não é o ambiente de produção da Vercel.
 */
export const E2E_OVERRIDE_ALLOWED =
  TARGET_CHAIN_ID === 97 && localRpcOnly && process.env.NEXT_PUBLIC_VERCEL_ENV !== "production" && process.env.VERCEL_ENV !== "production";

function loadOverride(): Record<string, NetworkDeployment> | null {
  const json = process.env.NEXT_PUBLIC_E2E_DEPLOYMENTS;
  if (!json || !E2E_OVERRIDE_ALLOWED) return null;
  try {
    const parsed = JSON.parse(json) as Record<string, NetworkDeployment>;
    return parsed && typeof parsed === "object" && parsed["97"] ? { "97": parsed["97"] } : null;
  } catch {
    return null;
  }
}

const override = loadOverride();
/** "arquivo" = src/data/deployments.json; "e2e" = nó local dos testes de ponta a ponta */
export const deploymentsSource: "arquivo" | "e2e" = override ? "e2e" : "arquivo";
const all = (override ?? raw) as Record<string, NetworkDeployment>;

/** JSON bruto em uso (para a validação de formato na rota de saúde). */
export function rawDeployments(): Record<string, NetworkDeployment> {
  return all;
}

function addr(a?: string): Address | undefined {
  return a && isAddress(a) ? getAddress(a) : undefined;
}

export interface PlantContracts {
  chainId: SupportedChainId;
  token: Address;
  offering?: Address;
  identityRegistry?: Address;
  paymentToken?: Address;
  paymentTokenDecimals: number;
}

export function networkDeployment(chainId: SupportedChainId = TARGET_CHAIN_ID) {
  const n = all[String(chainId)];
  return {
    identityRegistry: addr(n?.identityRegistry),
    paymentToken: addr(n?.paymentToken),
    paymentTokenDecimals: n?.paymentTokenDecimals ?? 18,
  };
}

export function plantContracts(slug: string, chainId: SupportedChainId = TARGET_CHAIN_ID): PlantContracts | null {
  const n = all[String(chainId)];
  const p = n?.plants?.[slug];
  const token = addr(p?.token);
  if (!n || !token) return null;
  return {
    chainId,
    token,
    offering: addr(p?.offering),
    identityRegistry: addr(n.identityRegistry),
    paymentToken: addr(n.paymentToken),
    paymentTokenDecimals: n.paymentTokenDecimals ?? 18,
  };
}

export type AferiContracts = { chainId: SupportedChainId; paymentToken: Address; identityRegistry: Address } & Record<(typeof AFERI_CONTRACTS)[number], Address>;

/** Contratos do token AFERI; null onde o programa não foi implantado. */
export function aferiContracts(chainId: SupportedChainId = TARGET_CHAIN_ID): AferiContracts | null {
  const { identityRegistry, paymentToken } = networkDeployment(chainId);
  const aferi = all[String(chainId)]?.aferi;
  if (!aferi || !identityRegistry || !paymentToken) return null;
  const [token, vault, sale, router, founderLock] = AFERI_CONTRACTS.map((k) => addr(aferi[k]));
  if (!token || !vault || !sale || !router || !founderLock) return null;
  return { chainId, paymentToken, identityRegistry, token, vault, sale, router, founderLock };
}

export function deployedSlugs(chainId: SupportedChainId = TARGET_CHAIN_ID): string[] {
  return Object.entries(all[String(chainId)]?.plants ?? {})
    .filter(([, v]) => addr(v.token))
    .map(([k]) => k);
}

/** Todos os contratos da rede (para a rota de saúde): rótulo → endereço. */
export function allContracts(chainId: SupportedChainId = TARGET_CHAIN_ID): { name: string; address: Address }[] {
  const n = networkDeployment(chainId);
  const out: { name: string; address: Address }[] = [];
  if (n.identityRegistry) out.push({ name: "identityRegistry", address: n.identityRegistry });
  if (n.paymentToken) out.push({ name: "paymentToken", address: n.paymentToken });
  for (const slug of deployedSlugs(chainId)) {
    const c = plantContracts(slug, chainId)!;
    out.push({ name: `${slug}.token`, address: c.token });
    if (c.offering) out.push({ name: `${slug}.offering`, address: c.offering });
  }
  const aferi = aferiContracts(chainId);
  if (aferi) for (const k of AFERI_CONTRACTS) out.push({ name: `aferi.${k}`, address: aferi[k] });
  return out;
}
