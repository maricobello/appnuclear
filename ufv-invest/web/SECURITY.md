# Segurança da aplicação web (Aferi Capital)

Plataforma de investimento coletivo em usinas solares tokenizadas na BNB Chain. Este documento
descreve o modelo de ameaças do dApp, os controles implementados, as variáveis de ambiente de
segurança e o checklist de produção. Referências: OWASP ASVS 4.0.3, OWASP Top 10 (2021) e
OWASP Cheat Sheet Series (CSRF, SSRF, Session Management, Secure Headers, Logging, CSP).

Cloudflare (Turnstile, Web Analytics, Workers e WAF na borda): [docs/cloudflare.md](docs/cloudflare.md).

**Como reportar uma vulnerabilidade:** use o *Private vulnerability reporting* do GitHub
(aba Security → *Report a vulnerability*) neste repositório. Não abra issue pública.

---

## 1. Ativos e superfícies

| Ativo | Onde | Por que importa |
| --- | --- | --- |
| Assinaturas e transações das carteiras dos investidores | navegador + carteira | uma assinatura enganada move USDT/cotas de verdade |
| Endereços dos contratos exibidos | bundle do front (`lib/web3/*`) | trocar um endereço desvia o aporte |
| Sessão SIWE | cookie `__Host-ufv_session` (HMAC do `SESSION_SECRET`) | dá acesso ao KYC e às áreas logadas |
| Dados de KYC (nome, e-mail, CPF/passaporte) | `/api/kyc` → webhook do provedor | dado pessoal (LGPD) |
| Leads (e-mail, nome e telefone opcionais, primeiro toque) | `/api/interesse` → KV `LEADS` (Worker) ou memória, e-mails pela Resend, webhook do CRM; painel `/admin/leads` (docs/captacao.md) | dado pessoal (LGPD); links de confirmar/excluir assinados com o `SESSION_SECRET` |
| Gás do relayer de KYC (testnet) | carteira derivada do `SESSION_SECRET` | drenada, o fluxo de demonstração para para todos |
| CPU/memória das funções | PDFs (`/api/usinas/[slug]/relatorio`, `/api/prontuario`) | geração custa ~1 s de CPU por PDF |

## 2. Modelo de ameaças

| # | Ameaça | Cenário | Controles | Risco residual |
| --- | --- | --- | --- | --- |
| T1 | **Phishing de assinatura** | site clone pede uma assinatura SIWE ou `approve`/`transfer` com aparência legítima | SIWE confere domínio exato, host exato da URI (antes aceitava `site.app.evil.com`), chainId, nonce do servidor de uso único e validade ≤ 1 h; HSTS preload; a mensagem é legível (EIP-4361); a interface avisa que a Aferi nunca pede a frase de recuperação | o usuário ainda pode assinar uma transação maliciosa num site falso — mitigação é educação + carteiras que exibem o domínio |
| T2 | **Troca de endereço por XSS** | script injetado (XSS, dependência comprometida, extensão) troca o endereço do contrato antes da assinatura | CSP com nonce por requisição + `'strict-dynamic'`, sem `'unsafe-inline'` em scripts; `frame-ancestors 'none'` + `X-Frame-Options: DENY` (clickjacking); hosts de terceiros só quando o recurso está ligado; React escapa saída; `object-src 'none'`, `base-uri 'self'`, `form-action 'self'` | extensões do navegador e supply chain do npm fora da CSP; `style-src 'unsafe-inline'` quando o WalletConnect está ligado (CSS não executa código) |
| T3 | **Bots no KYC** | robô cria carteiras, faz SIWE e envia KYC em massa | Turnstile obrigatório quando ligado (ação `kyc`, hostname conferido), rate limit por IP (5/min) e por carteira (10/h), SIWE obrigatório, CSRF, corpo ≤ 8 KB, WAF/Bot Fight Mode na borda | sem Turnstile ligado e com store em memória, o limite é por instância |
| T4 | **Drenagem do relayer** | cada KYC aprovado na testnet custa gás do relayer | Turnstile antes de qualquer transação; cotas diárias por carteira (2), IP (3) e global (300); saldo mínimo (0,005 BNB) com cache de 60 s; acima do limite o pedido fica "pendente" (aprovação manual) | com store em memória, cotas por instância — use Upstash para cota global real |
| T5 | **Abuso de PDFs pesados** | muitas requisições a `relatorio?versao=completa` / prontuário esgotam CPU | rate limit 10/min (relatório) e 4/min + admin (prontuário); cache do PDF por usina+variante; slug validado; regra de rate limiting na borda (docs/cloudflare.md §4.5) | — |
| T6 | **CSRF** | outro site faz o navegador logado enviar KYC, login ou logout | cookies `SameSite=Strict`; checagem de `Sec-Fetch-Site`/`Origin` em todo POST; `Content-Type: application/json` obrigatório (sem preflight CORS liberado) | — |
| T7 | **SSRF via webhooks** | `LEADS_WEBHOOK_URL`/`KYC_WEBHOOK_URL` apontando (por erro ou má-fé) para rede interna/metadados | só `https:`, sem credenciais na URL, sem `localhost`/`*.internal`, sem IPs privados/loopback/link-local/CGNAT/ULA (inclusive formas decimais/hex), portas < 1024 só 443, sem seguir redirecionamentos, timeout 8 s; no Worker, `global_fetch_strictly_public` | DNS rebinding (host público que resolve para IP privado) — use URLs de provedores conhecidos |
| T8 | **Roubo/replay de sessão** | cookie copiado (máquina compartilhada, extensão) reaproveitado | `HttpOnly`, `Secure`, `SameSite=Strict`, prefixo `__Host-`, validade 8 h, `jti` novo a cada login, logout revoga o `jti`, sessão de outra rede recusada | revogação é por instância sem Upstash |
| T9 | **Replay de nonce** | mesma assinatura SIWE usada duas vezes (inclusive em paralelo) | nonce assinado (propósito separado do cookie de sessão) e marcado com `SET NX` atômico — antes, duas requisições simultâneas abriam duas sessões | — |
| T10 | **Vazamento de PII/erros** | logs, mensagens de erro ou stack traces com dados pessoais | log de segurança só com campos de uma lista fechada (sem nome/e-mail/CPF/IP/token); CPF guardado mascarado + HMAC; erros genéricos ao cliente; Next não expõe stack em produção; webhook falho não registra o corpo | — |
| T11 | **DoS por corpo grande** | JSON gigante em `/api/*` | limite em streaming (8 KB leads/KYC, 24 KB SIWE) antes do parse | — |
| T12 | **IP falsificado** | atacante manda `cf-connecting-ip` direto na origem para escapar do rate limit | `CLIENT_IP_HEADER` só vale com o segredo `ORIGIN_AUTH_SECRET` injetado pela Cloudflare | — |
| T13 | **Dependências vulneráveis** | ver §6 | `npm audit` no CI recomendado; zod do servidor atualizado (4.6.7) | zod antigo dentro das libs de carteira (§6) |

## 3. Controles implementados (onde estão)

| Controle | Arquivo(s) | ASVS |
| --- | --- | --- |
| CSP com nonce, hosts da Cloudflare condicionais | `src/proxy.ts` | V14.4.3 |
| Cabeçalhos: HSTS preload, nosniff, DENY, COOP, Referrer-Policy, Permissions-Policy ampla, CORP `same-origin` + `noindex` na API, `Origin-Agent-Cluster` | `next.config.ts` | V14.4 |
| SIWE (domínio, host da URI, chainId, nonce único atômico, validade ≤ 1 h, ERC-1271/6492) | `src/lib/auth/siwe.ts`, `src/app/api/auth/*` | V3.2, V2.x |
| Sessão (`__Host-`, HttpOnly, Secure, Strict, `jti`, revogação, rede) | `src/lib/auth/session.ts` | V3.2–V3.4 |
| Tokens HMAC com separação de propósito | `src/lib/auth/token.ts` | V3.5 |
| CSRF (Fetch Metadata + Origin) e JSON limitado | `src/lib/security/request.ts` | V4.2.2, V13.1 |
| Validação de entrada (zod) em todas as rotas com corpo | rotas `src/app/api/*` | V5.1 |
| Turnstile (siteverify, timeout, idempotência, hostname, action) | `src/lib/turnstile.ts`, `src/components/security/useTurnstile.tsx` | V11.1.4 |
| Rate limit com store trocável (memória / Upstash REST) | `src/lib/rateLimit.ts` | V11.1 |
| Freios do relayer (cotas + saldo mínimo) | `src/lib/security/relayerGuard.ts`, `src/app/api/kyc/route.ts` | V11.1.2 |
| Anti-SSRF dos webhooks | `src/lib/security/webhook.ts` | V12.6.1 |
| Log sem PII | `src/lib/security/log.ts` | V7.1 |
| `SESSION_SECRET` obrigatório (≥ 32) em produção, fail-closed | `src/lib/auth/token.ts` | V6.4 |

Testes (Vitest): `tests/security.request.test.ts` (CSRF, 413/415), `tests/security.webhook.test.ts`
(SSRF), `tests/turnstile.test.ts` (ligado/desligado, chaves de teste oficiais, hostname, action,
idempotência, fail-open/closed), `tests/rateLimit.test.ts` (stores, IP do cliente, cotas do relayer),
`tests/api.protecoes.test.ts` (rotas de leads e KYC ponta a ponta), `tests/leads.*.test.ts`
(store, links assinados, CSV sem injeção de fórmula, painel e exclusão), `tests/auth.siwe.test.ts`
(replay, corrida, phishing de domínio/URI, logout/revogação), `tests/proxy.test.ts` e
`tests/headers.test.ts` (CSP e cabeçalhos).

## 4. Variáveis de ambiente de segurança

| Variável | Onde | Padrão | Efeito |
| --- | --- | --- | --- |
| `SESSION_SECRET` | servidor (Sensitive) | — (obrigatória em produção) | HMAC de sessão/nonce/CPF e chave derivada do relayer da testnet |
| `NEXT_PUBLIC_SITE_URL` | build | URL da Vercel | domínio do SIWE e origem aceita no CSRF |
| `ALLOWED_ORIGINS` | servidor | vazio | outras origens aceitas nos POST (ex.: espelho `*.workers.dev`) |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | build | vazio (desligado) | carrega o widget e libera a CSP |
| `TURNSTILE_SECRET_KEY` | servidor (Sensitive) | vazio (desligado) | passa a exigir o token em leads e KYC |
| `TURNSTILE_ALLOWED_HOSTNAMES` | servidor | origens do site | hostnames aceitos no siteverify |
| `NEXT_PUBLIC_CF_BEACON_TOKEN` | build | vazio | Cloudflare Web Analytics |
| `CLIENT_IP_HEADER` | servidor | vazio | cabeçalho com o IP real (ex.: `cf-connecting-ip`) |
| `ORIGIN_AUTH_SECRET` | servidor (Sensitive) | vazio | só confia em `CLIENT_IP_HEADER` se `x-origin-auth` bater |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | servidor (token Sensitive) | vazio (memória) | rate limit, nonce e revogação compartilhados |
| `KYC_RELAYER_MAX_PER_IP_DAY` / `_PER_WALLET_DAY` / `_PER_DAY` | servidor | 3 / 2 / 300 | cotas diárias do relayer |
| `KYC_RELAYER_MIN_BALANCE_WEI` | servidor | 5000000000000000 | saldo mínimo para o relayer enviar transação |
| `KYC_RELAYER_PRIVATE_KEY` | servidor (Sensitive) | derivada do `SESSION_SECRET` | chave explícita do relayer (testnet) |
| `LEADS_WEBHOOK_URL` / `KYC_WEBHOOK_URL` (+ `_TOKEN`) | servidor | vazio | destinos validados contra SSRF |
| `RESEND_API_KEY` + `LEADS_FROM_EMAIL` | servidor (chave Sensitive) | vazio (e-mail desligado) | confirmação, aviso à equipe e aviso de oferta (docs/captacao.md) |
| `LEADS_TEAM_EMAIL` | servidor | vazio | até 5 destinatários do aviso de lead novo |
| `ADMIN_WALLETS` | servidor | vazio | carteiras com acesso ao prontuário e ao painel de leads além dos papéis no registro |

## 5. Rate limit distribuído

`src/lib/rateLimit.ts` define a interface `SecurityStore` (`increment`, `setIfAbsent`, `exists`):

- **Padrão: `MemoryStore`**, por instância, com teto de 20 mil chaves (não cresce sem limite sob
  ataque). Em serverless o limite efetivo é `limite × instâncias quentes`.
- **Upstash Redis (REST)**: com `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` o app usa
  `INCR`/`PEXPIRE NX`/`PTTL`, `SET NX PX` e `EXISTS` via `fetch` (sem dependência npm; funciona na
  Vercel e no Worker). Se o Upstash falhar, cai para a memória (o site não para por causa do limite).
  Crie pelo Vercel Marketplace (Storage → Upstash) ou em <https://console.upstash.com>; região
  `sa-east-1` (perto de `gru1`).
- **Outro backend** (Durable Object, Redis próprio): implemente `SecurityStore` e registre com
  `setSecurityStore(store)` no início do servidor. No Worker, o *Rate Limiting binding* da Cloudflare
  só cobre `increment` (períodos de 10 ou 60 s); nonce e revogação continuariam precisando de um store.
- **Primeira linha**: as regras de rate limiting da borda (Cloudflare WAF, docs/cloudflare.md §4.5,
  ou Vercel Firewall), que valem para todas as instâncias antes de a função rodar.

## 6. Dependências (`npm audit`)

Estado em 12/2026 (após a atualização do zod do próprio app para 4.6.7):

| Pacote | Caminho | Severidade | Avaliação |
| --- | --- | --- | --- |
| `zod` 3.22.4 | `@walletconnect/ethereum-provider` → `@reown/appkit` → `@reown/appkit-wallet` | alta (GHSA-mrhx-c7xc-m3w5: memória ao validar coleções enormes) | **Risco real baixo.** Roda só no navegador do próprio usuário, validando mensagens do modal WalletConnect/Reown. Explorar exige que o atacante entregue coleções gigantes ao navegador da vítima (relay/API da Reown comprometidos); o pior efeito é travar a aba dela — sem impacto no servidor, sem vazamento nem alteração de dados. Não há versão do AppKit com zod corrigido; o "fix" do `npm audit --force` rebaixaria o provider para 2.19.4 (quebra). |
| `zod` 3.25.76 | `wagmi` → `@wagmi/connectors` → `@base-org/account` → `@coinbase/cdp-sdk` (+ `abitype` 1.0.6) | alta (mesmo aviso) | **Risco real baixo.** O SDK da Coinbase é carregado pelo conector Base Account; o app não chama APIs do CDP nem valida entrada de terceiros com ele no servidor. Mesmo raciocínio: no máximo DoS da própria aba. |
| `zod` 4.6.6 | `wrangler` → `miniflare` | — | já é a versão corrigida (o aviso é `< 4.6.6`). |
| `glob`, `unzipper`, `uuid`, `archiver` | `exceljs` (devDependency, scripts de importação) | moderada/alta | só em scripts locais com planilhas próprias; não vai para o bundle. |
| `terser` | `@opennextjs/cloudflare` → `@opennextjs/aws` (devDependency) | moderada | só no build do espelho Cloudflare (ferramenta de build, não roda em produção). |

Ação: não forçar `overrides` do zod 4 dentro do AppKit/CDP (APIs incompatíveis quebram o modal de
carteira); acompanhar `@walletconnect/ethereum-provider`, `@reown/appkit` e `@wagmi/connectors` e
reavaliar a cada atualização (`npm audit --omit=dev`). O zod usado nas rotas do servidor é o 4.6.7.

## 7. Checklist de produção

- [ ] `SESSION_SECRET` aleatório (`openssl rand -hex 32`), marcado *Sensitive*, diferente por ambiente
      (produção, preview, espelho Cloudflare); nunca reutilizado de exemplo.
- [ ] `NEXT_PUBLIC_SITE_URL` = domínio oficial (o SIWE só aceita esse domínio).
- [ ] Turnstile: site key **e** secret de produção (nunca as chaves de teste `1x…`/`2x…`/`3x…`),
      hostnames do widget restritos ao domínio; ligar a site key antes da secret.
- [ ] `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` com *allowlist* de domínios no painel da Reown.
- [ ] Webhooks `https://` de provedores conhecidos, com token; nada de IP/host interno.
- [ ] Upstash configurado (ou regras de rate limiting na borda) antes de divulgar o site.
- [ ] Relayer da BSC testnet: saldo monitorado (`GET /api/kyc/relayer`), cotas revisadas; nas outras redes
      (`NEXT_PUBLIC_CHAIN_ID` 56 ou 202612) o relayer é desligado pelo próprio código.
- [ ] Atrás da Cloudflare: SSL Full (strict), `CLIENT_IP_HEADER` + `ORIGIN_AUTH_SECRET`, WAF,
      rate limiting, cache rules e Web Analytics sem injeção automática (docs/cloudflare.md §4.9).
- [ ] HSTS preload enviado em <https://hstspreload.org> só depois de todos os subdomínios terem HTTPS.
- [ ] `npm audit --omit=dev` revisado; nenhuma vulnerabilidade nova fora do §6.
- [ ] Testar em produção: `curl -I` mostra CSP com nonce, HSTS, `X-Frame-Options: DENY`; POST
      cross-site em `/api/interesse` retorna 403; formulário de KYC funciona com o Turnstile ligado.
- [ ] Aviso de privacidade (`/privacidade`): `CONTROLLER` preenchido em `src/lib/privacy.ts` (razão
      social, CNPJ e encarregado) e texto revisado pelo jurídico. Prazos e fornecedores já saem do
      código (docs/captacao.md §7).
- [ ] Resend: domínio verificado, Open/Click tracking desligados, chave só de envio.

## 8. Limitações conhecidas

- Estado de segurança em memória (rate limit, nonce, revogação) é por instância sem Upstash.
- Pedidos de KYC de demonstração ficam em memória (perdem-se no redeploy); em produção o destino
  é o webhook do provedor de KYC. Leads: KV `LEADS` no Worker; na Vercel/`next start` continuam na
  memória (o webhook do CRM é o destino permanente) até existir um `LeadStore` com banco
  (docs/captacao.md §2).
- DNS rebinding nos webhooks não é verificado no runtime da Vercel (sem resolução de DNS na borda).
- No plano Workers Free (10 ms de CPU por pedido) o site cai com `error code: 1102` já com um
  visitante; é preciso o Workers Paid (docs/cloudflare.md, "Estado atual").
