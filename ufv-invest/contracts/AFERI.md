# Programa AFERI — regras e contratos

> **Nada aqui está à venda.** É código em desenvolvimento, publicado só numa rede de teste em que
> nenhum token tem valor. Os números de `config/aferi.json` são um exemplo de configuração. O deploy na
> rede principal recusa rodar sem o registro (ou a dispensa) da oferta na CVM e o parecer jurídico
> assinado. Ainda não houve auditoria externa.

Um único token (AFERI), emitido pela Aferi, com um cofre em USDT e cotas de usinas por trás. O cofre diz
quanto vale cada token:

```
VPT = (USDT em caixa + cotas de usinas a custo amortizado + receita creditada) ÷ tokens em circulação
```

## Contratos (`src/aferi/`)

| Contrato | O que faz |
|---|---|
| `AferiToken` | O token. Teto fixo de emissão, contado sobre tudo que já foi emitido (o queimado não volta). Só circula entre carteiras com cadastro (KYC). |
| `PioneerBonus` | Parte do token: pontos de quem comprou na primeira rodada e o bônus em USDT que eles recebem. |
| `AferiVault` | O cofre: caixas, usinas, VPT, resgate e taxa de desempenho. |
| `AferiSale` | As rodadas: preço, meta mínima, desistência, entrega ou devolução. |
| `AferiRevenueRouter` | Reparte a receita de cada usina: donos das cotas, taxa da Aferi e, de dentro da taxa, o bônus pioneiro. |
| `AferiFounderLock` | Trava dos tokens de desempenho do fundador: cada emissão é um lote com prazo próprio. |

Nenhum tem proxy nem função de atualização: as regras gravadas na publicação não mudam.

## O que não pode acontecer

1. **Venda não dilui.** Cada token emitido deixa no cofre exatamente o VPT do dia, arredondado a favor do
   cofre. Ninguém ganha nem perde porque outra pessoa comprou.
2. **Dinheiro de comprador não paga quem já estava dentro.** O cofre tem dois caixas. `capital` (o que os
   compradores pagaram) só compra cotas de usinas. `energy` (a receita das usinas) paga os resgates e, no
   que sobra, compra mais usinas. Os testes incluem três anos sem nenhum comprador novo, com receita e
   resgates funcionando todo mês.
3. **O dinheiro do cofre não tem caminho até a Aferi.** Só sai para a oferta de uma usina aprovada, pelo
   preço de qualquer investidor, ou para quem resgata.
4. **O teto não estica.** Sobra de rodada que valeu é cancelada para sempre.
5. **O fundador não recebe token de graça.** Só pela taxa de desempenho, sobre o que o cofre render acima
   de um piso anual, e cada lote fica travado.

## Rodadas

- O preço é o VPT do dia da abertura mais o ágio da rodada, igual para todos do começo ao fim. O ágio é
  receita da Aferi. Se o VPT sobe durante a rodada, a diferença sai do ágio.
- O dinheiro fica retido no contrato. Cada compra tem o seu prazo de desistência, com devolução integral.
- A rodada tem meta mínima. Fechada abaixo dela, tudo é devolvido; a mesma rodada pode ser oferecida de
  novo depois do intervalo. Fechada com a meta, os tokens são entregues depois do último prazo de
  desistência.
- Cada rodada só abre se o cofre já alcançou o VPT que ela exige. Quem chega depois paga mais porque o
  cofre vale mais e porque o ágio é maior, não para remunerar quem chegou antes.
- Se ninguém concluir uma compra em 30 dias depois do fim da rodada, o comprador pede tudo de volta.

## Bônus pioneiro

Quem compra na primeira rodada ganha 1 ponto por token. Por um prazo fixo, uma parte da taxa da Aferi
sobre a receita das usinas é repartida entre os pontos. O bônus sai da Aferi, nunca do cofre. Quem vende
ou resgata perde os pontos correspondentes; quem compra de um pioneiro não os recebe.

## Resgate

Nasce fechado. O administrador o abre uma única vez, sem volta, com o hash do parecer jurídico. Paga o VPT
menos a taxa de saída (que fica no cofre), limitado à energia em caixa e a uma parcela dos tokens por
janela. Só a pausa de emergência, com duração e repetição limitadas, o interrompe.

## Papéis

| Papel | Pode | Não pode |
|---|---|---|
| Administrador (Safe) | Aprovar ofertas (com atraso público), abrir o resgate, distribuir papéis, pausar compras novas, recuperar carteira perdida | Mudar regras, mexer nos caixas, alcançar a trava, impedir desistência ou devolução |
| Gestor | Abrir e fechar rodadas na ordem, comprar cotas de ofertas já aprovadas, dentro dos limites | Mudar preço, quantidade ou meta |
| Auditor (terceiro) | Reduzir o valor de uma usina com relatório, pausar o resgate | Aumentar valor acima do custo |
| Operador | Repassar a receita das usinas | Mudar a repartição |

Quem administra ainda tem poder de causar dano: aprovar uma oferta falsa, por exemplo. O atraso da
aprovação, o limite por usina e a conferência de que a usina é emitida pela própria oferta reduzem o risco,
não o eliminam. O USDT tem emissor, que pode congelar endereços.

## Testes

```bash
npm test                      # tudo, incluindo ações aleatórias contra as propriedades acima
npm run test:mutacoes         # apaga uma regra por vez e confere que algum teste reclama
FC_RUNS=500 npx hardhat test test/aferi/Program.invariants.test.ts   # busca longa
```

## Publicação

```bash
npm run deploy:testnet && npm run deploy:aferi:testnet      # BSC testnet, com relógio acelerado
npm run deploy:aferi:mainnet                                # recusa sem CVM, parecer e prazos da lei
```

As regras ficam em `config/aferi.json`. O bloco `testnet` traz só o que muda na rede de teste: 1 dia vale
1 mês, os prazos são curtos e a entrega começa assim que a meta é atingida.
