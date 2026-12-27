import { afterEach, describe, expect, it, vi } from "vitest";
import { FaucetError, requestFaucet } from "@/lib/web3/faucet";
import { AFERI_TESTNET_URL } from "@/lib/web3/chains";

const CARTEIRA = "0x1234567890AbcdEF1234567890aBcdef12345678";
const responder = (status: number, corpo: unknown) => {
  const fetch = vi.fn(async () => new Response(typeof corpo === "string" ? corpo : JSON.stringify(corpo), { status }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
};
const erro = async () => requestFaucet(CARTEIRA).then(() => null, (e: unknown) => e as FaucetError);

afterEach(() => vi.unstubAllGlobals());

describe("torneira da rede de teste", () => {
  it("pede só com o endereço e devolve o que foi entregue", async () => {
    const entregue = { endereco: CARTEIRA, transacoes: [{ etapa: "gas", hash: "0x1" }], saldos: { gas: "1", tusdt: "10000" }, verificada: true, proximoUso: 1_800_000_000 };
    const fetch = responder(200, entregue);
    await expect(requestFaucet(CARTEIRA)).resolves.toEqual(entregue);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${AFERI_TESTNET_URL}/torneira`);
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({ endereco: CARTEIRA });
  });

  it("a recusa traz o motivo e quando dá para pedir de novo", async () => {
    responder(429, { erro: "Esta carteira já usou a torneira.", codigo: "carteira_em_espera", proximoUso: 1_800_000_000 });
    expect(await erro()).toMatchObject({ code: "carteira_em_espera", nextAt: 1_800_000_000 });
  });

  it("rede fora do ar ou resposta estranha viram uma recusa só", async () => {
    responder(502, "<html>bad gateway</html>");
    expect(await erro()).toMatchObject({ code: "indisponivel" });
    responder(200, "<html>ok</html>");
    expect(await erro()).toMatchObject({ code: "indisponivel" });
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    expect(await erro()).toMatchObject({ code: "indisponivel" });
  });
});
