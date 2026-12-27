# Qualidade e confiabilidade — testes automáticos e monitoramento

Este guia diz **o que roda sozinho e quando**, como rodar tudo na sua máquina, como ler uma falha e
como funciona o alerta de site fora do ar. Tudo que verifica o site publicado é **só leitura**:
nenhum teste ou monitor envia formulário, lead, KYC ou qualquer outra escrita para a produção.

## O que roda e quando

| Quando | Workflow | O que faz | Se falhar |
| --- | --- | --- | --- |
| a cada push que mexe em `ufv-invest/` (no `main` e nos branches de desenvolvimento) | **UFV Invest** (`ufv-invest.yml`) | lint, tipos, vitest e build; testes dos contratos; drift de ABI; E2E; a [rede de teste](../../testnet/README.md) e o site ligado a ela no navegador | ❌ no commit |
| a cada push no branch publicado no espelho e toda segunda, 07:43 UTC (04:43 em Brasília) | **Cloudflare (espelho)** (`cloudflare.yml`) | primeiro a **rede de teste**: confere a gênese, testa, publica e verifica no ar, inclusive o robô. Depois o **site**: vitest, `cf:build` com a [análise das usinas do dia](#análise-publicada) e, **no pacote que vai ao ar** (no Worker local), a **captação de investidores de ponta a ponta**, a análise publicada, a regressão ao vivo e a de acessibilidade; depois publica e confere o espelho, inclusive se os contatos estão sendo guardados e se página, arquivo e PDF trazem o mesmo código; com Workers Paid, a regressão ao vivo de novo no site publicado | ❌ no commit (o que falha antes de publicar mantém o que estava no ar; sem a rede, o site não é publicado) |
| seg. a sáb., 06:17 UTC (03:17 em Brasília) | **Regressão (agendada)** — rotina (`regressao.yml`) | lint, tipos, vitest **com cobertura**, contratos, drift de ABI, rede de teste, navegador ligado a ela, E2E e `npm run build`; com Workers Paid, a regressão ao vivo no espelho (sem acessibilidade) | ❌ na execução, com resumo e artefatos |
| domingo, 06:17 UTC | **Regressão (agendada)** — completa | tudo da rotina + capturas do E2E, rede de teste no motor da Cloudflare, `npm run cf:build`, captação de investidores, regressão ao vivo e acessibilidade (axe) no Worker local e no build local (com Workers Paid, também no espelho) e a regressão ao vivo na Vercel (só informativa) | idem |
| de hora em hora (minuto 23) | **Monitor (uptime)** (`monitor.yml`) | `curl` nas rotas-chave do espelho e na saúde da rede de teste (e na Vercel, informativo); dispara a regressão do dia ou a publicação da semana que o GitHub pulou | abre/atualiza o issue **"Monitor: site fora do ar"**; fecha sozinho quando volta |

Disparo manual: GitHub → **Actions** → escolha o workflow → **Run workflow**. Na regressão, marque
**completa** para a execução de domingo e use **ref** para testar outro branch/SHA; no monitor,
**dry-run** mostra o que seria escrito no issue ou disparado, sem fazer nada.

> **Agendamentos só valem a partir do branch padrão (`main`)**, e um workflow só aparece em
> Actions (agendado ou manual) depois que o arquivo chega ao `main`. O arquivo do workflow vem do
> `main`, mas a regressão e a publicação de segunda usam o código do branch que o espelho publica,
> então um `main` atrasado não muda o que é testado. Por isso as conferências ficam em scripts, junto do
> código, e não escritas no workflow: uma conferência antiga reprovaria um site que mudou e está certo. Para testar outro branch, defina a variável de
> repositório `REGRESSAO_REF` com o nome dele (Settings → Secrets and variables → Actions →
> Variables). Em repositório **público**, o GitHub desliga os agendamentos depois de 60 dias sem
> atividade no repositório (reative na aba Actions). Execuções agendadas atrasam e às vezes são puladas: por
> isso os minutos "quebrados" (17 e 23) e o [monitor](#monitor-de-disponibilidade-monitoryml--scriptsmonitoruptimesh),
> que dispara o que faltou.

## Rodar na sua máquina

Uma vez: `npm ci` em `ufv-invest/web`, `ufv-invest/contracts` e `ufv-invest/testnet` (que pede o Node
22.18 ou mais novo), e `npx playwright install chromium` (no Linux, `--with-deps` instala as bibliotecas do sistema).
Tudo abaixo roda em `ufv-invest/web`.

### `npm run test:all` — a regressão inteira, parando na primeira falha

| Etapa | Comando | Tempo |
| --- | --- | --- |
| `lint` | `npm run lint` | 30 s |
| `typecheck` | `npm run typecheck` (`next typegen` + `tsc`) | 15 s |
| `unit` | `npx vitest run --coverage` (menos o drift de ABI) | 55 s |
| `contracts` | `npm test` em `../contracts` (Hardhat) | 2 min 50 s |
| `abi` | drift de ABI com `ABI_DRIFT_REQUIRED=1` | 5 s |
| `rede-tipos` | `npm run typecheck` em `../testnet` | 10 s |
| `genese` | `npm run genese:conferir` em `../testnet`: a gênese versionada é a que os contratos de agora geram | 35 s |
| `rede` | `npm test` em `../testnet` (cadeia, RPC, torneira, robô e explorador) | 1 min 20 s |
| `rede-worker` | `npm run test:worker` em `../testnet` (a rede no motor da Cloudflare) | 10 s |
| `e2e-rede` | `npm run test:rede` (navegador, com a rede de teste ligada: torneira e página do token) | 1 min 35 s |
| `e2e` | `npm run test:e2e` com `E2E_SCREENSHOTS=1` (build próprio + nó Hardhat local) | 2 min 10 s |
| `cf-build` | `npm run cf:build` (OpenNext para a Cloudflare) | 1 min 20 s |
| `captacao` | `npm run test:worker` (captação, análise publicada e página do token, no pacote da etapa anterior e no motor da Cloudflare) | 35 s |
| `live-worker` | `npm run test:live:worker` (regressão ao vivo + acessibilidade no pacote do `cf-build`, no motor da Cloudflare) | 45 s |
| `build` | `npm run build` (com `NEXT_PUBLIC_CHAIN_ID=97` se não estiver definido) | 10 s |
| `live-local` | `npm run test:live:local` (regressão ao vivo + acessibilidade contra o build da etapa anterior) | 40 s |
| | **total** | **≈ 14 min** |

Tempos de 27/12/2026, com 4 núcleos e o cache quente. A primeira execução (sem `.next/cache` nem os
contratos compilados) demora mais. No fim aparece um resumo com o tempo de cada etapa. Opções (depois de `--`):

```bash
npm run test:all -- --listar             # as etapas, sem rodar
npm run test:all -- --de e2e             # retoma de uma etapa (o resumo da falha mostra o comando)
npm run test:all -- --so lint,unit       # só estas
npm run test:all -- --pular cf-build     # todas menos estas
```

A ordem importa: `e2e-rede`, `e2e`, `cf-build` e `build` gravam builds diferentes em `.next/`, as etapas
`captacao` e `live-worker` usam o pacote que o `cf:build` deixou em `.open-next/`, e a `live-local`
precisa do build de produção comum (feito logo antes).

### Outras entradas

```bash
npm run test:coverage                    # vitest com cobertura; relatório em coverage/index.html

# o site ligado à rede de teste: sobe os dois no computador (e2e/README.md)
npm run test:rede

# regressão ao vivo contra um site publicado (padrão: o espelho na Cloudflare)
npm run test:live
BASE_URL=https://ufv-invest.vercel.app npm run test:live
npm run test:live -- --project celular   # só um projeto: api | desktop | celular
npm run test:live -- --grep-invert @a11y # sem a parte de acessibilidade
npm run test:live -- --grep @a11y        # só acessibilidade

# a mesma suíte contra um `next start` local (sobe e derruba o servidor sozinho)
env -u NEXT_PUBLIC_RPC_URL NEXT_PUBLIC_CHAIN_ID=97 npm run build
npm run test:live:local

# no pacote que vai para a Cloudflare, no workerd local: a captação de investidores e a mesma suíte
npm run cf:build
npm run test:worker                      # com o mesmo NEXT_PUBLIC_SITE_URL do cf:build, se você definiu um
npm run test:live:worker

# monitor de disponibilidade: só o relatório no terminal (sem GH_TOKEN nada vai para o GitHub)
bash scripts/monitor/uptime.sh
npx vitest run tests/monitor-                 # o monitor e o despertador contra um site e um GitHub falsos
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
| `paginas.spec.ts` | início: título, chamada "Investir agora" (que leva à vitrine) e link do simulador; vitrine: cartões das usinas com taxa e valores; página da usina: "Resumo para decisão" com os links de investir, simular e relatório; simulador: total e renda mudam com a quantidade de cotas (digitando, com o botão "+" e com "Simular"); relatório da carteira: a demonstração baixa em PDF, feito no navegador; e as páginas de investir, como funciona, segurança, sobre, verificar e privacidade carregam limpas. **Em todas**: nenhum erro no console e nenhuma rolagem horizontal. **Velocidade**: o conteúdo principal já aparece sem JavaScript, abrir a vitrine não dispara pedidos extras ao servidor, o toque numa usina mostra a barra de progresso e a foto principal é um arquivo pronto (ver abaixo) |
| `api.spec.ts` | cabeçalhos de segurança (CSP com nonce e `strict-dynamic`, sem `unsafe-inline` em scripts, `frame-ancestors 'none'`; HSTS ≥ 1 ano; `X-Frame-Options: DENY`; `nosniff`; `Referrer-Policy`; `Permissions-Policy`; sem `X-Powered-By`; nonce diferente a cada pedido); `/api/saude` responde o diagnóstico em JSON; a base de contatos responde (`/api/interesse/saude`; na Cloudflare, tem de ser o KV); usina que não existe dá 404; scripts, estilos, fontes e fotos ficam guardados no navegador por um ano; o código SHA-256 da página da usina é o do arquivo de dados (recalculado) e o do PDF |
| `acessibilidade.spec.ts` (`@a11y`) | axe-core (WCAG 2.0, 2.1 e 2.2, níveis A e AA) em 10 páginas, com os `<details>` abertos e animações reduzidas. **Reprova só em violações sérias ou críticas**; moderadas e leves viram aviso |

O que ela cobra de quem mexe nas páginas (medido em 26/12/2026 num celular em 4G com CPU 4x mais lenta):

- **Nada do conteúdo principal dentro de `<Suspense>` ou `loading.tsx`**. Um bloco assim, acima de
  12,5 KB, chega escondido no fim do HTML e só aparece quando um script o move: a página da usina
  mostrava o esqueleto por 2,5 s a mais (3,4 s até o conteúdo; hoje 0,9 s) e o simulador pulava na
  tela. Para mostrar que a próxima página está vindo existe a barra de progresso do link.
- **Links internos com `@/components/Link`**, não `next/link` (o eslint cobra). Ele não pré-carrega
  páginas, que aqui são montadas a cada visita: só abrir a vitrine fazia 22 pedidos ao servidor.
- **Nenhuma página espera um serviço externo.** As contas das usinas vêm da
  [análise publicada](#análise-publicada); o que muda a toda hora (clima, cotação, blockchain) o
  navegador busca depois, com o espaço já reservado. Com o servidor frio, a página inicial esperava
  3 s por NASA, PVGIS, IBGE e Banco Central. Numa página nova, peça o idioma (`getT()`) ou
  `connection()` antes da análise: é ali que o build para, sem consultar as fontes à toa.
- **Fotos fixas prontas** com `npm run imagens` ([imagens.md](imagens.md)). Com a foto convertida na
  hora, a página inicial publicada terminava de carregar em 4,6 s no computador e 1,9 s no celular,
  contra 0,5 a 1 s das outras.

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

## No motor da Cloudflare (`tests-worker/`)

`npm run test:worker` roda três arquivos no pacote que vai para a Cloudflare. **Nada sai para a
internet**: os pedidos a serviços externos são interceptados e conferidos pelo teste.

**Captação de investidores** (`captacao.test.ts`), com um KV de verdade em memória: o formulário grava (sem o e-mail aparecer na chave), o pedido repetido não
duplica, o e-mail de confirmação sai uma vez só e no máximo 3 por dia para o mesmo endereço, o link
confirma, o painel e o CSV mostram o contato, "apagar meus dados" apaga e `/api/interesse/saude` diz se
a base responde. Os detalhes da captação estão em [captacao.md](captacao.md).

**Análise publicada** (`analise.test.ts`), com o servidor frio e todos os serviços externos fora do
ar: as páginas do funil abrem sem um único pedido externo, e página, arquivo de dados e os dois PDFs
trazem o mesmo SHA-256.

**Página do token** (`token.test.ts`): sem o link de acesso, `/token` mostra só "Demonstração fechada", sem
rodada, preço ou bônus, e fora dos buscadores; com o link, abre, e o código sai do endereço.

A rede de teste tem a suíte dela no mesmo motor: `npm run test:worker` em `ufv-invest/testnet`.

### Análise publicada

A geração, a TIR e o resto das contas de cada usina são calculados **uma vez por publicação**, no
último passo do `cf:build` (`scripts/analises/gerar.mjs`), com as fontes daquele momento. O resultado
e os PDFs vão prontos no pacote, com data. É isso que faz o código da página ser o mesmo do arquivo
baixado e que tira a espera pelas fontes de quem visita (`src/lib/publishedAnalysis.ts`).

- **Vence em 30 dias.** Depois disso o site volta a calcular na hora, como faz fora da Cloudflare: mais
  lento, e no plano Free com parte das fontes no valor de referência. A publicação de segunda-feira
  renova a análise mesmo sem mudança no código (o agendamento só vale com o workflow no `main`).
- **Fonte fora do ar não impede a publicação nem muda os números.** No lugar dela entra a última
  resposta boa, com a data em que foi buscada. Para isso cada publicação leva as respostas das fontes em
  `analises/fontes.json`, e a seguinte começa lendo as que estão no ar. Taxas e cotações valem por 30 dias;
  clima, altitude e dados do município, por um ano. Só sem resposta guardada o item sai com o valor de
  referência (`src/lib/sources/defaults.ts`). O log do `cf:build` lista cada caso no aviso "fontes sem
  resposta agora", e a página e o PDF mostram a data e o motivo na tabela de fontes.
- **PVGIS** (a conferência independente da geração) ainda não tem resposta guardada: o serviço da Comissão
  Europeia está fora do ar desde pelo menos 23/12/2026, e a página sai sem essa comparação. Na primeira
  publicação depois que ele voltar, ela reaparece sozinha.
- Usina com contrato na BSC tem o PDF feito na hora, porque ele leva a captação do momento. Na rede de teste
  vale o PDF pronto, com o endereço dos contratos para conferir no explorador.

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
| `captação: o Worker publicado não guarda os contatos no KV` | o site foi ao ar sem a base de contatos: confira `kv_namespaces` (binding `LEADS`) em `wrangler.jsonc` e se o namespace existe na conta |
| `versão nova: um minuto depois de publicar, o site ainda responde com a versão anterior` | a conferência espera a versão nova aparecer antes de testar: veja no painel da Cloudflare (Workers → `aferi-capital` → Deployments) se a publicação valeu e rode o workflow de novo |
| `impressão digital: o SHA-256 da página (…), do arquivo (…) e do PDF (…) não é o mesmo` | um minuto depois de publicar, os três ainda saem de análises diferentes. Nos primeiros segundos isso é normal, porque parte dos pedidos cai na versão anterior, e por isso a conferência repete por 1 minuto. Se continuar, veja se o `cf:build` terminou com "análise publicada: 7 usinas, 14 PDFs…" e se `analises/` foi no pacote (`.open-next/assets/`) |
| `robô: ainda não rodou: o agendamento de 5 em 5 minutos não está valendo` ou `parado há N min` | a rede de teste está no ar sem o robô: veja no painel (Workers → `aferi-testnet` → Settings → Triggers) se o cron `*/5 * * * *` existe e, em **Logs**, por que a última volta parou |
| `FALHOU  torneira: …`, `usina: …` ou `AFERI: …` (passo "Usar a rede no ar como um visitante") | a rede responde, mas um visitante não consegue usá-la: a mensagem traz o motivo do contrato. Repita no computador com `npm run local` e `npm run uso-real -- http://127.0.0.1:8787` em `ufv-invest/testnet` |
| `token: /token abriu para quem não tem o link de acesso` | a página do token ficou aberta: confira `AFERI_TOKEN_ACCESS_SHA256` no `wrangler.jsonc` e `src/lib/aferi/access.ts` antes de publicar de novo |
| `A montagem de agora difere do que está versionado` | os contratos, as usinas ou o robô mudaram: rode `npm run genese` em `ufv-invest/testnet` e versione os três arquivos |
| `conteúdo visível já na primeira pintura (sem JavaScript)` | alguma parte principal voltou a chegar escondida: procure `<Suspense>` ou `loading.tsx` novos na página |
| `pré-carregamento de links` | um link usa `next/link` direto ou `prefetch`: troque por `@/components/Link` |
| `Cache-Control de /_next/static/…` | o `public/_headers` não foi no pacote: o navegador reconferiria cada arquivo a cada página |
| `Content-Security-Policy`, `X-Frame-Options`, … | um cabeçalho de segurança mudou — ver `src/proxy.ts` (CSP) e `next.config.ts` |

Cobertura é informativa: não há mínimo que reprove (o número aparece no resumo para acompanhar a
tendência).

## Monitor de disponibilidade (`monitor.yml` + `scripts/monitor/uptime.sh`)

De hora em hora, sem instalar nada (só `curl` e `jq`, que o runner já tem):

- **Espelho** (bloqueante): `/`, `/usinas`, `/simulador`, `/usinas/ufv-horizonte-azul` (200 e
  HTML), `/api/interesse/saude` (200: a base de contatos responde) e `/api/saude` (200 ou 503 com
  JSON — 503 com `"status": "down"` é o diagnóstico dizendo que o site não alcança a rede dele: o
  site está no ar, vira só aviso).
- **Captação fora do ar é falha, mesmo com o site no ar**: `/api/interesse/saude` com 503 abre o issue
  com a nota "os contatos de investidores podem estar se perdendo". Com `"status": "degraded"` (sem
  base própria, só a cópia no CRM) é aviso.
- **Rede de teste** (bloqueante): `/saude` responde 200, e o robô rodou nas últimas 2 horas. Sem o robô a rede
  responde, mas nenhuma compra é entregue e nenhuma usina paga. Robô com uma tarefa falhando é aviso.
- **Vercel** (informativo, nunca abre issue): `/` e `/api/saude`.
- Até 3 tentativas por rota, com 15 s entre elas, só em erro de rede ou 5xx (4xx é resposta
  final); 20 s de limite por pedido; rotas verificadas em paralelo.
- No plano Free, o monitor **não pede `/api/saude`** (aparece como "não pedida"): ela passa do limite
  de CPU, e a interrupção no meio deixa a instância respondendo errado para o próximo visitante. Um
  1102 numa página comum conta como falha, com a causa ao lado: "limite de CPU do Workers Free: ative
  o Workers Paid".

**O GitHub atrasa e pula agendamentos**: em 27/12/2026 a regressão da madrugada não rodou, e o monitor, que é
de hora em hora, rodou 4 vezes em 16 horas. Por isso cada volta do monitor também roda o
`scripts/monitor/agenda.sh`, que confere no GitHub e dispara no branch publicado o que faltou: a regressão, se
nenhuma rodou nas últimas 26 horas (no domingo, a completa), e a publicação, se nenhuma deu certo em 7 dias
(se a última falhou, tenta de novo no dia seguinte). Quem precisa saber de uma queda em minutos deve usar um
serviço externo (ver o fim da próxima seção).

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
  `CF_WORKERS_PLANO`. No script: `MONITOR_REDE` (vazio desliga), `MONITOR_ROTAS`, `MONITOR_TENTATIVAS`, `MONITOR_ESPERA`,
  `MONITOR_TIMEOUT`, `MONITOR_DRY_RUN=1` (descritas no topo de `uptime.sh`).

## Orçamento de minutos do GitHub Actions

Enquanto o repositório é **público**, os runners padrão não são cobrados. Se ficar **privado**, a
franquia é em dólares: **US$ 12 por mês no Free** (≈ 2.000 minutos de Linux a US$ 0,006) e **US$ 18 no
Pro** (≈ 3.000 minutos). Cada job é arredondado para cima, com no mínimo 1 minuto.
Por isso a regressão é um job só (cada job a mais repete checkout, `npm ci` e o Chromium) e o
monitor é um job curto de hora em hora — a cada 30 minutos ele sozinho gastaria ~1.490 minutos.

A primeira coluna de minutos foi medida em 27/12/2026, em runners de repositório público (4 núcleos). No
privado o runner padrão tem 2 núcleos: a segunda é uma estimativa, com 1,5× o tempo.

| Workflow | Medido (público) | Estimado (privado) | Execuções/mês | Minutos/mês no privado |
| --- | --- | --- | --- | --- |
| Monitor (uptime) | 1 min | 1 min (2 numa hora com queda, pelas novas tentativas) | 24 × 31 = 744 | **≈ 744** |
| Regressão — rotina (seg. a sáb.) | 7 min | ≈ 11 min | ≈ 26 | **≈ 290** |
| Regressão — completa (domingo) | 11 min | ≈ 16 min | ≈ 4–5 | **≈ 65–80** |
| Cloudflare — segunda-feira (rede de teste e site) | 8 min (2 jobs) | ≈ 11 min | ≈ 4–5 | **≈ 45–55** |
| **Subtotal agendado** | | | | **≈ 1.150** |
| UFV Invest (push) | 15 min (6 jobs, cada um arredondado) | ≈ 21 min | por push | — |
| Cloudflare (push no branch publicado) | 8 min | ≈ 11 min | por push | — |

Um push no branch publicado dispara os dois workflows de push: 23 minutos hoje, ≈ 32 no privado. Descontado o
agendado, sobram uns 850 minutos no Free (≈ 26 pushes por mês) e 1.850 no Pro (≈ 57). Se apertar: espaçar o
monitor (`23 */2 * * *` = 372 min/mês), rodar a rotina em dias alternados ou deixar os jobs de navegador do
push (`e2e` e `e2e-rede`) só para o `main`. O inverso também vale: se sobrar orçamento, as etapas da completa
podem ir para a rotina (condição `COMPLETA` em `regressao.yml`); o ganho seria pequeno, porque a captação, a
regressão ao vivo e a acessibilidade já rodam no pacote a cada publicação do espelho. Artefatos (7 dias, poucos
MB por execução) contam no limite de armazenamento do plano (500 MB no Free, 1 GB no Pro).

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
