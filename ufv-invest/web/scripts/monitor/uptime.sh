#!/usr/bin/env bash
# Monitor de disponibilidade (uptime) do site publicado — rodado de hora em hora por
# .github/workflows/monitor.yml. Guia: ufv-invest/web/docs/qualidade.md
#
# Faz GETs rápidos (curl, em paralelo) nas rotas-chave do espelho na Cloudflare e na saúde da rede de
# teste que ele usa (bloqueantes) e na Vercel (só informativo), e mantém UM issue "Monitor: site fora do ar":
#   - falhou e não há issue aberto  → abre o issue com as rotas e os códigos;
#   - falhou e o issue já existe    → comenta só quando o conjunto de rotas com falha muda; senão
#                                     só atualiza o corpo (última verificação), sem notificar;
#   - tudo ok e há issue aberto     → comenta a recuperação e fecha o issue.
# Só leitura no site: GET em páginas públicas, em /api/interesse/saude (a base de contatos de
# investidores responde?) e em /api/saude. Nunca envia formulário nem lead.
#
# Variáveis (todas opcionais):
#   MONITOR_ESPELHO     URL do espelho (padrão: https://aferi-capital.matheusricobello.workers.dev)
#   MONITOR_VERCEL      URL da Vercel, só informativa (padrão: https://ufv-invest.vercel.app; vazio = não verifica)
#   MONITOR_REDE        URL da rede de teste da Aferi (padrão: https://aferi-testnet.matheusricobello.workers.dev;
#                       vazio = não verifica). Falha também quando o robô dela está parado há mais de 2 h
#   MONITOR_ROTAS       rotas do espelho, uma por linha: "caminho códigos(regex) tipo(regex) [pesada]"
#   CF_WORKERS_PLANO    free (padrão) | paid. No free, as rotas "pesada" não são pedidas: um pedido
#                       acima dos 10 ms de CPU derruba também as páginas abertas por visitantes
#   MONITOR_TENTATIVAS  tentativas por rota (3; nova tentativa só em erro de rede/5xx)
#   MONITOR_ESPERA      segundos entre tentativas (15)        MONITOR_TIMEOUT  segundos por pedido (20)
#   MONITOR_DRY_RUN=1   não escreve no GitHub (mostra o que faria); a leitura dos issues continua
#   MONITOR_FALHAR_SE_FORA=1  termina com código 2 quando o site está fora (padrão: 0, o alerta é o issue)
#   MONITOR_AUTOR       login que abre o issue (padrão: github-actions[bot], o dono do GITHUB_TOKEN). Só
#                       issue deste autor é reconhecido; mude ao rodar fora do Actions com token próprio
#   GH_TOKEN, GITHUB_REPOSITORY, GITHUB_API_URL, GITHUB_SERVER_URL, GITHUB_RUN_ID (o Actions define)
# Saída: 0 = verificação feita (mesmo com o site fora); 1 = não conseguiu registrar no GitHub.
set -uo pipefail

ESPELHO="${MONITOR_ESPELHO:-https://aferi-capital.matheusricobello.workers.dev}"
ESPELHO="${ESPELHO%/}"
VERCEL="${MONITOR_VERCEL-https://ufv-invest.vercel.app}"
VERCEL="${VERCEL%/}"
REDE="${MONITOR_REDE-https://aferi-testnet.matheusricobello.workers.dev}"
REDE="${REDE%/}"
PLANO="${CF_WORKERS_PLANO:-free}"
TENTATIVAS="${MONITOR_TENTATIVAS:-3}"
ESPERA="${MONITOR_ESPERA:-15}"
TIMEOUT="${MONITOR_TIMEOUT:-20}"
DRY_RUN="${MONITOR_DRY_RUN:-0}"
SIM=""
[[ "$DRY_RUN" == 1 ]] && SIM=" [dry-run: nada foi gravado]"
API="${GITHUB_API_URL:-https://api.github.com}"
REPO="${GITHUB_REPOSITORY:-}"
TITULO="Monitor: site fora do ar"
MARCA="<!-- monitor-uptime -->"
AUTOR="${MONITOR_AUTOR:-github-actions[bot]}"
AGORA="$(date -u '+%Y-%m-%d %H:%M UTC')"
EXECUCAO=""
if [[ -n "${GITHUB_RUN_ID:-}" && -n "$REPO" ]]; then EXECUCAO="${GITHUB_SERVER_URL:-https://github.com}/$REPO/actions/runs/$GITHUB_RUN_ID"; fi
UA="monitor-uptime/1.0 (GitHub Actions)"

ROTAS="${MONITOR_ROTAS:-/ 200 text/html
/usinas 200 text/html
/simulador 200 text/html
/usinas/ufv-horizonte-azul 200 text/html
/api/interesse/saude 200 application/json
/api/saude 200|503 application/json pesada}"
# rota de outro endereço vai inteira, com http(s)://
if [[ -n "$REDE" ]]; then ROTAS="$ROTAS
$REDE/saude 200 application/json"; fi
ROTAS_VERCEL='/ 200 text/html
/api/saude 200|503 application/json'

for bin in curl jq; do
  command -v "$bin" >/dev/null || { echo "monitor: '$bin' não encontrado" >&2; exit 1; }
done

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

anota() { # nível título mensagem → anotação no GitHub Actions; fora dele, só o log
  if [[ "${GITHUB_ACTIONS:-}" == true ]]; then echo "::$1 title=$2::$3"; else echo "[$1] $2: $3"; fi
}

endereco() { if [[ "$2" == http*://* ]]; then echo "$2"; else echo "$1$2"; fi; } # base caminho → URL

# ─── verificação de uma rota ──────────────────────────────────────────────────────────────
# saída (uma linha): estado|caminho|código|tipo|tempo|tentativas|observação
#   estado: ok | falha | pulada (rota pesada no Workers Free: nem é pedida, ver verifica_todas)
checa() {
  local base="$1" caminho="$2" codigos="$3" tipo_re="$4"
  local corpo code="" ctype="" tempo="" tent=0 historico="" estado="" nota="" cf parado
  corpo="$(mktemp "$TMP/corpo.XXXXXX")"
  while (( tent < TENTATIVAS )); do
    tent=$((tent + 1))
    IFS='|' read -r code ctype tempo < <(curl -sS -o "$corpo" -w '%{http_code}|%{content_type}|%{time_total}\n' \
      --max-time "$TIMEOUT" -A "$UA" -H 'Accept-Language: pt-BR' "$(endereco "$base" "$caminho")" 2>/dev/null || true)
    code="${code:-000}"
    historico="$historico${historico:+ }$code"
    if [[ "$code" =~ ^($codigos)$ && "$ctype" =~ $tipo_re ]]; then
      estado=ok
      # rotas de saúde: o "status" do JSON (ok | degraded | down) vai para a observação
      if [[ "$ctype" == *json* ]]; then cf="$(jq -r '.status? // empty' "$corpo" 2>/dev/null || true)"; nota="${cf:+status: $cf}"; fi
      if [[ -n "$REDE" && "$caminho" == "$REDE/saude" ]]; then
        # o robô roda a cada 5 min; sem ele a rede responde, mas nenhuma compra é entregue e nenhuma usina paga
        parado="$(jq -r 'if .robo then ((.agora - .robo.inicio) / 3600 | floor) else 0 end' "$corpo" 2>/dev/null || echo 0)"
        if (( parado >= 2 )); then
          estado=falha; nota="o robô da rede de teste está parado há $parado h"
        elif [[ "$(jq -r '.robo.ok' "$corpo" 2>/dev/null)" == false ]]; then
          nota="robô com tarefa falhando"
        fi
      fi
      break
    fi
    [[ "$code" =~ ^(000|5[0-9][0-9])$ ]] || break # 4xx/3xx: resposta final, não adianta repetir
    if (( tent < TENTATIVAS )); then sleep "$ESPERA"; fi
  done
  if [[ -z "$estado" ]]; then
    estado=falha
    cf="$(grep -aoE 'error code: [0-9]+' "$corpo" 2>/dev/null | head -n 1 || true)"
    if [[ "$cf" == "error code: 1102" && "$PLANO" == free ]]; then cf="$cf (limite de CPU do Workers Free: ative o Workers Paid)"; fi
    nota="${cf:+$cf; }códigos: $historico"
    if [[ "$caminho" == /api/interesse/saude ]]; then nota="captação: os contatos de investidores podem estar se perdendo; $nota"; fi
    if [[ -n "$REDE" && "$caminho" == "$REDE/saude" ]]; then nota="rede de teste: carteiras, torneira e investimentos de teste não funcionam; $nota"; fi
  fi
  printf '%s|%s|%s|%s|%s|%s|%s\n' "$estado" "$caminho" "$code" "${ctype%%;*}" "${tempo:-0}" "$tent" "$nota"
}

verifica_todas() { # base rotas prefixo → dispara em paralelo, um arquivo por rota
  local base="$1" rotas="$2" prefixo="$3" i=0 caminho codigos tipo pesada
  while read -r caminho codigos tipo pesada; do
    [[ -z "${caminho:-}" || "$caminho" == \#* ]] && continue
    i=$((i + 1))
    if [[ "${pesada:-}" == pesada && "$PLANO" == free ]]; then
      printf 'pulada|%s|-|-|-|0|rota pesada: não é pedida no plano Workers Free\n' "$caminho" >"$TMP/$prefixo-$(printf '%02d' "$i")"
      continue
    fi
    checa "$base" "$caminho" "$codigos" "$tipo" </dev/null >"$TMP/$prefixo-$(printf '%02d' "$i")" &
  done <<<"$rotas"
}

verifica_todas "$ESPELHO" "$ROTAS" espelho
[[ -n "$VERCEL" ]] && verifica_todas "$VERCEL" "$ROTAS_VERCEL" vercel
wait
RES_ESPELHO="$(cat "$TMP"/espelho-* 2>/dev/null || true)"
if [[ -z "$RES_ESPELHO" ]]; then echo "monitor: nenhuma rota verificada (MONITOR_ROTAS vazio?)" >&2; exit 1; fi
RES_VERCEL="$(cat "$TMP"/vercel-* 2>/dev/null || true)"
FALHAS="$(grep '^falha|' <<<"$RES_ESPELHO" || true)"

tabela() { # resultados → tabela markdown
  echo "| Resultado | Rota | HTTP | Tipo | Tempo (s) | Tentativas | Observação |"
  echo "| --- | --- | --- | --- | --- | --- | --- |"
  local estado caminho code tipo tempo tent nota rotulo
  while IFS='|' read -r estado caminho code tipo tempo tent nota; do
    [[ -z "$estado" ]] && continue
    case "$estado" in ok) rotulo="ok" ;; pulada) rotulo="não pedida" ;; *) rotulo="**FALHA**" ;; esac
    [[ "$tempo" =~ ^([0-9]+)(\.[0-9]{0,2})? ]] && tempo="${BASH_REMATCH[0]}"
    # shellcheck disable=SC2016 # crases literais: a rota sai como `código` no markdown
    printf '| %s | `%s` | %s | %s | %s | %s | %s |\n' "$rotulo" "$caminho" "$code" "${tipo:--}" "${tempo:-0}" "$tent" "${nota:--}"
  done <<<"$1"
}

RELATORIO="### Espelho (Cloudflare) — $ESPELHO

$(tabela "$RES_ESPELHO")
"
if [[ -n "$RES_VERCEL" ]]; then
  RELATORIO="$RELATORIO
### Vercel (informativo: não abre issue) — $VERCEL

$(tabela "$RES_VERCEL")
"
fi
echo "$RELATORIO"
[[ -n "${GITHUB_STEP_SUMMARY:-}" ]] && printf '## Monitor de disponibilidade — %s\n\n%s\n' "$AGORA" "$RELATORIO" >>"$GITHUB_STEP_SUMMARY"

while IFS='|' read -r estado caminho code tipo _ _ nota; do
  case "$estado" in
    falha) anota error "fora do ar" "$(endereco "$ESPELHO" "$caminho") → $code ${tipo:-} ($nota)" ;;
    ok)
      if [[ "$nota" == "status: down" || "$nota" == "status: degraded" ]]; then
        if [[ "$caminho" == /api/interesse/saude ]]; then titulo="captação sem base própria (só a cópia no CRM)"; else titulo="integração com a BNB Chain"; fi
        anota warning "$titulo" "$ESPELHO$caminho → $nota (detalhes no JSON da rota)"
      elif [[ "$nota" == "robô com tarefa falhando" ]]; then
        anota warning "rede de teste" "$caminho → $nota (qual e por quê: no JSON da rota)"
      fi
      ;;
  esac
done <<<"$RES_ESPELHO"
while IFS='|' read -r estado caminho code tipo _ _ nota; do
  [[ "$estado" == falha ]] && anota warning "Vercel (informativo)" "$VERCEL$caminho → $code ${tipo:-} ($nota)"
done <<<"$RES_VERCEL"

# ─── issue no GitHub ──────────────────────────────────────────────────────────────────────
if [[ -z "$REPO" || ( -z "${GH_TOKEN:-}" && "$DRY_RUN" != 1 ) ]]; then
  echo "monitor: sem GITHUB_REPOSITORY/GH_TOKEN — só o relatório, nada registrado no GitHub."
  if [[ -n "$FALHAS" && "${MONITOR_FALHAR_SE_FORA:-0}" == 1 ]]; then exit 2; fi
  exit 0
fi

AUTH="$TMP/auth"
: >"$AUTH"
chmod 600 "$AUTH"
[[ -n "${GH_TOKEN:-}" ]] && printf 'Authorization: Bearer %s\n' "$GH_TOKEN" >"$AUTH"

gh_api() { # método caminho [json] → corpo da resposta; erro HTTP → código ≠ 0
  local metodo="$1" caminho="$2" dados="${3:-}"
  if [[ "$DRY_RUN" == 1 && "$metodo" != GET ]]; then
    echo "[dry-run] $metodo $caminho" >&2
    [[ -n "$dados" ]] && jq . <<<"$dados" >&2
    echo '{}'
    return 0
  fi
  local args=(-sS --fail-with-body --max-time 30 -X "$metodo" -H "@$AUTH"
    -H "Accept: application/vnd.github+json" -H "X-GitHub-Api-Version: 2022-11-28" -A "$UA")
  [[ -n "$dados" ]] && args+=(-H "Content-Type: application/json" --data-binary "$dados")
  curl "${args[@]}" "$API$caminho"
}

erro_api() {
  anota error "monitor sem acesso ao GitHub" "não foi possível $1 (permissão issues: write? token?)"
  exit 1
}

marcador() { # nome corpo → valor do comentário <!-- nome: valor -->
  sed -n "s/.*<!-- $1: \(.*\) -->.*/\1/p" <<<"$2" | head -n 1
}

# o issue do monitor é achado pela marca no corpo (sem depender de rótulo) E pelo autor: em repositório
# público qualquer pessoa pode abrir um issue com a marca copiada, e o monitor não pode comentar com
# texto dela nem editar ou fechar o issue dela. Procura em até 500 issues abertos.
ISSUE=""
for pagina in 1 2 3 4 5; do
  ABERTAS="$(gh_api GET "/repos/$REPO/issues?state=open&per_page=100&page=$pagina")" || erro_api "listar os issues abertos"
  ISSUE="$(jq -c --arg m "$MARCA" --arg a "$AUTOR" '[.[] | select(.pull_request == null and .user.login == $a) | select((.body // "") | contains($m))] | sort_by(.number) | first // empty' <<<"$ABERTAS")" || erro_api "ler a lista de issues"
  [[ -n "$ISSUE" || "$(jq 'length' <<<"$ABERTAS")" -lt 100 ]] && break
done
NUM=""
[[ -n "$ISSUE" ]] && NUM="$(jq -r '.number' <<<"$ISSUE")"

if [[ -n "$FALHAS" ]]; then
  # o que conta como "mudou" é o conjunto de rotas com falha (o código pode oscilar, 502/503…)
  ASSINATURA="$(cut -d'|' -f2 <<<"$FALHAS" | tr '\n' ' ' | sed 's/ *$//')"
  if [[ -n "$NUM" ]]; then
    CORPO_ATUAL="$(jq -r '.body // ""' <<<"$ISSUE")"
    PRIMEIRA="$(marcador primeira-falha "$CORPO_ATUAL")"
    SEGUIDAS="$(marcador falhas-seguidas "$CORPO_ATUAL")"
    ANTERIOR="$(marcador assinatura "$CORPO_ATUAL")"
  else
    PRIMEIRA="" SEGUIDAS=0 ANTERIOR=""
  fi
  PRIMEIRA="${PRIMEIRA:-$AGORA}"
  [[ "$SEGUIDAS" =~ ^[0-9]+$ ]] || SEGUIDAS=0
  SEGUIDAS=$((SEGUIDAS + 1))
  CORPO="$MARCA
<!-- assinatura: $ASSINATURA -->
<!-- primeira-falha: $PRIMEIRA -->
<!-- falhas-seguidas: $SEGUIDAS -->
O monitor de disponibilidade encontrou rotas do site publicado (**$ESPELHO**), ou da rede de teste que ele usa, fora do ar.

$(tabela "$FALHAS")

- Primeira falha: $PRIMEIRA
- Última verificação: $AGORA ($SEGUIDAS verificação(ões) seguida(s) com falha)${EXECUCAO:+
- Execução: $EXECUCAO}

<details><summary>Todas as verificações da última execução</summary>

$RELATORIO
</details>

Aberto e fechado automaticamente pelo workflow **Monitor (uptime)** (\`.github/workflows/monitor.yml\`): quando todas as rotas voltarem a responder, ele comenta aqui e fecha o issue. Como ler e o que fazer: \`ufv-invest/web/docs/qualidade.md\`."
  if [[ -z "$NUM" ]]; then
    gh_api POST "/repos/$REPO/issues" "$(jq -n --arg t "$TITULO" --arg b "$CORPO" '{title: $t, body: $b}')" >/dev/null || erro_api "abrir o issue"
    echo "monitor: issue aberto (\"$TITULO\").$SIM"
  else
    if [[ "$ASSINATURA" != "$ANTERIOR" ]]; then
      COMENTARIO="As rotas com falha mudaram ($AGORA):

$(tabela "$FALHAS")${EXECUCAO:+

Execução: $EXECUCAO}"
      gh_api POST "/repos/$REPO/issues/$NUM/comments" "$(jq -n --arg b "$COMENTARIO" '{body: $b}')" >/dev/null || erro_api "comentar no issue #$NUM"
      echo "monitor: comentado no issue #$NUM (falhas mudaram).$SIM"
    fi
    gh_api PATCH "/repos/$REPO/issues/$NUM" "$(jq -n --arg b "$CORPO" '{body: $b}')" >/dev/null || erro_api "atualizar o issue #$NUM"
    echo "monitor: issue #$NUM atualizado ($SEGUIDAS verificações seguidas com falha).$SIM"
  fi
  if [[ "${MONITOR_FALHAR_SE_FORA:-0}" == 1 ]]; then exit 2; fi
  exit 0
fi

if [[ -n "$NUM" ]]; then
  CORPO_ATUAL="$(jq -r '.body // ""' <<<"$ISSUE")"
  PRIMEIRA="$(marcador primeira-falha "$CORPO_ATUAL")"
  CRIADO="$(jq -r '.created_at // empty' <<<"$ISSUE")"
  DURACAO=""
  if INICIO="$(date -u -d "$CRIADO" +%s 2>/dev/null)"; then
    MIN=$(( ($(date -u +%s) - INICIO) / 60 ))
    if (( MIN >= 120 )); then DURACAO=" (cerca de $((MIN / 60)) h $((MIN % 60)) min)"; else DURACAO=" (cerca de $MIN min)"; fi
  fi
  COMENTARIO="Site de volta: todas as rotas do espelho responderam em $AGORA. Fora do ar desde ${PRIMEIRA:-$CRIADO}$DURACAO.

$(tabela "$RES_ESPELHO")${EXECUCAO:+

Execução: $EXECUCAO}"
  gh_api POST "/repos/$REPO/issues/$NUM/comments" "$(jq -n --arg b "$COMENTARIO" '{body: $b}')" >/dev/null || erro_api "comentar a recuperação no issue #$NUM"
  gh_api PATCH "/repos/$REPO/issues/$NUM" '{"state":"closed","state_reason":"completed"}' >/dev/null || erro_api "fechar o issue #$NUM"
  echo "monitor: site de volta — issue #$NUM comentado e fechado.$SIM"
else
  echo "monitor: tudo ok."
fi
exit 0
