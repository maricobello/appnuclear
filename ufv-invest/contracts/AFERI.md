# Programa AFERI — regras e contratos

> **Nada aqui está à venda.** É código em desenvolvimento, publicado só numa rede de teste em que
> nenhum token tem valor. Os números de `config/aferi.json` são um exemplo de configuração. O deploy na
> rede principal recusa rodar sem o registro (ou a dispensa) da oferta na CVM e o parecer jurídico
> assinado. Ainda não houve auditoria externa.

Um único token (AFERI), emitido pela Aferi, com um cofre em USDT e cotas de usinas por trás. O cofre diz
quanto vale cada token:

```
VPT = (USDT em caixa + cotas de usinas a custo amortizado + receita creditada)
      ÷ (tokens em circulação + tokens de desempenho já devidos ao fundador)
```

## Contratos (`src/aferi/`)

| Contrato | O que faz |
|---|---|
| `AferiToken` | O token. Teto fixo de emissão, contado sobre tudo que já foi emitido (o queimado não volta). Só circula entre carteiras com cadastro (KYC). |
| `PioneerBonus` | Parte do token: pontos de quem comprou na primeira faixa de preço e o bônus em USDT que eles recebem. |
| `AferiVault` | O cofre: caixas, usinas, VPT, resgate e taxa de desempenho. |
| `AferiSale` | A venda: tabela de faixas, tamanho e preço de cada rodada, meta mínima, desistência, entrega ou devolução. |
| `AferiRevenueRouter` | Reparte a receita de cada usina: donos das cotas, taxa da Aferi e, de dentro da taxa, o bônus pioneiro. |
| `AferiFounderLock` | Trava dos tokens de desempenho do fundador: cada emissão é um lote com prazo próprio. |

Nenhum tem proxy nem função de atualização: as regras gravadas na publicação não mudam.

## O que não pode acontecer

1. **Venda não dilui.** Cada token emitido deixa no cofre exatamente o VPT do dia, arredondado a favor do
   cofre. Ninguém ganha nem perde porque outra pessoa comprou.
2. **Dinheiro de comprador não paga quem já estava dentro.** O cofre tem dois caixas. `capital` (o que os
   compradores pagaram) só compra cotas de usinas. `energy` (a receita depositada pelas usinas) paga os
   resgates e, no que sobra, compra mais usinas. Os testes incluem três anos sem nenhum comprador novo, com
   receita e resgates funcionando todo mês.
3. **O dinheiro do cofre só tem duas saídas:** a oferta de uma usina aprovada, pelo preço de qualquer
   investidor, e quem resgata.
4. **O teto não estica.** Sobra de rodada que valeu é cancelada para sempre.
5. **O fundador não recebe token de graça.** Só pela taxa de desempenho, sobre o que o cofre render acima
   de um piso anual, e cada lote fica travado. O VPT já desconta essa taxa antes de os tokens nascerem:
   apurá-la não muda o valor do token de ninguém.

O que o contrato **não** consegue garantir sozinho:

- Quando a oferta de uma usina é concluída, o dinheiro vai para a tesouraria daquela usina, como o de
  qualquer investidor. Que ele vire painel e obra é obrigação da empresa, conferida fora da rede.
- Que a receita depositada veio mesmo de energia vendida. O contrato vê o depósito, não o medidor. Por isso
  a auditoria independente das usinas.

## Faixas e rodadas

**Faixa** é uma linha da tabela de preços: quantidade de tokens, ágio e o VPT que o cofre precisa ter
alcançado. A tabela é gravada na publicação e vendida na ordem. **Rodada** é cada oferta feita ao público, com
tokens da faixa atual.

- A rodada oferece a faixa inteira ou um pedaço, no tamanho da procura. Nem o pedaço nem o que fica na faixa
  podem ser menores que `minOfferBps` dela. O contrato não muda depois de publicado: se cada faixa tivesse de
  ser vendida de uma vez, a primeira maior que a procura nunca bateria a meta e travaria a tabela.
- O preço é o VPT do dia da abertura mais o ágio da faixa, igual para todos do começo ao fim da rodada. O ágio
  é receita da Aferi. Se o VPT sobe durante a rodada, a diferença sai do ágio.
- O dinheiro fica retido no contrato. Cada compra tem o seu prazo de desistência, com devolução integral.
- A rodada tem meta mínima, contada sobre o que ela oferece. Fechada abaixo da meta, tudo é devolvido e a
  quantidade volta para a faixa: pode ser oferecida de novo depois do intervalo. Fechada com a meta, os tokens
  são entregues depois do último prazo de desistência, e o que sobrou é cancelado para sempre.
- O limite por carteira também é contado sobre o que a rodada oferece.
- Passado o prazo máximo, a rodada está encerrada mesmo que ninguém a feche: entrega ou devolução não
  dependem da Aferi.
- Uma faixa só abre se o cofre já alcançou o VPT que ela exige. Quem chega depois paga mais porque o cofre
  vale mais e porque o ágio é maior, não para remunerar quem chegou antes.
- Se o VPT cair mais de 3 % depois da abertura, a entrega para e quem comprou pode desistir na hora. Se ele
  não voltar até 30 dias depois do último prazo de desistência, o dinheiro é devolvido. Queda menor que
  isso é descontada do preço, com a diferença devolvida.
- Se ninguém concluir uma compra em 30 dias depois do último prazo de desistência, o comprador pede tudo de
  volta.
- Se a tesouraria da Aferi não conseguir receber o ágio, ele fica guardado no contrato e a entrega continua.

## Bônus pioneiro

Quem compra na primeira faixa, em qualquer rodada dela, ganha 1 ponto por token. Por um prazo fixo, uma parte
da taxa da Aferi sobre a receita das usinas é repartida entre os pontos. O bônus sai da Aferi, nunca do cofre. Quem vende
ou resgata perde os pontos correspondentes; quem compra de um pioneiro não os recebe.

## Resgate

Nasce fechado. O administrador o abre uma única vez, sem volta, com o hash do parecer jurídico. Paga o VPT
menos a taxa de saída (que fica no cofre), limitado à energia em caixa e a uma parcela dos tokens por
janela. Só a pausa de emergência, com duração e repetição limitadas, o interrompe.

Se passar um ano inteiro sem venda entregue nem compra de usina, qualquer pessoa pode acionar
`releaseIdleCapital`: o dinheiro dos compradores que sobrou no cofre passa a pagar resgates, que se abrem
se ainda estavam fechados. É a saída de quem tem tokens se a Aferi parar de oferecer usinas.

## Carteira perdida

A lei exige que o emissor de um valor mobiliário consiga repor os tokens de quem perdeu o acesso. No AFERI
isso precisa de duas chaves e de tempo: o administrador anuncia na rede para qual carteira os tokens vão, o
responsável pelo cadastro remove a carteira perdida, e só 7 dias depois a troca pode ser feita (e só nos 30
dias seguintes). Quem ainda controla a carteira tem esse prazo para reclamar. A trava do fundador, a
semente e as cotas que o cofre guarda ficam fora do alcance.

## Papéis

| Papel | Pode | Não pode |
|---|---|---|
| Administrador (timelock da Safe) | Aprovar ofertas (com atraso público), abrir o resgate, distribuir papéis, recuperar carteira perdida (com aviso e segunda chave) | Mudar regras, mexer nos caixas, alcançar a trava, impedir desistência ou devolução |
| Gestor | Abrir e fechar rodadas na ordem da tabela, escolher quanto da faixa cada uma oferece, pausar compras novas, comprar cotas de ofertas já aprovadas, dentro dos limites | Mudar preço, meta, ordem ou o total de uma faixa |
| Auditor (terceiro) | Reduzir o valor de uma usina com relatório, retirar a aprovação de uma oferta, pausar o resgate e as compras novas | Aumentar valor acima do custo |
| Operador | Repassar a receita das usinas, sempre pelo repasse | Mudar a repartição |

No pior caso, com a chave na mão errada:

- **Administrador:** aprovar uma oferta falsa. O dinheiro só sai depois do atraso público, em que o auditor
  pode retirar a aprovação, e no máximo até o limite por usina. Várias ofertas falsas aprovadas juntas
  levariam o caixa inteiro. É o maior risco do programa.
- **Gestor:** comprar menos ou nada (o dinheiro parado sai em um ano), pausar as compras novas ou abrir rodadas
  de tamanho errado. A grande demais falha e devolve tudo; a pequena demais só atrasa a venda.
- **Auditor:** baixar uma usina sem motivo. Entregas param e resgates pagam menos até a avaliação voltar.
- **Operador:** declarar uma receita bruta menor que a real, ou atrasar o repasse.

## Regras de operação

- Abrir a primeira rodada só com usinas prontas e aprovadas no cofre. Sem elas, o dinheiro dos pioneiros espera
  a obra parado, e nem eles nem a Aferi ganham.
- Oferecer em cada rodada o que a procura cobre com folga. O que sobra de uma rodada que valeu é cancelado: uma
  rodada grande demais joga fora tokens da faixa ou falha.
- Fechar a rodada só quando o que já passou do prazo de desistência alcançar a meta sozinho: quem comprou
  há poucos dias ainda pode desistir e derrubar a rodada para todos.
- Repassar a receita vencida antes do último prazo de desistência e concluir as entregas logo depois. Não
  repassar receita entre a confirmação da primeira rodada e a entrega de todas as compras dela.
- Antes de reduzir o valor de uma usina, o auditor pausa o resgate: ninguém foge pelo valor antigo.
- Cada usina com a sua tesouraria.
- Antes de aprovar uma oferta, comparar o código publicado com o deste repositório.
- Antes de a Safe aceitar a administração, conferir pelos eventos `RoleGranted` se nenhum papel sobrou com
  quem publicou.

## Limites conhecidos

- O limite de resgate conta por janela: no fim de uma e no começo da seguinte, duas parcelas saem em poucas
  horas.
- A carteira perdida que tinha uma compra em aberto recebe nela a devolução ou os tokens. Só depois disso a
  recuperação resolve.
- Se o VPT passar do preço da rodada antes da entrega, o comprador recebe os tokens que o dinheiro paga pelo
  VPT, menos do que pediu. Nesse caso não há ágio.
- Rodada esgotada só fecha quando o gestor quer, ou no prazo máximo.
- O prazo do bônus pioneiro conta da publicação do repasse, não da primeira rodada.
- `tierLeft` só desconta uma rodada depois que o resultado dela é definitivo.
- O USDT da BNB Chain é emitido por um terceiro, que controla aquele contrato. Os testes incluem um emissor
  que bloqueia a tesouraria, o cofre ou o comprador, mas nada aqui protege contra o USDT perder valor.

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
1 mês, os prazos são curtos e a entrega começa assim que a meta é atingida. O script pode ser rodado de novo
para terminar o que faltou, mas para se as regras do arquivo forem diferentes das já publicadas.

Depois de publicado o programa, a receita das usinas só entra pelo repasse: `npm run admin:distribute` passa
a exigir `GROSS`, a receita bruta do período.

Antes da rede principal ainda faltam: a auditoria externa, o `TimelockController` com a Safe por trás (o
script exige pelo menos 48 horas de atraso) e o lote que aceita a administração passando por ele.
