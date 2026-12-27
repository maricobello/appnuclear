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

Para desenvolver o site contra ela, com uma gênese de hoje e o robô trabalhando:

```bash
npm run local -- --porta 8601                 # leva uns 30 s para montar; `--sem-robo` deixa o robô parado
curl -X POST localhost:8601/local/avancar -d '{"segundos":900}'   # adianta o relógio e roda o robô
                                              # com "robo":false, só o relógio anda
```

Para mexer nas dependências use o npm 11 (`npx npm@11 install`): o 10 trava ao montar a árvore deste pacote.
O `npm ci` funciona com os dois.

## Publicar

Quem publica é o fluxo `cloudflare.yml`, sempre antes do site:

```bash
npm run renovar                     # decide se a rede no ar continua ou recomeça e grava a gênese a publicar
npm run deploy                      # wrangler deploy: pede CLOUDFLARE_API_TOKEN e CLOUDFLARE_ACCOUNT_ID no ambiente
npm run fumaca -- https://aferi-testnet.matheusricobello.workers.dev
npm run uso-real -- https://aferi-testnet.matheusricobello.workers.dev
```

`renovar` mantém a rede se ela tem menos de 21 dias e a gênese não mudou. Caso contrário, monta uma com a data de
agora: assim quem visita sempre acha a rodada pioneira aberta ou recém-fechada e usinas à venda. O que ele grava em
`genese/` serve só para publicar, não para versionar. `npm run renovar -- --recomecar` força o recomeço.

A fumaça confere saúde, chainId, bloco, execução de contrato, torneira, explorador e a volta mais recente do robô:
numa rede que acabou de recomeçar, espera a primeira (até 5 minutos). Na primeira publicação de todas são até
20: a Cloudflare leva [até 15 minutos](https://developers.cloudflare.com/workers/configuration/cron-triggers/)
para um agendamento novo valer. Só lê: não gasta a torneira nem cria transação, e roda só com o Node, sem
`npm ci`. Depois disso, o monitor do site olha `/saude` de hora em hora e avisa se a rede cair ou se o robô parar
por mais de 2 horas.

O uso real faz o que um visitante faz: uma carteira descartável pega dinheiro de teste na torneira, compra uma cota
de usina e 10 AFERI. É a prova de que a rede funciona para quem chega, e não só que ela responde. Gasta um dos 500
usos do dia da torneira. O que não estiver à venda na hora vira aviso, não falha.

## Mudar a gênese

A gênese é o estado inicial da rede: contratos implantados, saldos e os blocos que os criaram. O próprio nó a
monta, em modo de construção (`scripts/construcao.ts`, que nunca vai para o Worker): roda os scripts do Hardhat que
publicam as usinas e o programa AFERI e depois deixa o robô viver as primeiras 37 horas da rede.

1. Mude os contratos, `../contracts/config/plants.json`, o robô (`src/vida.ts`) ou `genese/entrada.json` (horário,
   horas de vida, prazos das ofertas e a usina que só existe aqui).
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

**Sem chaves.** Torneira e robô agem por contas de rótulo: o endereço sai do keccak de
`aferi-testnet:<rótulo>`, e ninguém tem a chave dele. Só o código do nó envia por elas, escolhendo o rótulo, nunca um
endereço (`Cadeia.enviarDoSistema`). O RPC não tem método que aceite transação sem assinatura. No explorador elas
aparecem como "transação da rede".

**Robô.** Roda a cada 5 minutos as tarefas de `src/robo.ts` e `src/vida.ts`, uma isolada da outra. Uma tarefa olha a
rede e só age se faltar algo; o resultado aparece em `/saude`. Um dia de vida grava de 350 a 1.100 linhas.

## A vida da rede

O relógio do programa AFERI anda acelerado: **1 dia vale 1 mês**. Compras e aportes podem ser desfeitos por 10 minutos,
em vez de 5 dias. Quarenta investidores simulados fazem o que gente faria, e o explorador mostra quem é simulado:

- compram AFERI até a rodada atingir a meta e deixam o resto para quem visita (cada faixa de preço sai em duas
  rodadas, e a primeira faixa é a dos pioneiros);
- completam uma oferta de usina por vez, com um aporte por hora; quando ela fecha, o robô entrega as cotas;
- resgatam um pouco por dia, pago com a energia que o cofre recebeu.

Uma vez por dia, depois das 12h UTC, cada usina em operação paga a receita "do mês": a parte dos cotistas, a taxa da
Aferi e o bônus dos pioneiros. O cofre recebe a dele, e a próxima rodada abre quando cada AFERI vale o mínimo dela.

| Dia | O que se vê |
|---|---|
| 1,5 (no ar) | rodada 1 com a meta atingida e 32 % à venda, 4 usinas no cofre, uma pagando receita |
| 5 a 6 | a rodada 1 fecha e a 2 abre com a outra metade da faixa dos pioneiros, pelo valor do cofre naquele dia |
| 11 a 12 | rodada 3: começa a segunda faixa, com ágio de 10 % |
| 17 a 18 | rodada 4: a outra metade da segunda faixa |
| 24 a 25 | cada AFERI passa de 1,15 e a terceira faixa abre |
| 21 a 28 | a publicação semanal recomeça a rede |

## Limites

O plano grátis da Cloudflare dá, por dia, 100 mil pedidos, 100 mil linhas gravadas e 5 milhões lidas. Linhas
gravadas por operação: torneira 26, aporte 17 a 21, desistência 19, aprovação 8, envio de TGAS 7.

- Com 90 mil linhas no dia, a rede recusa transações públicas até 00:00 UTC. O resto fica para o robô.
- Cada conexão tem um orçamento de processamento e outro de linhas (`src/limites.ts`). Quem passa recebe 429 com
  `Retry-After`. O IP fica só na memória, nunca é gravado.
- Torneira: 10 usos por hora por conexão e 500 por dia na rede toda.
- `eth_getLogs` devolve até 10 mil eventos; um lote tem até 100 pedidos; o corpo, até 256 KiB.
