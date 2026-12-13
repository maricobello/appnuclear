import { NextResponse, type NextRequest } from "next/server";

/**
 * Content-Security-Policy com nonce por requisição (proteção contra XSS — num dApp, um script
 * injetado poderia trocar o endereço do contrato antes da assinatura) e frame-ancestors 'none'
 * (anti-clickjacking: o site não pode ser embutido em iframe para enganar cliques de assinatura).
 *
 * Cloudflare (opcionais, desligados por padrão — a CSP só ganha os hosts quando a chave existe):
 *  - Turnstile (NEXT_PUBLIC_TURNSTILE_SITE_KEY): o api.js é inserido pelo nosso bundle (que tem nonce),
 *    então 'strict-dynamic' já o autoriza; o host entra em script-src para navegadores só CSP2 e em
 *    frame-src/connect-src para o iframe do desafio.
 *  - Web Analytics (NEXT_PUBLIC_CF_BEACON_TOKEN): beacon.min.js carregado com nonce; envia métricas
 *    para cloudflareinsights.com (sem cookies).
 */
export const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";
export const CF_BEACON_SCRIPT_ORIGIN = "https://static.cloudflareinsights.com";
export const CF_BEACON_REPORT_ORIGIN = "https://cloudflareinsights.com";

export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const isDev = process.env.NODE_ENV === "development";
  const rpc = [
    "https://bsc-dataseed.bnbchain.org",
    "https://bsc-rpc.publicnode.com",
    "https://data-seed-prebsc-1-s1.bnbchain.org:8545",
    "https://bsc-testnet-rpc.publicnode.com",
    process.env.NEXT_PUBLIC_BSC_RPC_URL,
    process.env.NEXT_PUBLIC_BSC_TESTNET_RPC_URL,
  ]
    .filter(Boolean)
    .map((u) => new URL(u as string).origin);
  const walletConnect = ["https://*.walletconnect.com", "https://*.walletconnect.org", "wss://*.walletconnect.com", "wss://*.walletconnect.org", "https://*.reown.com", "wss://*.reown.com"];
  // O modal QR do WalletConnect (Reown AppKit) injeta <style> SEM nonce no <head> (variáveis de
  // tema), busca config/ícones em api.web3modal.org e fontes em fonts.reown.com. Com um nonce na
  // diretiva, 'unsafe-inline' é ignorado (CSP2+), então, só quando o WalletConnect está ativo,
  // style-src fica 'self' 'unsafe-inline' (CSS não executa código; script-src segue estrito).
  const wcEnabled = Boolean(process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID);
  const appKit = wcEnabled ? " https://api.web3modal.org" : "";
  const turnstile = Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);
  const beacon = Boolean(process.env.NEXT_PUBLIC_CF_BEACON_TOKEN);
  const extraScript = [turnstile && TURNSTILE_ORIGIN, beacon && CF_BEACON_SCRIPT_ORIGIN].filter(Boolean).map((o) => ` ${o}`).join("");
  const extraConnect = [turnstile && TURNSTILE_ORIGIN, beacon && CF_BEACON_REPORT_ORIGIN].filter(Boolean).map((o) => ` ${o}`).join("");

  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${extraScript}${isDev ? " 'unsafe-eval'" : ""}`,
    wcEnabled || isDev ? "style-src 'self' 'unsafe-inline'" : `style-src 'self' 'nonce-${nonce}'`,
    // atributos style="" gerados pelo React/ECharts (sem execução de código)
    "style-src-attr 'unsafe-inline'",
    `img-src 'self' blob: data: https://*.walletconnect.com https://*.reown.com${appKit}`,
    `font-src 'self' data:${wcEnabled ? " https://fonts.reown.com" : ""}`,
    `connect-src 'self' ${[...new Set(rpc)].join(" ")} ${walletConnect.join(" ")}${appKit}${extraConnect}`,
    `frame-src https://verify.walletconnect.com https://verify.walletconnect.org https://secure.walletconnect.org${turnstile ? ` ${TURNSTILE_ORIGIN}` : ""}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(isDev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    {
      source: "/((?!api|_next/static|_next/image|favicon.ico|icon.svg).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
