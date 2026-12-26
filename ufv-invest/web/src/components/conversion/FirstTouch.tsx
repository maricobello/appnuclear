"use client";

import { useEffect } from "react";
import { captureFirstTouch } from "@/lib/leads/attribution";

/**
 * Guarda o primeiro toque da visita (utm_* da URL de entrada e host do site de origem) no
 * sessionStorage da aba — sem cookie, sem rede. Só sai do navegador junto com um formulário que a
 * pessoa enviou com a autorização marcada (lib/leads/attribution.ts).
 */
export function FirstTouch() {
  useEffect(() => {
    captureFirstTouch();
  }, []);
  return null;
}
