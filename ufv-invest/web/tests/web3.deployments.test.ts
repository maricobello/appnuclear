import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getAddress } from "viem";
import committed from "@/data/deployments.json";
import { plants } from "@/data/plants";
import { validateDeployments } from "@/lib/web3/deploymentsSchema";
import { deploymentsSource, E2E_OVERRIDE_ALLOWED, rawDeployments } from "@/lib/web3/deployments";

/**
 * Formato do src/data/deployments.json (gerado por contracts/scripts/deploy.ts): endereços checksum,
 * chainId da BSC e todas as ofertas abertas do catálogo quando a rede está implantada.
 */
const open = plants.filter((p) => p.status !== "encerrada").map((p) => p.slug);
const A = (n: number) => getAddress(`0x${n.toString(16).padStart(40, "0")}`);
function full(chain = "97", slugs = open) {
  let n = 100;
  return { [chain]: { identityRegistry: A(1), paymentToken: A(2), paymentTokenDecimals: 18, plants: Object.fromEntries(slugs.map((s) => [s, { token: A(n++), offering: A(n++) }])) } };
}

describe("deployments.json", () => {
  it("o arquivo versionado é válido e traz a rede de teste da Aferi completa", () => {
    const r = validateDeployments(committed, open, plants.map((p) => p.slug));
    expect(r).toEqual(expect.objectContaining({ ok: true }));
    expect(committed["202612"].aferi).toBeDefined();
  });

  it("as ofertas abertas do catálogo são as mesmas do config dos contratos (base da regra 'todas presentes')", () => {
    const cfg = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../contracts/config/plants.json"), "utf8")) as { plants: { slug: string }[] };
    expect(cfg.plants.map((p) => p.slug).sort()).toEqual([...open].sort());
  });

  it("aceita uma rede completa (testnet e mainnet)", () => {
    expect(validateDeployments(full("97"), open).ok).toBe(true);
    expect(validateDeployments({ ...full("97"), ...full("56") }, open).ok).toBe(true);
  });

  it.each([
    ["endereço sem checksum", () => ({ "97": { ...full()["97"], identityRegistry: "0x52908400098527886e0f7030069857d2e4169ee7" } }), /checksum/],
    ["endereço inválido", () => ({ "97": { ...full()["97"], paymentToken: "0x123" } }), /endereço inválido/],
    ["endereço zero", () => ({ "97": { ...full()["97"], paymentToken: "0x0000000000000000000000000000000000000000" } }), /endereço inválido/],
    ["rede desconhecida", () => ({ "1": full()["97"] }), /.+/],
    ["campo desconhecido", () => ({ "97": { ...full()["97"], owner: A(9) } }), /.+/],
    ["decimais fora da faixa", () => ({ "97": { ...full()["97"], paymentTokenDecimals: 77 } }), /.+/],
    ["usina sem oferta", () => ({ "97": { ...full()["97"], plants: { ...full()["97"].plants, [open[0]]: { token: A(50) } } } }), /offering/],
    ["usina do catálogo ausente", () => full("97", open.slice(1)), new RegExp(`ausente: ${open[0]}`)],
    ["usina fora do catálogo", () => full("97", [...open, "ufv-inexistente"]), /fora do catálogo/],
    ["sem token de pagamento", () => ({ "97": { ...full()["97"], paymentToken: undefined } }), /paymentToken ausente/],
    ["contratos sem registro (pela metade)", () => ({ "97": { paymentToken: A(2) } }), /pela metade/],
    ["endereço repetido", () => ({ "97": { ...full()["97"], paymentToken: A(1) } }), /repetido/],
  ])("rejeita: %s", (_name, make, msg) => {
    const r = validateDeployments(JSON.parse(JSON.stringify(make())), open);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues.join("\n")).toMatch(msg);
  });

  it("o JSON gerado pelo script de deploy (toWebDeployment) passa na validação", async () => {
    const { toWebDeployment } = await import("../../contracts/scripts/lib/deployments");
    const rec = (n: number) => ({ address: A(n), args: [] });
    const record = {
      chainId: 97,
      network: "bscTestnet",
      deployer: A(7),
      admin: A(7),
      distributor: A(7),
      compliance: A(7),
      updatedAt: "",
      identityRegistry: rec(1),
      paymentToken: { ...rec(2), decimals: 18, symbol: "tUSDT", mock: true },
      plants: Object.fromEntries(open.map((s, i) => [s, { token: rec(100 + 2 * i), offering: rec(101 + 2 * i), params: {} }])),
      pendingAdminTransfers: [],
    };
    expect(validateDeployments({ "97": toWebDeployment(record) }, open)).toEqual(expect.objectContaining({ ok: true }));
  });

  it("o ponto de injeção dos testes E2E fica desligado fora do ambiente de teste com nó local", () => {
    // nos testes unitários o RPC não é de loopback: o arquivo versionado é a fonte
    expect(E2E_OVERRIDE_ALLOWED).toBe(false);
    expect(deploymentsSource).toBe("arquivo");
    expect(rawDeployments()).toEqual(committed);
  });
});
