#!/usr/bin/env bash
# Confere o site logo depois de publicar. Só lê: nada é gravado nem enviado.
#
#   bash scripts/cloudflare/conferir-no-ar.sh https://aferi-capital.matheusricobello.workers.dev
#
# Mora aqui, e não no cloudflare.yml, porque a publicação agendada junta o fluxo que está no main com o código
# do branch publicado: a conferência tem de vir junto do código que ela confere.
#
#   CF_WORKERS_PLANO   free (padrão) ou paid
#   ANALISE_DO_PACOTE  arquivo da análise que foi publicado (padrão: o de .open-next/)
#   PAUSA              segundos entre tentativas (só nos testes)
set -eu
base="${1:?informe o endereço do site}"
pacote="${ANALISE_DO_PACOTE:-$(dirname "$0")/../../.open-next/assets/analises/dados.json}"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
falhou=0
# Nos primeiros segundos parte dos pedidos ainda cai na versão anterior, e esta conferência
# aprovaria (ou reprovaria) o site errado. O arquivo da análise muda a cada publicação e não
# gasta CPU do Worker: só segue depois de recebê-lo 5 vezes seguidas igual ao do pacote.
novo="$(sha256sum < "$pacote")"
seguidas=0
for _ in $(seq 60); do
  if [[ "$(curl -s --max-time 10 "$base/analises/dados.json" | sha256sum)" == "$novo" ]]; then seguidas=$((seguidas + 1)); else seguidas=0; fi
  if [[ $seguidas -eq 5 ]]; then break; fi
  sleep "${PAUSA:-1}"
done
if [[ $seguidas -lt 5 ]]; then
  echo "::error title=versão nova::um minuto depois de publicar, o site ainda responde com a versão anterior"
  exit 1
fi
# No Workers Free (10 ms de CPU por pedido) o /api/saude e a página da usina podem estourar
# a CPU, e a Cloudflare responde "error code: 1102". Nessas rotas ("pesada") isso vira aviso,
# não falha. Com Workers Paid, defina a variável de repositório CF_WORKERS_PLANO=paid e o
# smoke volta a exigir 200 em tudo.
plano="${CF_WORKERS_PLANO:-free}"
checa() { # caminho, códigos aceitos (regex), content-type esperado (regex), [pesada]
  local code tempo ctype codes="" pesada="${4:-}"
  # repete: logo depois de publicar, um pedido ainda pode cair na versão anterior ou num servidor que está subindo
  for _ in 1 2 3 4; do
    read -r code tempo ctype < <(curl -s -o "$tmp/corpo" -D "$tmp/cabecalhos" -w '%{http_code} %{time_starttransfer} %{content_type}\n' --max-time 30 "$base$1") || true
    codes="$codes $code"
    if [[ "$code" =~ ^($2)$ && "$ctype" =~ $3 ]]; then break; fi
    # 1102 não melhora com nova tentativa, e insistir faz a Cloudflare cortar o Worker inteiro
    # nos 10 ms: a instância interrompida no meio da carga passa a responder errado (405, 500)
    if [[ "$pesada" == pesada && "$plano" == free ]] && grep -q 'error code: 1102' "$tmp/corpo"; then break; fi
    sleep "${PAUSA:-10}"
  done
  [[ "$code" =~ ^($2)$ ]] || echo "::warning title=tentativas $1::códigos:$codes; corpo: $(head -c 300 "$tmp/corpo" | tr -d '\n')"
  if [[ "$code" =~ ^($2)$ && "$ctype" =~ $3 ]]; then
    # a primeira página pega o servidor frio (Worker recém-publicado): é o pior caso de um visitante
    echo "::notice title=espelho ok::$1 → $code em ${tempo} s, $ctype"
  elif [[ "$pesada" == pesada && "$plano" == free ]] && grep -q 'error code: 1102' "$tmp/corpo"; then
    echo "::warning title=limite do Workers Free::$1 → $code (1102, CPU acima de 10 ms). Indisponível no espelho até o plano Workers Paid; a produção (Vercel) não tem esse limite."
  else
    echo "::error title=espelho falhou::$1 → $code $ctype"; falhou=1
  fi
}
checa / '200' 'text/html'
cp "$tmp/cabecalhos" "$tmp/cabecalhos_raiz" 2>/dev/null || : > "$tmp/cabecalhos_raiz"
checa /usinas '200' 'text/html'
checa /simulador '200' 'text/html'
checa /torneira '200' 'text/html'
# o token não está à venda: sem o link de acesso, a página tem de estar fechada
checa /token '200' 'text/html'
grep -q 'Demonstração fechada' "$tmp/corpo" || { echo "::error title=token::/token abriu para quem não tem o link de acesso"; falhou=1; }
# captação: o site no ar está ligado à base de contatos? (só leitura, nada é gravado)
checa /api/interesse/saude '200' 'application/json'
grep -q '"base":"kv"' "$tmp/corpo" || { echo "::error title=captação::o Worker publicado não guarda os contatos no KV (binding LEADS do wrangler.jsonc): $(head -c 200 "$tmp/corpo" | tr -d '\n')"; falhou=1; }
checa /api/saude '200|503' 'application/json' pesada
echo "::notice title=espelho saude::$(head -c 400 "$tmp/corpo" | tr -d '\n')"
# o PDF da carteira é feito no navegador, com as fontes do site
checa /report-fonts/Geist-Regular.ttf '200' 'font/'
# os PDFs das usinas já vão prontos no pacote: têm de abrir em qualquer plano
usina=ufv-horizonte-azul
checa "/api/usinas/$usina/relatorio" '200' 'application/pdf'
checa "/api/usinas/$usina/analise" '200' 'application/json' pesada
checa "/usinas/$usina" '200' 'text/html' pesada
# A promessa da página da usina: o código que ela mostra é o do arquivo e o do PDF baixados. Cada pedido
# ainda pode cair numa versão diferente do site, então só reprova o que não bater em 1 minuto.
digital=""
for tentativa in 1 2 3 4 5 6; do
  pdf="$(curl -s -o /dev/null -D - --max-time 30 "$base/api/usinas/$usina/relatorio" | grep -i '^x-data-hash:' | grep -oE '[0-9a-f]{64}' || true)"
  curl -s -o "$tmp/analise" --max-time 30 "$base/api/usinas/$usina/analise" || true
  curl -s -o "$tmp/pagina" --max-time 30 "$base/usinas/$usina" || true
  arquivo="$(jq -r '.dataHash // empty' "$tmp/analise" 2>/dev/null || true)"
  if grep -q 'error code: 1102' "$tmp/analise" "$tmp/pagina"; then digital=limite; break; fi
  if [[ -n "$pdf" && "$arquivo" == "$pdf" ]] && grep -q "$pdf" "$tmp/pagina"; then digital=igual; break; fi
  na_pagina="$(grep -oE '[0-9a-f]{64}' "$tmp/pagina" | cut -c1-12 | sort -u | head -5 | paste -sd ' ' || true)"
  echo "tentativa $tentativa: PDF ${pdf:0:12}, arquivo ${arquivo:0:12}, códigos na página: ${na_pagina:-nenhum}"
  sleep "${PAUSA:-10}"
done
case "$digital" in
  igual) echo "::notice title=impressão digital::página, arquivo e PDF com o mesmo SHA-256 (${pdf:0:12}…)" ;;
  limite) echo "::warning title=impressão digital::não conferida: limite de CPU do Workers Free" ;;
  *) echo "::error title=impressão digital::o SHA-256 da página (${na_pagina:-nenhum}), do arquivo (${arquivo:0:12}) e do PDF (${pdf:0:12}) não é o mesmo"; falhou=1 ;;
esac
# cabeçalhos de segurança da resposta de / já obtida acima (um pedido a menos no limite de CPU do plano Free)
hdrs=$(cat "$tmp/cabecalhos_raiz")
for h in content-security-policy strict-transport-security x-frame-options; do
  if grep -qi "^$h:" <<<"$hdrs"; then echo "::notice title=cabeçalho::$h presente"; else echo "::error title=cabeçalho ausente::$h"; falhou=1; fi
done
exit $falhou
