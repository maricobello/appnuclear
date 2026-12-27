import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { PDFDocument } from "pdf-lib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { plants } from "@/data/plants";
import { redePublicada } from "../scripts/cloudflare/rede.mjs";
import { analysisFixture } from "./fixtures/analysis.fixture";
import { mockRpc } from "./fixtures/mock-rpc";
import { pdfLinks } from "./fixtures/pdfLinks";

vi.mock("server-only", () => ({}));

/**
 * O site opera em uma rede por build (NEXT_PUBLIC_CHAIN_ID): BSC, BSC testnet ou a rede de teste da
 * própria Aferi (ufv-invest/testnet), em que um endereço só atende RPC, torneira e explorador.
 */
const REDE = "https://aferi-testnet.matheusricobello.workers.dev";
const genese = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../testnet/genese/deployments.json"), "utf8"));

async function comRede<T>(env: Record<string, string>, importar: () => Promise<T>): Promise<T> {
  vi.resetModules();
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  return importar();
}
const aferi = <T,>(importar: () => Promise<T>, extra: Record<string, string> = {}) => comRede({ NEXT_PUBLIC_CHAIN_ID: "202612", ...extra }, importar);

afterEach(() => vi.unstubAllEnvs());

describe("rede do build", () => {
  it.each([
    ["56", 56, "BNB Smart Chain", false],
    ["97", 97, "BNB Smart Chain Testnet", true],
    ["202612", 202612, "Aferi Testnet", true],
    ["1", 97, "BNB Smart Chain Testnet", true],
  ])("NEXT_PUBLIC_CHAIN_ID=%s", async (valor, id, nome, teste) => {
    const c = await comRede({ NEXT_PUBLIC_CHAIN_ID: valor }, () => import("@/lib/web3/chains"));
    expect([c.TARGET_CHAIN_ID, c.chainName, c.IS_TESTNET]).toEqual([id, nome, teste]);
  });

  it("o site publicado está numa rede que o código conhece", async () => {
    const { TARGET_CHAIN_ID } = await comRede({ NEXT_PUBLIC_CHAIN_ID: redePublicada() }, () => import("@/lib/web3/chains"));
    // uma rede desconhecida viraria a 97, sem aviso
    expect(String(TARGET_CHAIN_ID)).toBe(redePublicada());
  });

  it("a rede da Aferi usa um endereço só para RPC e explorador, com gás próprio", async () => {
    const c = await aferi(() => import("@/lib/web3/chains"));
    expect(c.RPC_URLS[202612]).toEqual([REDE]);
    expect(c.explorerUrl("tx", "0xabc")).toBe(`${REDE}/tx/0xabc`);
    expect(c.gasSymbol).toBe("TGAS");
    // o nó local dos testes substitui o endereço inteiro
    const local = await aferi(() => import("@/lib/web3/chains"), { NEXT_PUBLIC_AFERI_TESTNET_URL: "http://127.0.0.1:8601/" });
    expect(local.RPC_URLS[202612]).toEqual(["http://127.0.0.1:8601"]);
    expect(local.explorerUrl("address", "0x1")).toBe("http://127.0.0.1:8601/address/0x1");
  });

  it("a carteira recebe a rede com nome, gás e explorador, e as leituras em lote usam o Multicall3 dela", async () => {
    const { targetChain } = await aferi(() => import("@/lib/web3/network"));
    expect(targetChain).toMatchObject({
      id: 202612,
      name: "Aferi Testnet",
      nativeCurrency: { symbol: "TGAS", decimals: 18 },
      rpcUrls: { default: { http: [REDE] } },
      blockExplorers: { default: { url: REDE } },
      contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } },
      testnet: true,
    });
  });

  it("o navegador só pode falar com a rede do build", async () => {
    const pedir = async (env: Record<string, string>) => {
      const { proxy } = await comRede(env, () => import("@/proxy"));
      return /connect-src ([^;]+)/.exec(proxy(new NextRequest("https://ufv.example/")).headers.get("Content-Security-Policy")!)![1];
    };
    const naAferi = await pedir({ NEXT_PUBLIC_CHAIN_ID: "202612" });
    expect(naAferi).toContain(REDE);
    expect(naAferi).not.toContain("bnbchain.org");
    const naBsc = await pedir({ NEXT_PUBLIC_CHAIN_ID: "97" });
    expect(naBsc).toContain("https://data-seed-prebsc-1-s1.bnbchain.org:8545");
    expect(naBsc).not.toContain(REDE);
  });
});

describe("contratos na rede da Aferi", () => {
  it("os endereços do site são os da gênese da rede de teste", async () => {
    const { default: versionado } = await import("@/data/deployments.json");
    expect((versionado as Record<string, unknown>)["202612"]).toEqual(genese["202612"]);
  });

  it("dá os contratos do AFERI onde eles existem", async () => {
    const d = await aferi(() => import("@/lib/web3/deployments"));
    expect(d.aferiContracts()).toEqual({ chainId: 202612, paymentToken: genese["202612"].paymentToken, identityRegistry: genese["202612"].identityRegistry, ...genese["202612"].aferi });
    expect(d.aferiContracts(97)).toBeNull();
    expect(d.allContracts().map((c) => c.name)).toEqual(expect.arrayContaining(["aferi.token", "aferi.vault", "aferi.sale", "aferi.router", "aferi.founderLock"]));
  });

  it("valida o bloco do AFERI e aceita usina encerrada que está no catálogo", async () => {
    const { validateDeployments } = await import("@/lib/web3/deploymentsSchema");
    const abertas = plants.filter((p) => p.status !== "encerrada").map((p) => p.slug);
    const catalogo = plants.map((p) => p.slug);
    const com = (aferi: unknown) => ({ "202612": { ...genese["202612"], aferi } });
    const problemas = (raw: unknown) => {
      const r = validateDeployments(raw, abertas, catalogo);
      return r.ok ? [] : r.issues;
    };
    expect(problemas(genese)).toEqual([]);
    expect(problemas({ "202612": { ...genese["202612"], aferi: undefined } })).toEqual([]);
    const semVenda = { ...genese["202612"].aferi, sale: undefined };
    expect(problemas(com(semVenda)).join()).toContain("aferi.sale");
    expect(problemas(com({ ...genese["202612"].aferi, vault: genese["202612"].aferi.token })).join()).toContain("repetido");
  });
});

describe("relatório da usina na rede da Aferi", () => {
  it.each(["resumo", "completo"] as const)("aponta os contratos mesmo sem ler a rede (%s)", async (variant) => {
    const { renderAuditReport } = await aferi(() => import("@/lib/report"));
    const { token, offering } = genese["202612"].plants[analysisFixture.plant.slug];
    const doc = await PDFDocument.load(await renderAuditReport(analysisFixture, { siteUrl: "https://ufv.example", variant }));
    expect(pdfLinks(doc)).toEqual(expect.arrayContaining([`${REDE}/address/${token}`, `${REDE}/address/${offering}`]));
  });
});

describe("saúde da rede da Aferi", () => {
  it("bloco antigo é normal (só há bloco quando há transação) e não existe relayer de KYC", async () => {
    const { checkHealth } = await aferi(() => import("@/lib/web3/health"));
    const { transport } = mockRpc({ chainId: 202612, blockTimestamp: 1_800_000_000 - 40_000, code: new Set(["0xca11bde05977b3631167028862be2a173976ca11"]) });
    const r = await checkHealth({ transportFor: () => transport, now: () => 1_800_000_000_000, contracts: [] });
    expect(r.problems).toEqual([]);
    expect(r.status).toBe("ok");
    expect(r.network).toMatchObject({ chainId: 202612, name: "Aferi Testnet" });
    expect(r.relayer).toEqual({ enabled: false, applicable: false });
  });
});

describe("investir na rede da Aferi", () => {
  const conectada = { connected: true, wrongNetwork: false, signedIn: false, verified: false, amountOk: false, approved: false, committed: false };

  it("a torneira substitui o login por assinatura e o formulário de cadastro", async () => {
    const { currentStep, INVEST_STEPS, stepProgress } = await aferi(() => import("@/lib/invest/steps"));
    expect(INVEST_STEPS).toEqual(["connect", "network", "faucet", "amount", "approve", "commit", "receipt"]);
    expect(currentStep(conectada)).toBe("faucet");
    expect(currentStep({ ...conectada, verified: true })).toBe("amount");
    expect(stepProgress("faucet")).toMatchObject({ n: 3, total: 7 });
  });

  it("o site não recebe dados pessoais: o cadastro com documento fica fechado", async () => {
    const { POST } = await aferi(() => import("@/app/api/kyc/route"));
    const r = await POST(new NextRequest("https://ufv.example/api/kyc", { method: "POST", headers: { "Content-Type": "application/json", Origin: "https://ufv.example" }, body: "{}" }));
    expect(r.status).toBe(404);
  });

  it("o gás aparece na moeda da rede", async () => {
    const { formatGas } = await aferi(() => import("@/lib/invest/gas"));
    expect(formatGas(72_000_000_000_000n)).toBe("0,000072 TGAS");
  });

  it("USDT de teste tirado do contrato vale nas redes de teste, nunca na principal", async () => {
    const { checkTx } = await import("@/lib/invest/guard");
    const contratos = { offering: genese["202612"].aferi.sale, token: genese["202612"].aferi.token, paymentToken: genese["202612"].paymentToken, identityRegistry: genese["202612"].identityRegistry };
    const pedir = (chainId: 56 | 97 | 202612) => checkTx({ chainId, ...contratos }, { kind: "faucet", chainId, address: contratos.paymentToken, functionName: "faucet" });
    expect([pedir(202612), pedir(97), pedir(56)]).toEqual([[], [], ["faucet_mainnet"]]);
  });
});
