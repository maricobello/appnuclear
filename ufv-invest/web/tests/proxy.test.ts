import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";

function csp(): Record<string, string> {
  const res = proxy(new NextRequest("https://ufv.example/usinas"));
  const header = res.headers.get("Content-Security-Policy") ?? "";
  return Object.fromEntries(
    header.split(";").map((d) => {
      const [k, ...v] = d.trim().split(/\s+/);
      return [k, v.join(" ")];
    }),
  );
}

describe("CSP (proxy.ts)", () => {
  const wc = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID;
  afterEach(() => {
    if (wc === undefined) delete process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID;
    else process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID = wc;
  });

  it("sem WalletConnect: scripts e estilos só com nonce; nada de unsafe-inline em script/style", () => {
    delete process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID;
    const p = csp();
    expect(p["script-src"]).toMatch(/^'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'$/);
    expect(p["style-src"]).toMatch(/^'self' 'nonce-[A-Za-z0-9+/=]+'$/);
    expect(p["frame-ancestors"]).toBe("'none'");
    expect(p["object-src"]).toBe("'none'");
    expect(p["connect-src"]).not.toContain("web3modal");
  });

  it("[auditoria] com WalletConnect: libera o que o modal do AppKit usa, sem afrouxar script-src", () => {
    process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID = "test-project";
    const p = csp();
    // <style> injetado sem nonce pelo AppKit; um nonce na diretiva anularia o 'unsafe-inline'
    expect(p["style-src"]).toBe("'self' 'unsafe-inline'");
    expect(p["connect-src"]).toContain("https://api.web3modal.org");
    expect(p["img-src"]).toContain("https://api.web3modal.org");
    expect(p["font-src"]).toContain("https://fonts.reown.com");
    expect(p["script-src"]).not.toContain("unsafe-inline");
    expect(p["script-src"]).toContain("'strict-dynamic'");
  });
});

describe("CSP com Cloudflare (Turnstile e Web Analytics)", () => {
  const keys = ["NEXT_PUBLIC_TURNSTILE_SITE_KEY", "NEXT_PUBLIC_CF_BEACON_TOKEN"] as const;
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  afterEach(() => {
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  it("desligados: nenhum host da Cloudflare na CSP", () => {
    for (const k of keys) delete process.env[k];
    const header = proxy(new NextRequest("https://ufv.example/")).headers.get("Content-Security-Policy") ?? "";
    expect(header).not.toContain("cloudflare");
  });

  it("Turnstile ligado: challenges.cloudflare.com em script/frame/connect-src, sem afrouxar o resto", () => {
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "1x00000000000000000000AA";
    delete process.env.NEXT_PUBLIC_CF_BEACON_TOKEN;
    const p = csp();
    expect(p["script-src"]).toMatch(/'nonce-[^']+' 'strict-dynamic' https:\/\/challenges\.cloudflare\.com$/);
    expect(p["frame-src"]).toContain("https://challenges.cloudflare.com");
    expect(p["connect-src"]).toContain("https://challenges.cloudflare.com");
    expect(p["script-src"]).not.toContain("unsafe-inline");
    expect(p["frame-ancestors"]).toBe("'none'");
    expect(p["connect-src"]).not.toContain("cloudflareinsights");
  });

  it("Web Analytics ligado: beacon em script-src e envio para cloudflareinsights.com", () => {
    delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
    process.env.NEXT_PUBLIC_CF_BEACON_TOKEN = "0123456789abcdef0123456789abcdef";
    const p = csp();
    expect(p["script-src"]).toContain("https://static.cloudflareinsights.com");
    expect(p["connect-src"]).toContain("https://cloudflareinsights.com");
    expect(p["frame-src"]).not.toContain("challenges.cloudflare.com");
  });
});
