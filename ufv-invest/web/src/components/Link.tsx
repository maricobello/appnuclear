"use client";

import NextLink, { useLinkStatus } from "next/link";
import type { ComponentProps } from "react";
import { createPortal } from "react-dom";
import { useT } from "@/i18n/client";

/**
 * Link interno do site: use este no lugar do next/link (o eslint cobra). Duas diferenças:
 *
 *  - sem pré-carregamento: toda página é montada a cada visita (o idioma e a carteira vêm em cookies),
 *    então ele não adiantava conteúdo e fazia até 22 pedidos ao servidor só por abrir a vitrine;
 *  - barra de progresso no topo enquanto a próxima página não chega. É o papel de um loading.tsx, que
 *    aqui custa caro: na primeira visita, ele deixa a página inteira escondida atrás do esqueleto até o
 *    HTML todo chegar (na usina, 2,5 s a mais no celular em 4G).
 */
export default function Link({ children, ...props }: ComponentProps<typeof NextLink>) {
  return (
    <NextLink prefetch={false} {...props}>
      {children}
      <NavProgress />
    </NextLink>
  );
}

function NavProgress() {
  const { pending } = useLinkStatus();
  const { d } = useT();
  // no <body>: um link com overflow, transform ou backdrop-filter cortaria a barra
  return pending ? createPortal(<div role="progressbar" aria-label={d.common.loading} className="nav-progress" />, document.body) : null;
}
