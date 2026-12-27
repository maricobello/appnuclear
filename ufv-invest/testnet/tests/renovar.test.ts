import { describe, expect, it } from "vitest";
import { escolher, horarioFresco, lerPublicada } from "../scripts/renovar.ts";

const s = (iso: string) => Date.parse(iso) / 1000;
const DIA = 86_400;

it("o horário de uma gênese nova é a última meia-noite UTC em que cabe a vida da montagem", () => {
  expect(horarioFresco(s("2027-01-04T13:00:00Z"), 37)).toBe(s("2027-01-03T00:00:00Z"));
  expect(horarioFresco(s("2027-01-04T12:59:59Z"), 37)).toBe(s("2027-01-02T00:00:00Z"));
});

describe("o que publicar", () => {
  const agora = s("2027-01-25T14:00:00Z");
  const fresco = s("2027-01-24T00:00:00Z");
  /** Montagem em que a versão depende dos contratos e do horário, como a de verdade. */
  const decidir = async (publicada: { genese: string; desde: number } | undefined, contratos = "v1") => {
    const montagens: number[] = [];
    const montar = async (horario: number) => {
      montagens.push(horario);
      return { genese: { versao: `${contratos}/${horario}`, horario } };
    };
    const { montagem, recomeca } = await escolher({ publicada, agora, horasDeVida: 37 }, montar);
    return { horario: montagem.genese.horario, recomeca, montagens: montagens.length };
  };
  const noAr = (dias: number, contratos = "v1") => ({ genese: `${contratos}/${agora - dias * DIA}`, desde: agora - dias * DIA });

  it("sem rede no ar, uma gênese nova", async () => {
    expect(await decidir(undefined)).toEqual({ horario: fresco, recomeca: true, montagens: 1 });
  });
  it("mesmos contratos e rede recente: a mesma gênese, e ninguém perde nada", async () => {
    expect(await decidir(noAr(20))).toEqual({ horario: agora - 20 * DIA, recomeca: false, montagens: 1 });
  });
  it("contratos mudaram: já que vai recomeçar, recomeça com data nova", async () => {
    expect(await decidir(noAr(3), "v2")).toEqual({ horario: fresco, recomeca: true, montagens: 2 });
  });
  it("rede com 21 dias: recomeça, antes de as ofertas acabarem", async () => {
    expect(await decidir(noAr(21))).toEqual({ horario: fresco, recomeca: true, montagens: 1 });
  });
});

describe("a rede publicada", () => {
  const ler = (...respostas: (Response | Error)[]) => {
    let pedidos = 0;
    const buscar = async () => {
      const r = respostas[Math.min(pedidos++, respostas.length - 1)];
      if (r instanceof Error) throw r;
      return r.clone();
    };
    return lerPublicada("https://rede.exemplo", { buscar, espera: 0 }).then((lida) => ({ lida, pedidos }));
  };
  const saude = Response.json({ ok: true, genese: "abc", desde: 1_798_156_800, chainId: 202612 });

  it("vem de /saude", async () => {
    expect(await ler(saude)).toEqual({ lida: { genese: "abc", desde: 1_798_156_800 }, pedidos: 1 });
  });
  it("endereço sem rede, rede quebrada ou versão sem data: publica uma nova", async () => {
    expect((await ler(new Response("There is nothing here yet", { status: 404 }))).lida).toBeUndefined();
    expect((await ler(new Response("error code: 1101", { status: 500 }))).lida).toBeUndefined();
    expect((await ler(Response.json({ ok: true, genese: "abc" }))).lida).toBeUndefined();
  });
  it("uma falha passageira não derruba a rede de ninguém: tenta de novo", async () => {
    expect(await ler(new Error("ECONNRESET"), new Response("", { status: 503 }), saude)).toMatchObject({ lida: { genese: "abc" }, pedidos: 3 });
  });
  it("sem resposta nenhuma, para em vez de recomeçar às cegas", async () => {
    await expect(ler(new Error("ENOTFOUND"))).rejects.toThrow(/não respondeu/);
  });
});
