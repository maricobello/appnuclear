# Estratégia para escalar a Aferi Capital — síntese

Data-base: 23/12/2026 · documento interno de decisão. **Não é material de oferta nem recomendação de
investimento.** Os números são projeções e cenários ilustrativos, dependem das premissas dos estudos
abaixo e não são garantidos. Os pontos regulatórios e tributários precisam de parecer de advogado e
contador antes de qualquer oferta.

Estudos de base:

- [`lucratividade.md`](lucratividade.md): economia por MWp, ponto de equilíbrio, Monte Carlo de 10 anos e
  comparação de modelos de negócio (simulação reproduzível em `lucratividade_sim.py`).
- [`mercado-e-escala.md`](mercado-e-escala.md): mercado, concorrentes no Brasil e lá fora, caminho
  regulatório, plano em fases, aquisição de clientes e cenários de saída.
- [`../tokenomics/`](../tokenomics/README.md): tokens, queima, recompra e parecer regulatório preliminar.

## O veredito

1. **Do jeito que está, não dá lucro.** Com 4 % de estruturação e 8 % da receita, cada MWp captado custa
   ~R$ 176 mil à plataforma, porque o custo de trazer cada investidor (CAC realista de R$ 400) come a taxa.
   O lucro acumulado em 10 anos é negativo em 99 % das simulações. No modelo puro de marketplace, crescer
   mais rápido aumenta o prejuízo.
2. **O valor existe, mas está na usina.** Uma usina vale R$ 1,2–1,7 mi por MWp acima do que custa. Quem
   desenvolve ou compra bem a usina fica com esse valor; a plataforma de distribuição, não.
3. **Crowdfunding solar sozinho fica pequeno no mundo inteiro.** Quem ficou grande (Energea, Brasol, Órigo)
   virou **gestora de ativos de energia com vários canais de capital**.
4. **O caminho com mais chance de dar muito dinheiro:** a Aferi vira **desenvolvedora/compradora e gestora de
   usinas solares**, com distribuição primeiro para pessoa física (que constrói histórico e marca) e depois
   para um fundo listado e investidores institucionais. O token é infraestrutura de transparência, não o
   modelo de negócio.

## O modelo recomendado

| Fonte de receita | Como | Peso no lucro do ano 10 (cenário base) |
|---|---|---|
| Margem do ativo | Desenvolver com integradores ou comprar usinas **já operando** com desconto (momento de comprador: R$ 10,2 bi de dívida em 21 grupos de GD) | ~80 % |
| Taxas do crowd | 5 % de estruturação, 8 % da receita, 15 % de performance acima de IPCA + 8 % | pagam a estrutura |
| Fundo listado (FII ou FI-Infra), a partir de 2029 | Compra usinas e cotas a preço de laudo independente; dá saída ao investidor do crowd | escala e receita recorrente |
| Coinvestimento de 3–5 % | Alinhamento com o investidor | complemento |

Para o investidor, a TIR projetada fica em **19,2 %** (16,7 % no estresse) contra CDI médio de ~10,7 %,
NTN-B a IPCA + 7,5 % e SNEL11 a ~14,4 % isento. O número sozinho não ganha o cliente. Ganham a
transparência verificável usina a usina, o ativo real e a liquidez progressiva (mural agora, fundo depois).

Resultado projetado da combinação (Monte Carlo): lucro no ano 10 de **R$ 19 mi no P50** (P10 R$ 0,1 mi,
P90 R$ 52 mi), equilíbrio em 2030, capital necessário de **~R$ 11 mi** (captar ~R$ 16 mi com folga).

## O plano em quatro fases (metas ilustrativas)

| Fase | Meta | Capital da empresa | Para passar de fase |
|---|---|---|---|
| **F0 · 1º sem. 2027** | 1–2 MWp; R$ 4–8 mi; 400–1.000 investidores | R$ 1,5–2,5 mi (fundador e anjos) | Parecer jurídico favorável; 1ª usina operando comprada com desconto e contrato com empresa; 1ª oferta bate 2/3 da meta em 90 dias |
| **F1 · até jun/2028** | 12–20 MWp; R$ 50–80 mi | Seed de R$ 8–15 mi + linha-ponte de R$ 10–30 mi | CAC ≤ R$ 250; ≥ 30 % dos investidores voltam; geração ≥ P90; 12 meses de distribuições em dia |
| **F2 · até dez/2029** | 60–100 MWp; ≥ 40 % fora da Res. 88 | Série A de R$ 30–60 mi + linha de R$ 100–200 mi | Gestora registrada (Res. CVM 21); fundo aprovado; histórico auditado de 24 meses |
| **F3 · até dez/2031** | 250–400 MWp; R$ 1,0–1,6 bi | Série B ou sócio estratégico | Fundo com liquidez e originação ≥ 100 MWp/ano com disciplina de preço |

**Cenário grande (ilustrativo):** ~1 GWp e R$ 4 bi sob gestão em 8–10 anos, R$ 100–130 mi de receita por
ano, empresa valendo **R$ 0,7–1,0 bi** pelos múltiplos de gestoras comparáveis. Com ~45 % de participação
após diluição, a fatia do fundador valeria R$ 300–450 mi. O cenário médio (250 MWp) vale R$ 100–200 mi.
O grande fica acima do P90 da simulação de varejo: depende de o fundo e o capital institucional darem certo.

**Plano B:** vender originação, diligência e dados (modelo P50/P90, relatório auditável) para fundos e
geradores, cobrando por MWp entregue.

## Os 5 próximos passos (próximos 90 dias)

1. **Parecer jurídico** sobre os pontos que podem travar o modelo: art. 36, XVII da Res. 88 (plataforma e
   sócios com no máximo 20 % do emissor antes da oferta), limite de R$ 80 mi de receita consolidada (art.
   2º, §2º), integralização em reais versus USDT e tributação da cota. A saída provável: primeiras ofertas
   numa plataforma já registrada, plataforma e gestora em empresas separadas, SPE do parceiro EPC com
   coinvestimento da Aferi de 5–10 %.
2. **Primeira usina:** comprar uma usina **já operando** (de preferência com direito adquirido da Lei
   14.300 até 2045), com contrato com empresa, não com assinante residencial (inadimplência média de 17 %
   ao mês em estudo com 88 mil unidades).
3. **Integralização via Pix** e o token como espelho do livro oficial na BNB Chain.
4. **Captar R$ 1,5–2,5 mi** com anjos para a F0, com a tese de gestora (não de marketplace).
5. **Medir o CAC desde o primeiro investidor**, com canais permitidos (conteúdo educativo e dados abertos,
   eventos locais, indicação dentro das regras, parcerias com cooperativas de crédito e bancos). Anúncio de
   oferta não pode mostrar TIR projetada (art. 11 da Res. 88).

## O que não fazer

- Prometer rentabilidade ou usar "valorização garantida", "últimas unidades".
- Token de plataforma com recompra, listagem em corretora ou DEX.
- Captar em USDT antes do parecer.
- Reinvestimento automático.
- Crescer comprando mídia com CAC acima de R$ 400: no modelo de marketplace isso só aumenta o prejuízo.
- Depender de assinante residencial.

## Riscos principais

CAC alto; Fio B e revisão da ANEEL depois de 2029 (receita −10 % leva a TIR a 18,1 %); abertura do mercado
livre em 2027–2028 pressionando o desconto ao assinante; trava do art. 36, XVII; concentração (5 das 7
usinas do catálogo na CEMIG); custo da dívida. Detalhes e mitigação nos dois estudos.
