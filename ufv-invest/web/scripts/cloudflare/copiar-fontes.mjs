// Copia as fontes dos PDFs para public/report-fonts antes do build da Cloudflare: no Worker não há
// sistema de arquivos e o gerador de PDF lê as fontes pelos assets estáticos (binding ASSETS).
// Na Vercel nada disso é usado (as fontes são lidas de src/lib/report/fonts via fs).
import { cpSync, mkdirSync, readdirSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const from = path.join(root, "src/lib/report/fonts");
const to = path.join(root, "public/report-fonts");
mkdirSync(to, { recursive: true });
for (const f of readdirSync(from)) cpSync(path.join(from, f), path.join(to, f));
console.log(`fontes dos PDFs copiadas para ${path.relative(root, to)}`);
