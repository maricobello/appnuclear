import type { Page } from "@playwright/test";
import type { Address } from "viem";

/**
 * Carteira EIP-6963 simulada para o navegador do teste.
 *
 * - No navegador: um provedor EIP-1193 mínimo (`request`, `on`, `removeListener`) que se anuncia por
 *   EIP-6963 como "Carteira E2E" (rdns dev.aferi.e2e) — o seletor de carteiras do site a lista como
 *   qualquer extensão real. Não define `window.ethereum`.
 * - No Node (exposeBinding): decide o que a "extensão" responde e encaminha assinaturas e transações
 *   para a conta destravada do nó Hardhat. Como uma carteira de verdade, `eth_accounts` devolve `[]`
 *   até o site pedir permissão (`eth_requestAccounts`) e só assina/transaciona depois disso.
 * - Rede: começa na rede informada; `wallet_switchEthereumChain` troca (só BSC 56/97) e emite
 *   `chainChanged`; `setChainFromWallet` simula a pessoa trocando de rede na própria extensão.
 */
export type WalletOptions = { rpcUrl: string; account: Address; chainId?: number };
type Req = { method: string; params?: unknown[] };
type Res = { result?: unknown; error?: { code: number; message: string; data?: unknown } };

const ICON =
  "data:image/svg+xml;base64," +
  Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#3ddc84"/><path d="M9 16h14M16 9v14" stroke="#06090e" stroke-width="3"/></svg>').toString("base64");

export class MockWallet {
  connected = false;
  chainId: number;
  readonly log: Req[] = [];
  private page?: Page;

  constructor(readonly opts: WalletOptions) {
    this.chainId = opts.chainId ?? 97;
  }

  async install(page: Page) {
    this.page = page;
    await page.exposeBinding("__aferiE2eWallet", (_src, req: Req) => this.handle(req));
    await page.addInitScript(
      ({ icon }) => {
        type Listener = (arg: unknown) => void;
        const listeners = new Map<string, Set<Listener>>();
        const w = window as unknown as {
          __aferiE2eWallet: (r: { method: string; params: unknown[] }) => Promise<{ result?: unknown; error?: { code: number; message: string; data?: unknown } }>;
          __aferiE2eEmit: (event: string, arg: unknown) => void;
        };
        const provider = {
          isAferiE2E: true,
          async request({ method, params }: { method: string; params?: unknown[] }) {
            const r = await w.__aferiE2eWallet({ method, params: params ?? [] });
            if (r.error) {
              const e = new Error(r.error.message) as Error & { code: number; data?: unknown };
              e.code = r.error.code;
              if (r.error.data !== undefined) e.data = r.error.data;
              throw e;
            }
            return r.result;
          },
          on(event: string, fn: Listener) {
            if (!listeners.has(event)) listeners.set(event, new Set());
            listeners.get(event)!.add(fn);
            return provider;
          },
          removeListener(event: string, fn: Listener) {
            listeners.get(event)?.delete(fn);
            return provider;
          },
        };
        w.__aferiE2eEmit = (event, arg) => listeners.get(event)?.forEach((fn) => fn(arg));
        const detail = Object.freeze({ info: Object.freeze({ uuid: "6f1c1b7e-8e0a-4a52-9a8e-2f6a5e0e2e2e", name: "Carteira E2E", icon, rdns: "dev.aferi.e2e" }), provider });
        const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail }));
        window.addEventListener("eip6963:requestProvider", announce);
        announce();
      },
      { icon: ICON },
    );
  }

  /** A pessoa troca de rede na própria extensão (o site deve pedir para voltar à BSC). */
  async setChainFromWallet(chainId: number) {
    this.chainId = chainId;
    await this.emit("chainChanged", `0x${chainId.toString(16)}`);
  }

  requested(method: string) {
    return this.log.filter((r) => r.method === method);
  }

  private async emit(event: string, arg: unknown) {
    await this.page?.evaluate(([e, a]) => (window as unknown as { __aferiE2eEmit: (e: string, a: unknown) => void }).__aferiE2eEmit(e as string, a), [event, arg] as const).catch(() => {});
  }

  private async forward(method: string, params: unknown[]): Promise<Res> {
    const res = await fetch(this.opts.rpcUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    const j = (await res.json()) as Res;
    return j.error ? { error: j.error } : { result: j.result };
  }

  private async handle(req: Req): Promise<Res> {
    const params = req.params ?? [];
    this.log.push({ method: req.method, params });
    const account = this.opts.account;
    const unauthorized = { error: { code: 4100, message: "A carteira não autorizou este site" } };
    switch (req.method) {
      case "eth_accounts":
        return { result: this.connected ? [account] : [] };
      case "eth_requestAccounts":
        this.connected = true;
        return { result: [account] };
      case "wallet_requestPermissions":
        this.connected = true;
        return { result: [{ parentCapability: "eth_accounts" }] };
      case "wallet_getPermissions":
        return { result: this.connected ? [{ parentCapability: "eth_accounts" }] : [] };
      case "wallet_revokePermissions":
        this.connected = false;
        await this.emit("accountsChanged", []);
        return { result: null };
      case "eth_chainId":
        return { result: `0x${this.chainId.toString(16)}` };
      case "net_version":
        return { result: String(this.chainId) };
      case "wallet_switchEthereumChain": {
        const id = Number((params[0] as { chainId: string }).chainId);
        if (id !== 56 && id !== 97) return { error: { code: 4902, message: `Rede ${id} desconhecida` } };
        this.chainId = id;
        await this.emit("chainChanged", `0x${id.toString(16)}`);
        return { result: null };
      }
      case "wallet_addEthereumChain":
        return { result: null };
      case "personal_sign":
      case "eth_signTypedData_v4":
        if (!this.connected) return unauthorized;
        return this.forward(req.method, req.method === "personal_sign" ? [params[0], account] : [account, params[1]]);
      case "eth_sendTransaction": {
        if (!this.connected) return unauthorized;
        // uma carteira real enviaria na rede em que está: aqui isso é um erro do site
        if (this.chainId !== 97) return { error: { code: -32000, message: `carteira E2E na rede ${this.chainId}: o site deveria ter pedido a troca para a 97` } };
        const tx = { ...(params[0] as Record<string, unknown>), from: account };
        return this.forward("eth_sendTransaction", [tx]);
      }
      default:
        return this.forward(req.method, params);
    }
  }
}
