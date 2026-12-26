import { afterEach, describe, expect, it, vi } from "vitest";
import { signToken } from "@/lib/auth/token";
import { CONFIRM_TOKEN_TTL_S, leadId, leadToken, newProtocol, normalizeEmail, OPTOUT_TOKEN_TTL_S, readLeadToken } from "@/lib/leads/tokens";

const ID = leadId("pessoa@example.com");

afterEach(() => vi.useRealTimers());

describe("id do lead (índice por hash do e-mail)", () => {
  it("mesmo e-mail com caixa/espaços diferentes → mesmo id; o id não contém o e-mail", () => {
    expect(leadId("  Pessoa@Example.COM ")).toBe(ID);
    expect(normalizeEmail(" A@B.example ")).toBe("a@b.example");
    expect(ID).toMatch(/^[a-f0-9]{32}$/);
    expect(leadId("outra@example.com")).not.toBe(ID);
  });

  it("protocolo mantém o formato de antes", () => {
    expect(newProtocol()).toMatch(/^AF-[0-9A-F]{8}$/);
  });
});

describe("tokens dos links (confirmar / sair)", () => {
  it("token íntegro devolve o id e quando foi emitido", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T00:00:00Z"));
    const emitidoEm = Date.now();
    const confirmar = leadToken("confirmar", ID);
    const sair = leadToken("sair", ID);
    vi.setSystemTime(emitidoEm + 5 * 86_400_000);
    expect(readLeadToken("confirmar", confirmar)).toEqual({ ok: true, id: ID, emitidoEm });
    expect(readLeadToken("sair", sair)).toEqual({ ok: true, id: ID, emitidoEm });
  });

  it("adulterado (corpo ou assinatura) → inválido", () => {
    const t = leadToken("sair", ID);
    const [body, sig] = t.split(".");
    const other = Buffer.from(JSON.stringify({ id: leadId("vitima@example.com"), exp: 9_999_999_999 })).toString("base64url");
    expect(readLeadToken("sair", `${other}.${sig}`)).toEqual({ ok: false, reason: "invalido" });
    expect(readLeadToken("sair", `${body}.${sig[0] === "A" ? "B" : "A"}${sig.slice(1)}`)).toEqual({ ok: false, reason: "invalido" });
    expect(readLeadToken("sair", "lixo")).toEqual({ ok: false, reason: "invalido" });
    expect(readLeadToken("sair", "")).toEqual({ ok: false, reason: "invalido" });
    expect(readLeadToken("sair", null)).toEqual({ ok: false, reason: "invalido" });
    expect(readLeadToken("sair", "x".repeat(600))).toEqual({ ok: false, reason: "invalido" });
  });

  it("propósito separado: o link de confirmar não exclui, e o de sair não confirma; a sessão também não serve", () => {
    expect(readLeadToken("sair", leadToken("confirmar", ID)).ok).toBe(false);
    expect(readLeadToken("confirmar", leadToken("sair", ID)).ok).toBe(false);
    const session = signToken({ id: ID, address: "0x0000000000000000000000000000000000000001", exp: Math.floor(Date.now() / 1000) + 60 }, "session");
    expect(readLeadToken("sair", session).ok).toBe(false);
  });

  it("id fora do formato, mesmo assinado, é recusado", () => {
    const t = signToken({ id: "pessoa@example.com", exp: Math.floor(Date.now() / 1000) + 60 }, "lead-optout");
    expect(readLeadToken("sair", t)).toEqual({ ok: false, reason: "invalido" });
  });

  it("confirmação vence em 30 dias (página 'expirado'); depois de 120 dias, inválido", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T00:00:00Z"));
    const t = leadToken("confirmar", ID);
    vi.setSystemTime(new Date(Date.now() + (CONFIRM_TOKEN_TTL_S - 60) * 1000));
    expect(readLeadToken("confirmar", t).ok).toBe(true);
    vi.setSystemTime(new Date(Date.now() + 120 * 1000));
    expect(readLeadToken("confirmar", t)).toEqual({ ok: false, reason: "expirado" });
    vi.setSystemTime(new Date("2026-12-01T00:00:00Z").getTime() + 121 * 86_400_000);
    expect(readLeadToken("confirmar", t)).toEqual({ ok: false, reason: "invalido" });
  });

  it("link de sair vale mais que a retenção máxima (2 anos) e depois vence", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T00:00:00Z"));
    const t = leadToken("sair", ID);
    vi.setSystemTime(new Date(Date.now() + 730 * 86_400_000));
    expect(readLeadToken("sair", t).ok).toBe(true);
    vi.setSystemTime(new Date("2026-12-01T00:00:00Z").getTime() + (OPTOUT_TOKEN_TTL_S + 60) * 1000);
    expect(readLeadToken("sair", t).ok).toBe(false);
  });
});
