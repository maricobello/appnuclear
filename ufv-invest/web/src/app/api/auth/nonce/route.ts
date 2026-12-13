import { NextResponse, type NextRequest } from "next/server";
import { NONCE_COOKIE, nonceCookieOptions } from "@/lib/auth/session";
import { randomNonce, signToken } from "@/lib/auth/token";
import { rateLimit } from "@/lib/rateLimit";

/**
 * Nonce do SIWE: aleatório (128 bits), assinado em cookie HttpOnly (10 min) e de uso único no verify.
 * Sem Turnstile aqui de propósito: emitir o nonce não grava nada nem gasta RPC, e o login exige uma
 * assinatura da carteira (um robô não ganha nada com nonces). O custo fica no KYC, que é protegido.
 */
export async function GET(req: NextRequest) {
  const limited = await rateLimit(req, "siwe-nonce", 30, 60_000);
  if (limited) return limited;
  const nonce = randomNonce();
  const exp = Math.floor(Date.now() / 1000) + 600;
  // hora do servidor: o cliente monta issuedAt/expirationTime com ela, e um relógio de computador
  // adiantado ou atrasado não derruba o login (a janela real é a do nonce, de 10 min e uso único)
  const res = NextResponse.json({ nonce, now: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
  res.cookies.set(NONCE_COOKIE, signToken({ nonce, exp }, "siwe-nonce"), nonceCookieOptions);
  return res;
}
