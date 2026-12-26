import { describe, expect, it } from "vitest";
import { attributionFrom, HOST_RE, normalizeUtm, referrerHost, UTM_RE } from "@/lib/leads/attribution";

describe("atribuição de primeiro toque", () => {
  it("normaliza utm_*: minúsculas, sem acento, espaços viram hífen, só caracteres seguros", () => {
    expect(normalizeUtm("Verão 2027")).toBe("verao-2027");
    expect(normalizeUtm("  Google  ")).toBe("google");
    expect(normalizeUtm("<script>")).toBe("script");
    expect(normalizeUtm("\u202e")).toBeUndefined();
    expect(normalizeUtm("")).toBeUndefined();
    expect(normalizeUtm(null)).toBeUndefined();
    expect(normalizeUtm("x".repeat(200))).toHaveLength(64);
  });

  it("referrer: só o host, só se for externo e http(s), nunca IP", () => {
    expect(referrerHost("https://www.google.com/search?q=cotas+solares", "aferi.example")).toBe("www.google.com");
    expect(referrerHost("https://aferi.example/usinas", "aferi.example")).toBeUndefined();
    expect(referrerHost("http://192.168.0.1/", "aferi.example")).toBeUndefined();
    expect(referrerHost("android-app://com.example", "aferi.example")).toBeUndefined();
    expect(referrerHost("", "aferi.example")).toBeUndefined();
    expect(referrerHost("não é url", "aferi.example")).toBeUndefined();
  });

  it("a partir da URL de entrada: campos vazios somem; sem nada, null", () => {
    expect(attributionFrom("https://aferi.example/?utm_source=Newsletter&utm_medium=E-mail&utm_campaign=Lançamento", "https://mail.example.com/")).toEqual({
      utm_source: "newsletter",
      utm_medium: "e-mail",
      utm_campaign: "lancamento",
      referrer: "mail.example.com",
    });
    expect(attributionFrom("https://aferi.example/usinas?utm_source=x", "")).toEqual({ utm_source: "x" });
    expect(attributionFrom("https://aferi.example/", "")).toBeNull();
  });

  it("clique antes de a página de entrada carregar: a campanha vem do endereço anterior, se for do próprio site", () => {
    const entrada = "https://aferi.example/?utm_source=Newsletter&utm_campaign=Verão&aceite=1";
    expect(attributionFrom("https://aferi.example/usinas", entrada)).toEqual({ utm_source: "newsletter", utm_campaign: "verao" });
    // a campanha do endereço atual vale mais que a da página anterior (sem misturar as duas)
    expect(attributionFrom("https://aferi.example/usinas?utm_medium=qr", entrada)).toEqual({ utm_medium: "qr" });
    // de outro site só o host interessa, nunca a query
    expect(attributionFrom("https://aferi.example/usinas", "https://blog.example.com/?utm_source=x")).toEqual({ referrer: "blog.example.com" });
    expect(attributionFrom("https://aferi.example/usinas", "https://aferi.example/")).toBeNull();
  });

  it("os formatos do servidor aceitam o que o cliente gera e recusam o resto", () => {
    expect(UTM_RE.test("verao-2027")).toBe(true);
    expect(UTM_RE.test("Verão")).toBe(false);
    expect(UTM_RE.test("a b")).toBe(false);
    expect(HOST_RE.test("www.google.com")).toBe(true);
    expect(HOST_RE.test("localhost")).toBe(false);
    expect(HOST_RE.test("10.0.0.1")).toBe(false);
    expect(HOST_RE.test("evil.example/path")).toBe(false);
  });
});
