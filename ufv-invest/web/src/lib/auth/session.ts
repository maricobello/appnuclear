import "server-only";
import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { getAddress, type Address } from "viem";
import { getSecurityStore } from "@/lib/rateLimit";
import { TARGET_CHAIN_ID } from "@/lib/web3/chains";
import { signToken, verifyToken } from "./token";

/**
 * Sessão SIWE em cookie assinado (HMAC), sem banco. OWASP Session Management Cheat Sheet:
 * - cookie HttpOnly + SameSite=Strict + Secure (produção) e, em produção, prefixo `__Host-`
 *   (só o próprio host, Path=/, sem Domain: um subdomínio não consegue plantar/sobrescrever o cookie);
 * - novo identificador (`jti`) a cada login (rotação, anti session fixation);
 * - logout revoga o `jti` no store de segurança até a expiração (com Upstash vale para todas as
 *   instâncias; em memória, só na instância que atendeu o logout — o cookie também é apagado);
 * - sessão de outra rede (troca de NEXT_PUBLIC_CHAIN_ID) não é aceita.
 */
const isProd = process.env.NODE_ENV === "production";
export const SESSION_COOKIE = isProd ? "__Host-ufv_session" : "ufv_session";
export const NONCE_COOKIE = isProd ? "__Host-ufv_nonce" : "ufv_nonce";
export const SESSION_TTL_S = 60 * 60 * 8; // 8 h (citado em /privacidade)

export interface Session {
  address: Address;
  chainId: number;
  iat: number;
  exp: number;
  /** identificador único da sessão (revogação no logout) */
  jti?: string;
}

const cookieBase = {
  httpOnly: true,
  secure: isProd,
  sameSite: "strict" as const,
  path: "/",
};

const revokedKey = (jti: string) => `session-revoked:${jti}`;

export async function getSession(): Promise<Session | null> {
  const jar = await cookies();
  const s = verifyToken<Session>(jar.get(SESSION_COOKIE)?.value, "session");
  if (!s) return null;
  if (s.chainId !== TARGET_CHAIN_ID) return null;
  if (typeof s.iat !== "number" || s.iat * 1000 > Date.now() + 60_000) return null;
  if (s.jti && (await getSecurityStore().exists(revokedKey(s.jti)))) return null;
  try {
    return { ...s, address: getAddress(s.address) };
  } catch {
    return null;
  }
}

export async function startSession(address: Address, chainId: number): Promise<Session> {
  const now = Math.floor(Date.now() / 1000);
  const session: Session = { address: getAddress(address), chainId, iat: now, exp: now + SESSION_TTL_S, jti: randomBytes(16).toString("hex") };
  const jar = await cookies();
  jar.set(SESSION_COOKIE, signToken({ ...session }, "session"), { ...cookieBase, maxAge: SESSION_TTL_S });
  return session;
}

export async function endSession() {
  const jar = await cookies();
  const s = verifyToken<Session>(jar.get(SESSION_COOKIE)?.value, "session");
  if (s?.jti) {
    const ttl = s.exp * 1000 - Date.now();
    if (ttl > 0) await getSecurityStore().setIfAbsent(revokedKey(s.jti), ttl);
  }
  // apagar com os mesmos atributos: um Set-Cookie `__Host-` sem Secure é descartado pelo navegador
  jar.set(SESSION_COOKIE, "", { ...cookieBase, maxAge: 0 });
}

export const nonceCookieOptions = { ...cookieBase, maxAge: 600 };
export const expiredCookieOptions = { ...cookieBase, maxAge: 0 };
