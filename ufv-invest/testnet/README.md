# Aferi Testnet

Rede de teste da Aferi: um nó EVM de verdade, com torneira, explorador e robô, dentro de um Cloudflare Worker.
Serve para demonstrar o site com carteiras comuns (MetaMask, Rabby) sem depender de tBNB. As transações são
assinadas e executadas de verdade; **o dinheiro, não: nada aqui tem valor**.

**O que não é:** não é a BNB Chain, não é descentralizada (um só nó, da Aferi) e não guarda nada para sempre:
pode recomeçar do zero a qualquer momento.

| | |
|---|---|
| Rede / chainId | Aferi Testnet / `202612` |
| RPC e explorador | `https://aferi-testnet.matheusricobello.workers.dev` |
| Moeda do gás | `TGAS` (18 casas, sem valor) |
| Torneira | `POST /torneira {"endereco":"0x…"}`: 1 TGAS, 10.000 tUSDT e cadastro de teste, a cada 12 h |
| Pode usar a torneira? | `GET /torneira?endereco=0x…` |
| Saúde | `GET /saude` |

## Rodar no computador

Precisa do Node 22.18 ou mais novo. Os testes e a gênese usam os contratos compilados de `../contracts`.

```bash
(cd ../contracts && npm ci && npx hardhat compile)
npm ci
npm run dev           # http://localhost:8787 (RPC, explorador e torneira)
npm test              # cadeia, RPC, comparação com o nó do Hardhat, torneira, limites, explorador
npm run test:worker   # a mesma rede no motor da Cloudflare, com reinício e troca de gênese
npm run typecheck
```

Para mexer nas dependências use o npm 11 (`npx npm@11 install`): o 10 trava ao montar a árvore deste pacote.
O `npm ci` funciona com os dois.

## Publicar

```bash
npm run deploy                      # wrangler deploy: pede CLOUDFLARE_API_TOKEN e CLOUDFLARE_ACCOUNT_ID no ambiente
npm run fumaca -- https://aferi-testnet.matheusricobello.workers.dev
```

A fumaça confere saúde, chainId, bloco, execução de contrato, torneira e explorador. Só lê: não gasta a
torneira nem cria transação, e roda só com o Node, sem `npm ci`.

## Mudar a gênese

A gênese é o estado inicial da rede: contratos implantados, saldos e os blocos que os criaram. O próprio nó a
monta, em modo de construção (`scripts/construcao.ts`, que nunca vai para o Worker), rodando scripts do Hardhat.

1. Mude os contratos, `../contracts/config/plants.json` ou `genese/entrada.json` (horário, prazos das ofertas e a
   lista de scripts a rodar, em ordem).
2. Rode `npm run genese`. Ele recompila os contratos e regrava `genese/genese.json`, `contratos.json` e
   `deployments.json`. A mesma entrada dá sempre os mesmos arquivos e endereços.
3. Versione os três arquivos. `npm run genese:conferir` falha se eles não baterem com os contratos.

**Publicar uma gênese diferente reinicia a rede:** saldos, transações e usos da torneira somem. Quem já usou a
rede precisa limpar os dados de atividade da carteira. Sem mudança na gênese, publicar ou reiniciar não perde nada.

## Como funciona

- O Worker (`src/worker.ts`) só repassa. A rede inteira mora num Durable Object com SQLite (`src/rede.ts`).
- Cada transação aceita vira um bloco na hora. Sem transação, não há bloco novo; as leituras usam o horário de agora.
- A rede guarda só o estado atual: perguntar um saldo num bloco antigo responde o de agora. A raiz de estado dos
  blocos não é uma prova de Merkle. Não há blobs nem KZG.
- Regras da Cancun, taxa fixa de 1 gwei e até 30 milhões de gás por transação ou leitura.

**Sem chaves.** Torneira, robô e cenário agem por contas de rótulo: o endereço sai do keccak de
`aferi-testnet:<rótulo>`, e ninguém tem a chave dele. Só o código do nó envia por elas, escolhendo o rótulo, nunca um
endereço (`Cadeia.enviarDoSistema`). O RPC não tem método que aceite transação sem assinatura. No explorador elas
aparecem como "transação da rede".

**Robô.** Roda a cada 5 minutos as tarefas de `src/robo.ts`, uma isolada da outra. Uma tarefa olha a rede e só age se
faltar algo. Sem nada a fazer, a execução custa 3 linhas lidas e 1 gravada (o resultado, que aparece em `/saude`).

## Limites

O plano grátis da Cloudflare dá, por dia, 100 mil pedidos, 100 mil linhas gravadas e 5 milhões lidas. Linhas
gravadas por operação: torneira 26, aporte 17 a 21, desistência 19, aprovação 8, envio de TGAS 7.

- Com 90 mil linhas no dia, a rede recusa transações públicas até 00:00 UTC. O resto fica para o robô.
- Cada conexão tem um orçamento de processamento e outro de linhas (`src/limites.ts`). Quem passa recebe 429 com
  `Retry-After`. O IP fica só na memória, nunca é gravado.
- Torneira: 10 usos por hora por conexão e 500 por dia na rede toda.
- `eth_getLogs` devolve até 10 mil eventos; um lote tem até 100 pedidos; o corpo, até 256 KiB.
