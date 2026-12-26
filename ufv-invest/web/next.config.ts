import type { NextConfig } from "next";

/**
 * Permissions-Policy (OWASP Secure Headers): tudo desligado, exceto USB para carteiras de hardware
 * (WebUSB do Ledger) e tela cheia. O Turnstile não precisa de nenhuma permissão listada aqui.
 */
const PERMISSIONS_POLICY = [
  "accelerometer=()",
  "autoplay=()",
  "browsing-topics=()",
  "camera=()",
  "display-capture=()",
  "encrypted-media=()",
  "fullscreen=(self)",
  "geolocation=()",
  "gyroscope=()",
  "magnetometer=()",
  "microphone=()",
  "midi=()",
  "payment=()",
  "serial=()",
  "usb=(self)",
  "xr-spatial-tracking=()",
].join(", ");

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // AVIF primeiro (≈20–30% menor que WebP); 85 só para o fundo da landing, que tem céu em degradê
  images: { formats: ["image/avif", "image/webp"], qualities: [75, 85] },
  // fontes TTF lidas via fs pelos geradores de PDF (relatório da usina e prontuário da plataforma)
  outputFileTracingIncludes: { "/api/usinas/**": ["./src/lib/report/fonts/**/*"], "/api/prontuario": ["./src/lib/report/fonts/**/*"] },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
          // popups de carteira (Coinbase/WalletConnect) precisam de window.opener; same-origin quebraria o login
          { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
          { key: "Permissions-Policy", value: PERMISSIONS_POLICY },
          { key: "X-Permitted-Cross-Domain-Policies", value: "none" },
          { key: "Origin-Agent-Cluster", value: "?1" },
        ],
      },
      {
        // API: nenhum outro site pode ler as respostas como subrecurso (CORP) nem indexá-las
        source: "/api/:path*",
        headers: [
          { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
          { key: "X-Robots-Tag", value: "noindex" },
        ],
      },
      {
        // telas internas (leads, administração): fora dos buscadores
        source: "/admin/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
      {
        // confirmar e-mail / excluir dados (links dos e-mails de captação): fora dos buscadores e sem Referer
        source: "/interesse/:path*",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
    ];
  },
};

export default nextConfig;
