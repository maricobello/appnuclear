# Segurança dos contratos — Aferi Capital (UFV Invest)

Relatório da **auditoria interna nº 2** (dezembro/2026) dos contratos de produção, feita pelo squad de
tokenização e investimento. Complementa a auditoria anterior (achados M-01…M-04, L-01, I-03, todos
corrigidos — ver [README › Correções da auditoria independente](README.md#correções-da-auditoria-independente)).

> ⚠ **Isto não substitui uma auditoria externa.** Uma revisão feita pelo próprio time tem pontos
> cegos. Antes de captar recursos reais na mainnet, siga as [recomendações](#recomendações-para-a-mainnet).

## Sumário

1. [Escopo](#escopo)
2. [Metodologia e ferramentas](#metodologia-e-ferramentas)
3. [Resumo dos achados](#resumo-dos-achados)
4. [Achados em detalhe](#achados-em-detalhe)
5. [Checklist verificada (o que foi atacado e não funcionou)](#checklist-verificada)
6. [Invariantes testados](#invariantes-testados)
7. [Slither](#slither)
8. [Testes, cobertura e gás](#testes-cobertura-e-gás)
9. [Riscos residuais e pressupostos de confiança](#riscos-residuais-e-pressupostos-de-confiança)
10. [Recomendações para a mainnet](#recomendações-para-a-mainnet)
11. [Como reportar uma vulnerabilidade](#como-reportar-uma-vulnerabilidade)

## Escopo

| Arquivo | Linhas | Observação |
|---|---|---|
| `src/IdentityRegistry.sol` | ~116 | KYC on-chain (carteira → país, validade), `COMPLIANCE_ROLE` |
| `src/UFVPlantToken.sol` | ~450 | ERC-20 restrito a KYC, receita "magnified" 2^128, ERC-1643, `recover`, `rescueTokens` |
| `src/UFVOffering.sol` | ~590 | oferta primária com escrow, tranches, desistência, finalize/settle/cancel/refund |
| `src/interfaces/*` | — | interfaces usadas entre os contratos |

O programa do token AFERI (`src/aferi/*`) é posterior a esta revisão. As regras, o pior caso de cada papel
e os limites conhecidos estão em [AFERI.md](AFERI.md); ele ainda não passou por auditoria externa.

Fora do escopo (lidos só para contexto): `src/testnet/MockUSDT.sol` (somente testnet), `src/mocks/*`
(somente testes), scripts de deploy/admin (revisados só nos pontos que afetam a segurança on-chain).

Versões: Solidity **0.8.28** (pragma fixo, solcjs), OpenZeppelin Contracts **5.6.1**, otimizador 200
runs, EVM `cancun`. Base: commit `42f3c47` do branch `claude/modest-hypatia-xq9i4r`.

## Metodologia e ferramentas

1. **Revisão manual linha a linha** guiada pelas checklists de referência:
   - [SWC Registry](https://swcregistry.io/) (SWC-101 overflow, 104 retorno não checado, 107 reentrância,
     113/128 DoS, 114 front-running/approve, 115 tx.origin, 116 timestamp, 120 aleatoriedade, 123 requisitos…);
   - Trail of Bits — *building-secure-contracts* (guia de tokens ERC-20 "estranhos", propriedades de token,
     não-padrão de retorno, fee-on-transfer, blocklist, pausas do emissor);
   - Consensys Diligence — *Smart Contract Best Practices* (CEI, pull-over-push, controle de acesso,
     eventos, upgradabilidade);
   - Solodit (achados públicos de distribuidores de dividendos "magnified", vesting/escrow e ofertas
     com janela de desistência: arredondamento, correção na transferência, JIT, overflow de cursor/lote).
2. **Análise estática** com Slither 0.11.6 (seção [Slither](#slither)).
3. **Testes de propriedade baseados em modelo** com fast-check 4.11 + Hardhat
   (`test/Invariants.test.ts`): o teste reimplementa em TypeScript a máquina de estados da oferta e a
   matemática da receita **bit a bit** e, a cada ação aleatória, exige que o contrato (a) tenha
   sucesso ou reverta exatamente quando o modelo prevê e (b) termine no mesmo estado. Isto já
   encontrou o achado **A2-L01** sozinho, na 5ª execução.
4. **Testes de regressão/PoC** para cada achado (`test/Audit.test.ts`, bloco "Auditoria 2").
5. Ataques simulados com tokens maliciosos (`src/mocks`: reentrante estilo ERC-777, fee-on-transfer,
   blocklist estilo USDT) e transações no mesmo bloco (bundle privado) para front-running.

## Resumo dos achados

| ID | Severidade | Contrato | Título | Status |
|---|---|---|---|---|
| A2-L01 | Baixo | UFVOffering | `settle(type(uint256).max)` após lote parcial reverte por overflow em `cursor + maxInvestors` | **Corrigido** |
| A2-L02 | Baixo | UFVOffering | `uint128(cotas)` trunca em silêncio se `hardCapCotas ≥ 2^128` | **Corrigido** |
| A2-L03 | Baixo | UFVPlantToken | `recover` de carteira comprometida pode sofrer front-running (`claim`/`transfer` do ladrão) | **Mitigado** (procedimento + teste) |
| A2-I01 | Informativo | UFVPlantToken | Receita atribuída a quem detém a cota no bloco do `distribute` (aquisição "just-in-time") | Aceito |
| A2-I02 | Informativo | UFVPlantToken | `transferFrom` não exige KYC do *spender* (operador) | Aceito |
| A2-I03 | Informativo | UFVPlantToken | Corrida do `approve` ERC-20 (SWC-114) | Aceito |
| A2-I04 | Informativo | UFVPlantToken | `distribute` faz a chamada externa antes de atualizar o estado | Aceito |
| A2-I05 | Informativo | UFVPlantToken | Limite teórico de receita acumulada (2^127 unidades) | Aceito |
| A2-I06 | Informativo | UFVPlantToken | Poeira e receita não sacada ficam no contrato para sempre | Aceito |
| A2-I07 | Informativo | deploy | `EXTRA_COMPLIANCE_ADDRESSES` (relayer de KYC, chave quente) não é bloqueado na mainnet | Recomendação |
| A2-I08 | Informativo | todos | Poderes administrativos e de compliance (centralização) | Aceito / documentado |
| A2-I09 | Informativo | todos | Token de pagamento custodial (BSC-USD): blocklist, pausa, upgrade, taxa futura | Aceito |
| A2-I10 | Informativo | todos | Contratos imutáveis: correção pós-liquidação exige migração | Aceito |
| A2-I11 | Informativo | UFVOffering / Token | Listas sem limite (`_investors`, `_documentNames`) | Aceito |
| A2-I12 | Informativo | todos | Dependência de `block.timestamp` | Aceito |

Nenhum achado **Crítico, Alto ou Médio** nesta rodada. **A ABI não mudou** (nenhuma assinatura de
função, evento ou erro foi alterada, adicionada ou removida; `InvalidConfig(string)` já existia).

## Achados em detalhe

### A2-L01 — `settle` com `maxInvestors` enorme estoura após um lote parcial (Baixo, corrigido)

`settle(maxInvestors)` calculava `end = settleCursor + maxInvestors` com aritmética checada. Com
`settleCursor > 0` (algum lote já processado) e `maxInvestors = type(uint256).max` — o idioma comum
de integrações/scripts/Safe para "liquide tudo o que falta" —, a soma estoura e a chamada reverte com
`panic 0x11`.

- **Impacto:** negação de serviço da chamada (não de fundos): a entrega das cotas continua possível
  com um `maxInvestors` menor e por `claimTokens`. Mas um bot/keeper ou lote da Safe preparado com o
  valor máximo travaria até alguém perceber.
- **Como foi achado:** pelo teste de propriedade, sem nenhuma dica (contraexemplo: `settle(1)` → … → `settle(2^256−1)`).
- **Correção:** `n = min(maxInvestors, length − cursor)`; `end = cursor + n` (nunca estoura, pois `cursor ≤ length`).
- **Regressão:** `Audit.test.ts › A2-L01` (falhava antes com panic 0x11) e a propriedade do ciclo de vida.

### A2-L02 — truncamento de `uint128` na tranche (Baixo, corrigido)

`commit` grava cada aporte em `Tranche{uint64 committedAt; uint128 cotas}` com `uint128(cotas)`. O
construtor só limitava `hardCapCotas ≤ token.maxSupply()` e `hardCap × preço` sem overflow — com preço
de 1 unidade, `hardCapCotas` podia passar de `2^128`. Um aporte ≥ `2^128` cotas seria registrado com
as cotas truncadas: `Σ tranches ≠ posição`, `withdraw` devolveria menos que o devido (ou reverteria) e
`withdrawableOf/tranchesOf` mentiriam.

- **Impacto:** só com configuração absurda (> 3,4·10^38 cotas), mas é exatamente o tipo de conversão
  de tipos que precisa ser impossível por construção.
- **Correção:** `if (cfg.hardCapCotas > type(uint128).max) revert InvalidConfig("hardCap")`; como
  todo aporte é ≤ hardcap, a conversão passa a ser sempre segura (comentado no código).
- **Regressão:** `Audit.test.ts › A2-L02` (antes o deploy passava).

### A2-L03 — front-running do `recover` por quem tem a chave roubada (Baixo, mitigado)

`recover(perdida, nova)` move saldo e receita pendente. Se a carteira "perdida" foi **comprometida**
(e não só perdida), o ladrão que observar a transação no mempool pode, no mesmo bloco e antes dela,
chamar `claim()` (a carteira ainda tem KYC) ou `transfer` para outra carteira com KYC que controle.

- **Mitigação (procedimento operacional, testado):** `pause()` (PAUSER/guardian) → `recover()` (ignora a
  pausa por desenho) → `unpause()`. Durante a pausa, `claim`/`transfer` revertem; o `recover` não.
  Melhor ainda, o compliance chama `removeInvestor(perdida)` antes. Em mainnet, enviar o `recover`
  por RPC privado (ex.: bloXroute/48 Club na BSC) reduz a exposição.
- **Prova:** `Audit.test.ts › A2-L03` reproduz o ataque num bundle de mesmo bloco e mostra que o
  procedimento o impede.
- Não alteramos o código para não mudar a semântica de `recover` (exigida para valores mobiliários).
  Desde dezembro de 2026 ele recusa contratos: só carteiras de pessoas podem ser recuperadas.

### A2-I01 — receita "just-in-time" (Informativo, aceito)

`distribute` credita a receita a quem detém a cota naquele bloco (não há snapshot por período). Um
investidor com KYC que veja a transação de distribuição pode comprar cotas de outro (OTC) antes e
devolvê-las depois. Na prática é limitado: transferências exigem KYC nas duas pontas e não há AMM
(um pool só funcionaria se o compliance o cadastrasse). **Recomendação:** nunca cadastrar pools/AMMs
no `IdentityRegistry`; distribuir em datas previsíveis; para v2, considerar distribuição por snapshot.

### A2-I02 — `transferFrom` não exige KYC do operador (Informativo, aceito)

O `_update` exige KYC de `from` e `to`; o `msg.sender` de `transferFrom` só precisa de allowance. É a
semântica do ERC-3643 (agentes) e permite custodiantes/escrows; **as cotas nunca chegam a carteira sem
KYC** (verificado pela propriedade). Se a área jurídica exigir, uma v2 pode checar o operador.

### A2-I03 — corrida do `approve` (SWC-114) (Informativo, aceito)

Padrão ERC-20 (OZ 5 não tem `increaseAllowance`). O front deve zerar a allowance antes de trocar um
valor não nulo por outro, ou usar valores exatos por operação.

### A2-I04 — `distribute` interage antes dos efeitos (Informativo, aceito)

Para conferir o valor recebido (rejeitar fee-on-transfer), o contrato chama `transferFrom` antes de
atualizar `magnifiedRevenuePerShare`. Protegido por `nonReentrant`, só o `DISTRIBUTOR_ROLE` chama, e uma
reentrada "somente leitura" veria o estado pré-distribuição (consistente). Testado com token reentrante.

### A2-I05 — limite teórico da receita acumulada (Informativo, aceito)

`mRPS × saldo` e `mRPS × valor` passam por `SafeCast.toInt256`; com `Σ distribuído ≥ 2^127` unidades
(≈ 1,7·10^20 USDT de 18 casas) transferências e saques reverteriam. Inalcançável na prática; cada
`distribute` também é limitado a `< 2^128` unidades (`amount × 2^128`).

### A2-I06 — poeira e receita não sacada (Informativo, aceito)

O arredondamento é sempre para baixo: `Σ sacado + Σ sacável ≤ distribuído`, com poeira ≤ 1 unidade
mínima por titular. A poeira e a receita de quem nunca renova o KYC ficam no contrato; `rescueTokens`
não as alcança por desenho (só o excedente acima de `totalDistributed − totalClaimed`).

### A2-I07 — relayer de KYC na mainnet (Informativo, recomendação)

`EXTRA_COMPLIANCE_ADDRESSES` concede `COMPLIANCE_ROLE` a carteiras extras (o relayer do site, chave
derivada do `SESSION_SECRET` no servidor web). O relayer só opera na testnet (o código do site recusa
outra rede), mas o script de deploy não recusa a variável na mainnet. **Recomendação:** nunca definir na
mainnet; se definida por engano, revogar imediatamente (`revokeRole(COMPLIANCE_ROLE, …)` pela Safe).

### A2-I08 — centralização (Informativo, documentado)

`DEFAULT_ADMIN_ROLE` (Safe) pode `recover`, `cancel` (antes de finalizar: reembolsa todos, não
desvia fundos), conceder/revogar papéis (exceto `MINTER_ROLE`, imutável) e reduzir o atraso de troca de
admin (com o próprio atraso). `PAUSER_ROLE` pode reter receita e transferências indefinidamente (nunca
desistência/reembolso/entrega). `COMPLIANCE_ROLE` pode congelar na prática (remover KYC) ou habilitar
carteiras. Nenhum papel saca o escrow nem a receita reservada. Ver [riscos residuais](#riscos-residuais-e-pressupostos-de-confiança).

### A2-I09 — token de pagamento custodial (Informativo, aceito)

O BSC-USD (Binance-Peg) é controlado pelo emissor: pode bloquear endereços (tesouraria → `finalize`
impossível → após `finalizeDeadline()` a oferta vira `Failed` e reembolsa: L-01), pausar ou mudar a
implementação. Entrada com taxa é rejeitada (`TransferAmountMismatch`); uma taxa futura nas **saídas**
reduziria o que o investidor recebe, sem tornar o contrato insolvente. `SafeERC20` cobre tokens que
não retornam `bool`.

### A2-I10 — imutabilidade (Informativo, aceito)

Sem proxy (decisão deliberada: mais simples de confiar). Um bug no token descoberto após a liquidação
exige implantar outro token e migrar saldos a partir de um snapshot (pausar, ler eventos/saldos,
reemitir). Manter esse plano de contingência escrito antes do lançamento.

### A2-I11 — listas sem limite (Informativo, aceito)

`_investors` cresce com cada endereço que aporta (inclusive quem desistiu); `settle` é em lotes com
cursor e `claimTokens` é individual, então não há DoS. `_documentNames` só cresce pela Safe;
`getAllDocuments()` é `view`.

### A2-I12 — `block.timestamp` (Informativo, aceito)

Janelas de dias; validadores da BSC só deslocam segundos. As fronteiras (`endTime`, janela de cada
tranche, `withdrawalsCloseAt`, carência, `finalizeDeadline`) são exploradas ± 2 s pela propriedade.

## Checklist verificada

| Tema | Resultado |
|---|---|
| Reentrância (mesma função, cross-function, cross-contract, read-only, via ERC-20 com hook) | `nonReentrant` em toda função que move fundos; CEI em `commit/withdraw/refund/claim/settle/claimTokens/finalize`; testes com `ReentrantERC20` em `commit`, `withdraw`, `refund`, `finalize`, `claim`, `distribute`. Sem achados. |
| Arredondamento e conservação | `mRPS` acumulado = `⌊D·2^128/S⌋` (resto carregado); `Σ contas magnified = D·2^128 − resto ≤ D·2^128` ⇒ `Σ ⌊·⌋ ≤ D`. Transferências e `recover` preservam a soma das correções. Verificado bit a bit pela propriedade e contra o modelo racional (nunca acima da parte pró-rata, ≤ 1 unidade abaixo). |
| Doação / inflação | Contabilidade não usa `balanceOf` (só para conferir recebimento e o excedente do `rescueTokens`); doações viram excedente resgatável e não alteram preço, receita nem reembolsos (propriedade com doações aleatórias). Não há "primeiro depositante". |
| Front-running / MEV na oferta | Hardcap por ordem de chegada entre carteiras KYC; reciclagem do hardcap corrigida (M-01); encerramento antecipado limitado a `endTime + janela`; `finalize/settle/refundFor` sem vantagem para quem chega primeiro; JIT de receita (A2-I01); `recover` (A2-L03). |
| Carteiras sem KYC | Toda transferência exige KYC vigente nas duas pontas (inclusive valor 0); emissão só para quem aportou com KYC; `recover` só para carteira verificada. Propriedade: carteiras que nunca tiveram KYC nunca têm cotas. |
| Congelamento / recuperação | Sem congelamento parcial; "congelamento" = remover KYC; `recover` move saldo + receita pendente e preserva o histórico sacado (A2-L03 para o procedimento). |
| DoS por loops/listas | `settle` em lotes; `withdraw` só percorre tranches do próprio investidor; mint não chama hooks nem checa KYC, então nenhum investidor trava o lote. A2-L01 corrigido. |
| Controle de acesso / escalada | `AccessControlDefaultAdminRules` (2 etapas, 2 dias); `MINTER_ROLE` administrado por papel que ninguém tem; `DOCUMENT_ROLE` só da Safe; compliance sem papel nos tokens. Testes de acesso em todas as funções privilegiadas. |
| Pausabilidade | Oferta: só `commit`. Token: transferências, `distribute`, `claim` (não `mint`, não `recover`). Desistência, reembolso e entrega nunca pausam. |
| Eventos | Toda mudança de estado emite evento (inclusive `MinterSet`, `MintingFinished`, `WalletRecovered`, `TokensRescued`, `SettlementCompleted`, eventos de papéis/admin do OZ). |
| Fee-on-transfer / sem `bool` | `SafeERC20` em tudo; valor recebido conferido em `commit` e `distribute`. |
| Overflow / conversões | 0.8 checado; `SafeCast` na receita; `uint64(block.timestamp)` seguro até 2^64 s; `uint128(cotas)` seguro por construção (A2-L02). |
| Timestamps | A2-I12. |
| Outros (SWC) | Sem `tx.origin`, `delegatecall`, `selfdestruct`, assembly, aleatoriedade, assinaturas/permit, proxies; pragma fixo. |

## Invariantes testados

`test/Invariants.test.ts` (fast-check, baseado em modelo; 3 configurações de oferta: caps pequenos,
bordas — preço 1 wei, mínimo 1, janela 0 — e números grandes — supply 2^64, janela de 30 dias).
Após **cada** ação:

**Oferta**
- o contrato tem sucesso/reverte exatamente quando o modelo prevê (estado, KYC, pausa, mínimo,
  teto por investidor, hardcap, janela por tranche, carência do finalize, papel);
- `Σ pago = totalRaised`, `Σ cotas = cotasSold ≤ hardCap`, `pago = cotas × preço`,
  `Σ tranches = posição`, `posição ≤ maxCotasPerInvestor`, `investorCount` coerente, `state()` igual ao modelo;
- **o escrow sempre cobre os reembolsos:** saldo de USDT da oferta = `totalRaised` + excedente doado
  (antes de finalizar) e = excedente depois;
- a tesouraria recebe exatamente o captado, uma vez;
- **supply nunca excede o total de cotas:** `totalSupply = cotasDelivered ≤ cotasSold ≤ maxSupply`;
- no fim: oferta que falhou/foi cancelada devolve **100 %** a cada investidor; oferta finalizada entrega
  a cada um exatamente as suas cotas e cobra exatamente `cotas × preço`.

**Receita / token**
- saldos, `claimed`, `claimable`, `magnifiedRevenuePerShare`, `totalDistributed/totalClaimed` iguais
  ao modelo bit a bit; `Σ saldos = totalSupply`;
- **`Σ sacado + Σ sacável + poeira = distribuído`**, `0 ≤ poeira ≤ nº de contas`;
- **ninguém recebe mais que a sua parte pró-rata** (modelo racional exato), e no máximo 1 unidade a menos;
- saldo de USDT do token = `distribuído − sacado + excedente` (receita reservada intocável por `rescueTokens`);
- **carteiras sem KYC nunca recebem cotas** (transferência/`transferFrom`/`recover` para elas revertem);
- no fim, todos renovam o KYC e sacam: sobra só a poeira (≤ nº de contas).

Execução padrão: 30 + 30 execuções (≈ 45–60 s). Estresse/reprodução:
`FC_RUNS=500 FC_SEED=123 npx hardhat test test/Invariants.test.ts` (`FC_STATS=true` mostra quantas
ações de cada tipo tiveram sucesso/revert; `FC_SHRINK=true` ativa a redução do contraexemplo).

Também continuam valendo os fuzz determinísticos anteriores (`Revenue.test.ts`, `UFVOffering.test.ts`).

## Slither

`slither . --compile-force-framework hardhat --hardhat-ignore-compile --filter-paths "node_modules|src/mocks"`
(Slither 0.11.6 instalado via `pip`; usa o build-info do Hardhat compilado com o solcjs local, então
não precisa baixar o `solc` — `npx hardhat compile --force` antes). Resultado após as correções:
**0 alto / 0 médio / 0 baixo**; 16 informativos/otimização (102 detectores, 32 contratos analisados), todos tratados:

| Detector | Ocorrências | Tratamento |
|---|---|---|
| `timestamp` | `isVerified`, `_setInvestor`, `state`, `withdrawableOf`, `tranchesOf`, `withdraw`, `finalize`, construtor da oferta, `MockUSDT` | Falso positivo aceito (A2-I12). |
| `calls-loop` | `settle` → `token.mint` | Aceito: token confiável e imutável, mint sem hooks/KYC, lotes limitados (A2-L01 corrigido). |
| `incorrect-equality` | `cotas == 0` em `withdrawableOf`/`tranchesOf`; sentinela no `MockUSDT` | Falso positivo: igualdade com zero de contador interno, não com saldo manipulável. |
| `cyclomatic-complexity` | construtor da oferta | Aceito: validações lineares de configuração. |
| `naming-convention` | `IUFVPlantToken.MINTER_ROLE()` | Aceito: segue o padrão do OpenZeppelin. |

## Testes, cobertura e gás

Ambiente: Hardhat 2 in-process (rede local; RPCs da BSC não são acessíveis do CI), Node 22.

| Verificação | Resultado |
|---|---|
| `npx hardhat test` | **142 passando** (137 anteriores + 3 de regressão "Auditoria 2" + 2 propriedades fast-check), ~1 min 25 s |
| Estresse da propriedade | sementes 1–5 × (80 + 80) execuções = 800 sequências aleatórias, 0 falhas (após a correção de A2-L01) |
| `npx tsc --noEmit` | ok |
| ABI | idêntica: `export-abi.ts` regerado em arquivo temporário e comparado byte a byte com `web/src/lib/web3/abi.ts` |
| `npm run coverage` (`FC_RUNS=10`) | `IdentityRegistry` 100 % stmts/branches/funcs/linhas; `UFVOffering` 100 % stmts/funcs/linhas, **93,96 % branches**; `UFVPlantToken` 100 % stmts/funcs/linhas, **98,04 % branches** |

Os ramos não cobertos da oferta são checagens de defesa em profundidade do `finalize`
(`OfferingNotMinter`/`TokenMintingFinished`/`TokenSupplyInsufficient` com o emissor já imutável).

Gás (`REPORT_GAS=true`, suíte sem a propriedade fast-check para não distorcer as médias; média / máx.):

| Função | Média | Máx. |
|---|---|---|
| `commit` | 258 877 | 346 168 (1º aporte, cria a tranche) |
| `withdraw` | 92 124 | 113 675 |
| `refund` / `refundFor` | 63 862 / 65 550 | 65 185 / 69 980 |
| `finalize` | 79 527 | 79 617 |
| `claimTokens` | 106 280 | 119 357 |
| `settle` | 173 634 | 351 422 (lote) |
| `distribute` | 87 158 | 159 797 |
| `claim` | 86 330 | 119 904 |
| `transfer` | 61 154 | 109 858 |
| `recover` | 78 695 | 109 549 |
| Deploy | registry 1 195 557 · token ~3 046 633 · oferta ~3 233 478 | |

A correção de A2-L01 não alterou o gás de forma mensurável; a de A2-L02 só acrescenta uma comparação no construtor.

## Riscos residuais e pressupostos de confiança

- **Admin (Safe)**: `recover` é poder de custódia; `cancel` antes de finalizar; troca de papéis. Mitigar
  com timelock e monitoramento (abaixo).
- **Compliance (backend de KYC)**: chave quente que decide quem transfere/aporta/saca; comprometida,
  congela investidores ou habilita carteiras do atacante (que ainda precisariam da chave de um
  investidor para receber cotas). Monitorar `InvestorSet/InvestorRemoved` e revogar rápido.
- **Pauser**: retém receita/transferências enquanto pausado (nunca desistência/reembolso/entrega).
- **Token de pagamento** de terceiros (A2-I09) e **imutabilidade** (A2-I10).
- **Uma carteira = uma identidade**: limites por investidor dependem do KYC aprovar uma carteira por CPF/CNPJ.
- **Desistência pode derrubar a oferta** para `Failed` depois do fim (direito do investidor — CVM 88).
- Limitações já listadas no README (cotas não vendidas não existem, quem desiste não reaporta, etc.).

## Recomendações para a mainnet

1. **Safe multisig** (≥ 3 de 5, signatários independentes, hardware wallets) como `DEFAULT_ADMIN_ROLE`
   de todos os contratos, `DOCUMENT_ROLE` e tesouraria; `DISTRIBUTOR_ROLE` numa Safe separada da SPE.
2. **Timelock** (`TimelockController`, 48 h) entre a Safe e os papéis administrativos que não precisam
   de reação rápida (`recover`, `grantRole`, `cancel`); `PAUSER_ROLE` com um guardian 1-de-N para emergências.
3. **Auditoria externa independente** (OpenZeppelin, Trail of Bits, Consensys Diligence, Spearbit/Cantina
   ou concurso Code4rena/Sherlock) sobre o commit congelado; publicar o relatório e o hash via `setDocument`.
4. **Bug bounty** (ex.: Immunefi) após o lançamento, com escopo e recompensas proporcionais ao TVL.
5. **Monitoramento on-chain** (OpenZeppelin Defender Monitor, Forta, Tenderly Alerts ou equivalente) com
   alertas para: `RoleGranted/RoleRevoked`, `DefaultAdminTransferScheduled`, `DefaultAdminDelayChangeScheduled`,
   `WalletRecovered`, `Paused/Unpaused`, `TokensRescued`, `OfferingCancelled`, `OfferingFinalized`,
   `InvestorSet/InvestorRemoved` em volume anormal, `RevenueDistributed` fora do calendário, e saldo de
   USDT da oferta/token abaixo de `totalRaised` / `totalDistributed − totalClaimed` (invariante de solvência).
6. **Procedimento de `recover`** (A2-L03): remover a carteira do cadastro → pausar → recover → despausar,
   por RPC privado, após verificação de identidade documentada.
7. **Nunca** definir `EXTRA_COMPLIANCE_ADDRESSES` na mainnet (A2-I07); chaves de compliance em HSM/KMS.
8. Rodar a propriedade com muitas execuções antes de cada release
   (`FC_RUNS=1000`), Slither no CI e, idealmente, Echidna/Medusa com os mesmos invariantes e
   verificação formal da matemática da receita (Certora/Halmos).
9. Plano de contingência escrito para migração de token (A2-I10) e para bloqueio da tesouraria pelo
   emissor do USDT (L-01: reembolso após `finalizeDeadline()`).

## Como reportar uma vulnerabilidade

Não abra issue pública. Envie os detalhes (contrato, passos, impacto, PoC) ao time de segurança da
Aferi Capital pelo canal privado indicado no site; responderemos em até 72 h e combinaremos a divulgação
coordenada. Após o lançamento, o programa de bug bounty terá prioridade sobre este canal.
