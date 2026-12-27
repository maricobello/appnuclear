/**
 * Fontes Geist (licença OFL) dos PDFs. Os arquivos ficam em public/report-fonts: o servidor lê do disco ou
 * do pacote da Cloudflare (`./index`), e o navegador só os baixa quando alguém pede um PDF.
 */
import fontkit from "@pdf-lib/fontkit";
import type { PDFDocument } from "pdf-lib";
import type { Fonts } from "./layout";

export const FONTS_DIR = "report-fonts";

const FONT_FILES = {
  regular: "Geist-Regular.ttf",
  semibold: "Geist-SemiBold.ttf",
  bold: "Geist-Bold.ttf",
  mono: "GeistMono-Regular.ttf",
} as const;

export type FontBytes = Record<keyof typeof FONT_FILES, Uint8Array>;

/** Lê as quatro fontes com a função dada (disco, pacote ou rede). */
export async function readFonts(read: (file: string) => Promise<Uint8Array>): Promise<FontBytes> {
  const keys = Object.keys(FONT_FILES) as (keyof typeof FONT_FILES)[];
  return Object.fromEntries(await Promise.all(keys.map(async (k) => [k, await read(FONT_FILES[k])] as const))) as FontBytes;
}

/** No navegador: os arquivos do próprio site. */
export function downloadFonts(): Promise<FontBytes> {
  return readFonts(async (file) => {
    const res = await fetch(`/${FONTS_DIR}/${file}`);
    if (!res.ok) throw new Error(`fonte ${file}: HTTP ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  });
}

export async function embedFonts(pdf: PDFDocument, bytes: FontBytes): Promise<Fonts> {
  pdf.registerFontkit(fontkit);
  return {
    regular: await pdf.embedFont(bytes.regular, { subset: true, features: { tnum: true } }),
    semibold: await pdf.embedFont(bytes.semibold, { subset: true, features: { tnum: true } }),
    bold: await pdf.embedFont(bytes.bold, { subset: true, features: { tnum: true } }),
    mono: await pdf.embedFont(bytes.mono, { subset: true }),
  };
}
