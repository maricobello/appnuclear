import { PDFDict, PDFName, PDFString, type PDFDocument } from "pdf-lib";

/** Endereços clicáveis de um PDF, na ordem das páginas. */
export function pdfLinks(doc: PDFDocument): string[] {
  return doc.getPages().flatMap((page) => {
    const annots = page.node.Annots();
    return Array.from({ length: annots?.size() ?? 0 }, (_, i) => {
      const action = annots!.lookup(i, PDFDict).lookupMaybe(PDFName.of("A"), PDFDict);
      return action?.lookupMaybe(PDFName.of("URI"), PDFString)?.decodeText();
    }).filter((uri) => uri !== undefined);
  });
}
