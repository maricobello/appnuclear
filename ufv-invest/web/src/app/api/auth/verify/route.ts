import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { expiredCookieOptions, NONCE_COOKIE, startSession } from "@/lib/auth/session";
import { verifySiwe } from "@/lib/auth/siwe";
import { NONCE_PATTERN, verifyToken } from "@/lib/auth/token";
import { getSecurityStore, rateLimit } from "@/lib/rateLimit";
import { guardJsonPost } from "@/lib/security/request";

const Body = z.object({
  message: z.string().min(50).max(2000),
  signature: z.string().regex(/^0x[0-9a-fA-F]+$/).max(20000),
});

/**
 * Verificação do SIWE (EIP-4361) e abertura da sessão. Mesma origem (CSRF de login), JSON ≤ 24 KB,
 * nonce do cookie assinado e de USO ÚNICO no store de segurança (com Upstash vale entre instâncias).
 */
export async function POST(req: NextRequest) {
  const limited = await rateLimit(req, "siwe", 20, 60_000);
  if (limited) return limited;

  const body = await guardJsonPost(req, 24 * 1024);
  if (!body.ok) return body.response;
  const parsed = Body.safeParse(body.data);
  if (!parsed.success) return NextResponse.json({ error: "requisição inválida" }, { status: 400 });

  // propósito "siwe-nonce": um cookie de sessão (mesma chave HMAC) não serve como nonce. O nonce
  // precisa existir e ter o formato emitido — o viem PULA a checagem se `nonce` for vazio/undefined.
  const nonceToken = verifyToken<{ nonce: string; exp: number }>(req.cookies.get(NONCE_COOKIE)?.value, "siwe-nonce");
  if (!nonceToken || typeof nonceToken.nonce !== "string" || !NONCE_PATTERN.test(nonceToken.nonce)) {
    return NextResponse.json({ error: "nonce expirado — tente de novo" }, { status: 401 });
  }
  const store = getSecurityStore();
  const nonceKey = `siwe-nonce-used:${nonceToken.nonce}`;
  if (await store.exists(nonceKey)) return NextResponse.json({ error: "nonce já utilizado" }, { status: 401 });

  // domínio esperado: o configurado (NEXT_PUBLIC_SITE_URL) ou o Host da requisição
  const host = process.env.NEXT_PUBLIC_SITE_URL ? new URL(process.env.NEXT_PUBLIC_SITE_URL).host : (req.headers.get("host") ?? "");
  const result = await verifySiwe({ message: parsed.data.message, signature: parsed.data.signature as `0x${string}`, nonce: nonceToken.nonce, host });
  if (!result.ok) return NextResponse.json({ error: result.reason }, { status: 401 });

  // marca atômica (SET NX): duas requisições simultâneas com o mesmo nonce → só a primeira abre sessão
  const ttl = Math.max(1000, nonceToken.exp * 1000 - Date.now());
  if (!(await store.setIfAbsent(nonceKey, ttl))) return NextResponse.json({ error: "nonce já utilizado" }, { status: 401 });

  const session = await startSession(result.address, result.chainId);
  const res = NextResponse.json({ address: session.address, exp: session.exp }, { headers: { "Cache-Control": "no-store" } });
  res.cookies.set(NONCE_COOKIE, "", expiredCookieOptions);
  return res;
}
