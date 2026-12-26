import { afterEach, describe, expect, it, vi } from "vitest";
import { FallbackLeadStore, fitMeta, fromMeta, getLeadStore, KvLeadStore, META_MAX_BYTES, MemoryLeadStore, memoryLeadStore, setLeadStore, toMeta, type KVNamespaceLike } from "@/lib/leads/store";
import { RETENTION_CONFIRMED_S, RETENTION_UNCONFIRMED_S, summarize, type LeadRecord } from "@/lib/leads/types";

/** KV da Cloudflare simulado: valor, metadados, expiração e paginação por cursor; conta as operações. */
class FakeKV implements KVNamespaceLike {
  data = new Map<string, { value: string; metadata?: unknown; ttl?: number }>();
  ops = { get: 0, put: 0, delete: 0, list: 0 };
  failing = false;
  pageSize = 1000;

  private check() {
    if (this.failing) throw new Error("KV fora do ar");
  }
  async get(key: string) {
    this.check();
    this.ops.get++;
    const e = this.data.get(key);
    return e ? (JSON.parse(e.value) as unknown) : null;
  }
  async put(key: string, value: string, o?: { expirationTtl?: number; metadata?: unknown }) {
    this.check();
    this.ops.put++;
    if (o?.metadata !== undefined && new TextEncoder().encode(JSON.stringify(o.metadata)).length > 1024) throw new Error("metadata > 1024 bytes");
    this.data.set(key, { value, metadata: o?.metadata, ttl: o?.expirationTtl });
  }
  async delete(key: string) {
    this.check();
    this.ops.delete++;
    this.data.delete(key);
  }
  async list(o?: { prefix?: string; limit?: number; cursor?: string }) {
    this.check();
    this.ops.list++;
    const keys = [...this.data.keys()].filter((k) => k.startsWith(o?.prefix ?? "")).sort();
    const start = Number(o?.cursor ?? 0);
    const size = Math.min(o?.limit ?? 1000, this.pageSize);
    const page = keys.slice(start, start + size);
    const done = start + size >= keys.length;
    return { keys: page.map((name) => ({ name, metadata: this.data.get(name)!.metadata })), list_complete: done, cursor: done ? undefined : String(start + size) };
  }
}

let n = 0;
function record(over: Partial<LeadRecord> = {}): LeadRecord {
  const id = (++n).toString(16).padStart(32, "a");
  const at = new Date(Date.UTC(2026, 11, 1, 12, n)).toISOString();
  return {
    v: 1,
    id,
    email: `pessoa${n}@example.com`,
    idioma: "pt",
    criadoEm: at,
    atualizadoEm: at,
    consentimentoEm: at,
    confirmacao: { estado: "pendente", envios: 0 },
    usinas: ["ufv-horizonte-azul"],
    tipos: ["interesse"],
    totalPedidos: 1,
    pedidos: [{ protocolo: `AF-0000000${n % 10}`, em: at, tipo: "interesse", usina: "ufv-horizonte-azul", origem: "usina" }],
    origem: "usina",
    ...over,
  };
}

afterEach(() => {
  setLeadStore(null);
  memoryLeadStore.clear();
  delete (globalThis as Record<symbol, unknown>)[Symbol.for("__cloudflare-context__")];
});

describe("resumo nos metadados do KV", () => {
  it("toMeta → fromMeta preserva o que a lista, o CSV e o aviso de oferta usam", () => {
    const r = record({ nome: "Ana Exemplo", telefone: "+55 11 99999-0000", confirmadoEm: "2026-12-02T10:00:00.000Z", atribuicao: { utm_source: "newsletter", utm_medium: "email", utm_campaign: "verao-2027", referrer: "www.example.org" } });
    const s = summarize(r);
    expect(fromMeta(r.id, toMeta(s))).toEqual({ ...s, criadoEm: s.criadoEm, atualizadoEm: s.atualizadoEm });
  });

  it("cabe em 1024 bytes: corta atribuição, nome e usinas antigas — nunca o e-mail", () => {
    const r = record({ nome: "N".repeat(120), usinas: Array.from({ length: 12 }, (_, i) => `usina-com-nome-bem-comprido-numero-${i}`), atribuicao: { utm_source: "s".repeat(64), utm_medium: "m".repeat(64), utm_campaign: "c".repeat(64), referrer: `${"r".repeat(60)}.example.com` } });
    const meta = toMeta(summarize(r));
    expect(new TextEncoder().encode(JSON.stringify(meta)).length).toBeLessThanOrEqual(META_MAX_BYTES);
    expect(meta.e).toBe(r.email);
    expect(meta.s.at(-1)).toBe("usina-com-nome-bem-comprido-numero-11");
    expect(meta.r).toBeUndefined();
  });

  it("fitMeta não mexe no que já cabe", () => {
    const m = toMeta(summarize(record()));
    expect(fitMeta(m)).toEqual(m);
  });

  it("metadado estranho (outra versão, lixo) é ignorado", () => {
    expect(fromMeta("x", null)).toBeNull();
    expect(fromMeta("x", { v: 2, e: "a@example.com" })).toBeNull();
    expect(fromMeta("x", "texto")).toBeNull();
  });
});

describe("KvLeadStore (binding LEADS)", () => {
  it("uma escrita por envio; retenção pela expiração do KV (90 dias sem confirmar, 2 anos confirmado)", async () => {
    const kv = new FakeKV();
    const store = new KvLeadStore(kv);
    const r = record();
    await store.save(r);
    expect(kv.ops.put).toBe(1);
    expect(kv.data.get(`lead:${r.id}`)?.ttl).toBe(RETENTION_UNCONFIRMED_S);
    expect(await store.get(r.id)).toEqual(r);

    const confirmed = await store.markConfirmed(r.id, "2026-12-03T00:00:00.000Z");
    expect(confirmed?.confirmadoEm).toBe("2026-12-03T00:00:00.000Z");
    expect(kv.data.get(`lead:${r.id}`)?.ttl).toBe(RETENTION_CONFIRMED_S);
    // confirmar de novo não escreve
    const puts = kv.ops.put;
    await store.markConfirmed(r.id, "2026-12-04T00:00:00.000Z");
    expect(kv.ops.put).toBe(puts);
    expect((await store.get(r.id))?.confirmadoEm).toBe("2026-12-03T00:00:00.000Z");
  });

  it("a chave é o id (hash), nunca o e-mail", async () => {
    const kv = new FakeKV();
    await new KvLeadStore(kv).save(record());
    for (const k of kv.data.keys()) expect(k).not.toContain("@");
  });

  it("list() sai só dos metadados (sem um get por lead) e percorre as páginas", async () => {
    const kv = new FakeKV();
    kv.pageSize = 2;
    const store = new KvLeadStore(kv);
    for (let i = 0; i < 5; i++) await store.save(record());
    kv.ops.get = 0;
    const all = await store.list();
    expect(all).toHaveLength(5);
    expect(kv.ops.get).toBe(0);
    expect(kv.ops.list).toBe(3);
  });

  it("registro de outro id ou corrompido não é aceito", async () => {
    const kv = new FakeKV();
    const r = record();
    kv.data.set(`lead:${r.id}`, { value: JSON.stringify({ ...r, id: "b".repeat(32) }) });
    expect(await new KvLeadStore(kv).get(r.id)).toBeNull();
  });

  it("avisos de oferta: conjunto por usina; excluir o lead tira a marca também", async () => {
    const kv = new FakeKV();
    const store = new KvLeadStore(kv);
    const a = record();
    const b = record();
    await store.save(a);
    await store.save(b);
    await store.recordNotices("ufv-horizonte-azul", [a.id, b.id]);
    expect(await store.noticesSent("ufv-horizonte-azul")).toEqual(new Set([a.id, b.id]));
    // regravar os mesmos ids não escreve
    const puts = kv.ops.put;
    await store.recordNotices("ufv-horizonte-azul", [a.id]);
    expect(kv.ops.put).toBe(puts);

    expect(await store.delete(a.id)).toBe(true);
    expect(await store.get(a.id)).toBeNull();
    expect(await store.noticesSent("ufv-horizonte-azul")).toEqual(new Set([b.id]));
    expect(await store.delete(a.id)).toBe(false); // idempotente
  });
});

describe("FallbackLeadStore (KV + memória)", () => {
  it("KV fora do ar: o lead vai para a memória e aparece na lista", async () => {
    const kv = new FakeKV();
    kv.failing = true;
    const backup = new MemoryLeadStore();
    const store = new FallbackLeadStore(new KvLeadStore(kv), backup);
    const r = record();
    await store.save(r);
    expect(await backup.get(r.id)).toEqual(r);
    expect((await store.list()).map((s) => s.id)).toEqual([r.id]);
  });

  it("uma leitura que falhou nunca vira escrita por cima do registro do KV", async () => {
    const kv = new FakeKV();
    const r = record({ confirmadoEm: "2026-12-02T00:00:00.000Z" });
    await new KvLeadStore(kv).save(r);
    const store = new FallbackLeadStore(new KvLeadStore(kv), new MemoryLeadStore());
    const get = vi.spyOn(kv, "get").mockRejectedValueOnce(new Error("timeout"));
    expect(await store.get(r.id)).toBeNull();
    await store.save({ ...record(), id: r.id });
    get.mockRestore();
    // o registro confirmado continua intacto no KV
    expect((await new KvLeadStore(kv).get(r.id))?.confirmadoEm).toBe("2026-12-02T00:00:00.000Z");
  });

  it("exclusão tenta as duas fontes e falha alto se o KV falhar (nada de 'excluído' sem excluir)", async () => {
    const kv = new FakeKV();
    const backup = new MemoryLeadStore();
    const store = new FallbackLeadStore(new KvLeadStore(kv), backup);
    const r = record();
    await store.save(r);
    await backup.save(r);
    kv.failing = true;
    await expect(store.delete(r.id)).rejects.toThrow();
    expect(await backup.get(r.id)).toBeNull();
  });
});

describe("getLeadStore", () => {
  it("sem binding: memória; com binding: KV (+ memória, ou só KV no modo estrito)", () => {
    expect(getLeadStore().name).toBe("memory");
    (globalThis as Record<symbol, unknown>)[Symbol.for("__cloudflare-context__")] = { env: { LEADS: new FakeKV() } };
    expect(getLeadStore().name).toBe("kv+memory");
    expect(getLeadStore({ strict: true }).name).toBe("kv");
  });

  it("binding que não parece KV é ignorado", () => {
    (globalThis as Record<symbol, unknown>)[Symbol.for("__cloudflare-context__")] = { env: { LEADS: { get: () => null } } };
    expect(getLeadStore().name).toBe("memory");
  });
});

describe("MemoryLeadStore", () => {
  it("expira como o KV (90 dias sem confirmar)", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-12-01T00:00:00Z"));
      const store = new MemoryLeadStore();
      const r = record();
      await store.save(r);
      vi.setSystemTime(new Date(Date.now() + RETENTION_UNCONFIRMED_S * 1000 + 1000));
      expect(await store.get(r.id)).toBeNull();
      expect(await store.list()).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
});
