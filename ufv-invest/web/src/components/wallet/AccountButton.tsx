"use client";

import Link from "@/components/Link";
import { useEffect, useRef, useState } from "react";
import { useConnection, useDisconnect, useReadContracts, useSwitchChain } from "wagmi";
import { AlertTriangle, ArrowLeftRight, ChevronDown, FileText, KeyRound, LayoutDashboard, LogOut, ShieldCheck, User, Wallet } from "lucide-react";
import { chainName, TARGET_CHAIN_ID } from "@/lib/web3/chains";
import { useWrongNetwork } from "@/lib/web3/useNetwork";
import { networkDeployment } from "@/lib/web3/deployments";
import { identityRegistryAbi, roles } from "@/lib/web3/abi";
import { useMounted } from "@/lib/useNow";
import { cx } from "@/components/ui";
import { WalletModal } from "./WalletModal";
import { useSiwe } from "./useSiwe";
import { useProfile } from "./useProfile";
import { useT } from "@/i18n/client";

/**
 * "Entrar": conecta a carteira (EIP-6963) e, em seguida, pede a assinatura SIWE — sem senha e
 * sem custo. Conectado, vira o menu do investidor (portfólio, transações, perfil, sair).
 */
export function AccountButton() {
  const mounted = useMounted();
  const { isConnected } = useConnection();
  const wrongChain = useWrongNetwork();
  const switchChain = useSwitchChain();
  const disconnect = useDisconnect();
  const siwe = useSiwe();
  const profile = useProfile();
  const [modal, setModal] = useState(false);
  const { d, t } = useT();
  const w = d.wal;
  const wantsLogin = useRef(false);
  const [menu, setMenu] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // depois de conectar pelo "Entrar", pede a assinatura uma única vez
  useEffect(() => {
    if (wantsLogin.current && isConnected && !siwe.isSignedIn && siwe.status === "idle") {
      wantsLogin.current = false;
      void siwe.signIn();
    }
  }, [isConnected, siwe]);

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setMenu(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setMenu(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [menu]);

  if (!mounted || !isConnected) {
    return (
      <>
        <button
          className="inline-flex items-center gap-2 rounded-lg bg-ink px-4 py-2 text-[14px] font-semibold text-page transition-colors hover:bg-ink/85 max-[399px]:px-2.5"
          onClick={() => {
            wantsLogin.current = true;
            setModal(true);
          }}
        >
          <Wallet className="size-4" /> <span className="max-sm:hidden lg:max-xl:hidden">{w.connect}</span>
          <span className="max-[399px]:sr-only sm:max-lg:hidden xl:hidden">{w.connectShort}</span>
        </button>
        <WalletModal open={modal} onClose={() => setModal(false)} />
      </>
    );
  }

  const item = "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[14px] text-ink-2 hover:bg-surface-2 hover:text-ink";

  return (
    <div className="relative" ref={ref}>
      <button className="flex items-center gap-2 rounded-full p-1 transition hover:bg-surface-2 sm:pr-2" onClick={() => setMenu((m) => !m)} aria-expanded={menu} aria-haspopup="menu">
        <span className={cx("flex size-8 items-center justify-center rounded-full text-[12px] font-semibold ring-1", wrongChain ? "bg-warning/10 text-warning ring-warning/40" : "bg-brand-soft text-brand ring-brand/25")}>
          {wrongChain ? <AlertTriangle className="size-4" aria-label={w.wrongNet} /> : profile.initials || "?"}
        </span>
        <span className="max-w-[150px] truncate text-[13px] font-medium text-ink max-sm:sr-only lg:max-xl:sr-only">{profile.label}</span>
        <ChevronDown className="size-4 text-muted max-sm:hidden" />
      </button>
      {menu && (
        <div role="menu" className="absolute right-0 z-50 mt-2 w-72 rounded-xl border border-line bg-surface p-2 shadow-pop">
          <div className="border-b border-line px-2.5 pb-2.5 pt-1.5">
            <div className="text-[14px] font-semibold text-ink">{profile.name ?? d.common.investor}</div>
            <div className="break-all font-mono text-[11px] text-muted">{profile.address}</div>
            <div className={cx("mt-1.5 inline-flex items-center gap-1 text-[12px]", siwe.isSignedIn ? "text-good" : "text-warning")}>
              <KeyRound className="size-3.5" /> {siwe.isSignedIn ? w.signedOk : w.signedNo}
            </div>
          </div>
          <div className="pt-1.5">
            {wrongChain && (
              <button role="menuitem" className={cx(item, "text-warning")} onClick={() => switchChain.mutate({ chainId: TARGET_CHAIN_ID })}>
                <AlertTriangle className="size-4" /> {t(w.switchTo, { c: chainName })}
              </button>
            )}
            {!siwe.isSignedIn && (
              <button role="menuitem" className={item} onClick={() => siwe.signIn()}>
                <KeyRound className="size-4" /> {siwe.status === "signing" ? w.signing : w.confirmAccess}
              </button>
            )}
            <Link role="menuitem" href="/portfolio" className={item} onClick={() => setMenu(false)}>
              <LayoutDashboard className="size-4" /> {w.myPortfolio}
            </Link>
            <Link role="menuitem" href="/portfolio/transacoes" className={item} onClick={() => setMenu(false)}>
              <ArrowLeftRight className="size-4" /> {w.transactions}
            </Link>
            <Link role="menuitem" href="/portfolio/documentos" className={item} onClick={() => setMenu(false)}>
              <FileText className="size-4" /> {w.documents}
            </Link>
            <Link role="menuitem" href="/portfolio/perfil" className={item} onClick={() => setMenu(false)}>
              <User className="size-4" /> {w.profile}
            </Link>
            <AdminMenuLink className={item} label={w.admin} onClick={() => setMenu(false)} />
            <button
              role="menuitem"
              className={cx(item, "text-critical hover:text-critical")}
              onClick={async () => {
                await siwe.signOut();
                disconnect.mutate({});
                setMenu(false);
              }}
            >
              <LogOut className="size-4" /> {w.logout}
            </button>
          </div>
          {siwe.error && <p className="px-2.5 pb-1 text-[12px] text-critical">{siwe.error}</p>}
        </div>
      )}
    </div>
  );
}

const ZERO = "0x0000000000000000000000000000000000000000" as const;

/** "Administração" só aparece para quem tem papel no registro (admin, admin pendente ou KYC); lido só com o menu aberto. */
function AdminMenuLink({ className, label, onClick }: { className: string; label: string; onClick: () => void }) {
  const { address } = useConnection();
  const registry = networkDeployment().identityRegistry;
  const r = useReadContracts({
    allowFailure: true,
    query: { enabled: Boolean(registry && address) },
    contracts: [
      { address: registry ?? ZERO, abi: identityRegistryAbi, functionName: "defaultAdmin", chainId: TARGET_CHAIN_ID },
      { address: registry ?? ZERO, abi: identityRegistryAbi, functionName: "pendingDefaultAdmin", chainId: TARGET_CHAIN_ID },
      { address: registry ?? ZERO, abi: identityRegistryAbi, functionName: "hasRole", args: [roles.COMPLIANCE_ROLE, address ?? ZERO], chainId: TARGET_CHAIN_ID },
    ],
  });
  const mine = (a?: string) => Boolean(a && address && a.toLowerCase() === address.toLowerCase());
  const pending = r.data?.[1]?.result as readonly [string, number] | undefined;
  if (!(mine(r.data?.[0]?.result as string | undefined) || mine(pending?.[0]) || r.data?.[2]?.result === true)) return null;
  return (
    <Link role="menuitem" href="/admin" className={className} onClick={onClick}>
      <ShieldCheck className="size-4" /> {label}
    </Link>
  );
}
