import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { IS_AFERI_TESTNET } from "@/lib/web3/chains";

/**
 * Entrada da página do token (/token). O token não está à venda: a demonstração fica fechada para quem
 * recebeu o link, e o site publicado não a divulga (regra da CVM sobre oferta de investimento).
 *
 * O link leva um código aleatório; aqui fica só o SHA-256 dele (AFERI_TOKEN_ACCESS_SHA256). Trocar o
 * código encerra o acesso de todos. Sem código configurado, ninguém entra.
 */
export const TOKEN_COOKIE = "aferi_token";
const MAX_AGE = 30 * 86_400;

export function validCode(code: string | null | undefined): boolean {
  const hash = process.env.AFERI_TOKEN_ACCESS_SHA256;
  if (!IS_AFERI_TESTNET || !code || !hash || !/^[0-9a-f]{64}$/i.test(hash)) return false;
  return timingSafeEqual(createHash("sha256").update(code).digest(), Buffer.from(hash, "hex"));
}

/** O cookie desta requisição abre a página do token? */
export async function hasTokenAccess(): Promise<boolean> {
  return validCode((await cookies()).get(TOKEN_COOKIE)?.value);
}

export const accessCookie = (code: string) => `${TOKEN_COOKIE}=${encodeURIComponent(code)}; Path=/; Max-Age=${MAX_AGE}; HttpOnly; Secure; SameSite=Lax`;
