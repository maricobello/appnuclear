import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isAddress, mailerConfig, parseAddressList, parseFrom, sendBatch, sendMail, type MailMessage } from "@/lib/leads/mailer";

const msg: MailMessage = { to: ["pessoa@example.com"], subject: "Assunto", html: "<p>oi</p>", text: "oi", replyTo: ["equipe@example.com"], headers: { "List-Unsubscribe": "<https://aferi.example/x>" } };

beforeEach(() => {
  process.env.RESEND_API_KEY = "re_test_dummy";
  process.env.LEADS_FROM_EMAIL = "Aferi Capital <avisos@example.com>";
  delete process.env.LEADS_TEAM_EMAIL;
});
afterEach(() => {
  delete process.env.RESEND_API_KEY;
  delete process.env.LEADS_FROM_EMAIL;
  delete process.env.LEADS_TEAM_EMAIL;
  vi.restoreAllMocks();
});

describe("configuração", () => {
  it("sem RESEND_API_KEY ou LEADS_FROM_EMAIL: desligado, sem chamada de rede", async () => {
    delete process.env.RESEND_API_KEY;
    const f = vi.fn();
    expect(mailerConfig()).toBeNull();
    expect(await sendMail("confirmacao", msg, {}, f)).toEqual({ ok: false, reason: "desligado" });
    expect(await sendBatch("oferta", [msg], {}, f)).toEqual({ ok: false, reason: "desligado" });
    expect(f).not.toHaveBeenCalled();
  });

  it("remetente: endereço simples ou 'Nome <endereço>'; quebra de linha (injeção de cabeçalho) é recusada", () => {
    expect(parseFrom("avisos@example.com")).toBe("Aferi Capital <avisos@example.com>");
    expect(parseFrom("Equipe Aferi <avisos@example.com>")).toBe("Equipe Aferi <avisos@example.com>");
    expect(parseFrom("avisos@example.com\r\nBcc: alvo@example.com")).toBeNull();
    expect(parseFrom("nao-e-email")).toBeNull();
    expect(parseFrom(undefined)).toBeNull();
  });

  it("lista da equipe: só endereços válidos, até 5", () => {
    expect(parseAddressList("a@example.com, lixo, b@example.com")).toEqual(["a@example.com", "b@example.com"]);
    expect(parseAddressList(Array.from({ length: 8 }, (_, i) => `p${i}@example.com`).join(","))).toHaveLength(5);
    expect(isAddress("x@example.com")).toBe(true);
    expect(isAddress("x@localhost")).toBe(false);
  });
});

describe("envio pela API da Resend (fetch simulado)", () => {
  it("POST /emails com Bearer, Idempotency-Key, reply_to e cabeçalhos de descadastro", async () => {
    const f = vi.fn(async () => Response.json({ id: "x" }));
    expect(await sendMail("confirmacao", msg, { idempotencyKey: "recibo-1" }, f)).toEqual({ ok: true });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    const h = init.headers as Record<string, string>;
    expect(h.authorization).toBe("Bearer re_test_dummy");
    expect(h["idempotency-key"]).toBe("recibo-1");
    expect(init.redirect).toBe("manual");
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({ from: "Aferi Capital <avisos@example.com>", to: ["pessoa@example.com"], subject: "Assunto", html: "<p>oi</p>", text: "oi", reply_to: ["equipe@example.com"] });
    expect(body.headers["List-Unsubscribe"]).toBe("<https://aferi.example/x>");
  });

  it("assunto com quebra de linha é achatado", async () => {
    const f = vi.fn(async () => Response.json({ id: "x" }));
    await sendMail("confirmacao", { ...msg, subject: "a\r\nBcc: x@example.com" }, {}, f);
    expect(JSON.parse(String((f.mock.calls[0] as unknown as [string, RequestInit])[1].body)).subject).toBe("a Bcc: x@example.com");
  });

  it("erro HTTP e falha de rede viram resultado (nunca exceção)", async () => {
    expect(await sendMail("confirmacao", msg, {}, vi.fn(async () => new Response("{}", { status: 422 })))).toEqual({ ok: false, reason: "config", status: 422 });
    expect(await sendMail("confirmacao", msg, {}, vi.fn(async () => new Response("{}", { status: 500 })))).toEqual({ ok: false, reason: "http", status: 500 });
    // redirecionamento não é seguido (a chave da API não vai para outro host)
    expect(await sendMail("confirmacao", msg, {}, vi.fn(async () => new Response(null, { status: 307, headers: { location: "https://outro.example" } })))).toEqual({ ok: false, reason: "http", status: 307 });
    expect(
      await sendMail(
        "confirmacao",
        msg,
        {},
        vi.fn(async () => {
          throw new TypeError("fetch failed");
        }),
      ),
    ).toEqual({ ok: false, reason: "rede" });
  });

  it("destinatário inválido não sai", async () => {
    const f = vi.fn();
    expect(await sendMail("confirmacao", { ...msg, to: ["nao-e-email"] }, {}, f)).toEqual({ ok: false, reason: "config" });
    expect(f).not.toHaveBeenCalled();
  });

  it("lote: POST /emails/batch com até 100 mensagens numa só requisição", async () => {
    const f = vi.fn(async () => Response.json({ data: [] }));
    const many = Array.from({ length: 100 }, (_, i) => ({ ...msg, to: [`p${i}@example.com`] }));
    expect(await sendBatch("oferta", many, { idempotencyKey: "oferta-x" }, f)).toEqual({ ok: true });
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails/batch");
    expect(JSON.parse(String(init.body))).toHaveLength(100);
    expect(await sendBatch("oferta", [...many, msg], {}, f)).toEqual({ ok: false, reason: "config" });
    expect(await sendBatch("oferta", [], {}, f)).toEqual({ ok: false, reason: "config" });
    expect(f).toHaveBeenCalledTimes(1);
  });
});
