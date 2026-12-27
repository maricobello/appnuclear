import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { WagmiProvider } from "wagmi";
import type { Program, Rules } from "@/lib/aferi/useAferi";

vi.stubEnv("NEXT_PUBLIC_CHAIN_ID", "202612");
const { RoundCard } = await import("@/components/token/RoundCard");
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
  rounds: [
    { tokens: e18(1000), minSharePrice: e18(1), premiumBps: 500 },
    { tokens: e18(1800), minSharePrice: e18(1.05), premiumBps: 700 },
  ],
  minPurchase: e18(10),
  maxWalletPct: 2,
  minTargetPct: 66.67,
  withdrawalWindow: 600,
  maxRoundDuration: 6 * DAY,
  roundInterval: DAY,
} as unknown as Rules;

const OPEN = { id: 0, round: 0, price: e18(1.05), sold: e18(700), openedAt: NOW - DAY, closedAt: 0, state: OPENING.succeeded as number, isOpen: true, remaining: e18(300) };
const ENDED = { ...OPEN, isOpen: false, remaining: 0n, closedAt: NOW - 3_600 };

function card(opening: Partial<typeof OPEN> | undefined, program: Partial<Program> = {}) {
  const client = new QueryClient();
  client.setQueryData(["aferi", "regras"], RULES);
  client.setQueryData(["aferi", "agora", "programa"], { now: NOW, sharePrice: e18(1), unitPrice: e18(1), currentRound: 0, paused: false, opening: opening && { ...OPEN, ...opening }, ...program });
  const page = h(I18nProvider, { locale: "pt", dict: pt, children: h(SiweProvider, null, h(RoundCard)) });
  const html = renderToStaticMarkup(h(WagmiProvider, { config: wagmiConfig, reconnectOnMount: false, children: h(QueryClientProvider, { client, children: page }) }));
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
}

describe("rodada em venda", () => {
  it("mostra preço, vendidos, meta e a compra", () => {
    const text = card({});
    expect(text).toContain("Rodada 1 de 2");
    expect(text).toContain("Aberta");
    expect(text).toContain("1,0500 USDT");
    expect(text).toContain("700 de 1.000 vendidos");
    expect(text).toContain("(atingida)");
    expect(text).toContain("Quantidade de AFERI");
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
    expect(text).toContain("A rodada 1 já pode abrir.");
  });

  it("chegou à meta e espera o prazo de desistência: não fala da próxima", () => {
    const text = card({ ...ENDED, state: OPENING.confirming });
    expect(text).toContain("A rodada 1 chegou à meta.");
    expect(text).not.toMatch(/só abre|pode abrir/);
  });

  it("não chegou à meta: devolve e a mesma rodada volta depois do intervalo", () => {
    const text = card({ ...ENDED, sold: e18(100), state: OPENING.failed });
    expect(text).toContain("A rodada 1 não chegou à meta. Quem comprou recebe tudo de volta");
    expect(text).toContain("A rodada 1 pode abrir a partir de 16/01/2027");
  });

  it("valeu, e a próxima espera o cofre crescer", () => {
    const text = card(ENDED, { currentRound: 1 });
    expect(text).toContain("Rodada 2 de 2");
    expect(text).toContain("A rodada 1 valeu.");
    expect(text).toContain("A rodada 2 só abre quando o cofre valer 1,05 USDT por token. Hoje vale 1,0000 USDT.");
  });

  it("valeu, o cofre já cresceu e falta o intervalo ou só o gestor abrir", () => {
    const grown = { currentRound: 1, sharePrice: e18(1.06) };
    expect(card(ENDED, grown)).toContain("A rodada 2 pode abrir a partir de 16/01/2027");
    const ready = card({ ...ENDED, closedAt: NOW - 2 * DAY }, grown);
    expect(ready).toContain("A rodada 2 já pode abrir.");
    expect(ready).not.toContain("a partir de");
  });

  it("passou do prazo sem ninguém fechar: o intervalo conta do prazo", () => {
    const expired = { ...ENDED, closedAt: 0, openedAt: NOW - 6 * DAY - 3_600 };
    expect(card(expired, { currentRound: 1, sharePrice: e18(1.06) })).toContain("A rodada 2 pode abrir a partir de 16/01/2027");
  });

  it("depois da última não há outra", () => {
    const text = card({ ...ENDED, round: 1 }, { currentRound: 2 });
    expect(text).toContain("Rodada 2 de 2");
    expect(text).toContain("Todas as rodadas terminaram. Não haverá outras.");
  });
});
