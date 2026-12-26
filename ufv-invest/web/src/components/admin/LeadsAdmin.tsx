"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useConnection } from "wagmi";
import { ConnectButton } from "@/components/wallet/ConnectButton";
import { useSiwe } from "@/components/wallet/useSiwe";
import { Card, CardHeader, Notice, buttonClass, cx } from "@/components/ui";
import { useMounted } from "@/lib/useNow";

/**
 * Partes interativas do painel de leads (/admin/leads). Tela interna, só em português.
 * A autorização é toda do servidor (sessão SIWE + ADMIN_WALLETS/papel no registro): aqui só o login
 * e o disparo do aviso de oferta.
 */

export function LeadsGate({ status }: { status: 401 | 403 }) {
  const mounted = useMounted();
  const { isConnected } = useConnection();
  const siwe = useSiwe();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const refreshed = useRef(false);

  // login feito pelo "Entrar" do cabeçalho: recarrega a tela (uma vez) para o servidor ver a sessão
  useEffect(() => {
    if (status === 401 && siwe.isSignedIn && !refreshed.current) {
      refreshed.current = true;
      router.refresh();
    }
  }, [status, siwe.isSignedIn, router]);

  if (!mounted) return <div className="h-40 animate-pulse rounded-xl bg-surface-2" />;
  const entrar = async () => {
    setBusy(true);
    try {
      if (await siwe.signIn()) router.refresh();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="max-w-2xl p-6" as="section">
      {status === 403 && siwe.isSignedIn ? (
        <Notice tone="warning" title="Carteira sem acesso">
          Esta carteira não tem papel administrativo (admin, admin pendente ou compliance) no registro de investidores nem está listada em ADMIN_WALLETS. Troque de conta na
          carteira e entre de novo.
        </Notice>
      ) : (
        <p className="text-[14px] text-ink-2">Os contatos de investidores são dados pessoais: entre com a carteira de administração (assinatura SIWE, sem custo) para ver a lista.</p>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <ConnectButton />
        {isConnected && !siwe.isSignedIn && (
          <button type="button" className={buttonClass.primary} disabled={busy} onClick={entrar}>
            {busy ? "Aguardando a assinatura…" : "Entrar com a carteira"}
          </button>
        )}
        {isConnected && siwe.isSignedIn && status === 403 && (
          <button type="button" className={buttonClass.secondary} disabled={busy} onClick={entrar}>
            Entrar de novo
          </button>
        )}
      </div>
      {siwe.error && (
        <p className="mt-3 text-[13px] text-critical" role="alert">
          {siwe.error}
        </p>
      )}
    </Card>
  );
}

export interface OfferPlantRow {
  slug: string;
  name: string;
  confirmados: number;
  avisados: number;
  /** fase da oferta pelo calendário (a ação confere de novo no servidor, inclusive no contrato) */
  fase: string;
}

type Outcome = { ok: boolean; motivo?: string; candidatos: number; jaAvisados: number; enviados: number; restantes: number; marcaPendente?: boolean; gate?: { fase: string; fonte: string } };

const MOTIVOS: Record<string, string> = {
  "usina-invalida": "Usina inválida.",
  "oferta-nao-aberta": "A oferta desta usina não está aberta agora — o aviso só pode sair depois do início da oferta (Res. CVM 88).",
  "mailer-desligado": "Envio de e-mail desligado: defina RESEND_API_KEY e LEADS_FROM_EMAIL (docs/captacao.md).",
  "store-indisponivel": "Não foi possível ler a base de leads agora (KV). Nada foi enviado; tente de novo em instantes.",
  "em-andamento": "Este lote acabou de ser enviado ou está saindo agora. Aguarde um minuto e atualize a página.",
  "envio-falhou": "A Resend recusou ou não respondeu. Nada foi marcado como avisado; tente de novo em um minuto.",
};

export function OfferNoticeCard({ plants, mailer }: { plants: OfferPlantRow[]; mailer: boolean }) {
  const router = useRouter();
  const [slug, setSlug] = useState(plants.find((p) => p.confirmados > p.avisados)?.slug ?? plants[0]?.slug ?? "");
  const [confirmo, setConfirmo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Outcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const plant = plants.find((p) => p.slug === slug);

  const enviar = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const r = await fetch("/api/admin/leads/oferta", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ usina: slug, confirmo: true }) });
      const j = (await r.json().catch(() => ({}))) as Partial<Outcome> & { error?: string };
      if (typeof j.enviados === "number") setResult(j as Outcome);
      else setError(j.error ?? `Falha (${r.status}).`);
      setConfirmo(false);
      router.refresh();
    } catch {
      setError("Sem resposta do servidor. Nada foi marcado; tente de novo.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card as="section">
      <CardHeader
        title="Avisar abertura de oferta"
        subtitle="Manda o aviso (material publicitário, sem retorno projetado) para os leads que confirmaram o e-mail e pediram aviso desta usina. Cada lead recebe uma vez por usina; lotes de até 100."
      />
      <div className="space-y-4 px-5 pb-5 pt-4 text-[13px]">
        {!mailer && <Notice tone="warning">{MOTIVOS["mailer-desligado"]}</Notice>}
        <label className="block">
          <span className="text-muted">Usina</span>
          <select className="mt-1 block w-full rounded-lg border border-line bg-surface-2 px-3 py-2 text-ink" value={slug} onChange={(e) => setSlug(e.target.value)}>
            {plants.map((p) => (
              <option key={p.slug} value={p.slug}>
                {p.name} — {p.confirmados} confirmado(s), {p.avisados} já avisado(s) · calendário: {p.fase}
              </option>
            ))}
          </select>
        </label>
        {plant && (
          <p className="text-muted">
            Faltam avisar <strong className="text-ink">{Math.max(0, plant.confirmados - plant.avisados)}</strong> lead(s) confirmados desta usina. O servidor confere se a oferta
            está aberta (contrato na rede ou calendário) antes de enviar.
          </p>
        )}
        <label className="flex items-start gap-2">
          <input type="checkbox" className="mt-0.5" checked={confirmo} onChange={(e) => setConfirmo(e.target.checked)} />
          <span className="text-ink-2">Confirmo que a oferta desta usina está aberta e que o texto do aviso foi validado pelo jurídico.</span>
        </label>
        <button type="button" className={cx(buttonClass.primary)} disabled={!confirmo || busy || !slug} onClick={enviar}>
          {busy ? "Enviando…" : "Enviar aviso (um lote)"}
        </button>
        {error && (
          <p className="text-critical" role="alert">
            {error}
          </p>
        )}
        {result && (
          <Notice tone={result.ok ? "good" : "warning"} title={result.ok ? `${result.enviados} aviso(s) enviado(s)` : "Nada foi enviado"}>
            {!result.ok && result.motivo && <p>{MOTIVOS[result.motivo] ?? result.motivo}</p>}
            <p>
              {result.candidatos} confirmado(s) desta usina · {result.jaAvisados} já tinham sido avisados · {result.restantes} ainda sem aviso
              {result.gate ? ` · oferta: ${result.gate.fase} (${result.gate.fonte})` : ""}.
            </p>
            {result.ok && result.restantes > 0 && <p>Clique de novo para o próximo lote.</p>}
            {result.marcaPendente && <p>O lote saiu, mas a marca de &quot;avisado&quot; não foi gravada. Não reenvie nas próximas 24 h.</p>}
          </Notice>
        )}
      </div>
    </Card>
  );
}

/** Exclusão a pedido do titular por outro canal (o link dos e-mails faz o mesmo sozinho). */
export function DeleteLeadButton({ id, back }: { id: string; back: string }) {
  const router = useRouter();
  const [confirmo, setConfirmo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const excluir = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/admin/leads/excluir", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, confirmo: true }) });
      if (r.ok) {
        router.push(back);
        router.refresh();
        return;
      }
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      setError(j.error ?? `Falha (${r.status}).`);
    } catch {
      setError("Sem resposta do servidor. Nada foi excluído; tente de novo.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 border-t border-line px-5 py-4 text-[13px]">
      <h3 className="font-semibold text-ink">Excluir dados (pedido do titular)</h3>
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-0.5" checked={confirmo} onChange={(e) => setConfirmo(e.target.checked)} />
        <span className="text-ink-2">Confirmo que o titular pediu a exclusão. O registro sai da base agora e o CRM recebe o evento lead_excluido; não há como desfazer.</span>
      </label>
      <button type="button" className={buttonClass.secondary} disabled={!confirmo || busy} onClick={excluir}>
        {busy ? "Excluindo…" : "Excluir este lead"}
      </button>
      {error && (
        <p className="text-critical" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
