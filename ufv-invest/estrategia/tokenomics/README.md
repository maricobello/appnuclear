# Estratégia de valorização e tokenomics — Aferi Capital

Data-base: 13/12/2026 · versão 1 · documento interno de decisão. **Não é material de oferta nem
recomendação de investimento.** Todos os números são **projetados**, a partir do modelo do próprio
site, e dependem das premissas listadas. Os pontos regulatórios precisam ser validados por advogado de
mercado de capitais antes de qualquer uso externo (ver [parecer-regulatorio.md](parecer-regulatorio.md)).

## A pergunta

> Lançar uma quantidade de tokens da empresa para queimar, uma oferta limitada de tokens iniciais, algo
> ótimo para o investidor, ligado às cotas das usinas, com valorização dos tokens iniciais no futuro.

## A resposta curta

1. **A valorização dos tokens iniciais existe, mas na cota da usina, não num token de queima.** A cota é
   emitida com TIR projetada de ~20 % a.a. (modelo conservador; 24–27 % nas usinas com dados ao vivo).
   Quando a usina entra em operação (risco de obra eliminado) e há negociação entre investidores, o
   mercado tende a aceitar 16–18 %: uma cota de R$ 1.000 passaria a valer, **de forma projetada**,
   **R$ 1.173–1.324 no ano 2 (+17 % a +32 %)**, mais os rendimentos mensais. É re-precificação de risco
   sobre caixa real da energia — o que dá para defender perante investidor e CVM.
2. **Queimar tokens da tesouraria não cria valor.** Token que nunca circula não dilui ninguém: a queima
   só decide quem fica com o valor (empresa ou holders). Demonstração numérica na seção 3.
3. **Um token de plataforma ("AFR") com recompra e queima não fecha hoje**: a plataforma só dá lucro
   sustentável a partir de ~2034 no cenário base, então a recompra seria paga com dinheiro de
   investidores novos (53 % do valor presente vem da taxa de estruturação) — **falha no teste de Ponzi**
   e é **vermelho** regulatório (valor mobiliário sem registro; risco de manipulação).
4. **Recomendação: arquitetura híbrida (C)**, ajustada ao parecer regulatório — séries fundadoras com
   condições melhores, fidelidade não transferível e liquidez pelo mural da plataforma. Detalhes na seção 5.

## 1. Base numérica (tirada do código)

Modelo do site (`web/src/lib/prontuario/modelo.ts`, tabela atual: estruturação 4 %, gestão 8 % da
receita) aplicado às 7 usinas do catálogo (fixture de testes) → [`plants_model.json`](plants_model.json).

| Item | Valor |
|---|---|
| Carteira de referência | 17,28 MWp; captação R$ 70,7 mi (R$ 4,09 mi/MWp) |
| Distribuição ao cotista, ano 1 | R$ 764 mil/MWp (18,7 % da captação) |
| TIR nominal do cotista (P50, 25 anos) | **20,2 %** (real 16,2 %) |
| TIR com geração P90 / P90 + 5 % de inadimplência | 18,3 % / 17,3 % |

Simulação de 10 anos (2027–2036), 10.000 trajetórias de Monte Carlo: captação no ano 1 com mediana de
8 MWp, crescimento médio de 22 % a.a. (desvio 15 %), geração média 0,97 do P50, inadimplência extra de
0–6 %, 15 % de chance de a captação parar no ano 4. Custos de `premissas.ts` + equipe crescendo
R$ 0,6 mi a cada 50 MWp.

| Plataforma no ano 10 | P10 | P50 | P90 |
|---|---|---|---|
| Carteira (MWp) | 34 | 194 | 654 |
| Taxas (R$ mi/ano) | 3,4 | 24,4 | 92,0 |
| Lucro líquido (R$ mi/ano) | −1,15 | 0,72 | 6,78 |

**Em 69 % das trajetórias o lucro acumulado em 10 anos é negativo.** Qualquer mecanismo "pago pela
receita da plataforma" precisa caber nisso.

![Carteira e lucro da plataforma](fig1_plataforma_mc.png)

## 2. As três arquiteturas comparadas (cenário base, 10 anos)

| | A: só cotas + recompra | B: token AFR + queima | C: híbrido (recomendado) |
|---|---|---|---|
| Mecânica | 20 % da gestão recompra e cancela cotas | Supply fixo 100 mi; 15 % das taxas em buyback-and-burn | Série fundadora + fidelidade + liquidez via mural |
| De onde vem o valor | Energia + desconto de taxa disfarçado | Valor presente do buyback (R$ 4,6 mi) | Energia + re-precificação + desconto de taxa |
| TIR projetada do cotista | 20,6 % (+42 bp) | 20,2 % + incentivos AFR | 20,7 % fundador (+50 bp); 20,2–20,5 % tardio |
| Depende de investidor novo? | Não | **Sim** (valor cai 91 % sem crescimento) | Não |
| Custo para a plataforma | R$ 13,9 mi | R$ 19,5 mi | ~R$ 2,8 mi |
| Lucro acumulado após o mecanismo | −R$ 15,6 mi | −R$ 21,2 mi | −R$ 4,5 mi |
| Risco regulatório | Médio | **Alto** | Baixo–médio |

![TIR do cotista e sensibilidade do AFR](fig3_tir_e_sensibilidade.png)

> No gráfico de TIR o eixo começa em 18 %: as diferenças entre arquiteturas são de décimos de ponto.

## 3. Por que a queima da tesouraria não cria valor (arquitetura B, cenário base)

O valor total do AFR é o valor presente do caixa de recompra: R$ 4,60 mi.

| Destino da tesouraria (25 % do supply) | Valor justo por token |
|---|---|
| Bloqueada para sempre | R$ 0,0613 |
| Queimada | **R$ 0,0613 (idêntico)** |
| Vendida a mercado | R$ 0,0460 (holders perdem R$ 1,15 mi; a empresa ganha R$ 1,15 mi) |

E o token em si: valor justo P50 no lançamento de R$ 0,048 contra preço seed de R$ 0,15 e público de
R$ 0,30 — **92 % de chance de o comprador seed pagar acima do valor justo; 99 % para o público.**
"Tokens queimados" é métrica de vaidade: queima-se mais justamente quando o preço cai (o cenário
pessimista queima 79 % do supply).

![Valor justo do AFR](fig2_afr_valor.png)

## 4. O que diz a regulação (resumo; detalhes e fontes no parecer)

As cotas tokenizadas são **valor mobiliário** (Lei 6.385/76, art. 2º, IX; Parecer CVM 40): regime da
CVM (Res. CVM 88 — crowdfunding), não do Banco Central.

| Mecanismo | Sinal | Condição |
|---|---|---|
| Queima de tesouraria | 🟢 / 🔴 | 🟢 só como cancelamento automático das sobras não subscritas ao fim da oferta, previsto antes. 🔴 discricionária ou anunciada "para valorizar" (manipulação: Lei 6.385 art. 27-C; Res. CVM 62) |
| Oferta limitada | 🟢 / 🔴 | 🟢 como meta máxima legal (até R$ 15 mi, 180 dias). 🔴 como gatilho de urgência ("últimas unidades") |
| Token de plataforma | 🟡 / 🔴 | 🟡 utilidade pura, intransferível. 🔴 transferível, com expectativa de valorização ou pré-venda |
| Recompra com receita | 🔴 | Em token de plataforma ou recompra de cotas pelo emissor no mercado (não prevista hoje) |
| Bônus para quem entra cedo | 🟢 / 🔴 | 🟢 preço/condições por **série, em ofertas separadas**. 🔴 bônus dentro da mesma oferta (isonomia) |
| Staking | 🔴 / 🟡 | 🔴 com rendimento pago pela plataforma. 🟡 travamento sem rendimento, por desconto/governança |
| Mercado secundário | 🟢 / 🔴 | 🟢 mural da plataforma (Res. 88 arts. 15–17). 🔴 AMM, DEX, corretora, formador de mercado |
| Reinvestimento automático | 🔴 / 🟢 | 🔴 automático em novas ofertas (art. 36, XII). 🟢 botão "reinvestir" confirmado a cada oferta |

**Alerta de arquitetura:** o parecer recomenda **integralizar em reais (Pix/TED)** e manter o token na
BNB Chain como espelho do livro oficial. Pagar em USDT pode trazer a operação para o regime de câmbio
(Res. BCB 521/2025 — aplicação a confirmar). O fluxo atual do site usa USDT; essa decisão precisa de
parecer jurídico antes da rede principal.

## 5. Recomendação final (arquitetura C ajustada)

1. **Séries fundadoras** — as primeiras ofertas (até ~20 MWp) saem com condições melhores **para todos
   os investidores daquela oferta**, escritas nas Informações Essenciais (isonomia preservada):
   - preço por cota menor (prêmio por entrar antes de a usina operar) **ou** bônus pago em USDT/R$ pelo
     `distribute()` com aporte da plataforma (a cota tem `decimals() = 0`, bônus em cotas não funciona
     para tíquete pequeno);
   - taxa de gestão de 6,5 % em vez de 8 % nos 5 primeiros anos.
   - Projetado: **TIR 20,7 % (+50 bp)**; custo para a plataforma ~R$ 2,8 mi em 10 anos.
2. **Fidelidade não transferível** — pontos por cota-mês mantida, sem resgate em dinheiro, que dão
   desconto de até 2 p.p. na estruturação ao reinvestir (o desconto ≈ CAC + KYC evitados; se paga) e
   prioridade de alocação em ofertas. Pontos fora da cadeia, raiz Merkle por época assinada pela
   multisig (não exige mudar o token já publicado). 🟡 validar com advogado.
3. **Reinvestimento por botão**, nunca automático: "reinvestir rendimentos na próxima oferta" com
   confirmação a cada oferta.
4. **Liquidez pelo mural da plataforma** (Res. 88 arts. 15–17): só carteiras com KYC, histórico mensal
   de preço e volume publicado. **Sem** formador de mercado, AMM ou DEX. O "fundo de liquidez" que
   compraria cotas abaixo do NAV fica **suspenso** até a nova regra de crowdfunding e aval jurídico.
5. **Supply fixo por usina** (já é assim: `maxSupply` imutável) e **cancelamento automático das sobras**
   ao fim de cada oferta — a única "queima" legítima.
6. **Token de plataforma: não agora.** Reavaliar a partir de 2029, só com carteira ≥ 100 MWp, 4
   trimestres de lucro e parecer jurídico — de preferência como participação na Aferi via oferta regular,
   ou um AFR permissionado com recompra paga só pela gestão e só em anos de lucro (variante B').

## 6. Comunicação: o que nunca dizer

| Nunca | Em vez disso |
|---|---|
| "Valorização garantida", "token que só sobe" | "O retorno depende da geração e da venda de energia; há risco de perda total." |
| "Queimamos tokens para o preço subir", "deflacionário" | "Cotas não subscritas ao fim da oferta são canceladas, conforme o contrato." |
| "Oferta limitada, últimas unidades, garanta já" | "Meta máxima da oferta: R$ X; prazo: até DD/MM." |
| "Entre cedo e multiplique" | "A série 1 tem risco maior e condições próprias, descritas nas Informações Essenciais." |
| "Negocie na nossa exchange", "liquidez imediata" | "Possibilidade de negociar com outros investidores pelo mural; liquidez não garantida." |
| "Ganhe X % em staking" | (não usar) |

## 7. Roteiro

| Fase | Quando | O quê |
|---|---|---|
| 0 | até 1º tri/2027 | Parecer jurídico (moeda de integralização, séries, fidelidade); metodologia pública de NAV da cota; termos da série fundadora |
| 1 | 2027 | Série fundadora; bônus via `distribute`/`periodRef`; pontos de fidelidade (Merkle) e `commitWithVoucher`; botão de reinvestir; auditoria externa dos contratos |
| 2 | 2027–2028 | Mural de negociação permissionado na plataforma, com histórico mensal |
| 3 | 2029+ | Só com ≥ 100 MWp, 4 trimestres de lucro e aval jurídico: avaliar instrumento da plataforma |

## Arquivos

- [`tokenomics_sim.py`](tokenomics_sim.py) — simulação completa (roda em ~3 s: `python3 tokenomics_sim.py`);
  saída em [`sim_output.txt`](sim_output.txt) e gráficos `fig*.png`.
- [`plants_model.json`](plants_model.json) — fluxo por usina extraído do modelo do site; para regerar,
  a partir de `ufv-invest/web`: `./node_modules/.bin/vitest run --config ../estrategia/tokenomics/dump/vitest.config.mts`.
- [`parecer-regulatorio.md`](parecer-regulatorio.md) — parecer regulatório preliminar com fontes.
