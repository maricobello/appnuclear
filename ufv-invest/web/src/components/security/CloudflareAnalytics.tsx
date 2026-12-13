import { headers } from "next/headers";
import Script from "next/script";

/**
 * Cloudflare Web Analytics: métricas de visita e Core Web Vitals SEM cookies e sem identificar a
 * pessoa (não exige banner de consentimento na LGPD). Ligado só com NEXT_PUBLIC_CF_BEACON_TOKEN.
 * O script recebe o nonce da CSP (proxy.ts), que também libera static.cloudflareinsights.com e o
 * envio para cloudflareinsights.com apenas quando o token existe.
 *
 * Se o domínio estiver atrás do proxy da Cloudflare, prefira ESTE componente à injeção automática
 * do painel ("Automatic setup"): o script injetado pela borda não tem nonce e seria bloqueado pela CSP.
 */
export const CF_BEACON_SRC = "https://static.cloudflareinsights.com/beacon.min.js";

export async function CloudflareAnalytics() {
  const token = process.env.NEXT_PUBLIC_CF_BEACON_TOKEN?.trim();
  if (!token || !/^[A-Za-z0-9_-]{8,128}$/.test(token)) return null;
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return <Script src={CF_BEACON_SRC} strategy="lazyOnload" nonce={nonce} data-cf-beacon={JSON.stringify({ token, spa: true })} />;
}
