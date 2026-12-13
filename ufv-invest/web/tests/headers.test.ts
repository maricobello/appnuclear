import { describe, expect, it } from "vitest";
import nextConfig from "../next.config";

describe("cabeçalhos de segurança (next.config.ts)", async () => {
  const rules = (await nextConfig.headers?.()) ?? [];
  const of = (source: string) => Object.fromEntries((rules.find((r) => r.source === source)?.headers ?? []).map((h) => [h.key, h.value]));

  it("todas as rotas: nosniff, HSTS com preload, anti-iframe, COOP e Permissions-Policy restritiva", () => {
    const h = of("/(.*)");
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
    expect(h["Strict-Transport-Security"]).toMatch(/max-age=63072000; includeSubDomains; preload/);
    expect(h["X-Frame-Options"]).toBe("DENY");
    expect(h["Cross-Origin-Opener-Policy"]).toBe("same-origin-allow-popups");
    expect(h["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    for (const f of ["camera=()", "microphone=()", "geolocation=()", "payment=()", "browsing-topics=()", "usb=(self)"]) expect(h["Permissions-Policy"]).toContain(f);
  });

  it("API: CORP same-origin e fora dos buscadores", () => {
    const h = of("/api/:path*");
    expect(h["Cross-Origin-Resource-Policy"]).toBe("same-origin");
    expect(h["X-Robots-Tag"]).toBe("noindex");
  });

  it("sem X-Powered-By", () => {
    expect(nextConfig.poweredByHeader).toBe(false);
  });
});
