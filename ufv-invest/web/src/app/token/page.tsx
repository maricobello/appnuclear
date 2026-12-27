import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { ChevronDown, ExternalLink } from "lucide-react";
import { PtOnlyNote } from "@/components/i18n/PtOnlyNote";
import Link from "@/components/Link";
import { Fees } from "@/components/token/Fees";
import { LiveNumbers } from "@/components/token/LiveNumbers";
import { Purchases } from "@/components/token/Purchases";
import { RoundCard } from "@/components/token/RoundCard";
import { TiersTable } from "@/components/token/TiersTable";
import { VaultPlants } from "@/components/token/VaultPlants";
import { WalletCard } from "@/components/token/WalletCard";
import { buttonClass, Card, Container, Notice, SectionTitle } from "@/components/ui";
import { getPlant } from "@/data/plants";
import { hasTokenAccess } from "@/lib/aferi/access";
import { shortAddr } from "@/lib/fmt";
import { explorerUrl, IS_AFERI_TESTNET } from "@/lib/web3/chains";
import { aferiContracts, deployedSlugs, plantContracts } from "@/lib/web3/deployments";

export const metadata: Metadata = { title: "Demonstração", robots: { index: false, follow: false } };

const STEPS = [
  ["O cofre recebe o valor do token", "De cada compra, vai para o cofre exatamente o que um token vale nele. O resto do preço é o ágio da Aferi. Por isso uma compra nova não aumenta nem diminui o token de quem já tem."],
  ["O cofre compra usinas", "O dinheiro sai pelo contrato de oferta de cada usina aprovada, no preço de qualquer investidor, com limite por usina e espera pública antes da primeira compra."],
  ["As usinas pagam o cofre", "A receita da energia vendida entra no cofre. Ela paga os resgates e, no que sobra, compra mais usinas. Se a receita cai, o valor do token acompanha."],
];

const RISKS = [
  ["A usina gerar menos ou parar", "Menos sol, equipamento quebrado, cliente que não paga ou regra nova do setor. Entra menos receita, e uma avaliação independente pode reduzir o valor da usina no cofre."],
  ["O dólar subir", "As usinas vendem energia em reais e o cofre conta em USDT. Com o dólar mais caro, a mesma receita vira menos USDT."],
  ["Precisar do dinheiro logo", "O preço de compra é maior que o valor no cofre, e a saída tem taxa. Quem compra e resgata em seguida recebe menos do que pagou."],
  ["O resgate não dar para todos", "Ele tem limite por período e só usa dinheiro de energia. Se muita gente sair junto, parte espera. A Aferi também não promete que haverá comprador para o seu token."],
  ["O USDT falhar", "É uma moeda privada, emitida por outra empresa. Pode perder o valor de um dólar ou ser bloqueada por quem a emite."],
  ["O contrato ter erro", "Os contratos passaram por revisão interna e testes automáticos. Ainda não houve auditoria de uma empresa de fora."],
  ["A Aferi parar", "O cofre e as regras continuam na rede, mas alguém precisa operar as usinas e depositar a receita. Os contratos não fazem isso sozinhos."],
];

const QUESTIONS = [
  [
    "Se ninguém novo comprar, os pagamentos continuam?",
    "Sim, enquanto as usinas venderem energia. Resgates e bônus saem dessa receita, não do dinheiro de quem compra. Os testes automáticos incluem três anos sem nenhuma compra nova.",
  ],
  [
    "O que a primeira faixa tem de diferente?",
    "O menor ágio e o bônus pioneiro, uma parte da taxa que a Aferi recebe das usinas, por um prazo fixo. Em troca, quem compra nela entra com menos usinas no cofre e menos histórico para olhar. As faixas seguintes só abrem se o cofre já valer mais por token.",
  ],
  [
    "E se o cofre ficar com dinheiro parado?",
    "Se passar um ano inteiro sem venda nem compra de usina, qualquer pessoa pode acionar a regra que usa esse dinheiro para pagar resgates. Nesta rede o ano dura 12 dias.",
  ],
  [
    "Os números desta página são de verdade?",
    "São lidos dos contratos na rede de teste, mas o dinheiro é de teste e as compras são quase todas de um robô. O tempo corre mais rápido: um dia vale cerca de um mês. Não servem de previsão.",
  ],
  [
    "Quando isso vira investimento?",
    "Só depois do registro ou da dispensa na CVM, do parecer jurídico e de uma auditoria de fora. O contrato de publicação recusa a rede principal sem eles. Até lá, é uma demonstração.",
  ],
];

function Section({ id, title, lead, children }: { id: string; title: string; lead?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="mt-14">
      <h2 id={id} className="font-display text-[26px] leading-tight text-ink">
        {title}
      </h2>
      {lead && <p className="mt-2 max-w-3xl text-[15px] leading-relaxed text-ink-2">{lead}</p>}
      <div className="mt-5">{children}</div>
    </section>
  );
}

/** Quem chega sem o link não fica sabendo o que há aqui: a página não descreve o token. */
function ClosedDoor() {
  return (
    <Container className="py-16">
      <SectionTitle as="h1" title="Demonstração fechada">
        Esta página só abre com o link de acesso. Se você recebeu um, abra-o de novo: o acesso vale por 30 dias em cada navegador.
      </SectionTitle>
      <Link href="/torneira" className={`${buttonClass.secondary} mt-8`}>
        Conhecer a rede de teste
      </Link>
    </Container>
  );
}

/**
 * Demonstração do programa do token AFERI na rede de teste. Fechada por código de acesso (lib/aferi/access)
 * e só em português. Não anuncia venda, não aceita cadastro de interesse e não faz projeção de ganho.
 */
export default async function TokenPage() {
  const c = aferiContracts();
  if (!IS_AFERI_TESTNET || !c) notFound();
  if (!(await hasTokenAccess())) return <ClosedDoor />;

  const names = Object.fromEntries(
    deployedSlugs().flatMap((slug) => {
      const plant = getPlant(slug);
      const token = plantContracts(slug)?.token;
      return plant && token ? [[token.toLowerCase(), { slug, name: plant.name }]] : [];
    }),
  );
  const contracts = [
    ["Token AFERI", c.token],
    ["Cofre", c.vault],
    ["Venda em rodadas", c.sale],
    ["Repasse da receita das usinas", c.router],
    ["Trava dos tokens do fundador", c.founderLock],
    ["Cadastro de carteiras", c.identityRegistry],
    ["USDT de teste", c.paymentToken],
  ] as const;

  return (
    <Container className="py-12">
      <PtOnlyNote />
      <Notice tone="warning" title="Demonstração em rede de teste">
        Este token não está à venda, nada aqui tem valor em dinheiro e não aceitamos pagamento, reserva nem cadastro de interesse.
      </Notice>

      <div className="mt-10">
        <SectionTitle as="h1" title="Um token, um cofre de usinas solares">
          O dinheiro de quem compra só serve para comprar usina ou ser devolvido. Quem já tem token recebe apenas da energia vendida.
        </SectionTitle>
      </div>

      <div className="mt-8">
        <LiveNumbers />
      </div>

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <RoundCard />
        <WalletCard />
      </div>
      <Purchases />

      <Section id="token-how" title="Como funciona">
        <ol className="grid gap-6 md:grid-cols-3">
          {STEPS.map(([title, text], i) => (
            <li key={title} className="border-t border-line-strong pt-4">
              <h3 className="text-[16px] font-semibold text-ink">
                {i + 1}. {title}
              </h3>
              <p className="mt-2 text-[14px] leading-relaxed text-ink-2">{text}</p>
            </li>
          ))}
        </ol>
      </Section>

      <Section
        id="token-rounds"
        title="Faixas de preço (exemplo de configuração)"
        lead="As faixas são vendidas na ordem, e cada uma sai em uma ou mais rodadas, do tamanho da procura. O preço é o valor de um token no cofre no dia em que a rodada abre mais o ágio da faixa. O que sobra de uma rodada que valeu é cancelado para sempre."
      >
        <TiersTable />
      </Section>

      <Section id="token-vault" title="O que há no cofre" lead="Cotas das usinas, pelo valor que falta amortizar, e USDT em caixa.">
        <VaultPlants names={names} />
      </Section>

      <Section id="token-fees" title="Quanto a Aferi ganha">
        <Fees />
      </Section>

      <Section id="token-risks" title="O que pode dar errado">
        <dl className="grid gap-x-10 gap-y-6 md:grid-cols-2">
          {RISKS.map(([title, text]) => (
            <div key={title}>
              <dt className="text-[15px] font-semibold text-ink">{title}</dt>
              <dd className="mt-1 text-[14px] leading-relaxed text-ink-2">{text}</dd>
            </div>
          ))}
        </dl>
      </Section>

      <Section id="token-questions" title="Perguntas">
        <Card className="divide-y divide-line">
          {QUESTIONS.map(([q, a]) => (
            <details key={q} className="group px-5 py-4">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[15px] font-medium text-ink">
                {q} <ChevronDown className="size-4 shrink-0 text-muted transition group-open:rotate-180" aria-hidden />
              </summary>
              <p className="mt-2 max-w-3xl text-[14px] leading-relaxed text-ink-2">{a}</p>
            </details>
          ))}
        </Card>
      </Section>

      <Section id="token-contracts" title="Contratos" lead="Nenhum pode ser atualizado: as regras gravadas na publicação não mudam. Tudo o que a página mostra pode ser conferido no explorador da rede.">
        <Card>
          <ul className="divide-y divide-line">
            {contracts.map(([label, address]) => (
              <li key={address} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-5 py-3">
                <span className="text-[14px] text-ink-2">{label}</span>
                <a href={explorerUrl("address", address)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-mono text-[13px] text-ink underline-offset-2 hover:underline">
                  {shortAddr(address)} <ExternalLink className="size-3" aria-hidden />
                  <span className="sr-only">(abre o explorador)</span>
                </a>
              </li>
            ))}
          </ul>
        </Card>
      </Section>
    </Container>
  );
}
