import type { Layout } from "./layout";
import { C } from "./theme";

/** Marca no cabeçalho dos PDFs: "A" geométrico (traços) com a folha verde e o nome. */
export function drawLogo(l: Layout, x: number, cy: number): void {
  const h = 10;
  l.line(x + 1, cy + h / 2, x + 5.5, cy - h / 2, { color: C.white, width: 2.2, round: true });
  l.line(x + 5.5, cy - h / 2, x + 10, cy + h / 2, { color: C.white, width: 2.2, round: true });
  l.circle(x + 9.5, cy + 1.2, 2.6, { fill: C.green });
  l.text("Aferi", x + 15, cy + 3.4, { font: "bold", size: 9.6, color: C.white });
  const w = l.textWidth("Aferi", "bold", 9.6);
  l.text(" Capital", x + 15 + w, cy + 3.4, { font: "semibold", size: 9.6, color: C.green });
}
