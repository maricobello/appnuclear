# Captação de investidores (leads)

Do formulário "Demonstrar interesse" / "Fale conosco" / "Receba a simulação por e-mail" até o aviso
de abertura de oferta, sem trabalho manual e sem perder contato. Código em `src/lib/leads/`,
rotas em `src/app/api/interesse/*` e `src/app/api/admin/leads*`, painel em `/admin/leads`.

Tudo fica **ligado por partes**: sem nenhuma variável nova o site já guarda os leads (KV no Worker,
memória fora dele) e devolve o protocolo; com a Resend configurada passam a sair os e-mails.

---

## 1. Fluxo dos dados

```
visitante ──(utm_*, referrer)──► FirstTouch: primeiro toque na sessionStorage da aba (sem cookie)
    │
    ▼  formulário (só e-mail + autorização são obrigatórios)
POST /api/interesse ── CSRF, JSON ≤ 8 KB, 5/min por IP, Turnstile (se ligado), zod estrito
    │
    ├─► store: 1 gravação  lead:<HMAC do e-mail>  (registro + resumo nos metadados + expiração)
    ├─► resposta { protocolo, confirmar }   ◄── o visitante já tem o protocolo aqui
    │
    └─► depois da resposta (after/waitUntil, nunca bloqueia):
          ├─ e-mail ao lead: confirmação (link assinado) ou recibo da simulação
          ├─ e-mail à equipe (LEADS_TEAM_EMAIL), com reply-to do lead
          └─ webhook do CRM: { evento: "lead_novo", ... }

link "confirmar" ─► GET /api/interesse/confirmar?t=… ─► confirmadoEm ─► /interesse/confirmacao
link "excluir"   ─► GET /api/interesse/sair?t=… ─► /interesse/sair#t=… ─► botão ─► POST: apaga
cliente de e-mail (Gmail/Yahoo, RFC 8058) ─► POST /api/interesse/sair?t=… (One-Click) ─► apaga
painel /admin/leads ─► filtros, funil, CSV, aviso de oferta (lote), exclusão a pedido do titular
```

- **Um registro por e-mail.** A chave é `HMAC-SHA256(SESSION_SECRET, e-mail normalizado)` (32 hex):
  deduplica sem usar o e-mail em claro como chave, e quem não tem o segredo não consegue testar
  e-mails contra a base. Cada novo envio do mesmo e-mail atualiza o registro: guarda os últimos 10
  pedidos (protocolo, data, tipo, usina, cotas, mensagem, origem), até 12 usinas e o total.
- **Primeiro toque nunca é sobrescrito**: `utm_source`, `utm_medium`, `utm_campaign` (minúsculas,
  sem acento, `[a-z0-9._+-]`, até 64) e o host do referrer externo, da primeira página da aba. O
  mesmo vale para `origem` (o primeiro formulário: `usina`, `simulador`, `investir`, `suporte`…).
  Valor fora do formato é descartado em silêncio, sem recusar o lead. Com GPC/Do Not Track ligado,
  o navegador não registra o primeiro toque.
- **Conversão em primeiro lugar**: se o store falhar, a pessoa recebe o protocolo e o pedido segue
  pelo webhook e pelo e-mail da equipe; se a Resend falhar, a confirmação fica como "pendente" no
  painel. Nada disso trava o formulário, e nenhum log leva e-mail, nome, telefone ou token.
- **Dupla confirmação**: o lead só recebe aviso de oferta depois de clicar no link de confirmação
  (HMAC com propósito próprio, `lead-confirm`; vale 30 dias). Quem já confirmou não recebe outro
  pedido de confirmação; quem pede a simulação recebe o recibo com os links do simulador e do
  relatório.
- **Sair = excluir**: o link "excluir meus dados" (propósito `lead-optout`, vale 800 dias) leva a
  uma página com botão. O GET não apaga nada (antivírus de e-mail abrem os links), e o token vai
  no fragmento `#t=…`, que não chega a servidor, log nem Referer. A exclusão apaga o registro e
  as marcas de aviso, e manda `lead_excluido` ao CRM. O descadastro com um clique dos provedores
  (`List-Unsubscribe` + `List-Unsubscribe-Post`) apaga direto.

### Limites por e-mail (anti-abuso)

- No máximo **3 e-mails por endereço a cada 24 h** (quem digita o e-mail de outra pessoa não vira
  spammer) e **30 avisos à equipe por hora**. Os contadores usam o store de segurança
  (`lib/rateLimit.ts`): por instância sem Upstash, globais com `UPSTASH_REDIS_REST_*`.
- Ligue o Turnstile (docs/cloudflare.md §1) antes de divulgar: o formulário é público.

## 2. Onde os dados ficam

| Ambiente | Store | Observações |
| --- | --- | --- |
| Cloudflare Worker (espelho) | KV `LEADS` (`wrangler.jsonc`) | persistente; se o KV falhar numa requisição, ela usa a memória do isolate (o webhook continua recebendo) |
| Vercel / `next start` sem KV | memória do processo | **perde-se no redeploy** e não é compartilhada entre instâncias: configure `LEADS_WEBHOOK_URL` (o painel avisa) |
| Testes | memória (`setLeadStore`) | — |

**Custo no KV (plano Free: 1.000 gravações, 100 mil leituras e 1.000 listagens por dia):**

| Operação | KV |
| --- | --- |
| envio de formulário | 1 leitura + 1 gravação (+1 gravação se a Resend recusar a confirmação) |
| confirmação | 1 leitura + 1 gravação |
| exclusão | 1 leitura + 1 exclusão (+1 leitura e 1 gravação por usina com aviso já enviado) |
| abrir o painel | 1 listagem a cada 1.000 leads (o resumo vem dos metadados, sem leitura por chave) + 1 leitura por usina |
| aviso de oferta (lote de 100) | 1 listagem por 1.000 leads + 1 leitura e 1 gravação |

- A listagem do KV é **eventualmente consistente** (até ~60 s): um lead recém-enviado pode demorar
  um pouco para aparecer no painel.
- Envios simultâneos do mesmo e-mail: o último grava o registro (um dos pedidos pode faltar no
  histórico), mas a equipe e o webhook recebem os dois.
- Acima de 1.000 gravações/dia o KV recusa e a requisição cai na memória do isolate. Se a campanha
  passar disso, use o Workers Paid ou um banco (abaixo).

**A base está no ar?** `GET /api/interesse/saude` faz uma leitura sem gravar nada e responde
`{"status":"ok","base":"kv"}`. `degraded` = sem base própria, só a cópia no webhook do CRM; `down`, com
HTTP 503 = os contatos estão se perdendo. Nenhuma configuração ou contagem aparece na resposta. O
workflow confere essa rota logo depois de publicar, e o monitor de hora em hora abre um issue se ela
cair ([qualidade.md](qualidade.md)).

**Outro backend (ex.: Postgres):** implemente a interface `LeadStore` de `src/lib/leads/types.ts`
(`get`, `save`, `list`, `markConfirmed`, `delete`, mais `noticesSent`/`recordNotices` para o aviso
de oferta) e registre com `setLeadStore()` no início do servidor. O KYC (`src/app/api/kyc/route.ts`)
ainda guarda os pedidos só em memória e pode usar o mesmo banco.

## 3. Variáveis de ambiente

| Variável | Precisa? | Efeito |
| --- | --- | --- |
| `SESSION_SECRET` | já existe (obrigatória) | chave do id dos leads e dos links. **Trocar o segredo invalida os links já enviados e muda os ids** (o mesmo e-mail vira um lead novo; os antigos expiram pela retenção) |
| `NEXT_PUBLIC_SITE_URL` | sim, no build | base dos links dos e-mails (o app nunca usa o `Host` da requisição, contra phishing). No Worker vem de `CF_SITE_URL` no workflow; sem ela os links apontam para `localhost` |
| `RESEND_API_KEY` | para enviar e-mail | chave da Resend (*Sensitive*) |
| `LEADS_FROM_EMAIL` | para enviar e-mail | remetente num domínio verificado na Resend: `avisos@seu-dominio` ou `Aferi Capital <avisos@seu-dominio>` |
| `LEADS_TEAM_EMAIL` | opcional | até 5 endereços (vírgula) que recebem cada lead; o primeiro também é o reply-to das mensagens ao lead |
| `ADMIN_WALLETS` | opcional | carteiras com acesso ao painel além dos papéis no registro (a mesma variável do prontuário) |
| `LEADS_WEBHOOK_URL` / `LEADS_WEBHOOK_TOKEN` | opcional | cópia de cada evento para o CRM (`https` público, validado contra SSRF) |
| KV `LEADS` | no Worker | base persistente (já declarado em `wrangler.jsonc`) |

O e-mail só liga com `RESEND_API_KEY` **e** `LEADS_FROM_EMAIL` válidos. Sem eles o envio vira
"pendente": o lead é gravado, a resposta diz `confirmar: false` (o formulário não promete e-mail) e
o painel mostra "e-mail pendente". O repositório é público, então os endereços também vão como
segredo, não no `wrangler.jsonc`.

## 4. Como ligar

### Resend (uma vez)

1. Crie a conta em <https://resend.com>, adicione o domínio do remetente (*Domains → Add Domain*) e
   publique os registros DNS que ela mostrar (SPF/DKIM; DMARC recomendado).
2. Em *Domains → (domínio) → Configuration*, **desligue Open tracking e Click tracking**: os
   e-mails prometem não ter rastreadores, e o rastreio de cliques reescreveria os links de
   confirmação e exclusão.
3. *API Keys → Create API Key*, permissão **Sending access** restrita ao domínio.
4. Confira o limite do plano: o gratuito tem teto diário e mensal. O aviso de oferta sai em lotes
   de até 100 por clique (`/emails/batch`, com `Idempotency-Key`).

### Cloudflare (espelho)

```bash
cd ufv-invest/web
# digitados no prompt, nunca na linha de comando nem no git:
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put LEADS_FROM_EMAIL      # ex.: Aferi Capital <avisos@seu-dominio>
npx wrangler secret put LEADS_TEAM_EMAIL      # opcional
npx wrangler secret put ADMIN_WALLETS         # opcional
npx wrangler secret put LEADS_WEBHOOK_URL     # opcional
npx wrangler secret put LEADS_WEBHOOK_TOKEN   # opcional
```

O namespace KV `LEADS` já está em `wrangler.jsonc`. Para recriar em outra conta:
`npx wrangler kv namespace create LEADS` e troque o `id`. Depois do deploy, o painel mostra
"Base: Cloudflare KV" e "E-mail: ligado (Resend)". Para conferir o domínio dos links, defina
`CF_SITE_URL` nas variáveis do repositório (o workflow usa no build).

### Vercel

*Settings → Environment Variables* (Production): `RESEND_API_KEY` (*Sensitive*), `LEADS_FROM_EMAIL`,
`LEADS_TEAM_EMAIL`, `ADMIN_WALLETS`, `LEADS_WEBHOOK_URL`/`LEADS_WEBHOOK_TOKEN`; depois, *Redeploy*.
Na Vercel não há KV: os leads ficam na memória da função, então o webhook do CRM é o destino
permanente (ou implemente `LeadStore` com um banco, §2).

## 5. Painel `/admin/leads`

- Acesso: login SIWE de uma carteira em `ADMIN_WALLETS` ou com papel de admin, admin pendente ou
  compliance no registro de investidores (`isAdminWallet`, a mesma regra do prontuário). Página e
  CSV com `noindex` e `no-store`; o link fica em `/admin`.
- Filtros por tipo, usina, origem, fonte (utm/referrer/direto) e confirmação; funil por origem,
  fonte, usina, tipo e por dia (30 dias, horário de Brasília); detalhe de cada lead.
- **CSV** (`/api/admin/leads.csv`, mesmos filtros): separado por `;`, UTF-8 com BOM (abre no Excel);
  célula que começa com `= + - @`, tab ou CR ganha `'` na frente (sem injeção de fórmula). É dado
  pessoal: guarde em local restrito e apague depois do uso.
- **Exclusão a pedido do titular** (pedido por e-mail ou "Fale conosco"): no detalhe do lead,
  marque a confirmação e clique em "Excluir este lead". Tem o mesmo efeito do link dos e-mails.

## 6. Aviso de abertura de oferta (Res. CVM 88)

- Vai só para leads **confirmados** que pediram aquela usina; cada lead recebe uma vez por usina
  (marca `aviso:<usina>` no store). Um lote de até 100 por clique, com `Idempotency-Key` na Resend
  e trava de 60 s contra duplo clique; a resposta diz quantos ainda faltam. Se a Resend recusar,
  ninguém é marcado e dá para repetir.
- O servidor **recusa enquanto a oferta não estiver aberta**. Com contrato implantado, vale o estado
  `active` lido na rede; sem contrato, vale o calendário da usina. Sem a rede, nada sai. Publicidade
  só depois do início da oferta.
- Conteúdo, nos 7 idiomas: rótulo "Material publicitário", tipo do valor mobiliário (cotas
  tokenizadas e símbolo), metas mínima e máxima, investimento mínimo, uma linha sobre o emissor e
  a usina, o aviso de que as usinas atuais são ilustrativas, a frase "Antes de investir, entenda as
  informações essenciais da oferta.", o link para a página da usina e o aviso de risco. **Sem**
  retorno projetado, TIR, "garantido" ou urgência. `tests/leads.emails.test.ts` gera os e-mails nos
  7 idiomas e barra essas palavras (em português e inglês) e qualquer porcentagem; nos outros
  idiomas, a revisão é humana.
- O painel pede que alguém confirme que o texto foi validado pelo jurídico. Faça essa validação
  antes do primeiro envio real. Os textos ficam em `scripts/i18n/textos_11_captacao.py` (`mail.*`),
  e `npm run i18n` regenera os dicionários.
- E-mails em texto puro + HTML simples: sem imagens externas, pixels ou links rastreados, e com
  `List-Unsubscribe` de um clique.

## 7. LGPD

- **Base legal**: consentimento (caixa obrigatória no formulário) para responder ao pedido e
  mandar avisos; a dupla confirmação comprova o endereço antes de qualquer aviso de oferta.
- **Minimização**: só o e-mail é obrigatório. Nome, telefone e mensagem são opcionais. Não guardamos
  IP, user agent, cookies, carteira, CPF ou URL completa do referrer (só o host).
- **Retenção** (expiração automática no KV; a memória emula): **90 dias** sem confirmação e
  **2 anos** depois de confirmado, contados do último envio do formulário (`RETENTION_*` em
  `src/lib/leads/types.ts`).
- **Exclusão**: link em todo e-mail, um clique no cliente de e-mail ou o botão do painel. O CRM
  recebe `lead_excluido` e precisa apagar a própria cópia.
- **Aviso de privacidade**: página `/privacidade`, em 7 idiomas, com link no rodapé e dentro das
  autorizações dos formulários (`src/components/conversion/ConsentText.tsx`). Prazos e fornecedores
  saem do código (`src/lib/privacy.ts`): Resend, CRM, provedor de KYC, Upstash e WalletConnect só
  aparecem quando estão configurados. Ao mudar o que se coleta, guarda ou compartilha, mude o texto
  (`scripts/i18n/textos_12_privacidade.py`) e a data (`PRIVACY_NOTICE_DATE`).
- **Falta para a primeira oferta**: a empresa responsável e o encarregado de dados. Preencha
  `CONTROLLER` em `src/lib/privacy.ts` (razão social, CNPJ, nome e e-mail do encarregado); até lá a
  página diz que o site está em demonstração. Peça a revisão do texto ao jurídico antes de captar.
- **Trocar o `SESSION_SECRET`** deixa os registros antigos órfãos até expirarem. Para apagar tudo
  de uma vez, liste e exclua as chaves do namespace com `npx wrangler kv key list` e
  `npx wrangler kv bulk delete`, ambos com `--binding LEADS --remote`.

## 8. Webhook do CRM

`POST` em `LEADS_WEBHOOK_URL` com `Authorization: Bearer <LEADS_WEBHOOK_TOKEN>` (se definido):

| `evento` | Quando | Campos |
| --- | --- | --- |
| `lead_novo` | cada envio de formulário | `id`, `novo` (primeiro envio deste e-mail?), `confirmado`, `atribuicao`, os campos do formulário (`tipo`, `email`, `nome`, `telefone`, `usina`, `cotas`, `mensagem`, `idioma`, `origem`, `utm_*`, `referrer`), `protocolo`, `at` |
| `lead_confirmado` | clique no link de confirmação | `id`, `confirmadoEm` |
| `lead_excluido` | exclusão (link, um clique ou painel) | `id`, `em` |

Use o `id` para casar os eventos (ele não muda enquanto o `SESSION_SECRET` for o mesmo).

## 9. Testes

- `tests/leads.store.test.ts`: KV simulado (metadados ≤ 1 KB, expiração, paginação, reserva em
  memória sem sobrescrever com leitura falha).
- `tests/leads.tokens.test.ts`: links adulterados, vencidos e de outro propósito.
- `tests/leads.mailer.test.ts`: Resend simulada (sem rede), lote, idempotência, falhas.
- `tests/leads.emails.test.ts`: conteúdo dos e-mails nos 7 idiomas e palavras proibidas (CVM).
- `tests/leads.csv.test.ts`, `tests/leads.funnel.test.ts`, `tests/leads.attribution.test.ts`.
- `tests/leads.routes.test.ts`: rotas ponta a ponta (dedupe, primeiro toque, confirmação, exclusão,
  one-click, autorização do painel e do CSV, aviso de oferta idempotente, exclusão pelo admin).
- `tests-worker/captacao.test.ts` (`npm run test:worker`): o caminho inteiro no **pacote que vai para a
  Cloudflare**, com KV em memória e sem internet. Roda antes de cada publicação: se um contato deixar
  de ser gravado, o site novo não vai ao ar.
- `e2e/captacao.spec.ts`: o formulário devolve o protocolo sem e-mail configurado; o admin vê o lead
  com a campanha; os links de confirmar e excluir funcionam no navegador.
