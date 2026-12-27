# Cloudflare na Aferi Capital

Este guia cobre quatro usos independentes da Cloudflare. Todos ficam **desligados por padrão** e
são ligados por variáveis de ambiente; sem nenhuma delas o app se comporta exatamente como na Vercel.

| Recurso | Para quê | Liga com | Custo |
| --- | --- | --- | --- |
| [Turnstile](#1-turnstile-anti-robô-sem-atrito) | anti-robô invisível nos formulários de leads e KYC | `NEXT_PUBLIC_TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY` | gratuito |
| [Web Analytics](#2-web-analytics-sem-cookies) | métricas de visita e Web Vitals sem cookies (LGPD) | `NEXT_PUBLIC_CF_BEACON_TOKEN` | gratuito |
| [Workers (OpenNext)](#3-publicar-na-cloudflare-workers-opennext) | espelho/alternativa à Vercel | `npm run cf:deploy` ou o workflow | **Workers Paid** (US$ 5/mês): o Free publica, mas não aguenta visitas (ver "Estado atual") |
| [Borda/WAF](#4-domínio-atrás-da-cloudflare-waf-rate-limiting-bots-cache) | WAF, rate limiting, bots e cache na frente do domínio | DNS na Cloudflare com proxy | Free funciona; Pro+ libera mais regras |

### Estado atual da Aferi

| Recurso | Situação |
| --- | --- |
| Turnstile | ligado na Vercel: widget Managed para `ufv-invest.vercel.app`; site key pública `0x4AAAAAAGtnHMH4pHFVGv46` e secret em Production |
| Web Analytics | ligado na Vercel: site `ufv-invest.vercel.app`, `NEXT_PUBLIC_CF_BEACON_TOKEN` em Production/Preview |
| Workers (espelho) | `aferi-capital.matheusricobello.workers.dev`, publicado pelo workflow a cada push (segredo `CLOUDFLARE_API_TOKEN` no GitHub) |
| Rede de teste | `aferi-testnet.matheusricobello.workers.dev` (RPC, torneira e explorador), publicada antes do site; o site está ligado a ela (`NEXT_PUBLIC_CHAIN_ID` 202612 no `wrangler.jsonc`) |
| Página do token (`/token`) | fechada: só abre pelo link de acesso. O `wrangler.jsonc` guarda o SHA-256 do código, nunca o código; trocar o valor encerra o acesso de todos |
| Limite de CPU do espelho | **o Workers Free não aguenta o site; ligue o Workers Paid (US$ 5/mês) antes de divulgar.** O Free dá 10 ms de CPU por pedido e uma página já aquecida gasta 16–48 ms (a primeira de cada instância, centenas). Medido em 26/12/2026 com um único navegador percorrendo o espelho: 12 de 48 aberturas de página caíram com `error code: 1102`, enquanto o mesmo pacote no workerd local passou em tudo. Rotas pesadas (`/api/saude`) pioram o quadro: a instância interrompida no meio da carga passa a responder errado (405, 500) para o próximo visitante. Por isso, no Free, o monitor não pede `/api/saude`, a suíte ao vivo não abre o espelho e o smoke do deploy aceita o 1102 só nela e na conferência da página da usina. Depois de contratar (painel → Workers & Pages → Plans), crie a variável de repositório `CF_WORKERS_PLANO=paid` (GitHub → Settings → Secrets and variables → Actions → Variables): tudo volta a ser exigido e verificado |

Links do painel usam o formato `https://dash.cloudflare.com/?to=/:account/...`: a Cloudflare troca
`:account` e `:zone` pela conta/zona selecionada.

---

## 1. Turnstile (anti-robô sem atrito)

O que já está no código:

- `src/lib/turnstile.ts` (servidor): chama o siteverify com timeout de 5 s, repete uma vez com a
  mesma `idempotency_key`, confere `hostname` e `action`. Sem `TURNSTILE_SECRET_KEY`, não bloqueia nada.
- `src/components/security/useTurnstile.tsx` (cliente): carrega o `api.js` só quando há site key,
  renderiza o widget em modo **interaction-only** (invisível; só aparece se a Cloudflare pedir uma
  interação) e envia `turnstileToken` no corpo do POST.
- Rotas: `/api/interesse` (ação `interesse`; se o siteverify cair, segue — o rate limit continua
  valendo) e `/api/kyc` (ação `kyc`; falha **fechado**, e o token é exigido antes de o relayer gastar gás).
- CSP (`src/proxy.ts`): `https://challenges.cloudflare.com` entra em `script-src`, `frame-src` e
  `connect-src` só quando a site key existe. O `api.js` é inserido pelo bundle do Next (que tem
  nonce), então `'strict-dynamic'` o autoriza sem `'unsafe-inline'`.
- O pedido de nonce do SIWE **não** usa Turnstile de propósito: emitir o nonce não grava nada nem
  gasta RPC, e o login exige uma assinatura da carteira. O custo real está no KYC, que é protegido.

Passo a passo:

1. Painel → **Turnstile** → *Add widget*: <https://dash.cloudflare.com/?to=/:account/turnstile>
2. Nome `aferi-capital`; **Hostnames**: o domínio de produção (ex.: `ufv-invest.vercel.app`,
   o domínio próprio e, se usar o espelho, `aferi-capital.<subdominio>.workers.dev`).
3. **Widget mode: Managed** (o código já pede `appearance: interaction-only`, então na prática fica
   invisível para quem não é suspeito). *Pre-clearance*: não precisa.
4. Copie as chaves e cadastre:
   - Vercel → Project → Settings → Environment Variables:
     `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (Production/Preview) e `TURNSTILE_SECRET_KEY` (marque **Sensitive**).
   - Workers: `NEXT_PUBLIC_TURNSTILE_SITE_KEY` como variável do workflow (aba *Variables*) e
     `npx wrangler secret put TURNSTILE_SECRET_KEY`.
5. Opcional: `TURNSTILE_ALLOWED_HOSTNAMES=dominio1,dominio2` para fixar os hostnames aceitos
   (padrão: `NEXT_PUBLIC_SITE_URL`, `ALLOWED_ORIGINS` e o host do próprio pedido).
6. Faça um redeploy (a site key é embutida no bundle no build).

Ordem segura para ligar: primeiro a **site key** (o widget passa a gerar tokens, o servidor ainda
não exige), depois de um deploy a **secret key** (o servidor passa a exigir). Ligar só a secret
sem a site key bloqueia os formulários.

Chaves de teste oficiais (desenvolvimento e testes automatizados; nunca em produção):

| Tipo | Valor | Efeito |
| --- | --- | --- |
| site key | `1x00000000000000000000AA` | sempre passa (visível) |
| site key | `2x00000000000000000000AB` | sempre bloqueia (visível) |
| secret | `1x0000000000000000000000000000000AA` | sempre passa |
| secret | `2x0000000000000000000000000000000AA` | sempre falha |
| secret | `3x0000000000000000000000000000000AA` | "token já usado" |

Com as secrets de teste o siteverify responde `hostname: "example.com"` e `action` vazia; o código
pula essas duas checagens apenas para elas.

## 2. Web Analytics (sem cookies)

1. Painel → **Web Analytics** → *Add a site*: <https://dash.cloudflare.com/?to=/:account/web-analytics>
2. Informe o hostname e escolha **Manage site → JS snippet** (setup manual). Copie só o valor de
   `"token"` do snippet.
3. Cadastre `NEXT_PUBLIC_CF_BEACON_TOKEN` (Vercel e/ou variável do workflow) e faça redeploy.

O componente `src/components/security/CloudflareAnalytics.tsx` carrega
`https://static.cloudflareinsights.com/beacon.min.js` com o **nonce** da CSP (modo SPA ligado,
para contar navegações do App Router) e a CSP libera `cloudflareinsights.com` só com o token.

> Se o domínio estiver atrás do proxy da Cloudflare, **desligue a injeção automática** (Web Analytics →
> site → *Automatic setup: off*): o script injetado pela borda não tem nonce e seria bloqueado pela CSP
> (e contaria a visita duas vezes).

## 3. Publicar na Cloudflare Workers (OpenNext)

Arquivos: `open-next.config.ts`, `wrangler.jsonc`, scripts `cf:build`, `cf:preview`, `cf:deploy`
no `package.json` e o workflow `.github/workflows/cloudflare.yml`.

### O que foi verificado localmente

- `npx opennextjs-cloudflare build` conclui (Next 16.5.1, Turbopack, `proxy.ts` em Node).
- `npx wrangler dev` (workerd local): `/` renderiza com CSP + nonce, cabeçalhos de segurança
  aplicados, cookies `__Host-` emitidos, `/api/auth/nonce`, `/api/auth/session`, `/api/mercado` e
  `/api/interesse` (incluindo 403 de CSRF e 413 de corpo grande) funcionam.
- Tamanho do envio (26/12/2026, com as variáveis do workflow): **11,7 MB / 2,7 MB gzip**. O limite é
  64 MiB sem compressão nos dois planos (desde
  [setembro de 2026](https://developers.cloudflare.com/changelog/post/2026-09-04-increased-worker-size-limit/);
  antes eram 3 MB e 10 MB comprimidos). Menor ainda é melhor: a primeira abertura de cada instância
  carrega o pacote e gasta CPU. Para medir, use `npx wrangler deploy --dry-run` depois de um
  `npm run cf:build` com as mesmas `NEXT_PUBLIC_*` do workflow, **inclusive as vazias**: se
  `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` não estiver definida, o código do WalletConnect entra e soma
  ~1,3 MB gzip.
- Para não pesar no Worker, a biblioteca de gráficos e o leitor de PDF só existem no navegador
  (`typeof window` em `EChart.tsx` e `VerifyReport.tsx`) e as rotas de API usam só os textos dos
  e-mails (`src/i18n/dict/mail.ts`), não os dicionários inteiros.
- **Arquivos estáticos** (scripts, estilos, fontes, fotos) não passam pelo Worker, então os cabeçalhos
  do app não valem para eles: quem manda é o `public/_headers` (cache de um ano em `/_next/static/*` e
  `nosniff`). Sem ele, a Cloudflare faz o navegador reconferir cada arquivo a cada página.
- **Imagens**: as fotos fixas do site já saem prontas (`npm run imagens`). Só as fotos reais das usinas
  (`public/images/usinas/`) passam pelo Cloudflare Images (binding `IMAGES`), convertidas na hora. A
  cota gratuita é de 5.000 combinações de foto e tamanho por mês; acima dela a imagem não abre
  ([preços](https://developers.cloudflare.com/images/pricing/)).

### Limitações conhecidas (e solução proposta)

1. **PDFs no Worker — resolvido.** Os relatórios das usinas já vão prontos no pacote
   (`.open-next/assets/analises/`, ver [Análise publicada](qualidade.md#análise-publicada)): a rota só
   entrega o arquivo. O da carteira é feito no navegador de quem pede, com os dados que já estão na tela. Só
   o que depende do momento (usina com contrato na BSC, análise vencida, prontuário da administração) é feito
   na hora, com ~600–850 ms de CPU: **esses precisam do Workers Paid**. As fontes ficam em
   `public/report-fonts/`: o Worker não tem sistema de arquivos e as lê pelo binding `ASSETS`.
2. **`proxy.ts` (middleware em Node)**: o OpenNext avisa que o suporte a middleware Node na Cloudflare
   é experimental. Funcionou no teste local (CSP/nonce corretos); acompanhe os avisos a cada atualização.
3. **Estado em memória por isolate** (rate limit, nonce usado, revogação de sessão, KYC de
   demonstração): cada isolate tem o seu. Os leads ficam no KV `LEADS` (docs/captacao.md). Use as regras de rate limiting da borda (seção 4) e/ou
   `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` (funciona igual no Worker).
4. **Cache incremental**: "dummy" (sem persistência) — todas as páginas são dinâmicas por causa da
   CSP com nonce. Para persistir o Data Cache do `fetch`, crie um bucket R2
   (`npx wrangler r2 bucket create aferi-capital-opennext-cache`), use `r2IncrementalCache` no
   `open-next.config.ts` e declare `"r2_buckets": [{ "binding": "NEXT_INC_CACHE_R2_BUCKET", "bucket_name": "aferi-capital-opennext-cache" }]`.
5. `NEXT_PUBLIC_*` são embutidas no build: defina-as no ambiente do `cf:build` (o workflow faz isso). A
   exceção é a rede: `NEXT_PUBLIC_CHAIN_ID` vem sempre do `vars` do `wrangler.jsonc`, e o `cf:build` ignora a
   do ambiente. Assim as páginas e o Worker nunca ficam em redes diferentes.

### Primeira publicação (manual)

```bash
cd ufv-invest/web
npx wrangler login                        # ou exporte CLOUDFLARE_API_TOKEN e CLOUDFLARE_ACCOUNT_ID
# segredos de execução — digitados no prompt, nunca na linha de comando nem no git:
npx wrangler secret put SESSION_SECRET    # openssl rand -hex 32 (use um DIFERENTE do da Vercel)
npx wrangler secret put TURNSTILE_SECRET_KEY
npx wrangler secret put ORIGIN_AUTH_SECRET          # só se usar a seção 4 com Vercel atrás
npx wrangler secret put UPSTASH_REDIS_REST_TOKEN    # opcional
npx wrangler secret put RESEND_API_KEY              # e-mails da captação (docs/captacao.md §4)
npx wrangler secret put LEADS_FROM_EMAIL            # remetente verificado na Resend
# públicas (embutidas no build):
export NEXT_PUBLIC_SITE_URL=https://aferi-capital.<subdominio>.workers.dev
export NEXT_PUBLIC_TURNSTILE_SITE_KEY=...
npm run cf:preview   # build + wrangler dev local
npm run cf:deploy    # build + deploy
```

> `SESSION_SECRET` também deriva a chave do relayer de KYC, que só existe na BSC testnet (rede 97): na rede
> da Aferi quem cadastra é a torneira. Se o espelho voltar à 97, um segredo diferente gera **outro** endereço
> de relayer, que precisa receber `COMPLIANCE_ROLE` e gás (ou defina `KYC_RELAYER_PRIVATE_KEY` com
> `wrangler secret put`). Não reutilize o segredo entre os dois hosts: cada domínio tem a própria sessão.

Para usar um domínio próprio no Worker: painel → Workers & Pages → `aferi-capital` → Settings →
Domains & Routes → *Add Custom Domain* (o domínio precisa estar na Cloudflare).

### Workflow do GitHub (`.github/workflows/cloudflare.yml`)

- Disparo **automático** a cada push no branch de desenvolvimento que mexa em `ufv-invest/web/**` ou
  `ufv-invest/testnet/**` (publica em `https://aferi-capital.matheusricobello.workers.dev`), **toda
  segunda-feira** (o mesmo branch, para renovar a análise das usinas e a rede de teste; só depois que o
  workflow estiver no `main`) e **manual** (Actions → *Cloudflare (espelho)* → *Run workflow*), modo `preview`
  (`opennextjs-cloudflare upload`: nova versão com URL própria, sem trocar a produção) ou `producao`. Sem o
  segredo `CLOUDFLARE_API_TOKEN` nada é publicado e o job falha com o motivo.
- **Primeiro a rede de teste, depois o site.** O job *Rede de teste* confere a gênese, testa, publica o Worker
  `aferi-testnet` e verifica no ar, inclusive se o robô rodou; o site só começa se ele terminar bem. A rede no
  ar continua a mesma enquanto tiver menos de 21 dias e a gênese não mudar; para recomeçá-la à mão, marque
  *Recomeçar a rede de teste do zero*. No modo `preview` ela só é testada. Guia: [testnet/README.md](../../testnet/README.md).
- Usa `npm run cf:build`: faz o build OpenNext e calcula a
  [análise publicada](qualidade.md#análise-publicada) com os PDFs prontos.
- **Logs sem dados de visitante** (`observability` no `wrangler.jsonc`): o registro por acesso fica
  desligado (guardaria IP, cidade, navegador e cookies) e a query das URLs é removida (os links de
  confirmar e apagar cadastro levam um token). Sobram os avisos que o próprio app escreve; erros e
  tempo de CPU por acesso aparecem na aba **Metrics** do Worker.
- **Porta de saída**: antes de publicar, o pacote recém-construído roda no workerd do próprio runner
  e passa pela regressão num navegador de verdade, no computador e no celular, com acessibilidade
  (`npm run test:live:worker`). Se algo falhar, nada é publicado e o espelho atual continua no ar.
  Com `CF_WORKERS_PLANO=paid`, a mesma suíte roda de novo no site já publicado.
- **Conferência no ar**: depois de publicar, `scripts/cloudflare/conferir-no-ar.sh` espera a versão nova
  aparecer e confere páginas, PDFs, contatos, página do token fechada e cabeçalhos de segurança (só leitura).
  Mudou uma rota que ela confere? Mude o script no mesmo commit; o teste dele é `tests/conferir-no-ar.test.ts`.
- Na primeira publicação gera o `SESSION_SECRET` do espelho (`openssl rand -hex 32` direto no
  `wrangler secret put`, sem passar pelo log) se o Worker ainda não tiver um.
- Por que não publicar do ambiente do Claude Code: o envio dos assets usa um JWT de sessão no
  cabeçalho `Authorization`, e o proxy desse ambiente troca o cabeçalho pelo token salvo (401).
  O GitHub Actions não tem essa limitação.
- Permissões `contents: read`; actions fixadas por SHA; `persist-credentials: false`; roda `npm test`
  antes do build; usa o environment **cloudflare** (Settings → Environments: adicione *Required
  reviewers* para exigir aprovação antes de publicar).
- Segredos (Settings → Secrets and variables → Actions, de preferência no environment `cloudflare`;
  **repositório privado sem GitHub Pro não lê segredos de environment**, então ali cadastre como
  *Repository secrets*):
  - `CLOUDFLARE_API_TOKEN`: crie em <https://dash.cloudflare.com/profile/api-tokens> → *Create Token* →
    modelo **Edit Cloudflare Workers**, restrito à conta da Aferi (e, se usar domínio, à zona).
  - `CLOUDFLARE_ACCOUNT_ID`: painel → Workers & Pages → *Account details*.
- Variáveis (aba *Variables*): `CF_SITE_URL`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `NEXT_PUBLIC_CF_BEACON_TOKEN`,
  `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID`.
- Segredos de execução **não** passam pelo GitHub: cadastre com `wrangler secret put` (acima).

---

## 4. Domínio atrás da Cloudflare (WAF, rate limiting, bots, cache)

Cenário: domínio próprio (ex.: `aferi.capital`) com DNS na Cloudflare e **proxy ligado** (nuvem
laranja), apontando para a Vercel (origem) ou para o Worker do item 3. A Vercel não recomenda proxy
reverso na frente dela (perde parte do cache/firewall dela e o diagnóstico fica mais difícil), mas
funciona com os cuidados abaixo. Se o Worker for a origem, a Cloudflare já é a borda e só os passos
4.3 a 4.7 se aplicam.

### 4.1 DNS e TLS

1. *Add a site* → plano → troque os nameservers no registrador: <https://dash.cloudflare.com/?to=/:account/add-site>
2. DNS (<https://dash.cloudflare.com/?to=/:account/:zone/dns/records>):
   - `CNAME  @    cname.vercel-dns.com  Proxied` (a Cloudflare achata o CNAME no apex)
   - `CNAME  www  cname.vercel-dns.com  Proxied`
   - Na Vercel: Project → Settings → Domains → adicione `aferi.capital` e `www.aferi.capital`.
3. SSL/TLS (<https://dash.cloudflare.com/?to=/:account/:zone/ssl-tls>):
   - Modo **Full (strict)** (nunca *Flexible*: o trecho Cloudflare→Vercel ficaria sem validação).
   - Edge Certificates: **Always Use HTTPS** on, **Minimum TLS 1.2**, **TLS 1.3** on,
     **Automatic HTTPS Rewrites** on.
   - **HSTS**: max-age 12 meses+, *includeSubDomains* e *preload* só depois de confirmar que TODOS os
     subdomínios têm HTTPS (o app já envia `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`).
4. A Vercel emite o certificado da origem por HTTP-01: a regra 4.3.a abaixo não bloqueia
   `/.well-known/acme-challenge/`; não crie regras que desafiem esse caminho.

### 4.2 IP real do cliente e trava da origem

Atrás do proxy, a Vercel vê o IP da Cloudflare em `x-real-ip`. Para o rate limit do app usar o IP
do visitante sem permitir falsificação por quem acessa `*.vercel.app` direto:

1. Gere um segredo: `openssl rand -hex 32`.
2. Cloudflare → Rules → **Transform Rules → Modify Request Header** (<https://dash.cloudflare.com/?to=/:account/:zone/rules/transform-rules>):
   *Set static* `x-origin-auth` = `<segredo>` para **todas** as requisições (`true`).
3. Vercel → Environment Variables: `CLIENT_IP_HEADER=cf-connecting-ip` e `ORIGIN_AUTH_SECRET=<segredo>`
   (Sensitive). Sem o cabeçalho certo, o app ignora `cf-connecting-ip` e usa o `x-real-ip` da Vercel.
4. Opcional (bloqueio total do acesso direto): Vercel → Firewall → *Custom rule* → se o cabeçalho
   `x-origin-auth` não for igual ao segredo **e** o host for o domínio próprio → *Deny*. Deixe o
   `*.vercel.app` aberto só se precisar dos previews.

### 4.3 WAF — regras personalizadas

Security → WAF → **Custom rules** (<https://dash.cloudflare.com/?to=/:account/:zone/security/waf/custom-rules>).
Expressões prontas para colar no *Edit expression*:

a) Bloquear varreduras de arquivos sensíveis (o app não tem nada disso):

```
(http.request.uri.path contains "/.env") or (http.request.uri.path contains "/.git") or (http.request.uri.path contains "/wp-") or (http.request.uri.path contains "/phpmyadmin") or (http.request.uri.path contains "/xmlrpc.php") or (ends_with(http.request.uri.path, ".php"))
```
Ação: **Block**.

b) Só os métodos que a API usa:

```
(starts_with(http.request.uri.path, "/api/") and not http.request.method in {"GET" "POST" "HEAD" "OPTIONS"})
```
Ação: **Block**.

c) POST na API só com JSON (o app responde 415 de qualquer forma; aqui o lixo nem chega à origem):

```
(http.request.method eq "POST" and starts_with(http.request.uri.path, "/api/") and http.request.uri.path ne "/api/auth/logout" and http.request.uri.path ne "/api/interesse/sair" and not any(http.request.headers["content-type"][*] contains "application/json"))
```
Ação: **Block**. (`/api/interesse/sair` fica de fora porque o descadastro com um clique dos provedores de
e-mail, RFC 8058, chega como formulário; a rota valida o corpo e o token.)

d) KYC vindo de rede de datacenter (robôs costumam usar nuvem) → desafio, não bloqueio:

```
(http.request.uri.path eq "/api/kyc" and http.request.method eq "POST" and ip.src.asnum in {14061 16276 24940 16509 14618 8075 396982 63949 20473})
```
(DigitalOcean, OVH, Hetzner, AWS, Microsoft, Google Cloud, Akamai/Linode, Vultr.) Ação: **Managed Challenge**.

e) **Opcional, só se quiser** — restringir países ou ASNs (lembre que investidores estrangeiros são
aceitos no KYC; prefira *Managed Challenge* a *Block*):

```
(http.request.uri.path in {"/api/kyc" "/api/interesse"} and ip.src.country in {"KP" "IR" "SY" "CU"})
```

### 4.4 WAF — regras gerenciadas

Security → WAF → **Managed rules**: ative o *Cloudflare Free Managed Ruleset* (Free) ou o
*Cloudflare Managed Ruleset* + *OWASP Core Ruleset* (Pro+), ação padrão, *paranoia level* PL1 e
*score threshold* Medium (60) para começar; acompanhe falsos positivos em Security → Events por
uma semana antes de subir. Exceção recomendada: pule o OWASP CRS em `/api/auth/verify` se a
mensagem SIWE (texto com URL e quebras de linha) gerar falso positivo.

### 4.5 Rate limiting (limites concretos por rota)

Security → WAF → **Rate limiting rules** (<https://dash.cloudflare.com/?to=/:account/:zone/security/waf/rate-limiting-rules>).
Contagem por IP (no plano Free a característica é sempre `IP` + colo, o período é 10 s e cabe
uma regra; Pro/Business liberam mais regras e períodos maiores). Os limites abaixo ficam um pouco
acima dos do app (que é a segunda linha):

| Prioridade | Rota (expressão) | Limite | Ação / duração |
| --- | --- | --- | --- |
| 1 | `http.request.uri.path eq "/api/kyc" and http.request.method eq "POST"` | 5 / 1 min (Free: 2 / 10 s) | Block 10 min |
| 2 | `http.request.uri.path eq "/api/interesse" and http.request.method eq "POST"` | 5 / 1 min | Block 10 min |
| 3 | `starts_with(http.request.uri.path, "/api/auth/")` | 30 / 1 min | Managed Challenge 5 min |
| 4 | `http.request.uri.path eq "/api/prontuario" or ends_with(http.request.uri.path, "/relatorio")` | 10 / 1 min | Block 10 min |
| 5 | `starts_with(http.request.uri.path, "/api/")` | 120 / 1 min | Block 1 min |

No plano Free, fique só com a regra 1 (a que protege o gás do relayer).

### 4.6 Bots

Security → **Bots** (<https://dash.cloudflare.com/?to=/:account/:zone/security/bots>):

- Free: **Bot Fight Mode** on. Atenção: não dá para abrir exceções nele; se monitores de uptime ou
  integrações legítimas forem bloqueados, desligue e use a regra 4.3.d + Turnstile.
- Pro+: **Super Bot Fight Mode** — *Definitely automated*: Block; *Likely automated*: Managed
  Challenge; *Verified bots*: Allow; *Static resource protection*: off; *JavaScript detections*: on.
- O Turnstile do app cobre o que importa (KYC e leads) sem depender do plano.

### 4.7 Cache (nunca cachear API nem páginas com sessão)

Rules → **Cache Rules** (<https://dash.cloudflare.com/?to=/:account/:zone/caching/cache-rules>), nesta ordem:

1. *Bypass cache* — API, autenticação e páginas com sessão:

   ```
   (starts_with(http.request.uri.path, "/api/")) or (http.cookie contains "ufv_session") or (http.cookie contains "ufv_nonce") or (starts_with(http.request.uri.path, "/portfolio")) or (starts_with(http.request.uri.path, "/carteira")) or (starts_with(http.request.uri.path, "/admin"))
   ```
   (`http.cookie contains "ufv_session"` também casa com `__Host-ufv_session`.)
2. *Eligible for cache* — arquivos versionados do Next (nome com hash, imutáveis):
   `starts_with(http.request.uri.path, "/_next/static/")`, Edge TTL "Use cache-control header".
3. Não crie regra de "Cache Everything" para HTML: as páginas levam um nonce de CSP por requisição;
   servir HTML em cache quebraria a CSP e poderia entregar a página de um usuário a outro.

A Cloudflare já não cacheia HTML nem respostas com `Set-Cookie` por padrão; as regras acima deixam
isso explícito e à prova de mudanças futuras.

### 4.8 As mesmas regras via API (para versionar)

Token com permissão *Zone WAF: Edit* e *Cache Rules: Edit* na zona. `ZONE_ID` fica na visão geral da zona.

```bash
# Rate limiting (fase http_ratelimit) — substitui as regras da fase
curl -sS -X PUT "https://api.cloudflare.com/client/v4/zones/$ZONE_ID/rulesets/phases/http_ratelimit/entrypoint" \
  -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" -H "Content-Type: application/json" --data @- <<'JSON'
{
  "rules": [
    {
      "description": "KYC: 5/min por IP (protege o gás do relayer)",
      "expression": "(http.request.uri.path eq \"/api/kyc\" and http.request.method eq \"POST\")",
      "action": "block",
      "ratelimit": { "characteristics": ["cf.colo.id", "ip.src"], "period": 60, "requests_per_period": 5, "mitigation_timeout": 600 }
    },
    {
      "description": "Leads: 5/min por IP",
      "expression": "(http.request.uri.path eq \"/api/interesse\" and http.request.method eq \"POST\")",
      "action": "block",
      "ratelimit": { "characteristics": ["cf.colo.id", "ip.src"], "period": 60, "requests_per_period": 5, "mitigation_timeout": 600 }
    },
    {
      "description": "PDFs pesados: 10/min por IP",
      "expression": "(http.request.uri.path eq \"/api/prontuario\" or ends_with(http.request.uri.path, \"/relatorio\"))",
      "action": "block",
      "ratelimit": { "characteristics": ["cf.colo.id", "ip.src"], "period": 60, "requests_per_period": 10, "mitigation_timeout": 600 }
    },
    {
      "description": "API geral: 120/min por IP",
      "expression": "(starts_with(http.request.uri.path, \"/api/\"))",
      "action": "block",
      "ratelimit": { "characteristics": ["cf.colo.id", "ip.src"], "period": 60, "requests_per_period": 120, "mitigation_timeout": 60 }
    }
  ]
}
JSON

# Regras personalizadas (fase http_request_firewall_custom)
curl -sS -X PUT "https://api.cloudflare.com/client/v4/zones/$ZONE_ID/rulesets/phases/http_request_firewall_custom/entrypoint" \
  -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" -H "Content-Type: application/json" --data @- <<'JSON'
{
  "rules": [
    {
      "description": "Varreduras de arquivos sensíveis",
      "expression": "(http.request.uri.path contains \"/.env\") or (http.request.uri.path contains \"/.git\") or (http.request.uri.path contains \"/wp-\") or (http.request.uri.path contains \"/xmlrpc.php\") or (ends_with(http.request.uri.path, \".php\"))",
      "action": "block"
    },
    {
      "description": "Métodos aceitos na API",
      "expression": "(starts_with(http.request.uri.path, \"/api/\") and not http.request.method in {\"GET\" \"POST\" \"HEAD\" \"OPTIONS\"})",
      "action": "block"
    },
    {
      "description": "KYC vindo de datacenter: desafio",
      "expression": "(http.request.uri.path eq \"/api/kyc\" and http.request.method eq \"POST\" and ip.src.asnum in {14061 16276 24940 16509 14618 8075 396982 63949 20473})",
      "action": "managed_challenge"
    }
  ]
}
JSON

# Cache (fase http_request_cache_settings)
curl -sS -X PUT "https://api.cloudflare.com/client/v4/zones/$ZONE_ID/rulesets/phases/http_request_cache_settings/entrypoint" \
  -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" -H "Content-Type: application/json" --data @- <<'JSON'
{
  "rules": [
    {
      "description": "Nunca cachear API nem páginas com sessão",
      "expression": "(starts_with(http.request.uri.path, \"/api/\")) or (http.cookie contains \"ufv_session\") or (http.cookie contains \"ufv_nonce\") or (starts_with(http.request.uri.path, \"/portfolio\")) or (starts_with(http.request.uri.path, \"/carteira\")) or (starts_with(http.request.uri.path, \"/admin\"))",
      "action": "set_cache_settings",
      "action_parameters": { "cache": false }
    },
    {
      "description": "Assets versionados do Next",
      "expression": "(starts_with(http.request.uri.path, \"/_next/static/\"))",
      "action": "set_cache_settings",
      "action_parameters": { "cache": true, "edge_ttl": { "mode": "respect_origin" } }
    }
  ]
}
JSON
```

> O `PUT .../entrypoint` substitui todas as regras da fase. Se já houver regras criadas no painel,
> liste antes (`GET` no mesmo endereço) e inclua-as no corpo. Algumas opções (período de 60 s,
> mais de uma regra de rate limiting) exigem plano pago; a API responde com erro explicando o limite.

### 4.9 Checklist da borda

- [ ] DNS com proxy (laranja) no apex e no `www`; SSL **Full (strict)**; Always Use HTTPS; TLS ≥ 1.2.
- [ ] Transform Rule `x-origin-auth` + `CLIENT_IP_HEADER` + `ORIGIN_AUTH_SECRET` na origem.
- [ ] Custom rules 4.3 a–d; managed rules 4.4; rate limiting 4.5 (no mínimo a do KYC).
- [ ] Bot Fight Mode (ou Super Bot Fight Mode) e Turnstile ligados.
- [ ] Cache rules 4.7; nenhuma regra "Cache Everything" para HTML.
- [ ] Web Analytics com *Automatic setup* desligado (o app injeta o beacon com nonce).
- [ ] Uma semana de Security → Events sem falso positivo antes de endurecer os níveis.
