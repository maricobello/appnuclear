"use client";

import Link from "@/components/Link";
import { useEffect, useId, useRef, useState } from "react";
import { ArrowRight, CheckCircle2, ChevronDown, Loader2, X } from "lucide-react";
import { buttonClass, cx } from "@/components/ui";
import { useT } from "@/i18n/client";
import { track } from "@/lib/analytics";
import { ConsentText } from "@/components/conversion/ConsentText";
import { useTurnstile } from "@/components/security/useTurnstile";
import { validateLead, type LeadField } from "@/lib/leadValidation";
import { firstTouchFields } from "@/lib/leads/attribution";

type Props = {
  open: boolean;
  onClose: () => void;
  tipo?: "interesse" | "suporte";
  usina?: { slug: string; name: string };
  cotas?: number;
  /** origem do formulário para o funil (ex.: "simulador", "usina") */
  source?: string;
};

type Field = LeadField;

const field = "mt-1 h-11 w-full rounded-lg border bg-surface px-3 text-ink text-[14px] outline-none transition focus:border-brand aria-[invalid=true]:border-critical";

/** Formulário de "Demonstrar interesse" / "Fale conosco" (sem compromisso de compra). */
export function InterestDialog({ open, onClose, tipo = "interesse", usina, cotas, source }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const doneRef = useRef<HTMLParagraphElement>(null);
  const uid = useId();
  const { d: dict, t, locale } = useT();
  const L = dict.int;
  const cv = dict.cv.form;
  const [state, setState] = useState<"idle" | "sending" | "done" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [bad, setBad] = useState<Field[]>([]);
  const [protocolo, setProtocolo] = useState<string | null>(null);
  /** o servidor mandou o e-mail de dupla confirmação */
  const [confirmar, setConfirmar] = useState(false);
  const { attach: turnstileSlot, ...bot } = useTurnstile("interesse");

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  useEffect(() => {
    if (state === "done") doneRef.current?.focus();
  }, [state]);

  const values = (form: HTMLFormElement) => {
    const fd = new FormData(form);
    return {
      nome: String(fd.get("nome") ?? ""),
      email: String(fd.get("email") ?? ""),
      telefone: String(fd.get("telefone") ?? ""),
      cotas: String(fd.get("cotas") ?? ""),
      mensagem: String(fd.get("mensagem") ?? ""),
      aceite: fd.get("aceite") === "on",
    };
  };

  /** revalida um campo ao sair dele (só atualiza aquele campo; e-mail vazio só é cobrado no envio) */
  const blur = (form: HTMLFormElement | null, k: Field) => {
    if (!form) return;
    const v = values(form);
    const now = validateLead(v, tipo === "interesse");
    const show = now.includes(k) && !(k === "email" && v.email.trim() === "");
    setBad((b) => [...b.filter((x) => x !== k), ...(show ? [k] : [])]);
  };

  async function submit(form: HTMLFormElement) {
    const v = values(form);
    const invalid = validateLead(v, tipo === "interesse");
    setError(null);
    if (invalid.length) {
      setBad(invalid);
      (form.elements.namedItem(invalid[0]) as HTMLElement | null)?.focus();
      return;
    }
    setBad([]);
    setState("sending");
    const body = {
      tipo,
      nome: v.nome.trim(),
      email: v.email.trim(),
      telefone: v.telefone.trim(),
      usina: usina?.slug ?? "",
      cotas: tipo === "interesse" && v.cotas ? Number(v.cotas) : undefined,
      mensagem: v.mensagem,
      aceite: v.aceite,
      idioma: locale,
      origem: source,
      // primeiro toque (utm_* / site de origem) guardado só na aba; vai junto apenas com o envio autorizado
      ...firstTouchFields(),
      turnstileToken: await bot.getToken(),
    };
    try {
      const r = await fetch("/api/interesse", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      bot.reset();
      const d = (await r.json().catch(() => ({}))) as { protocolo?: string; confirmar?: boolean; error?: string; issues?: string[] };
      if (!r.ok || !d.protocolo) {
        setBad((d.issues ?? []).filter((x): x is Field => ["nome", "email", "telefone", "cotas", "mensagem", "aceite"].includes(x)));
        throw new Error(r.status === 429 ? L.tooMany : d.issues?.includes("turnstile") ? dict.sec.botFailed : locale === "pt" ? (d.error ?? L.failed) : L.failed);
      }
      setProtocolo(d.protocolo);
      setConfirmar(d.confirmar === true);
      setState("done");
      track("lead_submit", { tipo, slug: usina?.slug, source });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setState("error");
    }
  }

  const close = () => {
    onClose();
    setTimeout(() => {
      setState("idle");
      setProtocolo(null);
      setConfirmar(false);
      setBad([]);
      setError(null);
    }, 200);
  };
  const title = tipo === "suporte" ? L.titleSupport : L.titleInterest;
  const errMsg: Record<Field, string> = { nome: cv.errName, email: dict.cv.form.errEmail, telefone: cv.errPhone, cotas: cv.errCotas, mensagem: L.failed, aceite: cv.errConsent };
  const a11y = (k: Field) => ({ "aria-invalid": bad.includes(k) || undefined, "aria-describedby": bad.includes(k) ? `${uid}-${k}-err` : undefined });
  const err = (k: Field) =>
    bad.includes(k) ? (
      <span id={`${uid}-${k}-err`} className="mt-1 block text-[12px] font-normal text-critical">
        {errMsg[k]}
      </span>
    ) : null;

  const extra = (
    <>
      <label className="block text-[13px] font-medium text-ink-2">
        {L.phone} <span className="font-normal text-muted">{dict.common.optional}</span>
        <input name="telefone" type="tel" maxLength={20} autoComplete="tel" inputMode="tel" className={cx(field, "border-line-strong")} {...a11y("telefone")} onBlur={(e) => blur(e.currentTarget.form, "telefone")} />
        {err("telefone")}
      </label>
      <label className="block text-[13px] font-medium text-ink-2">
        {L.message} {tipo !== "suporte" && <span className="font-normal text-muted">{dict.common.optional}</span>}
        <textarea name="mensagem" maxLength={1000} rows={3} className={cx(field, "h-auto border-line-strong py-2")} />
      </label>
    </>
  );

  return (
    <dialog ref={ref} onClose={close} className="m-auto max-h-[92dvh] w-[min(480px,94vw)] overflow-y-auto rounded-[var(--radius)] border border-line-strong bg-surface p-0 text-ink shadow-pop backdrop:bg-overlay" aria-labelledby={`${uid}-titulo`}>
      <div className="flex items-start justify-between border-b border-line px-6 py-4">
        <div>
          <h2 id={`${uid}-titulo`} className="text-[17px] font-semibold text-ink">
            {title}
          </h2>
          {usina && <p className="text-[13px] text-muted">{usina.name}</p>}
        </div>
        <button onClick={close} className="rounded-lg p-1.5 text-muted hover:bg-surface-2 hover:text-ink" aria-label={dict.common.close}>
          <X className="size-5" />
        </button>
      </div>
      {state === "done" ? (
        <div className="px-6 py-8 text-center" role="status">
          <CheckCircle2 className="mx-auto size-12 text-good" aria-hidden />
          <p ref={doneRef} tabIndex={-1} className="mt-3 text-[16px] font-semibold text-ink outline-none">
            {L.received}
          </p>
          <p className="mt-1 text-[14px] text-ink-2" data-testid="lead-protocol">
            {t(L.protocol, { p: protocolo ?? "" })}
          </p>
          {confirmar && <p className="mt-2 text-[13px] text-muted">{dict.cap.inbox}</p>}
          {tipo === "interesse" && (
            <div className="mt-5 rounded-xl border border-line bg-surface-2 p-4 text-left text-[13px]">
              <p className="font-medium text-ink-2">{cv.next}</p>
              <ul className="mt-2 space-y-1.5">
                {usina && (
                  <li>
                    <a href={`/api/usinas/${usina.slug}/relatorio`} className="inline-flex items-center gap-1 font-semibold text-good hover:underline">
                      {cv.nextReport} <ArrowRight className="size-3.5" aria-hidden />
                    </a>
                  </li>
                )}
                <li>
                  <Link href={usina ? `/simulador?usina=${usina.slug}&cotas=${cotas ?? 10}` : "/simulador"} onClick={close} className="inline-flex items-center gap-1 font-semibold text-good hover:underline">
                    {cv.nextSim} <ArrowRight className="size-3.5" aria-hidden />
                  </Link>
                </li>
                <li>
                  <Link href="/usinas" onClick={close} className="inline-flex items-center gap-1 font-semibold text-good hover:underline">
                    {cv.nextPlants} <ArrowRight className="size-3.5" aria-hidden />
                  </Link>
                </li>
              </ul>
            </div>
          )}
          <button className={cx(buttonClass.primary, "mt-6")} onClick={close}>
            {dict.common.close}
          </button>
        </div>
      ) : (
        <form
          noValidate
          aria-busy={state === "sending"}
          className="space-y-4 px-6 py-5"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(e.currentTarget);
          }}
        >
          <p className="text-[12px] text-muted">{cv.required}</p>
          <label className="block text-[13px] font-medium text-ink-2">
            {L.email}
            <input name="email" type="email" required maxLength={160} autoComplete="email" inputMode="email" className={cx(field, "border-line-strong")} {...a11y("email")} onBlur={(e) => blur(e.currentTarget.form, "email")} />
            {err("email")}
          </label>
          <div className={cx("grid gap-4", tipo === "interesse" && "sm:grid-cols-[minmax(0,1fr)_9rem]")}>
            <label className="block text-[13px] font-medium text-ink-2">
              {cv.nameOpt} <span className="font-normal text-muted">{dict.common.optional}</span>
              <input name="nome" maxLength={120} autoComplete="name" className={cx(field, "border-line-strong")} {...a11y("nome")} onBlur={(e) => blur(e.currentTarget.form, "nome")} />
              {err("nome")}
            </label>
            {tipo === "interesse" && (
              <label className="block text-[13px] font-medium text-ink-2">
                {L.cotas}
                <input name="cotas" type="number" min={1} step={1} inputMode="numeric" defaultValue={cotas ?? 1} className={cx(field, "border-line-strong")} {...a11y("cotas")} onBlur={(e) => blur(e.currentTarget.form, "cotas")} />
                {err("cotas")}
              </label>
            )}
          </div>
          {tipo === "suporte" ? (
            extra
          ) : (
            <details className="group rounded-lg border border-line px-3 py-2">
              <summary className="flex cursor-pointer list-none items-center justify-between text-[13px] font-medium text-ink-2">
                {cv.more} <ChevronDown className="size-4 text-muted transition group-open:rotate-180" aria-hidden />
              </summary>
              <div className="mt-3 space-y-4">{extra}</div>
            </details>
          )}
          <div>
            <label className="flex items-start gap-2 text-[12px] leading-snug text-ink-2">
              <input name="aceite" type="checkbox" required className="mt-0.5 size-4 shrink-0 accent-[var(--brand)]" {...a11y("aceite")} onChange={(e) => blur(e.currentTarget.form, "aceite")} />
              <ConsentText text={L.consent} />
            </label>
            {err("aceite")}
          </div>
          {open && <div ref={turnstileSlot} />}
          {error && (
            <p className="rounded-lg bg-critical/5 px-3 py-2 text-[13px] text-critical" role="alert">
              {error}
            </p>
          )}
          <button type="submit" disabled={state === "sending"} className={cx(buttonClass.primary, "w-full py-3")}>
            {state === "sending" ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden /> {cv.sending}
              </>
            ) : (
              dict.common.send
            )}
          </button>
        </form>
      )}
    </dialog>
  );
}

/** Botão que abre o formulário */
export function InterestButton({ label, className, ...p }: Omit<Props, "open" | "onClose"> & { label?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const { d } = useT();
  return (
    <>
      <button className={className ?? buttonClass.primary} onClick={() => setOpen(true)}>
        {label ?? d.int.button}
      </button>
      <InterestDialog open={open} onClose={() => setOpen(false)} {...p} />
    </>
  );
}
