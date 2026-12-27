import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement as h, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { WagmiProvider } from "wagmi";
import type { Program, Rules } from "@/lib/aferi/useAferi";

vi.stubEnv("NEXT_PUBLIC_CHAIN_ID", "202612");
const { Fees } = await import("@/components/token/Fees");
const { RoundCard } = await import("@/components/token/RoundCard");
const { TiersTable } = await import("@/components/token/TiersTable");
const { SiweProvider } = await import("@/components/wallet/useSiwe");
const { I18nProvider } = await import("@/i18n/client");
const { pt } = await import("@/i18n/dict/pt");
const { OPENING } = await import("@/lib/aferi/model");
const { wagmiConfig } = await import("@/lib/web3/config");

/** O que a página diz em cada situação de uma rodada, inclusive nas que a rede de teste quase nunca mostra. */
const DAY = 86_400;
const NOW = 1_800_000_000;
const e18 = (n: number) => BigInt(Math.round(n * 1e6)) * 10n ** 12n;

const RULES = {
  tiers: [
    { tokens: e18(2000), minSharePrice: e18(1), premiumBps: 250 },
    { tokens: e18(1800), minSharePrice: e18(1.05), premiumBps: 1000 },
  ],
  minPurchase: e18(10),
  maxWalletPct: 2,
  minTargetPct: 66.67,
  withdrawalWindow: 600,
  maxRoundDuration: 6 * DAY,
  roundInterval: DAY,
  feePct: 8,
  pioneerPct: 0.35,
  performancePct: 20,
  hurdlePct: 7.5,
} as unknown as Rules;

const OPEN = { id: 0, tier: 0, tokens: e18(1000), price: e18(1.025), sold: e18(700), openedAt: NOW - DAY, closedAt: 0, state: OPENING.succeeded as number, isOpen: true, remaining: e18(300) };
const ENDED = { ...OPEN, isOpen: false, remaining: 0n, closedAt: NOW - 3_600 };

function show(component: () => ReactNode, opening: Partial<typeof OPEN> | undefined, program: Partial<Program> = {}) {
  const client = new QueryClient();
  client.setQueryData(["aferi", "regras"], RULES);
  client.setQueryData(["aferi", "agora", "programa"], { now: NOW, sharePrice: e18(1), unitPrice: e18(1), currentTier: 0, paused: false, opening: opening && { ...OPEN, ...opening }, ...program });
  const page = h(I18nProvider, { locale: "pt", dict: pt, children: h(SiweProvider, null, h(component)) });
  const html = renderToStaticMarkup(h(WagmiProvider, { config: wagmiConfig, reconnectOnMount: false, children: h(QueryClientProvider, { client, children: page }) }));
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
}
const card = (opening: Partial<typeof OPEN> | undefined, program?: Partial<Program>) => show(RoundCard, opening, program);

describe("rodada em venda", () => {
  it("mostra faixa, preço, vendidos, meta e a compra; a conta é sobre o que a rodada oferece, não sobre a faixa", () => {
    const text = card({});
    expect(text).toContain("Rodada 1, na faixa 1 de 2");
    expect(text).toContain("Aberta");
    expect(text).toContain("1,0250 USDT");
    expect(text).toContain("700 de 1.000 vendidos");
    expect(text).toContain("Meta mínima: 667 (atingida)");
    expect(text).toContain("Quantidade de AFERI");
    // a mesma faixa pode sair em mais de uma rodada
    expect(card({ id: 1 })).toContain("Rodada 2, na faixa 1 de 2");
  });

  it("sem compra quando está esgotada, em pausa ou com preço abaixo do cofre", () => {
    const cases = [
      [card({ sold: e18(1000), remaining: 0n }), "Tudo vendido", "Esgotada"],
      [card({}, { paused: true }), "Compras novas em pausa", "Aberta"],
      [card({}, { unitPrice: e18(1.06) }), "O cofre já vale mais que o preço desta rodada", "Aberta"],
    ];
    for (const [text, reason, badge] of cases) {
      expect(text).toContain(reason);
      expect(text).toContain(badge);
      expect(text).not.toContain("Quantidade de AFERI");
    }
  });
});

describe("entre uma rodada e outra", () => {
  it("antes da primeira", () => {
    const text = card(undefined);
    expect(text).toContain("Fechada");
    expect(text).toContain("Nenhuma rodada abriu ainda.");
    expect(text).toContain("Próxima rodada, na faixa 1 de 2");
    expect(text).toContain("A próxima rodada já pode abrir.");
  });

  it("chegou à meta e espera o prazo de desistência: não fala da próxima", () => {
    const text = card({ ...ENDED, state: OPENING.confirming });
    expect(text).toContain("Rodada 1, na faixa 1 de 2");
    expect(text).toContain("A rodada 1 chegou à meta.");
    expect(text).not.toMatch(/só abre|pode abrir/);
  });

  it("não chegou à meta: devolve, e a mesma quantidade volta depois do intervalo", () => {
    const text = card({ ...ENDED, sold: e18(100), state: OPENING.failed });
    expect(text).toContain("A rodada 1 não chegou à meta. Quem comprou recebe tudo de volta");
    expect(text).toContain("A próxima rodada pode abrir a partir de 16/01/2027");
  });

  it("valeu, e a próxima faixa espera o cofre crescer", () => {
    const text = card(ENDED, { currentTier: 1 });
    expect(text).toContain("Próxima rodada, na faixa 2 de 2");
    expect(text).toContain("A rodada 1 valeu.");
    expect(text).toContain("A faixa 2 só abre quando o cofre valer 1,05 USDT por token. Hoje vale 1,0000 USDT.");
  });

  it("valeu, e a mesma faixa ainda tem tokens para outra rodada", () => {
    const text = card(ENDED);
    expect(text).toContain("Próxima rodada, na faixa 1 de 2");
    expect(text).toContain("A próxima rodada pode abrir a partir de 16/01/2027");
  });

  it("valeu, o cofre já cresceu e falta o intervalo ou só o gestor abrir", () => {
    const grown = { currentTier: 1, sharePrice: e18(1.06) };
    expect(card(ENDED, grown)).toContain("A próxima rodada pode abrir a partir de 16/01/2027");
    const ready = card({ ...ENDED, closedAt: NOW - 2 * DAY }, grown);
    expect(ready).toContain("A próxima rodada já pode abrir.");
    expect(ready).not.toContain("a partir de");
  });

  it("passou do prazo sem ninguém fechar: o intervalo conta do prazo", () => {
    const expired = { ...ENDED, closedAt: 0, openedAt: NOW - 6 * DAY - 3_600 };
    expect(card(expired, { currentTier: 1, sharePrice: e18(1.06) })).toContain("A próxima rodada pode abrir a partir de 16/01/2027");
  });

  it("depois da última não há outra", () => {
    const text = card({ ...ENDED, id: 1, tier: 1 }, { currentTier: 2 });
    expect(text).toContain("Venda encerrada");
    expect(text).toContain("Todas as faixas foram vendidas. Não haverá outras rodadas.");
  });
});

describe("a tabela de faixas e quanto a Aferi ganha", () => {
  it("mostra o ágio sem arredondar e a situação de cada faixa", () => {
    const open = show(TiersTable, {});
    expect(open).toContain("1 Aberta 2.000 2,5% 1,00 USDT");
    expect(open).toContain("2 1.800 10% 1,05 USDT");
    // entre duas rodadas da mesma faixa, ela continua sendo a próxima
    expect(show(TiersTable, ENDED)).toContain("1 Próxima 2.000");
    expect(show(TiersTable, ENDED, { currentTier: 1 })).toMatch(/1 Encerrada 2\.000 .* 2 Próxima 1\.800/);
  });

  it("os percentuais saem inteiros, inclusive os pequenos", () => {
    const text = show(Fees, {});
    expect(text).toContain("2,5% a 10%");
    expect(text).toContain("Dessa taxa, 0,35% da receita vai para quem comprou na primeira faixa.");
    expect(text).toContain("acima de 7,5% ao ano");
  });
});
