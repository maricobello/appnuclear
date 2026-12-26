"use client";

import { useId, useState } from "react";
import { CheckCircle2, Download, Loader2, Mail } from "lucide-react";
import { buttonClass, cx } from "@/components/ui";
import { useT } from "@/i18n/client";
import { track } from "@/lib/analytics";
import { validateLead } from "@/lib/leadValidation";
import { firstTouchFields } from "@/lib/leads/attribution";
import { useTurnstile } from "@/components/security/useTurnstile";
import { ConsentText } from "./ConsentText";

/**
 * Isca do simulador: "receba esta simulação por e-mail". Só e-mail + autorização (LGPD), usando a
 * rota de interesse existente (tipo "simulacao"). No sucesso, o relatório da usina já fica
 * disponível para download — a pessoa não depende do e-mail para ver o material.
 */
export function LeadMagnet({ slug, name, cotas, totalBRL, monthlyBRL }: { slug: string; name: string; cotas: number; totalBRL: number; monthlyBRL: number }) {
  const { d, t, f, locale } = useT();
  const L = d.cv.lm;
  const uid = useId();
  const [state, setState] = useState<"idle" | "sending" | "done" | "error">("idle");
  const [bad, setBad] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [protocolo, setProtocolo] = useState<string | null>(null);
  const [confirmar, setConfirmar] = useState(false);
  // mesma proteção do formulário de interesse (a rota exige o token quando o Turnstile está ligado)
  const { attach: turnstileSlot, ...bot } = useTurnstile("interesse");

  async function submit(form: HTMLFormElement) {
    const fd = new FormData(form);
    const mail = String(fd.get("email") ?? "").trim();
    const aceite = fd.get("aceite") === "on";
    const invalid = validateLead({ email: mail, aceite });
    setError(null);
    setBad(invalid);
    if (invalid.length) {
      (form.elements.namedItem(invalid[0]) as HTMLElement | null)?.focus();
      return;
    }
    setState("sending");
    try {
      const r = await fetch("/api/interesse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tipo: "simulacao",
          email: mail,
          usina: slug,
          cotas,
          aceite: true,
          idioma: locale,
          origem: "simulador",
          // resumo para a equipe (valores da simulação, sem dados pessoais além do e-mail)
          mensagem: `Simulação: ${cotas} cotas de ${name} · investimento ${f.brl(totalBRL, 0)} · renda estimada ${f.brl(monthlyBRL)}/mês (P50).`,
          ...firstTouchFields(),
          turnstileToken: await bot.getToken(),
        }),
      });
      bot.reset();
      const j = (await r.json().catch(() => ({}))) as { protocolo?: string; confirmar?: boolean; issues?: string[] };
      if (!r.ok || !j.protocolo) {
        setBad(j.issues ?? []);
        throw new Error(r.status === 429 ? d.int.tooMany : j.issues?.includes("turnstile") ? d.sec.botFailed : d.int.failed);
      }
      setEmail(mail);
      setProtocolo(j.protocolo);
      setConfirmar(j.confirmar === true);
      setState("done");
      track("lead_submit", { tipo: "simulacao", slug, cotas, source: "simulador" });
    } catch (e) {
      setError(e instanceof Error ? e.message : d.int.failed);
      setState("error");
    }
  }

  if (state === "done") {
    return (
      <div className="glass rounded-[var(--radius)] p-5" role="status">
        <p className="flex items-center gap-2 text-[15px] font-semibold text-ink">
          <CheckCircle2 className="size-5 text-good" aria-hidden /> {t(L.done, { email })}
        </p>
        {protocolo && (
          <p className="mt-1 text-[13px] text-ink-2" data-testid="lead-protocol">
            {t(d.cap.protocolOnly, { p: protocolo })}
          </p>
        )}
        {confirmar && <p className="mt-1 text-[13px] text-muted">{d.cap.inbox}</p>}
        <a href={`/api/usinas/${slug}/relatorio`} className={cx(buttonClass.secondary, "mt-4")}>
          <Download className="size-4" aria-hidden /> {L.download}
        </a>
      </div>
    );
  }

  return (
    <section aria-labelledby={`${uid}-t`} className="glass @container rounded-[var(--radius)] p-5">
      <h2 id={`${uid}-t`} className="flex items-center gap-2 text-[15px] font-semibold text-ink">
        <Mail className="size-4 text-good" aria-hidden /> {L.title}
      </h2>
      <p className="mt-1 text-[13px] text-ink-2">{L.text}</p>
      <form
        noValidate
        aria-busy={state === "sending"}
        className="mt-4 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit(e.currentTarget);
        }}
      >
        <div className="flex flex-col gap-2 @sm:flex-row">
          <label className="min-w-0 flex-1">
            <span className="sr-only">{L.email}</span>
            <input
              name="email"
              type="email"
              required
              maxLength={160}
              autoComplete="email"
              inputMode="email"
              placeholder={L.email}
              aria-invalid={bad.includes("email") || undefined}
              aria-describedby={bad.includes("email") ? `${uid}-email-err` : undefined}
              className="h-11 w-full rounded-lg border border-line-strong bg-surface px-3 text-[14px] text-ink outline-none transition placeholder:text-muted focus:border-brand aria-[invalid=true]:border-critical"
            />
          </label>
          <button type="submit" disabled={state === "sending"} className={cx(buttonClass.primary, "h-11 shrink-0")}>
            {state === "sending" ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden /> {d.cv.form.sending}
              </>
            ) : (
              L.submit
            )}
          </button>
        </div>
        {bad.includes("email") && (
          <p id={`${uid}-email-err`} className="text-[12px] text-critical">
            {d.cv.form.errEmail}
          </p>
        )}
        <label className="flex items-start gap-2 text-[12px] leading-snug text-ink-2">
          <input
            name="aceite"
            type="checkbox"
            required
            className="mt-0.5 size-4 shrink-0 accent-[var(--brand)]"
            aria-invalid={bad.includes("aceite") || undefined}
            aria-describedby={bad.includes("aceite") ? `${uid}-aceite-err` : undefined}
            onChange={(e) => e.currentTarget.checked && setBad((b) => b.filter((x) => x !== "aceite"))}
          />
          <ConsentText text={L.consent} />
        </label>
        {bad.includes("aceite") && (
          <p id={`${uid}-aceite-err`} className="text-[12px] text-critical">
            {d.cv.form.errConsent}
          </p>
        )}
        <div ref={turnstileSlot} />
        {error && (
          <p className="rounded-lg bg-critical/5 px-3 py-2 text-[13px] text-critical" role="alert">
            {error}
          </p>
        )}
      </form>
    </section>
  );
}
