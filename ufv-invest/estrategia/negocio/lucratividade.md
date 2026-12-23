# O modelo de negócio da Aferi é lucrativo? Quanto pode render?

Data-base: 23/12/2026 · versão 1 · documento interno de decisão. **Não é material de oferta nem
recomendação de investimento.** Todos os resultados são **projetados**, dependem das premissas abaixo e
não são garantidos. Os pontos regulatórios e tributários precisam de validação por advogado e contador.
Este documento cuida da economia da plataforma. Mercado, concorrência e plano de escala estão em
[`mercado-e-escala.md`](mercado-e-escala.md). Tokenomics e regulação estão em
[`../tokenomics/`](../tokenomics/README.md).

Reproduzir: `python3 lucratividade_sim.py` (cerca de 3 s). A saída completa está em
[`lucratividade_output.txt`](lucratividade_output.txt).

## Veredito em 5 linhas

1. **Do jeito que está desenhado, o marketplace não dá lucro.** A tabela é 4 % de estruturação + 8 % da receita. Com CAC realista (R$ 400 por investidor novo, tíquete de R$ 7 mil), cada MWp captado **custa R$ 176 mil** à plataforma. No Monte Carlo, o lucro acumulado em 10 anos é negativo em **99 %** das trajetórias.
2. **O problema não é a usina, é quem fica com o valor dela.** Descontada a 16 %, a usina vale R$ 1,7 mi/MWp acima do CAPEX. A plataforma fica com pouco desse valor, e quase tudo o que fica vai para CAC, gestão de assinantes e custo fixo.
3. **Ajustar só a tabela de taxas não resolve.** O CAC decide. Com 4 % de estruturação, a captação só se paga com CAC de até **R$ 100–160** por investidor. Nenhuma fonte pública confirma um CAC tão baixo.
4. **O dinheiro de verdade está no ativo e na escala.** Três fontes: (i) a margem de desenvolvimento ou de compra da usina (R$ 0,33/Wp líquido, **2,5×** a estruturação); (ii) um fundo listado que capte fora da Res. 88; (iii) performance e coinvestimento. A combinação recomendada (R) tem lucro no ano 10 de **R$ 19 mi no P50 (P10 R$ 0,1 mi, P90 R$ 52 mi)**. O break-even vem em 2030. É preciso **~R$ 11 mi de capital** no caso base, e até R$ 59 mi no P90. O cotista fica com TIR de **19,2 %** (16,7 % no estresse).
5. **O caminho que pode enriquecer é virar desenvolvedor e gestor de usinas com distribuição para pessoa física, e não um marketplace de tokens.** O token é infraestrutura, não modelo de negócio.

## 1. Base econômica: a usina é boa; a plataforma, por enquanto, não

O modelo do site aplicado às 7 usinas do catálogo (17,28 MWp; fonte:
[`plants_model.json`](../tokenomics/plants_model.json)) dá os seguintes números por MWp:

- CAPEX de R$ 3,93 mi;
- captação de R$ 4,09 mi;
- receita da SPE no ano 1 de R$ 1,05 mi (25,7 % da captação);
- distribuição no ano 1 de R$ 764 mil (18,7 %).

| TIR nominal do cotista (25 anos) | P50 | P90 de geração + 5 % de inadimplência extra |
|---|---|---|
| Tabela atual (4 % + 8 %) | **20,2 %** (real 16,2 %) | 17,3 % |
| Recomendada R (5 % + 8 % + 15 % acima de IPCA + 8 %) | **19,2 %** | 16,7 % |
| R repassando R$ 0,10/Wp da margem de desenvolvimento ao cotista | 19,6 % | 17,1 % |
| Cotista do fundo (1,5 % de aquisição + 2,5 % de distribuição + 1,1 % a.a. + 3 % de operação) | 20,3 % | 17,2 % |
| Estresses sobre a tabela atual: CAPEX +10 % / receita −10 % / desconto ao assinante de 30 % | 18,5 % / 18,1 % / 17,5 % | 15,8 % / 15,4 % / 14,9 % |

Para comparar, os referenciais (fontes na seção 8):

| Referencial | Taxa |
|---|---|
| CDI médio projetado para 10 anos, ancorado no Focus de 21/12/2026 | ~10,7 % |
| CDB a 100 % do CDI, líquido de IR | ~9,6 % |
| NTN-B 2035 | IPCA + 7,46 % (cerca de 13 % nominal com o IPCA do Focus, de 5,2–5,4 %) |
| SNEL11 (dividend yield de 12 meses, isento) | ~14,4 % |

**Travas propostas para o produto continuar atraente:**

- TIR P50 ≥ 17,5 % e TIR no estresse ≥ 14 %.
- Prêmio de pelo menos ~3 p.p. sobre o SNEL11. O SNEL11 é líquido e isento, a cota não.
- A trava do site (CDI médio + 4 p.p. = 14,7 %) é frouxa demais diante do SNEL11.

**O valor existe.** A cota já tem a gestão de assinantes (3 % da receita) descontada. A usina vale
R$ 5,62 mi/MWp descontada a 16 % (R$ 5,11 mi a 17,5 %), contra um CAPEX de R$ 3,93 mi. Isso dá um
**excedente de R$ 1,2–1,7 mi por MWp** para dividir entre cotista e plataforma. A tabela atual pega
R$ 0,75 mi em valor presente bruto: R$ 164 mil de estruturação e R$ 590 mil de gestão. Depois dos
custos, sobra quase nada (seção 2).

> Ressalva importante: a TIR de ~20 % vem das premissas do site (tarifa de R$ 0,95/kWh, desconto de
> 20 % ao assinante, 6 % de perdas de receita, CAPEX de R$ 3,93/Wp). Não auditei essas premissas.
> [`mercado-e-escala.md`](mercado-e-escala.md) registra inadimplência média de 17 % ao mês na
> assinatura residencial. Se esse número valer para a carteira, a TIR cai bem abaixo do estresse acima.

## 2. Unit economics por MWp e por R$ 1 mi captado (tabela atual)

![Unit economics](fig1_unit_economics.png)

| Linha | Premissas do site | **Premissas realistas (estimativa)** | Por R$ 1 mi captado (realista) |
|---|---|---|---|
| + Estruturação de 4 % (sucesso) | R$ 163,7 mil | R$ 163,7 mil | R$ 40,0 mil |
| + Originação paga pelo patrocinador | 0 | 0 (proposta: R$ 60 mil por usina de terceiro) | — |
| − Oferta: jurídico, SPE, DD técnica, lançamento (R$ 150 mil por oferta de ~3 MWp) | −60,0 | −50,0 | −12,2 |
| − Ofertas fracassadas (10 % de chance) | 0 | −3,3 | −0,8 |
| − **CAC**: R$ 150 × 409 investidores no site; R$ 400 × 585 no realista | −61,4 | **−233,9** | **−57,1** |
| − KYC/PLD (R$ 35 por investidor) | −14,3 | −20,5 | −5,0 |
| − Tributos sobre a estruturação (Presumido 19,5 %) | −32,0 | −32,0 | −7,8 |
| **= Contribuição na captação** | **−4,0** | **−175,9** | **−43,0** |
| + Gestão de 8 % da receita (ano 3) | 79,5 /ano | 79,5 /ano | 19,4 /ano |
| − Gestão de assinantes, cobrança e alocação de créditos (3 % da receita) | −29,8 | −29,8 | −7,3 |
| − Contabilidade, auditoria e escrituração da SPE (R$ 36 mil por SPE de ~3 MWp) | −12,0 | −12,0 | −2,9 |
| − Atendimento ao investidor (R$ 15 por investidor por ano) | 0 | −8,8 | −2,1 |
| − Tributos sobre a gestão | −15,5 | −15,5 | −3,8 |
| **= Contribuição recorrente** | **22,2 /ano** | **13,4 /ano** (0,33 % a.a. do captado) | **3,3 /ano** |

**Ainda falta pagar a estrutura**, que não entra na contribuição recorrente:

- custo fixo de R$ 2,0 mi/ano no realista (equipe de ~7 pessoas, compliance, auditorias, infraestrutura, seguro D&O/E&O) contra R$ 1,3 mi no site;
- mais R$ 0,4 mi a cada 50 MWp acima de 30 MWp, cerca de R$ 8 mil por MWp por ano.

**A equipe que cresce com a carteira come quase toda a contribuição recorrente.**

**CAC máximo para a estruturação pagar a captação** (contribuição no ano 0 ≥ 0):

| Tíquete médio | 4 % | 5 % | 6 % | 7 % |
|---|---|---|---|---|
| R$ 5 mil | R$ 61 | R$ 102 | R$ 143 | R$ 184 |
| R$ 7 mil | R$ 99 | R$ 156 | R$ 214 | R$ 271 |
| R$ 10 mil | R$ 157 | R$ 238 | R$ 320 | R$ 402 |

Não achei benchmark público confiável de CAC para plataformas brasileiras. Os R$ 400 são estimativa
para uma marca nova vendendo um valor mobiliário com publicidade restrita (Res. 88, art. 11). A meta
de CAC ≤ 5 % do tíquete, em [`mercado-e-escala.md`](mercado-e-escala.md), ainda fica acima do teto da
tabela com 4–5 % de estruturação. **Medir o CAC na 1ª oferta é a decisão nº 1 do negócio.**

**Tributação da plataforma.**

- **Simples Nacional:** improvável. O teto é de R$ 4,8 mi de receita e o enquadramento de plataforma de valores mobiliários precisa ser confirmado.
- **Enquanto há prejuízo, Lucro Real é melhor.** Paga PIS/COFINS não cumulativo e ISS, ~12 % líquido de créditos (estimativa). IRPJ/CSLL só sobre lucro, com compensação de até 30 % ao ano.
- **Com margem alta, Lucro Presumido é melhor:** ~19,5 % da receita de serviços. A LC 224/2025 acrescenta 10 % à presunção sobre a receita acima de R$ 5 mi/ano.
- O teto do Presumido é de R$ 78 mi de receita.
- O simulador escolhe o regime mais barato a cada ano.
- **Risco:** a CBS (LC 214/2025) substitui o PIS/COFINS a partir de 2027. Ela pode somar ~3,5 p.p. sobre a receita (estimativa, a confirmar).

## 3. Break-even

**Estacionário (modelo A):** MWp em operação necessários para cobrir a estrutura fixa.

| CAC / tíquete | Contribuição na captação | Contribuição recorrente | Com 5 MWp novos/ano | Com 10 MWp novos/ano | Com 20 MWp novos/ano |
|---|---|---|---|---|---|
| R$ 150 / R$ 10 mil (site) | +R$ 3 mil/MWp | R$ 16 mil/MWp | 218 MWp | 216 MWp | 213 MWp |
| R$ 400 / R$ 7 mil (base) | −R$ 176 mil | R$ 13 mil | 489 MWp | **653 MWp (R$ 2,7 bi captados)** | 979 MWp |
| R$ 800 / R$ 5 mil | −R$ 605 mil | R$ 10 mil | 2.539 MWp | 4.144 MWp | 7.355 MWp |

No modelo A, **crescer piora o caixa**. O tornado (seção 5) mostra isso: captação crescendo 40 %
ao ano leva o lucro acumulado de −R$ 45 mi para −R$ 76 mi.

**Dinâmico (cenário base: 6 MWp em 2027, +25 % ao ano; detalhe ano a ano no `output`):**

| | A atual (custos do site) | A atual (realista) | **R recomendado** |
|---|---|---|---|
| Break-even (lucro anual positivo e que se mantém) | 2034 | nunca em 10 anos | **2030** (~38 meses) |
| Capital necessário (vale do caixa acumulado) | R$ 4,9 mi | R$ 44,6 mi (não financiável) | **R$ 10,7 mi** (levantar ~R$ 16 mi com folga) |
| Monte Carlo: capital no P50 / P90 | R$ 13 mi / R$ 26 mi (CAC do site com dispersão) | R$ 40 mi / R$ 146 mi | **R$ 14 mi / R$ 59 mi** |
| Em operação no ano 10 (crowd + fundo) | 266 MWp | 200 MWp | 398 MWp |

No caso R, o caixa acumulado vira positivo em 2033. O P90 de capital do R (R$ 59 mi) vem de
trajetórias com CAC alto e crescimento forte. Com disciplina, ou seja, frear a captação no varejo
quando o CAC passa da meta, a necessidade fica perto do P50.

## 4. Variantes do modelo de negócio: onde está o dinheiro

Todas as variantes partem de premissas realistas, no cenário base, em R$ mi.

| Variante | Lucro no ano 10 | Lucro acumulado em 10 anos | Pico de caixa negativo | Margem típica | Intensidade de capital | Escala | Risco regulatório | TIR do cotista (P50) |
|---|---|---|---|---|---|---|---|---|
| **(a)** Marketplace atual (4 % + 8 %) | −7,9 | −44,6 | 44,6 | negativa (CAC) | baixa | travada pela Res. 88 | médio | 20,2 % |
| (a2) Tabela rebalanceada (5 % + 8 % + 15 % acima de IPCA + 8 %) | −0,7 | −18,3 | 18,3 | ~0 | baixa | idem | médio | 19,2 % |
| **(b)** + Desenvolvedor ou comprador de usinas (margem no ativo) | +1,5 | −11,0 | 13,1 | R$ 0,33/Wp líquido | média: pré-desenvolvimento e capital de giro de EPC | média, limitada por conexão e terra | **alto (conflito; art. 36, XVII)** | 20,2 % (mesmo preço) |
| **(c)** + Fundo de escala (FII/FI-Infra/FIP-IE) a partir de 2029 | +16,4 | +37,4 | 9,6 | 1,1 % a.a. do patrimônio + 1,5 % de aquisição | baixa para a plataforma | **alta** | médio: gestora registrada e conflito na compra | 20,3 % |
| (d) + Gestão de assinantes para usinas de terceiros | −4,7 (+3,2 sobre A) | −37,2 | 37,2 | ~2,5 % da receita (R$ 26 mil/MWp/ano) | baixa | média; operação intensiva | baixo; risco de crédito do assinante | — |
| (d') Varejo no mercado livre (baixa tensão em nov/2027 e nov/2028) | não modelado | — | — | R$ 10–25/MWh (estimativa) | alta (garantias na CCEE) | alta | alto (preço/PLD, crédito) | **ameaça à GD** |
| (e) + SaaS de tokenização white-label | −6,9 (+1,0 sobre A) | −40,3 | 40,3 | ~70 % bruta | baixa | baixa (~80 plataformas) | baixo | — |
| (f) + Coinvestimento de 5 % + performance de 20 % acima de IPCA + 8 % | +5,5 | +1,2 | 49,6 (R$ 50,7 mi próprios) | dividendos + performance; participação de R$ 61 mi no ano 10 | **alta** | limitada pelo balanço | baixo se ≤ 20 % | 19,0 % |
| **R recomendado** (a2 + b + c + coinvestimento de 3 %) | **+27,3** | **+76,7** | **10,7** | — | média | alta | médio-alto | **19,2 %** |

![Variantes](fig4_variantes.png)

Leitura por linha de negócio:

- **(b) Margem no ativo: o maior multiplicador de curto prazo.** É o vetor mais forte.
  - *Conta:* o catálogo custa R$ 3,93/Wp. A Greener mediu R$ 2,78/Wp para uma usina de solo de 300 kWp no 1º semestre de 2026. Somando conexão em média tensão, reforço de rede, terra e licenças (estimativa: R$ 0,3–0,6/Wp), fica uma faixa de **R$ 0,4–0,9/Wp** que hoje vai para o patrocinador.
  - *Captura no modelo:* R$ 0,50/Wp bruto menos R$ 0,13/Wp de pré-desenvolvimento, projetos que morrem, estouros e capital de giro, menos 24 % de IR. Sobram R$ 0,33/Wp, ou **R$ 327 mil por MWp, contra R$ 132 mil da estruturação líquida**.
  - *Alternativa equivalente:* comprar usinas já operando com desconto, em ativos estressados. A Brasol pagou ~R$ 3,7 mi/MWp à Raízen; ver `mercado-e-escala.md`.
  - *Obstáculos:*
    - conexão escassa (inversão de fluxo);
    - limite de 3 MW CA para fonte não despachável;
    - Res. 88, art. 36, XVII: plataforma e sócios não podem ter mais de 20 % do emissor antes da oferta. A SPE precisa nascer dos cotistas, com contrato de EPC e de direitos do projeto, ou ser ofertada por plataforma de terceiros. Validar com advogado;
    - conflito de interesse: laudo independente e preço-teto igual ao laudo.
- **(c) Fundo: o que destrava escala e valor de empresa.**
  - *Por que:* a Res. 88 limita a R$ 15 mi por emissor por ano, R$ 20 mil por investidor e, possivelmente, R$ 80 mi de receita consolidada sob controle comum (~75 MWp; ver `mercado-e-escala.md`).
  - *Prova de que o veículo existe:* o SNEL11 tem 149 MWp, R$ 889 mi de patrimônio e mais de 100 mil cotistas.
  - *Taxas:* a taxa por real é menor (1,1 % a.a. contra os ~2,1 % a.a. que os 8 % da receita representam). Mas o CAC por real cai para ~2,5 % de distribuição, pago pela oferta.
  - *Como cresce:* com captações de R$ 50–200 mi. Também serve de saída para cotistas das SPEs do crowd, que se reprecificam ao operar.
  - *Requisitos:* gestora registrada (Res. CVM 21) ou parceria; ~R$ 1,2 mi/ano de estrutura; aprovação em assembleia para comprar ativos de partes relacionadas.
- **(f) Coinvestimento e performance** alinham interesses e criam patrimônio. Mas são **consumo de caixa**: 5 % de cada oferta somam R$ 51 mi em 10 anos. Coinvestimento pequeno (2–3 %) serve de sinal; performance só acima de um hurdle real.
- **(d) e (e) são complementos, não motores.** Somam R$ 1–3 mi/ano no ano 10 e não salvam o modelo A. A gestão de assinantes deve ficar dentro de casa (3 % da receita) e virar serviço para terceiros só se a operação for excelente.
- **(d') O mercado livre é mais ameaça que negócio.** A baixa tensão abre em nov/2027 (comércio e indústria) e nov/2028 (residencial), com economia de até 18 % anunciada. Isso disputa o mesmo consumidor do desconto de 15–20 % da GD por assinatura. Com desconto de 30 %, a TIR cai para 17,5 %. A comercialização varejista exige garantias e tem margem fina.

## 5. Sensibilidade e Monte Carlo (10 anos, 10.000 trajetórias)

O Monte Carlo varia as seguintes premissas:

- MWp no ano 1: mediana de 6, com desvio log de 0,5;
- crescimento: média de 25 %, desvio de 15 %, com fator macro correlacionado;
- geração: média de 0,97 do P50;
- inadimplência extra: 0–6 %;
- CAC: mediana de R$ 400 (P10 de R$ 210, P90 de R$ 760);
- tíquete: mediana de R$ 7 mil;
- custo fixo: ±15 %;
- reinvestimento: 5–30 % das distribuições;
- 15 % de chance de a captação travar no ano 3–5;
- margem de desenvolvimento: R$ 0,50 ± 0,12/Wp;
- fundo: em 2029 (60 %), em 2030 (25 %) ou nunca (15 %); 12 MWp no 1º ano, crescendo 20 % ao ano.

| R$ mi | Lucro no ano 10: P10 / P50 / P90 | Lucro acumulado em 10 anos: P10 / P50 / P90 | P(acumulado < 0) | Break-even P50 (% sem break-even) |
|---|---|---|---|---|
| A, com CAC e tíquete do site | −2,9 / −0,4 / 6,1 | −25,5 / −12,9 / 9,0 | 81 % | 2033 (55 %) |
| **A atual** | −41,5 / −6,1 / −1,6 | −146 / −40 / −19 | **99 %** | — (97 %) |
| B (+ desenvolvedor) | −20,3 / −1,6 / 12,0 | −81 / −22 / 30 | 76 % | 2032 (62 %) |
| C (+ fundo) | −13,8 / 7,8 / 33,9 | −61 / 9 / 103 | 44 % | 2031 (28 %) |
| **R recomendado** | **0,1 / 19,2 / 51,6** | **−20 / 49 / 165** | **20 %** | **2030 (10 %)** |

![Monte Carlo](fig2_monte_carlo.png)

![Tornado](fig3_tornado.png)

**O que mais move o resultado:**

- **No A:** CAC (de −R$ 98 mi a −R$ 23 mi no acumulado), tíquete médio, e o ritmo de crescimento, que no A é negativo para o resultado.
- **No R:** a margem por Wp no ativo (de R$ 12 mi a R$ 142 mi), o volume inicial, o CAC e a saída do fundo.

Geração (P90), tabela de gestão e tributo pesam menos.

**Quanto pode render (estimativa de valor da empresa no ano 10; 8–12× o lucro + participação própria):**

| Cenário | Valor da empresa no ano 10 |
|---|---|
| A | nulo |
| R no P50 | R$ 200–270 mi |
| R no P90 | R$ 500–700 mi |
| R no P10 | R$ 40–50 mi |

`mercado-e-escala.md` chega a ordem de grandeza parecida (R$ 0,7–1,0 bi) no cenário de ~1 GWp. O
fundador fica com a sua fatia depois da diluição dos ~R$ 15–20 mi a captar. Os múltiplos são
ilustrativos: não consultei transações comparáveis.

## 6. Recomendação: tabela de taxas e combinação de modelos

**Tabela de taxas (crowd, Res. 88):**

- **Estruturação de 5 %** no sucesso.
- **Gestão de 8 % da receita**, já incluindo a gestão de assinantes.
- **Performance de 15 % do caixa acima de IPCA + 8 % a.a. real** sobre o capital, com déficit acumulado. É o mecanismo já previsto em `modelo.ts`.
- **Originação de R$ 60 mil** por usina de terceiros.
- Resultado para o cotista: TIR P50 de **19,2 %** e **16,7 %** no estresse. Atende a trava de 17,5 %/14 % e mantém ~5 p.p. sobre o SNEL11.
- A margem do ativo **não muda o preço** para o cotista: o preço por Wp não passa do catálogo nem do laudo independente. Repassar R$ 0,10/Wp numa série fundadora custa pouco e leva a TIR a 19,6 %.

**Combinação e sequência:**

1. **2027–2028: provar o CAC e o ativo.**
   - Fazer 2–3 ofertas de ~3 MWp, de preferência usinas operando ou compradas com desconto, com compradores B2B.
   - Margem no ativo em 30–50 % do pipeline, via parceria com integradores.
   - Coinvestimento de 3 % em cada oferta.
   - Lucro Real enquanto houver prejuízo.
   - **Critérios para seguir:**
     - CAC ≤ R$ 250, ou ≤ 3,5 % do tíquete;
     - ≥ 30 % de investidores repetindo;
     - geração ≥ P90.
   - Se o CAC ficar acima de R$ 400, parar de comprar mídia e ir para canais B2B2C: cooperativas de crédito, assessores, os próprios assinantes das usinas e a base dos integradores.
2. **2029: veículo de escala.**
   - Gestora própria ou parceira, e FII ou FI-Infra com ~R$ 50 mi iniciais (12 MWp).
   - O fundo compra usinas do pipeline a preço de laudo, com aprovação em assembleia.
   - O crowd vira canal de entrada e de comunidade, não o motor.
3. **2030+:** 70 % do pipeline próprio (desenvolvimento ou compra), um fundo crescendo ~20 % ao ano e gestão de assinantes para terceiros como opção.

**O que essa combinação implica (base):**

- break-even em 2030 e caixa acumulado positivo em 2033;
- ~R$ 11 mi de capital (R$ 16 mi com folga);
- no ano 10, receita de ~R$ 76 mi e lucro de ~R$ 27 mi (P50 do Monte Carlo: R$ 19 mi);
- 398 MWp sob gestão.

De onde vem o lucro do R no ano 10:

- **Margem do ativo:** R$ 22,6 mi líquidos, ou **~80 % do lucro**.
- **Taxas do crowd e do fundo:** R$ 46,6 mi brutos, que praticamente só pagam a estrutura (R$ 40 mi de custos + R$ 5,8 mi de tributos).
- **Dividendos do coinvestimento:** R$ 4 mi.

Ou seja: **a plataforma e o fundo são o canal de distribuição; quem paga a conta é o ativo.**

**Não fazer agora:** token de plataforma, ACL varejista e SaaS como foco.

## 7. Riscos que matam o negócio e mitigação

| Risco | Efeito projetado | Mitigação |
|---|---|---|
| **CAC alto / tíquete baixo** | O principal: R$ 900 de CAC tira R$ 53 mi do acumulado do A e R$ 54 mi do R | Medir desde a 1ª oferta; canais B2B2C; botão de reinvestir; desconto de fidelidade (ver tokenomics); frear a captação quando o CAC passar da meta |
| **Fio B e valoração da ANEEL pós-2029** (Lei 14.300, art. 17; metodologia ainda não definida) | O modelo já assume 100 % do Fio B a partir de 2029. Uma valoração pior (receita −10 %) leva a TIR a 18,1 % (15,4 % no estresse) | Priorizar usinas GD I (direito adquirido até 2045) ou compradores B2B; contratos com piso; não prometer TIR |
| **Inadimplência e rotatividade de assinantes** (17 %/mês e 4 %/mês numa amostra de assinatura residencial) | Pode derrubar a TIR do cotista abaixo de 15 % e a gestão da plataforma, que é % da receita | Sem varejo residencial puro; B2B com garantias; reserva de liquidez na SPE |
| **Abertura do mercado livre** em baixa tensão (2027/2028) | Pressão no desconto: com 30 %, a TIR vai a 17,5 % | Contratos mais longos; foco em quem fica no mercado regulado; GD com bateria no futuro |
| **CAPEX e conexão** (inversão de fluxo; preços +7 % no 1º sem./2026) | CAPEX +10 % leva a TIR a 18,5 %; sem conexão não há margem de desenvolvimento | Comprar usinas operando; pipeline com parecer de acesso; EPC a preço fechado |
| **CDI alto** (Selic de 13,75 %; Focus vê 12,75–13 % no fim de 2027) | Reduz a demanda pelo produto ilíquido; com prêmio menor que ~3 p.p. sobre o SNEL11, o produto perde | TIR ≥ 17,5 %; liquidez pelo mural; saída pelo fundo |
| **Regulatório CVM** (art. 36, XVII; teto de R$ 80 mi consolidado; Res. 88 em reforma; USDT e câmbio) | Pode inviabilizar a verticalização no crowd | Parecer antes da 1ª oferta; plataforma de terceiros no início; integralização em reais; veículo da Res. 160/fundo |
| **Tributário** (CBS/IBS a partir de 2027; LC 224/2025; tributação do rendimento da cota para pessoa física) | +3,5 p.p. sobre a receita tira ~R$ 3 mi do lucro acumulado do A e ~R$ 6 mi do R. A tributação do cotista pode tirar 15–22,5 % do retorno se a cota for tratada como dívida | Lucro Real no prejuízo; parecer tributário; fundo isento como veículo de escala |
| **Concentração** (poucas usinas, uma distribuidora: 5 das 7 usinas, 74 % dos MWp, na CEMIG) | Um evento regulatório local atinge a carteira toda | Teto de 30 % por oferta (já previsto em `premissas.ts`); diversificar distribuidoras |
| **Execução e conflito de interesse** (desenvolvedor + plataforma + gestora) | Perda de reputação = CAC infinito | Laudo e due diligence independentes; comitê; divulgação de partes relacionadas nas Informações Essenciais |

## 8. Premissas e fontes

**Como a pesquisa foi feita.** A rede da sessão bloqueou a leitura direta das páginas (WebFetch).
Os números de mercado vêm dos **resumos dos buscadores** e devem ser conferidos na fonte. Itens
marcados **(estimativa)** são premissas minhas ou do site, sem fonte pública encontrada.

| Premissa | Valor usado | Fonte / status |
|---|---|---|
| Economia da usina: CAPEX R$ 3,93/Wp, captação R$ 4,09 mi/MWp, receita R$ 1,05 mi/MWp, tarifa R$ 0,95/kWh, desconto de 20 %, perdas de 6 %, O&M R$ 55–68/kWp·ano, seguro 0,35 % do CAPEX, tributos da SPE 11,33 % | — | Modelo do site: `web/src/data/plants.ts`, `lib/finance/cashflow.ts`, `../tokenomics/plants_model.json` (**não auditado**). O&M sem fonte pública encontrada: **estimativa do site** |
| Calendário do Fio B (15 % em 2023 … 90 % em 2028; 100 % a partir de 2029 no modelo) | — | Lei 14.300/2022, arts. 26–27 ([MME, pdf](https://www.gov.br/mme/pt-br/acesso-a-informacao/legislacao/leis/lei-n-14-300-2022.pdf)); `lib/finance/regulation.ts`. Valoração pós-2029 pendente: [Canal Solar, 2026](https://canalsolar.com.br/a-briga-continua-diretrizes-do-cnpe-ditarao-jogo-para-aneel-valorar-a-gd); [EPE, out/2025](https://gesel.ie.ufrj.br/wp-content/uploads/2025/10/EPE-Gabriel-Konzen.pdf) |
| Tamanho da GD | ~50,2 GW e 4,53 mi de unidades (ANEEL, jun/2026); projeção ABSOLAR de 51,8 GW de GD no fim de 2026, com o total solar já em ~77,6 GW; ABGD: +15 % em 2026 | Busca, jul/2026 (página exata não aberta): [Canal Solar, inversão de fluxo](https://canalsolar.com.br/inversao-de-fluxo-aneel-deve-restringir-reprova-de-projetos-de-ate-75-kw-diz-alianca-solar/); [Canal Solar, projeções](https://canalsolar.com.br/setor-solar-supera-projecoes-apesar-desafios/); [Canal Solar, ABGD](https://canalsolar.com.br/geracao-distribuida-projecao-de-crescimento-abgd/). Confirmar no painel da ANEEL |
| Preço de sistemas | Solo 300 kWp ~R$ 834 mil (R$ 2,78/Wp); telhado R$ 2,40/Wp; +7 % de jan a jun/2026 (Greener, 1º sem./2026); R$ 3,35/Wp para solo de 300 kWp no 1º sem./2025 | [pv magazine, 25/09/2026](https://www.pv-magazine-brasil.com/2026/09/25/sistemas-fotovoltaicos-ficam-ate-7-mais-caros-no-1o-semestre-de-2026-aponta-greener/); [pv magazine, 30/09/2025](https://www.pv-magazine-brasil.com/2025/09/30/com-queda-de-precos-sistemas-residenciais-ampliam-representatividade-em-gd-diz-greener/). **Sem dado público para 1–5 MWp**: o custo total de R$ 3,0–3,5/Wp é **estimativa** |
| Margem de desenvolvimento/EPC | R$ 0,50/Wp bruto; R$ 0,13/Wp de custos; IR de 24 % | **Estimativa** (nenhuma fonte encontrada). Referência de preço de usina operando: Brasol/Raízen, ~R$ 3,7 mi/MWp ([Canal Solar](https://canalsolar.com.br/brasol-adquire-31-projetos-solares-da-raizen-com-capacidade-de-128-mwp/), via `mercado-e-escala.md`) |
| Inversão de fluxo e reprovação de conexões | Principal motivo de negativa; ABSOLAR fala em >70 % de reprovações (microgeração) | [eixos](https://eixos.com.br/solar/inversao-de-fluxo-quando-a-distribuidora-pode-negar-a-conexao-da-geracao-distribuida/); [Energía Estratégica](https://www.energiaestrategica.com/absolar-advierte-que-mas-del-70-de-los-proyectos-de-microgeneracion-distribuida-son-rechazados/) (data não confirmada) |
| Desconto da assinatura de GD | 10–20 % (até 25–30 % em ofertas) | [Folha Vitória](https://www.folhavitoria.com.br/economia/energia-alugada-reduz-conta-em-20); [Monitor Mercantil](https://monitormercantil.com.br/energia-solar-por-assinatura-com-desconto-de-ate-25-na-conta-de-luz/) |
| Inadimplência da assinatura | 17 %/mês; rotatividade de 4 %/mês | Fontes em [`mercado-e-escala.md`](mercado-e-escala.md) (não verificadas por mim) |
| Abertura do mercado livre em baixa tensão | Nov/2027 (comércio e indústria); nov/2028 (residencial); economia de até 18 % | [Lei 15.269/2025](https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2025/lei/L15269.htm); [Canal Solar](https://canalsolar.com.br/mme-preve-decreto-abertura-mercado-livre/); [CNN](https://www.cnnbrasil.com.br/infra/consumidor-protagonista-da-abertura-do-mercado-de-energia/); [Confea, Decreto 13.097/2026](https://www.confea.org.br/node/233450); [Cenário Energia, 08/07/2026](https://cenarioenergia.com.br/2026/07/08/abertura-da-baixa-tensao-inaugura-nova-era-do-mercado-livre-e-pode-reduzir-conta-de-luz-em-ate-18/). Margem varejista de R$ 10–25/MWh: **estimativa** |
| Selic, CDI e IPCA | Selic de 13,75 % (Copom de 09/12/2026); Focus de 21/12/2026: Selic de 12,75–13 % no fim de 2027 (fontes divergem), 11 % em 2028 e 10,5 % em 2029; IPCA de 5,20 % (2026) e 5,38 % (2027). Trajetória do CDI depois de 2029 (10,0 %): **estimativa** | [Folha PE, 21/12/2026](https://www.folhape.com.br/economia/mercado-aumenta-expectativa-de-inflacao-em-2027-e-reduz-a-de-juros/530956/); [IstoÉ Dinheiro, 07/12/2026](https://istoedinheiro.com.br/boletim-focus-07-dezembro-2026-selic-inflacao-pib); [B3 Bora Investir](https://borainvestir.b3.com.br/noticias/mercado/mercado-aumenta-expectativa-de-inflacao-em-2027-e-reduz-a-de-juros/) (bloqueado; só o resumo). Confirmar no BCB |
| NTN-B 2035 | IPCA + 7,46 % em 11/12/2026 | [Meus Dividendos (agregador)](https://www.meusdividendos.com/indicadores/tesouro-direto) |
| SNEL11 | DY de 12 meses ~14,4 % (DY anualizado de 15,4 % no relatório de jun/2026); 149,4 MWp; patrimônio de R$ 888,6 mi; >112 mil cotistas | [Investidor10](https://investidor10.com.br/fiis/snel11); [Status Invest](https://statusinvest.com.br/fundos-imobiliarios/snel11) (via busca) |
| Volumes de crowdfunding (CVM) | 2024: R$ 1,2–1,3 bi; 2025: **R$ 3,9 bi em 861 ofertas**; 1º sem./2026: R$ 2,1 bi em 477 emissões (+75 %); 69 → 80 plataformas | [CVM, Boletim do 2º tri./2026](https://www.gov.br/cvm/pt-br/assuntos/noticias/2026/retomada-das-ofertas-de-acoes-e-destaque-no-segundo-trimestre-de-2026); [Finsiders](https://finsidersbrasil.com.br/negocios-em-fintechs/captacoes-via-crowdfunding-somam-quase-r-4-bi-e-triplicam-em-um-ano/); [CVM, Boletim Econômico 108](https://www.gov.br/cvm/pt-br/centrais-de-conteudo/publicacoes/boletins/boletim-economico/2512_cvm_boletim_economico_108.pdf) |
| Regras da Res. 88 | R$ 15 mi por emissor por ano; R$ 20 mil por investidor não qualificado; publicidade restrita; art. 36, XVII; reforma (SDM 05/2025, teto de R$ 25 mi) não editada | [`../tokenomics/parecer-regulatorio.md`](../tokenomics/parecer-regulatorio.md); [`mercado-e-escala.md`](mercado-e-escala.md); [Capital Aberto](https://capitalaberto.com.br/regulacao/2025/09/cvm-abre-consulta-publica-para-substituir-resolucao-88-de-crowfunding) |
| Taxas cobradas por plataformas | Plataformas podem cobrar performance do investidor (CVM). A faixa de "5–10 % do emissor" do `premissas.ts` **não foi confirmada** | [CVM, Caderno 12](https://www.gov.br/investidor/pt-br/educacional/publicacoes-educacionais/cadernos/cvm-caderno-12.pdf) (via busca) |
| CAC e tíquete | CAC de R$ 400 (P10 R$ 210, P90 R$ 760); tíquete de R$ 7 mil; KYC de R$ 35; atendimento de R$ 15 por investidor por ano | **Estimativa**: não há benchmark público. O site usa R$ 150 e R$ 10 mil (`premissas.ts`). ~90 mil investidores de crowdfunding no 1º sem./2025 (colunista, [Capital Aberto](https://capitalaberto.com.br/opiniao/colunistas/felipe-ribeiro/2025/07/o-brado-retumbante-do-mercado-de-crowdfunding-brasileiro)) |
| Custos da plataforma | Fixo de R$ 2,0 mi + R$ 0,4 mi a cada 50 MWp; oferta de R$ 150 mil; SPE de R$ 36 mil por ano; gestão de assinantes de 3 % da receita; gestora de R$ 1,2 mi por ano; oferta de fundo de R$ 800 mil; distribuição de fundo de 2,5 % | **Estimativa** (o fixo do site é R$ 1,3 mi) |
| Tributos | Presumido 19,53 % (`premissas.ts`); LC 224/2025 (+10 % na presunção acima de R$ 5 mi); dividendos com 10 % retidos acima de R$ 50 mil/mês e IR mínimo (Lei 15.270/2025); CBS em 2027 (LC 214/2025): **+3,5 p.p. é estimativa** | [Contábeis, LC 224](https://www.contabeis.com.br/noticias/75261/lucro-presumido-tera-aumento-de-10-na-base-do-irpj-e-csll-em-2026/); [Lei 15.270/2025](https://www.planalto.gov.br/CCivil_03/_Ato2023-2026/2025/Lei/L15270.htm) |
| Crescimento e fundo | Crowd: 6 MWp em 2027, +25 % ao ano (~0,5 % do crowdfunding de 2025 no ano 1). Fundo: 12 MWp em 2029, +20 % ao ano. Múltiplos de valor de 8–12× | **Estimativa** |

**Limites desta análise.**

- A economia da usina é a do site e não foi auditada.
- Não há dados públicos de CAC, margem de EPC em 1–5 MWp nem O&M de minigeração.
- O enquadramento regulatório da verticalização (art. 36, XVII) e do fundo depende de parecer.
- Os números de mercado vêm de resumos de busca, porque a leitura direta das páginas foi bloqueada.
