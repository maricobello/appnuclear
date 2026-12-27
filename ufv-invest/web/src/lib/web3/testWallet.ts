import { ChainNotConfiguredError, createConnector } from "wagmi";
import { createWalletClient, custom, isHex, numberToHex, SwitchChainError, type Address, type EIP1193Provider, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

export const TEST_WALLET_ID = "aferiCarteiraDeTeste";
const STORAGE_KEY = "aferi:carteira-de-teste";

type Saved = { key: Hex; connected: boolean };

function load(): Saved | null {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as Partial<Saved> | null;
    return isHex(s?.key) && s.key.length === 66 ? { key: s.key, connected: s.connected === true } : null;
  } catch {
    return null;
  }
}

/**
 * Carteira de teste criada no próprio navegador, para experimentar a rede da Aferi sem instalar nada.
 * A chave fica no localStorage e assina sem abrir janela de confirmação: serve só para dinheiro sem
 * valor, por isso o config só a oferece na rede de teste da Aferi.
 */
export function testWallet() {
  return createConnector<EIP1193Provider>((config) => {
    const [chain] = config.chains;
    // guardada também em memória: navegador com armazenamento bloqueado usa a carteira até fechar a aba
    let saved: Saved | null = null;
    const save = (s: Saved) => {
      saved = s;
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
      } catch {
        /* armazenamento indisponível */
      }
    };
    const account = () => privateKeyToAccount(saved!.key);
    const client = () => createWalletClient({ account: account(), chain, transport: config.transports![chain.id] });

    const provider = custom({
      async request({ method, params }: { method: string; params?: unknown }) {
        const [first] = (params ?? []) as [unknown];
        switch (method) {
          case "eth_accounts":
          case "eth_requestAccounts":
            return [account().address];
          case "eth_chainId":
            return numberToHex(chain.id);
          case "personal_sign":
            return account().signMessage({ message: { raw: first as Hex } });
          case "eth_sendTransaction": {
            const tx = first as { to?: Address; data?: Hex; value?: Hex };
            return client().sendTransaction({ to: tx.to, data: tx.data, value: BigInt(tx.value ?? 0) });
          }
          default:
            return client().request({ method, params } as never);
        }
      },
    })({ retryCount: 0 }) as unknown as EIP1193Provider;

    return {
      id: TEST_WALLET_ID,
      name: "Aferi Test Wallet",
      type: "aferiTeste",
      async connect() {
        save({ key: (saved ?? load())?.key ?? generatePrivateKey(), connected: true });
        // o tipo do wagmi varia com `withCapabilities`, que esta carteira não tem
        return { accounts: [account().address] as never, chainId: chain.id };
      },
      async disconnect() {
        if (saved) save({ ...saved, connected: false });
      },
      getAccounts: async () => [account().address],
      getChainId: async () => chain.id,
      getProvider: async () => provider,
      isAuthorized: async () => load()?.connected === true,
      async switchChain({ chainId }) {
        if (chainId !== chain.id) throw new SwitchChainError(new ChainNotConfiguredError());
        return chain;
      },
      onAccountsChanged() {},
      onChainChanged() {},
      onDisconnect() {},
    };
  });
}
