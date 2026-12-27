import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { PlantAnalysis } from "@/lib/types";
import { analysisFixturesBySlug, FIXTURE_GENERATED_AT } from "./fixtures/analysis.fixture";

/**
 * Análise publicada (src/lib/publishedAnalysis.ts) com um pacote simulado: vale a que foi junto na
 * publicação, sem consultar fonte nenhuma. Sem ela, ou vencida, o site calcula na hora.
 */
vi.mock("server-only", () => ({}));
vi.mock("@/lib/web3/server", () => ({ readOnChainState: vi.fn(async () => null) }));

const ANALYSES = Object.values(analysisFixturesBySlug) as PlantAnalysis[];
const [A] = ANALYSES;
const DATA = "analises/dados.json";
const DAY = 86_400_000;

const CONTEXT = Symbol.for("__cloudflare-context__");
const g = globalThis as unknown as Record<symbol, unknown>;
const assets = vi.fn<(url: string) => Promise<Response>>();
const network = vi.fn(async () => {
  throw new TypeError("sem rede neste teste");
});

/** arquivos do pacote; o que não estiver aqui responde 404, como na Cloudflare */
function packaged(files: Record<string, string>) {
  assets.mockImplementation(async (url) => {
    const body = files[new URL(url).pathname.slice(1)];
    return body === undefined ? new Response("não encontrado", { status: 404 }) : new Response(body);
  });
}
const daysAfterPublishing = (n: number) => vi.setSystemTime(new Date(Date.parse(FIXTURE_GENERATED_AT) + n * DAY));

beforeEach(() => {
  vi.resetModules(); // servidor recém-ligado: nada em memória
  vi.useFakeTimers({ toFake: ["Date"] });
  daysAfterPublishing(1);
  vi.stubGlobal("fetch", network);
  g[CONTEXT] = { env: { ASSETS: { fetch: assets } } };
  packaged({ [DATA]: JSON.stringify(ANALYSES) });
});
afterEach(() => {
  delete g[CONTEXT];
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("getPlantAnalysis", () => {
  it("usa a análise do pacote, lida uma vez, sem consultar fonte nenhuma", async () => {
    const { getAllAnalyses, getPlantAnalysis } = await import("@/lib/analysis");
    expect(await getPlantAnalysis(A.plant.slug)).toEqual(A);
    expect(await getPlantAnalysis(A.plant.slug)).toEqual(A);
    expect(assets).toHaveBeenCalledTimes(1);
    expect(network).not.toHaveBeenCalled();
    expect(await getPlantAnalysis("nao-existe")).toBeNull();
    expect((await getAllAnalyses()).map((a) => a.dataHash)).toEqual(expect.arrayContaining(ANALYSES.map((a) => a.dataHash)));
  });

  it("a página que mostra todas as usinas também lê o pacote uma vez só", async () => {
    const { getAllAnalyses } = await import("@/lib/analysis");
    expect(await getAllAnalyses()).toHaveLength(ANALYSES.length);
    expect(assets).toHaveBeenCalledTimes(1);
  });

  it("vale por 30 dias; depois disso o site calcula na hora", async () => {
    const { getPlantAnalysis } = await import("@/lib/analysis");
    daysAfterPublishing(29);
    expect((await getPlantAnalysis(A.plant.slug))!.dataHash).toBe(A.dataHash);
    daysAfterPublishing(31);
    const fresh = await getPlantAnalysis(A.plant.slug);
    expect(network).toHaveBeenCalled();
    expect(fresh!.generatedAt.slice(0, 10)).toBe(new Date().toISOString().slice(0, 10));
    expect(fresh!.dataHash).not.toBe(A.dataHash);
  });

  it("sem o arquivo, calcula na hora; uma falha de leitura não fica guardada", async () => {
    const { getPlantAnalysis } = await import("@/lib/analysis");
    packaged({});
    expect((await getPlantAnalysis(A.plant.slug))!.dataHash).not.toBe(A.dataHash);
    assets.mockRejectedValueOnce(new Error("binding indisponível"));
    expect((await getPlantAnalysis(A.plant.slug))!.dataHash).not.toBe(A.dataHash);
    packaged({ [DATA]: JSON.stringify(ANALYSES) });
    expect((await getPlantAnalysis(A.plant.slug))!.dataHash).toBe(A.dataHash);
  });

  it("fora da Cloudflare não há pacote: calcula na hora", async () => {
    delete g[CONTEXT];
    const { getPlantAnalysis } = await import("@/lib/analysis");
    expect((await getPlantAnalysis(A.plant.slug))!.dataHash).not.toBe(A.dataHash);
  });
});

describe("respostas das fontes para a publicação seguinte", () => {
  it("taxas e cotações valem por 30 dias; clima e dados do município, por um ano", async () => {
    const { usableAnswers } = await import("@/lib/publishedAnalysis");
    const now = Date.parse("2026-12-28T07:43:00Z");
    const ago = (days: number) => ({ fetchedAt: new Date(now - days * DAY).toISOString(), body: {} });
    const kept = usableAnswers(
      {
        "bcb-sgs-432": ago(29),
        "bcb-sgs-1": ago(31),
        "https://api.coingecko.com/api/v3/simple/price": ago(31),
        "https://re.jrc.ec.europa.eu/api/v5_3/PVcalc?lat=1": ago(300),
        "https://power.larc.nasa.gov/api/temporal/climatology/point?a=1": ago(400),
        "https://servicodados.ibge.gov.br/api/v1/localidades": { fetchedAt: "sem data", body: {} },
      },
      now,
    );
    expect([...kept.keys()]).toEqual(["bcb-sgs-432", "https://re.jrc.ec.europa.eu/api/v5_3/PVcalc?lat=1"]);
  });
});

describe("PDFs prontos", () => {
  const getPdf = async (query = "") => {
    const { GET } = await import("@/app/api/usinas/[slug]/relatorio/route");
    return GET(new NextRequest(`http://localhost/api/usinas/${A.plant.slug}/relatorio${query}`), { params: Promise.resolve({ slug: A.plant.slug }) });
  };
  const nameOf = async (variant: string) => {
    const { defaultReportId } = await import("@/lib/report");
    return `${defaultReportId(A, new Date(A.generatedAt))}-${variant}.pdf`;
  };

  it("resumo e completo saem do pacote, com o nome e a impressão digital da análise", async () => {
    const [resumo, completo] = [await nameOf("resumo"), await nameOf("completo")];
    packaged({ [DATA]: JSON.stringify(ANALYSES), [`analises/${resumo}`]: "PDF resumo", [`analises/${completo}`]: "PDF completo" });
    const res = await getPdf();
    expect(await res.text()).toBe("PDF resumo");
    expect(res.headers.get("Content-Type")).toBe("application/pdf");
    expect(res.headers.get("Content-Disposition")).toBe(`attachment; filename="${resumo}"`);
    expect(res.headers.get("X-Data-Hash")).toBe(A.dataHash);
    expect(res.headers.get("X-Report-Variant")).toBe("resumo");
    expect(await (await getPdf("?versao=completa")).text()).toBe("PDF completo");
  });

  it("sem o arquivo pronto, o relatório é feito na hora com a mesma análise", async () => {
    const res = await getPdf();
    expect((await res.text()).slice(0, 5)).toBe("%PDF-");
    expect(res.headers.get("X-Data-Hash")).toBe(A.dataHash);
  });

  it("usina com contrato na blockchain: feito na hora, porque leva a captação do momento", async () => {
    vi.doMock("@/lib/web3/deployments", async (original) => ({ ...(await original<object>()), plantContracts: () => ({ chainId: 97, token: "0x1" }) }));
    try {
      packaged({ [DATA]: JSON.stringify(ANALYSES), [`analises/${await nameOf("resumo")}`]: "PDF velho" });
      expect((await (await getPdf()).text()).slice(0, 5)).toBe("%PDF-");
      const { readOnChainState } = await import("@/lib/web3/server");
      expect(readOnChainState).toHaveBeenCalledWith(A.plant.slug);
    } finally {
      vi.doUnmock("@/lib/web3/deployments");
    }
  });

  it("na rede de teste da Aferi vale o PDF do pacote, mesmo com contrato", async () => {
    vi.stubEnv("NEXT_PUBLIC_CHAIN_ID", "202612");
    const { plantContracts } = await import("@/lib/web3/deployments");
    expect(plantContracts(A.plant.slug)).not.toBeNull();
    packaged({ [DATA]: JSON.stringify(ANALYSES), [`analises/${await nameOf("resumo")}`]: "PDF resumo" });
    expect(await (await getPdf()).text()).toBe("PDF resumo");
  });

  it("carteira de demonstração também sai do pacote", async () => {
    const { demoReport } = await import("@/lib/advisor");
    const { portfolioReportHash, portfolioReportId } = await import("@/lib/report/portfolio");
    const { getAllAnalyses } = await import("@/lib/analysis");
    const report = demoReport(await getAllAnalyses());
    const { hash } = portfolioReportHash(report);
    const id = portfolioReportId(report, hash);
    packaged({ [DATA]: JSON.stringify(ANALYSES), [`analises/${id}.pdf`]: "PDF da demonstração" });
    const { GET } = await import("@/app/api/usinas/carteira/relatorio/route");
    const res = await GET(new NextRequest("http://localhost/api/usinas/carteira/relatorio?modo=demo"));
    expect(await res.text()).toBe("PDF da demonstração");
    expect(res.headers.get("X-Data-Hash")).toBe(hash);
    expect(res.headers.get("Content-Disposition")).toBe(`attachment; filename="${id}.pdf"`);
  });
});
