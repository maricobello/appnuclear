# Testes E2E (Playwright) — regressão de ponta a ponta

São duas suítes, porque o site opera em uma rede por build:

- **`npm run test:e2e`**, os arquivos deste diretório: o site na BSC, contra um nó local;
- **`npm run test:rede`**, a pasta `rede/`: o site na [rede de teste da Aferi](../../testnet/README.md), como está
  publicado. Ver [abaixo](#a-suíte-da-rede-de-teste-rede).

Os testes deste diretório sobem **tudo localmente**: um nó Hardhat com `chainId` 97 (o mesmo da
BNB Smart Chain Testnet), os contratos implantados pelo `contracts/scripts/deploy.ts` de verdade,
o site em build de produção (`next build` + `next start`) apontando para esse nó, e um Chromium
com uma carteira simulada. Nada sai para a internet: nenhum RPC público, nenhuma chave real.

## Como rodar

```bash
# uma vez (dependências dos dois pacotes: o setup usa o Hardhat de contracts/)
cd ufv-invest/contracts && npm ci
cd ../web && npm ci
npx playwright install chromium        # só se ainda não houver Chromium do Playwright na máquina

# a suíte (≈ 1,5 min com o build; o build sozinho leva 15–90 s)
npm run test:e2e

# um arquivo / um teste
npx playwright test e2e/investidor.spec.ts
npx playwright test -g "não vaza"

# modo interativo / relatório da última execução / trace de uma falha
npm run test:e2e:ui
npx playwright show-report
npx playwright show-trace test-results/<pasta-do-teste>/trace.zip
```

> O `next build` do E2E grava em `.next/` com variáveis de teste (RPC local, deployments
> injetados). Depois de rodar o E2E, rode `npm run build` de novo antes de um `next start` normal.

### Variáveis úteis

| Variável           | Padrão  | Para quê                                                                          |
| ------------------ | ------- | --------------------------------------------------------------------------------- |
| `E2E_RPC_PORT`     | `18545` | porta inicial do nó Hardhat (se ocupada, usa a próxima livre)                     |
| `E2E_WEB_PORT`     | `13100` | porta inicial do `next start`                                                     |
| `E2E_SKIP_BUILD=1` | —       | reaproveita o `.next` do último E2E se RPC, URL e deployments forem os mesmos     |
| `E2E_KEEP=1`       | —       | não derruba nó e site no fim (endereços em `e2e/.tmp/state.json`, para depurar)  |
| `CI`               | —       | 1 nova tentativa por teste, `forbidOnly` e reporter do GitHub                     |

Logs do nó, do deploy, do build e do servidor ficam em `e2e/.tmp/*.log` (fora do git).

## O que o `global-setup.ts` faz

1. Escolhe portas livres e sobe `hardhat node` com `contracts/scripts/e2e/hardhat.config.ts`
   (herda o config do pacote e força `chainId: 97`).
2. Instala o **Multicall3** no endereço canônico `0xcA11bde05977b3631167028862bE2a173976CA11`
   (`hardhat_setCode` com o runtime do bytecode que o próprio viem carrega), porque o wagmi agrega
   as leituras nele, como na testnet.
3. Gera um catálogo de usinas com a janela de oferta aberta "agora" e roda `scripts/deploy.ts`
   com `PLANTS_FILE`, `WEB_DEPLOYMENTS_FILE` e `DEPLOYMENTS_RECORD_FILE` apontando para
   `e2e/.tmp/` — **o `src/data/deployments.json` versionado não é tocado**. Admin = conta #1.
4. Faz o build com `NEXT_PUBLIC_CHAIN_ID=97`, `NEXT_PUBLIC_BSC_TESTNET_RPC_URL` = nó local e
   `NEXT_PUBLIC_E2E_DEPLOYMENTS` = endereços recém-implantados, e sobe `next start`.
5. Lê o endereço do relayer de KYC em `/api/kyc/relayer` (a chave dele é derivada do
   `SESSION_SECRET` de teste), concede `COMPLIANCE_ROLE` e dá saldo de gás.
6. Tira um `evm_snapshot`. **Cada teste volta a esse snapshot** (`evm_revert` + novo snapshot),
   o que restaura também o relógio da chain: os testes não dependem da ordem.

### Ponto de injeção dos deployments (segurança)

`NEXT_PUBLIC_E2E_DEPLOYMENTS` só é aceito por `src/lib/web3/deployments.ts` quando **todas** as
condições valem: rede alvo 97, todos os RPCs configurados são loopback (`127.0.0.1`/`localhost`)
e o ambiente não é produção da Vercel. Em qualquer build real a variável é ignorada e vale o
arquivo versionado.

## Carteira simulada (`support/wallet.ts`)

Provedor EIP-1193 injetado com `page.addInitScript`, anunciado por **EIP-6963** como
"Carteira E2E" (`dev.aferi.e2e`), com as chamadas encaminhadas ao Node por `exposeBinding`:

- `eth_accounts` devolve `[]` até o site pedir `eth_requestAccounts` (como uma carteira real);
- `personal_sign` / `eth_signTypedData_v4` / `eth_sendTransaction` são assinados pelo nó com as
  contas desbloqueadas do Hardhat (contas de teste públicas — nunca chaves reais);
- `wallet_switchEthereumChain` só aceita 56/97 e emite `chainChanged`;
  `wallet.setChainFromWallet(id)` simula a pessoa trocando de rede na extensão;
- toda transação exige carteira conectada e rede 97; `wallet.requested(método)` permite afirmar
  o que o site pediu.

O relógio do navegador é alinhado ao da chain (`syncClock`, via `page.clock`) quando o teste avança
o tempo com `evm_increaseTime`, para a interface calcular prazos como os contratos.

## Cenários

| Arquivo               | Cenário                                                                                                                                                                                                                                                       |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `investidor.spec.ts`  | (a) conecta (carteira começa na BSC 56 e o site troca para 97), SIWE, rede errada detectada (Ethereum) e corrigida pelo menu, KYC pelo relayer, faucet de USDT, aprovação, investimento, reserva no portfólio, desistência com devolução integral do USDT |
| `admin.spec.ts`       | (b) admin aceita a administração dos 13 contratos após o prazo de 2 dias, encerra a oferta que atingiu a meta, entrega as cotas (settle) e distribui rendimentos (aprovação + distribuição)                                                                  |
| `rendimentos.spec.ts` | (c) investidor com cotas entregues e rendimento distribuído resgata pelo portfólio e recebe o USDT                                                                                                                                                         |
| `publicas.spec.ts`    | (d) 12 páginas públicas em 360 px e 1280 px: HTTP < 400, sem erro de console/exceção/hidratação, sem rolagem horizontal; e regressão do vazamento de estado da carteira entre requisições no SSR                                                            |
| `captacao.spec.ts`    | (e) o formulário de interesse: protocolo, confirmação, repetição e exclusão do contato                                                                                                                                                                        |
| `relatorio.spec.ts`   | (f) o relatório da carteira em PDF, feito no navegador: com a posição lida da chain, na demonstração e com a rede caindo no meio; e a carteira que não pôde ser lida nunca aparece como vazia                                                                       |

Os localizadores usam papel/rótulo acessível (`getByRole`, `getByLabel`) e os resultados são
conferidos **também na chain** (`support/chain.ts`), não só na tela. As contas de investidor
giram entre execuções repetidas (`--repeat-each`), porque o cadastro de KYC do servidor é em
memória e sobrevive ao `evm_revert`.

## A suíte da rede de teste (`rede/`)

```bash
(cd ../contracts && npm ci) && (cd ../testnet && npm ci)   # uma vez; o ../testnet pede o Node 22.18 ou mais novo
npm run test:rede
```

O `playwright.rede.config.ts` sobe a rede de verdade (`npm run local` de `../testnet`, porta 18602, com contratos,
torneira e explorador) e o site em build de produção ligado a ela (porta 13200). O robô fica parado e o teste
manda no relógio (`POST /local/avancar`). A rede é uma só e o tempo só anda para a frente: por isso cada teste usa
uma carteira nova e eles rodam um de cada vez.

| Arquivo | Cenário |
| --- | --- |
| `torneira.spec.ts` | (g) a carteira de teste criada no navegador, a torneira (gás, USDT de teste e cadastro numa ação só) e a compra de cotas de uma usina, do zero ao recibo |
| `token.spec.ts` | (h) a página do token AFERI: fechada sem o link de acesso; comprar, ver para onde o dinheiro vai e desistir com tudo de volta; receber os tokens, o bônus pago pela energia e resgatar uma parte; nenhuma promessa de ganho no texto |
| `cabecalho.spec.ts` | (i) o cabeçalho cabe em qualquer tela, de 320 a 1280 px, nos 7 idiomas e com a carteira conectada; no celular, a busca fica dentro do menu |

## CI

O job `e2e-rede` de `.github/workflows/ufv-invest.yml` roda a suíte da rede de teste. O job `e2e` de `.github/workflows/ufv-invest.yml` instala as dependências de `web/` e
`contracts/`, roda `npx playwright install --with-deps chromium` e `npm run test:e2e`. Em falha,
publica `playwright-report/`, `test-results/` (traces e screenshots) e os logs de `e2e/.tmp/`
como artefatos.

A regressão agendada (`.github/workflows/regressao.yml`) também roda esta suíte todas as noites —
aos domingos com `E2E_SCREENSHOTS=1` — junto com a regressão ao vivo contra o site publicado
(`e2e-live/`). Para rodar tudo localmente, em ordem: `npm run test:all`. Guia:
[docs/qualidade.md](../docs/qualidade.md).
