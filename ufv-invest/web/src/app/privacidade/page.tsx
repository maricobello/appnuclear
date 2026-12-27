import type { Metadata } from "next";
import { Ban, Cookie, FileText, Fingerprint, MailCheck, Scale, ShieldCheck, Share2, Trash2, UserCheck, Wallet, type LucideIcon } from "lucide-react";
import { ContactButton } from "@/components/aferi/ContactButton";
import { buttonClass, Card, CardHeader, Container, cx, IconBubble } from "@/components/ui";
import { getT } from "@/i18n/server";
import { CONTROLLER, PRIVACY_NOTICE_DATE, privacyTerms, processors, type Processor } from "@/lib/privacy";
import { IS_AFERI_TESTNET, TARGET_CHAIN_ID } from "@/lib/web3/chains";

export async function generateMetadata(): Promise<Metadata> {
  const { d } = await getT();
  return { title: d.cap.privacy, description: d.priv.metaDesc };
}

function Title({ icon: Icon, children }: { icon: LucideIcon; children: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      <Icon className="size-4 text-brand" aria-hidden /> {children}
    </span>
  );
}

/** Aviso de privacidade (LGPD, art. 9º). Prazos e fornecedores vêm de lib/privacy.ts. */
export default async function Privacidade() {
  const { d, f, t } = await getT();
  const p = d.priv;
  const terms = privacyTerms;
  const unit = (n: number, u: "hour" | "day" | "year") => new Intl.NumberFormat(f.tag, { style: "unit", unit: u, unitDisplay: "long" }).format(n);
  const updated = new Intl.DateTimeFormat(f.tag, { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${PRIVACY_NOTICE_DATE}T12:00:00Z`));

  const highlights: [LucideIcon, string][] = [
    [MailCheck, p.k1],
    [Ban, p.k2],
    [Trash2, p.k3],
  ];
  const uses = [
    { icon: FileText, ...p.forms, time: t(p.forms.time, { dias: terms.semConfirmarDias, anos: terms.confirmadoAnos }) },
    { icon: Wallet, ...p.wallet, time: t(p.wallet.time, { horas: terms.sessaoHoras }) },
    // na rede de teste da Aferi ninguém envia documento: a torneira cadastra só o endereço da carteira
    ...(IS_AFERI_TESTNET ? [] : [{ icon: Fingerprint, ...p.kyc, time: TARGET_CHAIN_ID === 97 ? `${p.kyc.timeDemo} ${p.kyc.time}` : p.kyc.time }]),
    { icon: ShieldCheck, ...p.sec, time: t(p.sec.time, { horas: terms.ipHoras }) },
  ];
  const storage: [string, string][] = [
    [p.ck.lang, unit(terms.idiomaAnos, "year")],
    [p.ck.login, unit(terms.sessaoHoras, "hour")],
    [p.ck.wallet, p.ck.browser],
    ...(IS_AFERI_TESTNET ? [[d.fau.wallet.t, p.ck.browser] as [string, string]] : []),
    [p.ck.flow, unit(terms.retomarDias, "day")],
    [p.ck.demo, p.ck.off],
    [p.ck.source, p.ck.tab],
  ];
  const s = p.share;
  const receivers: Record<Processor, [string, string]> = {
    cloudflare: ["Cloudflare", s.cloudflare],
    resend: ["Resend", s.resend],
    crm: [s.crmName, s.crm],
    kyc: [s.kycName, s.kyc],
    upstash: ["Upstash", s.upstash],
    walletconnect: ["WalletConnect", s.walletconnect],
    chain: [s.chainName, s.chain],
  };

  return (
    <Container className="pt-8">
      {/* 32 px no celular: "Datenschutzhinweis" não quebra e não cabe em 36 */}
      <h1 className="font-display text-[32px] leading-tight text-ink sm:text-[44px]">{d.cap.privacy}</h1>
      <p className="mt-1 text-[15px] text-ink-2">{p.sub}</p>
      <p className="mt-1 text-[13px] text-muted">{t(p.updated, { data: updated })}</p>

      <ul className="mt-8 grid gap-4 md:grid-cols-3">
        {highlights.map(([Icon, text]) => (
          <li key={text} className="glass flex items-center gap-4 rounded-[var(--radius)] p-5">
            <IconBubble>
              <Icon className="size-5" aria-hidden />
            </IconBubble>
            <span className="text-[14px] leading-snug text-ink">{text}</span>
          </li>
        ))}
      </ul>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        {uses.map((u) => (
          <Card key={u.title} as="section">
            <CardHeader title={<Title icon={u.icon}>{u.title}</Title>} />
            <dl className="divide-y divide-line px-5">
              {[
                [p.what, u.what],
                [p.why, u.why],
                [p.basis, u.basis],
                [p.time, u.time],
              ].map(([k, v]) => (
                <div key={k} className="gap-4 py-3 sm:grid sm:grid-cols-[8.5rem_minmax(0,1fr)]">
                  <dt className="text-[13px] font-medium text-muted">{k}</dt>
                  <dd className="mt-1 text-[14px] leading-relaxed text-ink-2 sm:mt-0">{v}</dd>
                </div>
              ))}
            </dl>
          </Card>
        ))}

        <Card as="section">
          <CardHeader title={<Title icon={Cookie}>{p.ck.title}</Title>} subtitle={p.ck.sub} />
          <dl className="divide-y divide-line px-5">
            {storage.map(([k, v]) => (
              <div key={k} className="flex items-baseline justify-between gap-6 py-3">
                <dt className="text-[14px] text-ink-2">{k}</dt>
                <dd className="shrink-0 text-right text-[13px] text-muted">{v}</dd>
              </div>
            ))}
          </dl>
        </Card>

        <Card as="section">
          <CardHeader title={<Title icon={Share2}>{s.title}</Title>} subtitle={s.sub} />
          <dl className="divide-y divide-line px-5">
            {processors().map((id) => (
              <div key={id} className="py-3">
                <dt className="text-[14px] font-medium text-ink">{receivers[id][0]}</dt>
                <dd className="mt-0.5 text-[14px] text-ink-2">{receivers[id][1]}</dd>
              </div>
            ))}
          </dl>
        </Card>

        <Card as="section">
          <CardHeader title={<Title icon={Scale}>{p.rights.title}</Title>} />
          <div className="space-y-3 px-5 py-4 text-[14px] leading-relaxed text-ink-2">
            <p>{p.rights.text}</p>
            <p>{p.rights.how}</p>
            <p>{p.rights.anpd}</p>
            <ContactButton className={cx(buttonClass.outline, "mt-1")} />
          </div>
        </Card>

        <Card as="section">
          <CardHeader title={<Title icon={UserCheck}>{p.ctl.title}</Title>} />
          <div className="space-y-1 px-5 py-4 text-[14px] leading-relaxed text-ink-2">
            {CONTROLLER ? (
              <>
                <p className="font-medium text-ink">{CONTROLLER.razaoSocial}</p>
                <p>CNPJ {CONTROLLER.cnpj}</p>
                <p>
                  {p.ctl.dpo}: {CONTROLLER.encarregado},{" "}
                  <a href={`mailto:${CONTROLLER.email}`} className="underline underline-offset-2 hover:text-ink">
                    {CONTROLLER.email}
                  </a>
                </p>
              </>
            ) : (
              <p>{p.ctl.pending}</p>
            )}
          </div>
        </Card>
      </div>
    </Container>
  );
}
