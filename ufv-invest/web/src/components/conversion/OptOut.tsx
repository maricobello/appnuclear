"use client";

import { useState, useSyncExternalStore } from "react";
import { Notice, buttonClass, cx } from "@/components/ui";
import type { ClientDict } from "@/i18n/dicts";

type Texts = ClientDict["cap"]["out"];
type State = "idle" | "working" | "done" | "invalid" | "failed";

const subscribe = (cb: () => void) => {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
};
const readHash = () => window.location.hash;
const noHash = () => "";

/**
 * Botão "Excluir meus dados" da página /interesse/sair. O token chega no fragmento da URL (#t=…),
 * que o navegador não envia ao servidor; só sai daqui no POST, com o clique de confirmação.
 */
export function OptOut({ texts, invalid }: { texts: Texts; invalid: boolean }) {
  const hash = useSyncExternalStore(subscribe, readHash, noHash);
  const token = new URLSearchParams(hash.replace(/^#/, "")).get("t");
  const [state, setState] = useState<State>(invalid ? "invalid" : "idle");

  async function confirm() {
    if (!token) return;
    setState("working");
    try {
      const res = await fetch("/api/interesse/sair", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ t: token }) });
      if (res.ok) {
        setState("done");
        // tira o token da barra de endereços e do histórico
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
        return;
      }
      setState(res.status === 400 ? "invalid" : "failed");
    } catch {
      setState("failed");
    }
  }

  if (state === "done") {
    return (
      <div className="mt-6" data-testid="optout-done">
        <Notice tone="good" title={texts.done.title}>
          {texts.done.text}
        </Notice>
      </div>
    );
  }
  if (state === "invalid") {
    return (
      <div className="mt-6">
        <Notice tone="warning">{texts.invalid}</Notice>
      </div>
    );
  }
  if (!token) {
    return (
      <div className="mt-6">
        <Notice tone="info">{texts.missing}</Notice>
      </div>
    );
  }
  return (
    <div className="mt-6">
      <p className="text-[15px] leading-relaxed text-ink-2">{texts.text}</p>
      {state === "failed" && (
        <div className="mt-4">
          <Notice tone="critical">{texts.failed}</Notice>
        </div>
      )}
      <button type="button" onClick={confirm} disabled={state === "working"} className={cx(buttonClass.primary, "mt-6 disabled:opacity-60")}>
        {state === "working" ? texts.working : texts.button}
      </button>
    </div>
  );
}
