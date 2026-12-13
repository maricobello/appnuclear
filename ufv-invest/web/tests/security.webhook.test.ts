import { describe, expect, it, vi } from "vitest";
import { checkWebhookUrl, postWebhook } from "@/lib/security/webhook";

describe("SSRF: validação das URLs de webhook", () => {
  it.each([
    "https://hooks.zapier.com/hooks/catch/1/abc",
    "https://crm.example.com:8443/leads",
    "https://[2001:4860:4860::8888]/x",
  ])("aceita %s", (u) => {
    expect(checkWebhookUrl(u).ok).toBe(true);
  });

  it.each([
    ["http://hooks.example.com/x", "só https"],
    ["https://user:pass@hooks.example.com/x", "credenciais na URL"],
    ["https://localhost/x", "host interno"],
    ["https://api.localhost/x", "host interno"],
    ["https://intranet/x", "host interno"],
    ["https://metadata.google.internal/computeMetadata/v1/", "host interno"],
    ["https://127.0.0.1/x", "IP privado/reservado"],
    ["https://10.0.0.5/x", "IP privado/reservado"],
    ["https://172.20.1.1/x", "IP privado/reservado"],
    ["https://192.168.0.10/x", "IP privado/reservado"],
    ["https://169.254.169.254/latest/meta-data/", "IP privado/reservado"],
    ["https://100.64.0.1/x", "IP privado/reservado"],
    ["https://0.0.0.0/x", "IP privado/reservado"],
    ["https://2130706433/x", "IP privado/reservado"], // 127.0.0.1 em decimal
    ["https://0x7f.0.0.1/x", "IP privado/reservado"], // 127.0.0.1 em hexadecimal
    ["https://[::1]/x", "IP privado/reservado"],
    ["https://[fd00::1]/x", "IP privado/reservado"],
    ["https://[fe80::1]/x", "IP privado/reservado"],
    ["https://[::ffff:10.0.0.1]/x", "IP privado/reservado"],
    ["https://hooks.example.com:22/x", "porta não permitida"],
    ["javascript:alert(1)", "só https"],
    ["não é url", "malformada"],
  ])("recusa %s (%s)", (u, reason) => {
    expect(checkWebhookUrl(u)).toEqual({ ok: false, reason });
  });

  it("não chama fetch para URL bloqueada", async () => {
    const f = vi.fn();
    expect(await postWebhook("leads", "https://169.254.169.254/", undefined, { a: 1 }, f as unknown as typeof fetch)).toBe(false);
    expect(f).not.toHaveBeenCalled();
  });

  it("envia JSON sem seguir redirecionamentos, com token Bearer, e um 3xx conta como falha", async () => {
    const f = vi.fn(async () => new Response(null, { status: 302, headers: { location: "http://10.0.0.1/" } }));
    const ok = await postWebhook("kyc", "https://hooks.example.com/kyc", "segredo", { a: 1 }, f as unknown as typeof fetch);
    expect(ok).toBe(false);
    const [url, init] = f.mock.calls[0] as unknown as [URL, RequestInit];
    expect(String(url)).toBe("https://hooks.example.com/kyc");
    expect(init.redirect).toBe("manual");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer segredo");
    expect(init.body).toBe(JSON.stringify({ a: 1 }));
  });

  it("falha de rede não lança (o formulário do investidor não pode cair junto com o CRM)", async () => {
    const f = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(postWebhook("leads", "https://hooks.example.com/x", undefined, {}, f as unknown as typeof fetch)).resolves.toBe(false);
  });
});
