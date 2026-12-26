import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import { LOCALES } from "@/i18n/config";
import { clientDict, getDict } from "@/i18n/dicts";
import { PRIVACY_NOTICE_DATE, privacyTerms, processors } from "@/lib/privacy";

vi.mock("server-only", () => ({}));

/** Aviso de privacidade (/privacidade): o texto precisa continuar dizendo o que o código faz. */
describe("aviso de privacidade", () => {
  it.each(LOCALES)("%s: a autorização do formulário cita o aviso pelo nome, uma vez só (vira o link)", (l) => {
    const d = getDict(l);
    expect(d.int.consent.toLowerCase().split(d.cap.privacy.toLowerCase())).toHaveLength(2);
  });

  // Mudou um prazo no código? Confira o texto do aviso, atualize PRIVACY_NOTICE_DATE e só então este teste.
  it("os prazos citados são os do código", () => {
    expect(privacyTerms).toEqual({ semConfirmarDias: 90, confirmadoAnos: 2, sessaoHoras: 8, ipHoras: 24, retomarDias: 7, idiomaAnos: 1 });
    expect(PRIVACY_NOTICE_DATE).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Date.parse(PRIVACY_NOTICE_DATE)).not.toBeNaN();
  });

  it("fornecedores: os opcionais só aparecem quando estão ligados nesta instalação", () => {
    expect(processors({}, false)).toEqual(["cloudflare", "chain"]);
    // configuração pela metade não envia nada, então também não aparece
    expect(processors({ RESEND_API_KEY: "re_teste" }, false)).toEqual(["cloudflare", "chain"]);
    expect(processors({ UPSTASH_REDIS_REST_URL: "https://x.example.com" }, false)).toEqual(["cloudflare", "chain"]);
    expect(
      processors(
        {
          RESEND_API_KEY: "re_teste",
          LEADS_FROM_EMAIL: "avisos@example.com",
          LEADS_WEBHOOK_URL: "https://crm.example.com/hook",
          KYC_WEBHOOK_URL: "https://kyc.example.com/hook",
          UPSTASH_REDIS_REST_URL: "https://x.example.com",
          UPSTASH_REDIS_REST_TOKEN: "t",
        },
        true,
      ),
    ).toEqual(["cloudflare", "resend", "crm", "kyc", "upstash", "walletconnect", "chain"]);
  });

  // O aviso diz que o IP só fica na memória. Os registros por acesso da Cloudflare guardariam IP, cidade,
  // navegador e cookies; a query das URLs leva o token dos links de confirmar e apagar o cadastro.
  it("a Cloudflare não grava registro por acesso nem a query das URLs", () => {
    const { config, error } = ts.parseConfigFileTextToJson("wrangler.jsonc", readFileSync("wrangler.jsonc", "utf8"));
    expect(error).toBeUndefined();
    expect(config.observability).toMatchObject({ redact_query_string: true, logs: { invocation_logs: false } });
  });

  it("o texto do aviso fica no servidor (não pesa no JavaScript das outras páginas)", () => {
    const c = clientDict(getDict("pt")) as Record<string, unknown>;
    expect(c).not.toHaveProperty("priv");
    expect(c).not.toHaveProperty("mail");
    expect(getDict("pt").priv.sub).toBeTruthy(); // o original não é alterado
  });
});
