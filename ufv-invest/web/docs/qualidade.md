# Qualidade e confiabilidade — testes automáticos e monitoramento

Este guia diz **o que roda sozinho e quando**, como rodar tudo na sua máquina, como ler uma falha e
como funciona o alerta de site fora do ar. Tudo que verifica o site publicado é **só leitura**:
nenhum teste ou monitor envia formulário, lead, KYC ou qualquer outra escrita para a produção.

## O que roda e quando

| Quando | Workflow | O que faz | Se falhar |
| --- | --- | --- | --- |
| a cada push que mexe em `ufv-invest/` (no `main` e nos branches de desenvolvimento) | **UFV Invest** (`ufv-invest.yml`) | lint, tipos, vitest e build; testes dos contratos; drift de ABI; E2E | ❌ no commit |
| a cada push no branch publicado no espelho | **Cloudflare (espelho)** (`cloudflare.yml`) | vitest, `cf:build`, **a regressão ao vivo e de acessibilidade no pacote que vai ao ar** (no Worker local), publicação e smoke do espelho; com Workers Paid, a regressão ao vivo de novo no site publicado | ❌ no commit (falha antes da publicação mantém o espelho anterior) |
| seg. a sáb., 06:17 UTC (03:17 em Brasília) | **Regressão (agendada)** — rotina (`regressao.yml`) | lint, tipos, vitest **com cobertura**, contratos, drift de ABI, E2E e `npm run build`; com Workers Paid, a regressão ao vivo no espelho (sem acessibilidade) | ❌ na execução, com resumo e artefatos |
| domingo, 06:17 UTC | **Regressão (agendada)** — completa | tudo da rotina + capturas do E2E, `npm run cf:build`, regressão ao vivo e acessibilidade (axe) no Worker local e no build local (com Workers Paid, também no espelho) e a regressão ao vivo na Vercel (só informativa) | idem |
| de hora em hora (minuto 23) | **Monitor (uptime)** (`monitor.yml`) | `curl` nas rotas-chave do espelho (e da Vercel, informativo) | abre/atualiza o issue **"Monitor: site fora do ar"**; fecha sozinho quando volta |

Disparo manual: GitHub → **Actions** → escolha o workflow → **Run workflow**. Na regressão, marque
**completa** para a execução de domingo e use **ref** para testar outro branch/SHA; no monitor,
**dry-run** mostra o que seria escrito no issue sem escrever.

> **Agendamentos só valem a partir do branch padrão (`main`)**, e um workflow só aparece em
> Actions (agendado ou manual) depois que o arquivo chega ao `main`. A regressão agendada testa
> o `main`; para testar o branch de desenvolvimento (o que o espelho publica), defina a variável
> de repositório `REGRESSAO_REF` com o nome dele (Settings → Secrets and variables → Actions →
> Variables). Em repositório **público**, o GitHub desliga os agendamentos depois de 60 dias sem
> atividade no repositório (reative na aba Actions). Execuções agendadas podem atrasar em horários
> de pico — por isso os minutos "quebrados" (17 e 23) em vez do minuto 0.

## Rodar na sua máquina

Uma vez: `npm ci` em `ufv-invest/web` e em `ufv-invest/contracts`, e
`npx playwright install chromium` (no Linux, `--with-deps` instala as bibliotecas do sistema).
Tudo abaixo roda em `ufv-invest/web`.

### `npm run test:all` — a regressão inteira, parando na primeira falha

| Etapa | Comando | Tempo (2 núcleos) |
| --- | --- | --- |
| `lint` | `npm run lint` | 13 s |
| `typecheck` | `npm run typecheck` (`next typegen` + `tsc`) | 4–25 s |
| `unit` | `npx vitest run --coverage` (menos o drift de ABI) | 1 min 15 s |
| `contracts` | `npm test` em `../contracts` (Hardhat) | 1 min |
| `abi` | drift de ABI com `ABI_DRIFT_REQUIRED=1` | 2–15 s |
| `e2e` | `npm run test:e2e` com `E2E_SCREENSHOTS=1` (build próprio + nó Hardhat local) | 1 min 25 s |
| `cf-build` | `npm run cf:build` (OpenNext para a Cloudflare) | 30 s–2 min |
| `live-worker` | `npm run test:live:worker` (regressão ao vivo + acessibilidade no pacote da etapa anterior, no motor da Cloudflare) | 50 s |
| `build` | `npm run build` (com `NEXT_PUBLIC_CHAIN_ID=97` se não estiver definido) | 10 s–1 min |
| `live-local` | `npm run test:live:local` (regressão ao vivo + acessibilidade contra o build da etapa anterior) | 40 s |
| | **total** | **≈ 6–10 min** |

Tempos medidos com 2 núcleos; os intervalos vão do cache quente (segunda execução) ao frio
(primeira execução, sem `.next/cache` nem compilação dos contratos). No fim aparece um resumo com o
tempo de cada etapa. Opções (depois de `--`):

```bash
npm run test:all -- --listar             # as etapas, sem rodar
npm run test:all -- --de e2e             # retoma de uma etapa (o resumo da falha mostra o comando)
npm run test:all -- --so lint,unit       # só estas
npm run test:all -- --pular cf-build     # todas menos estas
```

A ordem importa: E2E, `cf:build` e `build` gravam builds diferentes em `.next/`, a etapa
`live-worker` usa o pacote que o `cf:build` deixou em `.open-next/`, e a `live-local` precisa do
build de produção comum (feito logo antes).

### Outras entradas

```bash
npm run test:coverage                    # vitest com cobertura; relatório em coverage/index.html

# regressão ao vivo contra um site publicado (padrão: o espelho na Cloudflare)
npm run test:live
BASE_URL=https://ufv-invest.vercel.app npm run test:live
npm run test:live -- --project celular   # só um projeto: api | desktop | celular
npm run test:live -- --grep-invert @a11y # sem a parte de acessibilidade
npm run test:live -- --grep @a11y        # só acessibilidade

# a mesma suíte contra um `next start` local (sobe e derruba o servidor sozinho)
env -u NEXT_PUBLIC_RPC_URL NEXT_PUBLIC_CHAIN_ID=97 npm run build
npm run test:live:local

# a mesma suíte contra o pacote que vai para a Cloudflare, no workerd local (`wrangler dev`)
npm run cf:build
npm run test:live:worker

# monitor de disponibilidade: só o relatório no terminal (sem GH_TOKEN nada vai para o GitHub)
bash scripts/monitor/uptime.sh
npx vitest run tests/monitor-uptime.test.ts   # o monitor contra um site e uma API do GitHub falsos
```

Variáveis da regressão ao vivo: `BASE_URL` (alvo), `CF_WORKERS_PLANO` (`free`, o padrão, ou `paid`;
ver o 1102 abaixo), `LIVE_USINA` (usina das páginas de detalhe; padrão `ufv-horizonte-azul`) e, no
`test:live:local` e no `test:live:worker`, `LIVE_PORT` (padrão 3322 e 3422; se estiver ocupada, usa
a próxima livre). O `test:live:local` recusa um `.next/` do E2E ou do `cf:build` e diz qual build
fazer. O `test:live:worker` não toca no site publicado e não tem o limite de CPU do plano: prova o
código do pacote, não a capacidade da conta.

## Regressão ao vivo (`e2e-live/`)

Roda num navegador de verdade contra o site publicado, em três projetos: `api` (sem navegador),
`desktop` (1280 px) e `celular` (360 px, toque).

| Arquivo | Verifica |
| --- | --- |
| `paginas.spec.ts` | início: título, chamada "Investir agora" (que leva à vitrine) e link do simulador; vitrine: cartões das usinas com taxa e valores; página da usina: "Resumo para decisão" com os links de investir, simular e relatório; simulador: total e renda mudam com a quantidade de cotas (digitando, com o botão "+" e com "Simular"); e as páginas de investir, como funciona, segurança, sobre, verificar e privacidade carregam limpas. **Em todas**: nenhum erro no console e nenhuma rolagem horizontal |
| `api.spec.ts` | cabeçalhos de segurança (CSP com nonce e `strict-dynamic`, sem `unsafe-inline` em scripts, `frame-ancestors 'none'`; HSTS ≥ 1 ano; `X-Frame-Options: DENY`; `nosniff`; `Referrer-Policy`; `Permissions-Policy`; sem `X-Powered-By`; nonce diferente a cada pedido); `/api/saude` responde o diagnóstico em JSON; o PDF de demonstração da carteira é um PDF completo |
| `acessibilidade.spec.ts` (`@a11y`) | axe-core (WCAG 2.0, 2.1 e 2.2, níveis A e AA) em 10 páginas, com os `<details>` abertos e animações reduzidas. **Reprova só em violações sérias ou críticas**; moderadas e leves viram aviso |

Garantias da suíte:

- **Só leitura**: todo pedido do navegador ao site que não seja GET/HEAD é bloqueado e reprova o
  teste ("pedidos de escrita ao site"). O navegador sinaliza Global Privacy Control, então a
  métrica própria (`/api/evento`) não é enviada, e o beacon do Cloudflare Web Analytics é
  respondido localmente: os testes não sujam as métricas.
- **Sem esperas fixas**: cada passo espera uma condição (hidratação do React, resposta, valor na
  tela, animações concluídas).
- **Novas tentativas só contra host remoto** (até 2, para tropeços de rede); contra o servidor
  local, nenhuma: lá uma falha é sempre real.
- **Site fora do ar**: antes dos testes, um GET em `/` (até 3 tentativas contra host remoto)
  cancela a suíte com o motivo (`… não respondeu em 3 tentativa(s) …`), em vez de cada teste
  esgotar o próprio tempo. No workflow, cada etapa ao vivo tem ainda um teto de 8–10 minutos.
- **Workers Free**: o limite de 10 ms de CPU por pedido derruba também páginas comuns com o erro 1102
  (12 de 48 aberturas em 26/12/2026, com um navegador só). Por isso, enquanto a variável
  `CF_WORKERS_PLANO` não for `paid`, os workflows não abrem o espelho com esta suíte: ela roda no
  pacote, antes de publicar. Rodando à mão contra o espelho no Free, o PDF e o `/api/saude` ficam
  **pulados com o motivo**; numa página, 1102 é sempre falha (o visitante veria o erro). Detalhes em
  [cloudflare.md](cloudflare.md).

## Como ler uma falha

1. **Resumo da execução** (a página da execução em Actions): a tabela de etapas mostra o que falhou —
   as etapas seguintes rodam mesmo assim, então uma execução mostra todos os problemas de uma vez.
   Aparecem também a tabela de cobertura e os **avisos da regressão ao vivo** (1102 tolerado,
   `/api/saude` degradado, violações moderadas de acessibilidade). Os erros da regressão ao vivo
   aparecem ainda como anotações no arquivo/linha do teste.
2. **Artefato `regressao-<execução>-<tentativa>`** (7 dias), no fim da página da execução:
   - `playwright-report/index.html` — relatório do E2E; `playwright-report/live-<host>/index.html`
     — um por alvo da regressão ao vivo (espelho, Vercel, Worker e build locais). Abra com
     `npx playwright show-report <pasta>`.
   - `test-results/` — traces das falhas (`npx playwright show-trace <arquivo>/trace.zip` mostra
     cada passo, a tela, o console e a rede) e, na execução completa, as capturas do fluxo de
     investimento em `test-results/investir/`.
   - `coverage/coverage-summary.json` — números da cobertura.
   - Artefato `e2e-logs-…` só quando o E2E falha: logs do nó Hardhat, do deploy dos contratos e
     do build/`next start` do E2E.
3. Mensagens mais comuns:

| Mensagem | O que significa |
| --- | --- |
| `pedidos de escrita ao site (proibidos na regressão ao vivo)` | a página fez POST/PUT/DELETE ao carregar ou num clique de leitura — algo novo está escrevendo sem o visitante pedir |
| `erros de console / exceções` | a lista traz a mensagem e o arquivo de origem; falha de carga de recurso de terceiros (fontes, CDN) vira só aviso |
| `rolagem horizontal (px além da largura da tela)` | algum elemento passa da largura da tela (360 px no celular); o trace mostra qual |
| `violações sérias/críticas (axe)` | regra do axe, impacto, link de ajuda e os seletores dos elementos; o JSON completo vai anexado ao teste (`axe.json`) |
| `HTTP de <rota> (corpo: …)` | a página não respondeu 200; o trecho do corpo ajuda (`error code: 1102` é o limite de CPU do Workers Free) |
| `Content-Security-Policy`, `X-Frame-Options`, … | um cabeçalho de segurança mudou — ver `src/proxy.ts` (CSP) e `next.config.ts` |

Cobertura é informativa: não há mínimo que reprove (o número aparece no resumo para acompanhar a
tendência).

## Monitor de disponibilidade (`monitor.yml` + `scripts/monitor/uptime.sh`)

De hora em hora, sem instalar nada (só `curl` e `jq`, que o runner já tem):

- **Espelho** (bloqueante): `/`, `/usinas`, `/simulador`, `/usinas/ufv-horizonte-azul` (200 e
  HTML) e `/api/saude` (200 ou 503 com JSON — 503 com `"status": "down"` é o diagnóstico dizendo
  que a integração com a BNB Chain caiu: o site está no ar, vira só aviso).
- **Vercel** (informativo, nunca abre issue): `/` e `/api/saude`.
- Até 3 tentativas por rota, com 15 s entre elas, só em erro de rede ou 5xx (4xx é resposta
  final); 20 s de limite por pedido; rotas verificadas em paralelo.
- No plano Free, o monitor **não pede `/api/saude`** (aparece como "não pedida"): ela passa do limite
  de CPU, e a interrupção no meio deixa a instância respondendo errado para o próximo visitante. Um
  1102 numa página comum conta como falha, com a causa ao lado: "limite de CPU do Workers Free: ative
  o Workers Paid".

O issue **"Monitor: site fora do ar"**:

| Situação | O monitor |
| --- | --- |
| rota do espelho falhou e não há issue aberto | abre o issue com uma tabela (rota, código HTTP, tipo, tempo, tentativas), a hora da primeira falha e o link da execução |
| falhou de novo, mesmas rotas | só atualiza o corpo (última verificação, número de verificações seguidas com falha) — **sem notificação** a cada hora |
| falhou com outro conjunto de rotas | comenta no issue com a tabela nova |
| tudo respondeu e há issue aberto | comenta "Site de volta", com a duração aproximada, e fecha o issue |

- O issue é reconhecido por uma marca oculta no corpo (`<!-- monitor-uptime -->`) **e** pelo autor
  (`github-actions[bot]`), sem depender de rótulo: não apague essa linha ao editar. Issue de outra
  pessoa com a marca copiada é ignorado. Enquanto houver um issue aberto, o monitor não abre
  outro (e duas execuções nunca rodam ao mesmo tempo). Se você fechar o issue com o site ainda
  fora, a próxima verificação abre outro.
- Para receber e-mail: **Watch** no repositório (pelo menos "Issues"). Quem abre o issue é o
  `github-actions[bot]`, com o `GITHUB_TOKEN` da execução (permissões `issues: write` e
  `contents: read`; nenhum outro segredo).
- O job fica **verde mesmo com o site fora** (o alerta é o issue; as falhas aparecem como
  anotações na execução) e só fica vermelho se não conseguir ler ou escrever os issues.
- O issue traz só rota, código HTTP, tipo de conteúdo, tempo e, quando houver, o código de erro
  da Cloudflare (`error code: NNNN`) — **nunca o conteúdo das respostas**.
- Ajustes por variável de repositório: `CF_SITE_URL` (espelho), `VERCEL_SITE_URL` e
  `CF_WORKERS_PLANO`. No script: `MONITOR_ROTAS`, `MONITOR_TENTATIVAS`, `MONITOR_ESPERA`,
  `MONITOR_TIMEOUT`, `MONITOR_DRY_RUN=1` (descritas no topo de `uptime.sh`).

## Orçamento de minutos do GitHub Actions

Enquanto o repositório é **público**, os runners padrão não são cobrados. Se ficar **privado** no
plano Free: **2.000 minutos por mês**, e cada job é arredondado para cima, com no mínimo 1 minuto.
Por isso a regressão é um job só (cada job a mais repete checkout, `npm ci` e o Chromium) e o
monitor é um job curto de hora em hora — a cada 30 minutos ele sozinho gastaria ~1.490 minutos.

| Workflow | Por execução (cobrado) | Execuções/mês | Minutos/mês |
| --- | --- | --- | --- |
| Monitor (uptime) | 1 min (2 numa hora com queda, pelas novas tentativas) | 24 × 31 = 744 | **≈ 744** |
| Regressão — rotina (seg. a sáb.) | ≈ 10–12 min | ≈ 26 | **≈ 260–310** |
| Regressão — completa (domingo) | ≈ 14–17 min | ≈ 4–5 | **≈ 60–80** |
| **Subtotal agendado** | | | **≈ 1.060–1.140** |
| UFV Invest (push) | ≈ 8–9 min (4 jobs, cada um arredondado) | por push | — |
| Cloudflare (espelho) | ≈ 3 min | por push no branch publicado | — |

Os números dos workflows de push vêm das execuções recentes (dez/2026), em runners de repositório
público, que têm 4 núcleos; no privado o runner padrão tem 2, então conte com algo como 1,5× nos
passos de CPU (as estimativas da regressão já consideram 2 núcleos). Sobram ≈ 870–940 minutos
para os pushes: um push no branch publicado dispara os dois workflows de push (≈ 11–12 min hoje,
≈ 15–18 min com 2 núcleos), ou seja, cerca de 50–60 pushes por mês. Se apertar: espaçar o monitor
(`23 */2 * * *` = 372 min/mês), rodar a rotina em dias alternados ou deixar o job `e2e` do push só
para o `main`. O inverso também vale: se sobrar orçamento, as etapas da completa podem ir para a
rotina (condição `COMPLETA` em `regressao.yml`) — o `cf:build` já roda em todo deploy do espelho,
então o ganho maior seria a acessibilidade diária. Artefatos (7 dias, poucos MB por execução)
contam no limite de armazenamento do plano (500 MB no Free).

**Verificar com mais frequência que de hora em hora** não cabe no orçamento do Actions. Para isso,
use um **serviço externo de uptime** (checagem a cada 1–5 min, com alerta por e-mail/Telegram/Slack)
apontado para as mesmas rotas, ou um **Cron Trigger da Cloudflare**: um Worker pequeno, separado
do site, com `crons = ["*/5 * * * *"]`, que faz `fetch` nas rotas e avisa (e-mail, webhook do
Slack ou um issue pela API do GitHub com um token de escopo mínimo guardado como secret do Worker).
O tempo esperando a resposta não conta como CPU, então cabe no Workers Free. O workflow horário
pode continuar como segunda linha e histórico.

## Dados e privacidade nos artefatos e issues

- O E2E usa só dados fictícios (investidor, CPF e carteiras de teste numa blockchain local que
  some no fim); as capturas e traces mostram esses dados, nunca de pessoas reais.
- A regressão ao vivo só abre páginas públicas e nunca envia formulário: não há lead nem KYC nos
  relatórios. O `SESSION_SECRET` do servidor local é aleatório por execução e nunca é impresso.
- Os issues do monitor trazem só códigos e tempos, nunca o corpo das respostas.
- Artefatos ficam 7 dias. Com o repositório público, qualquer pessoa com conta no GitHub pode
  baixá-los: não acrescente aos testes dados reais, segredos ou informações internas.
