"use client";

import { useCallback, useRef } from "react";
import { useT } from "@/i18n/client";

/**
 * Cloudflare Turnstile no cliente, sem dependência e sem atrito: o widget roda em modo
 * "interaction-only" (invisível; só aparece se a Cloudflare pedir interação) e já gera o token
 * enquanto a pessoa preenche o formulário. Desligado (não carrega nada) sem
 * NEXT_PUBLIC_TURNSTILE_SITE_KEY.
 *
 * Uso:
 *   const bot = useTurnstile("interesse");
 *   <div ref={bot.attach} />                    // onde o desafio aparece, se precisar
 *   const turnstileToken = await bot.getToken(); // no envio; undefined quando desligado
 *   bot.reset();                                 // depois do envio (o token é de uso único)
 *
 * CSP: o api.js é inserido por este bundle (carregado com nonce), o que 'strict-dynamic' autoriza;
 * o proxy.ts adiciona challenges.cloudflare.com a script/frame/connect-src quando a chave existe.
 */
const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";
const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const LANG: Record<string, string> = { pt: "pt-br", en: "en", es: "es", fr: "fr", de: "de", zh: "zh-cn", ja: "ja" };

interface TurnstileApi {
  render(el: HTMLElement, opts: Record<string, unknown>): string | undefined;
  reset(id: string): void;
  remove(id: string): void;
  getResponse(id: string): string | undefined;
}

let loading: Promise<TurnstileApi> | null = null;

function loadTurnstile(): Promise<TurnstileApi> {
  const w = window as unknown as { turnstile?: TurnstileApi };
  if (w.turnstile) return Promise.resolve(w.turnstile);
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = SCRIPT_SRC;
    s.async = true;
    s.onload = () => (w.turnstile ? resolve(w.turnstile) : reject(new Error("turnstile indisponível")));
    s.onerror = () => {
      loading = null; // permite tentar de novo no próximo formulário
      s.remove();
      reject(new Error("turnstile indisponível"));
    };
    document.head.appendChild(s);
  });
  return loading;
}

export function useTurnstile(action: string) {
  const { locale } = useT();
  const enabled = SITE_KEY !== "";
  const widget = useRef<{ api: TurnstileApi; id: string } | null>(null);
  const token = useRef<string | null>(null);
  const waiters = useRef<((t: string | null) => void)[]>([]);

  const settle = useCallback((t: string | null) => {
    const pending = waiters.current;
    waiters.current = [];
    for (const w of pending) w(t);
  }, []);

  // ref com cleanup (React 19): monta o widget quando o contêiner aparece e remove ao sair da tela
  const attach = useCallback(
    (node: HTMLDivElement | null) => {
      if (!enabled || !node) return;
      let alive = true;
      let id: string | undefined;
      loadTurnstile()
        .then((api) => {
          if (!alive) return;
          id = api.render(node, {
            sitekey: SITE_KEY,
            action,
            theme: "dark",
            size: "flexible",
            appearance: "interaction-only",
            "refresh-expired": "auto",
            language: LANG[locale] ?? "auto",
            callback: (t: string) => {
              token.current = t;
              settle(t);
            },
            "expired-callback": () => {
              token.current = null;
            },
          });
          if (id) widget.current = { api, id };
        })
        .catch(() => settle(null));
      return () => {
        alive = false;
        if (id) {
          try {
            widget.current?.api.remove(id);
          } catch {
            /* widget já removido */
          }
        }
        widget.current = null;
        token.current = null;
      };
    },
    [enabled, action, locale, settle],
  );

  /** Token atual ou o próximo emitido (espera até `timeoutMs`); undefined se desligado/indisponível. */
  const getToken = useCallback(
    async (timeoutMs = 12_000): Promise<string | undefined> => {
      if (!enabled) return undefined;
      const current = token.current ?? (widget.current ? widget.current.api.getResponse(widget.current.id) : undefined);
      if (current) return current;
      return new Promise<string | undefined>((resolve) => {
        const done = (t: string | null) => {
          clearTimeout(timer);
          resolve(t ?? undefined);
        };
        const timer = setTimeout(() => {
          waiters.current = waiters.current.filter((w) => w !== done);
          resolve(undefined);
        }, timeoutMs);
        waiters.current.push(done);
      });
    },
    [enabled],
  );

  /** Depois de cada envio: o token é de uso único, então pede um novo. */
  const reset = useCallback(() => {
    token.current = null;
    if (widget.current) {
      try {
        widget.current.api.reset(widget.current.id);
      } catch {
        /* ignora */
      }
    }
  }, []);

  return { enabled, attach, getToken, reset };
}
