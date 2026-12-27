#!/usr/bin/env bash
# Agendamentos em dia: o GitHub atrasa e às vezes pula um `schedule` (em 27/12/2026 a regressão da madrugada não
# rodou, e o monitor, que é de hora em hora, rodou 4 vezes em 16 horas). A cada volta do monitor, este script
# confere se a regressão do dia e a publicação da semana aconteceram e dispara a que faltou.
# Guia: ufv-invest/web/docs/qualidade.md
#
# Variáveis:
#   AGENDA_RAMO         branch publicado, onde a execução é disparada (obrigatória)
#   MONITOR_DRY_RUN=1   só mostra o que faria
#   AGENDA_AGORA        hora atual em segundos (testes)
#   GH_TOKEN (com `actions: write`), GITHUB_REPOSITORY, GITHUB_API_URL (o Actions define)
# Saída: 0 = conferido; 1 = não conseguiu ler ou disparar.
set -uo pipefail

RAMO="${AGENDA_RAMO:?defina AGENDA_RAMO}"
AGORA="${AGENDA_AGORA:-$(date +%s)}"
API="${GITHUB_API_URL:-https://api.github.com}/repos/${GITHUB_REPOSITORY:?}/actions/workflows"
CORPO="$(mktemp)"
trap 'rm -f "$CORPO"' EXIT
falhou=0

anota() { # nível título mensagem → anotação no GitHub Actions; fora dele, só o log
  if [[ "${GITHUB_ACTIONS:-}" == true ]]; then echo "::$1 title=$2::$3"; else echo "[$1] $2: $3"; fi
}

pede() { # argumentos do curl → corpo em $CORPO; imprime o código HTTP
  curl -sS -o "$CORPO" -w '%{http_code}' --max-time 20 -H "Authorization: Bearer ${GH_TOKEN:-}" -H "Accept: application/vnd.github+json" "$@" || true
}

horas_desde() { # filtro do jq → horas desde a execução mais nova que passa por ele (99999 = nenhuma)
  jq -r --arg ramo "$RAMO" --argjson agora "$AGORA" "
    [.workflow_runs[]
     | select(.event == \"schedule\" or .head_branch == \$ramo)
     | select(.conclusion != \"cancelled\" and .conclusion != \"skipped\")
     | select($1)
     | (\$agora - (.created_at | fromdateiso8601)) / 3600 | floor] | min // 99999" "$CORPO"
}

# arquivo · nome · horas sem nenhuma execução · horas sem uma que deu certo · campos do disparo (JSON)
confere() {
  local codigo tentativa sucesso
  codigo=$(pede "$API/$1/runs?per_page=50")
  if [[ "$codigo" != 200 ]]; then anota error "agendamento" "$1: não consegui ler as execuções (HTTP $codigo)"; falhou=1; return; fi
  tentativa=$(horas_desde true)
  # sem resultado ainda = em andamento
  sucesso=$(horas_desde '.conclusion == "success" or .conclusion == null')
  if ((tentativa < $3 || sucesso < $4)); then echo "$2 em dia: última execução há $tentativa h, última que deu certo há $sucesso h."; return; fi

  if [[ "${MONITOR_DRY_RUN:-0}" == 1 ]]; then anota notice "agendamento" "$2 atrasada: dispararia $1 em $RAMO [dry-run]"; return; fi
  codigo=$(pede -X POST "$API/$1/dispatches" --data "$(jq -nc --arg ref "$RAMO" --argjson inputs "$5" '{ref: $ref, inputs: $inputs}')")
  if [[ "$codigo" == 20[04] ]]; then
    anota notice "agendamento" "$2 atrasada: $1 disparado em $RAMO"
  else
    anota error "agendamento" "$1: não consegui disparar (HTTP $codigo)"; falhou=1
  fi
}

completa=false
[[ "$(jq -rn --argjson agora "$AGORA" '$agora | gmtime | strftime("%u")')" == 7 ]] && completa=true # domingo
confere regressao.yml "Regressão diária" 26 26 "{\"completa\":\"$completa\"}"
# 7 dias e 3 horas: dá tempo à de segunda-feira; se a última falhou, tenta de novo no dia seguinte
confere cloudflare.yml "Publicação semanal" 20 171 '{"modo":"producao"}'
exit $falhou
