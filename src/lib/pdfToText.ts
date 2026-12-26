import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

// Configure Vite-bundled worker so PDF extraction works offline & in iframes
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PdfExtractResult {
  text: string;
  pageCount: number;
  wordCount: number;
  baseName: string;
  txtFile: File;
}

/**
 * Extracts readable, paragraph-preserving plain text from a PDF File in the browser
 * and returns both the string content and a ready-to-upload .txt File object.
 */
export async function extractTextFromPdf(
  pdfFile: File,
  onProgress?: (currentPage: number, totalPages: number) => void
): Promise<PdfExtractResult> {
  const buffer = await pdfFile.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const doc = await loadingTask.promise;
  const totalPages = doc.numPages;

  const pageSections: string[] = [];

  for (let pageNum = 1; pageNum <= totalPages; pageNum += 1) {
    const page = await doc.getPage(pageNum);
    const content = await page.getTextContent();

    let lastY: number | null = null;
    const lines: string[] = [];
    let currentLine = '';

    for (const rawItem of content.items) {
      if (!('str' in rawItem)) continue;
      const str = rawItem.str;
      const y = Array.isArray(rawItem.transform) ? rawItem.transform[5] : null;

      if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
        if (currentLine.trim()) lines.push(currentLine.trim());
        // Larger vertical gap suggests a new paragraph break
        if (Math.abs(y - lastY) > 16) {
          lines.push('');
        }
        currentLine = str;
      } else {
        if (currentLine && str && !currentLine.endsWith(' ') && !str.startsWith(' ') && rawItem.hasEOL !== true) {
          currentLine += ' ';
        }
        currentLine += str;
      }

      if (rawItem.hasEOL) {
        if (currentLine.trim()) lines.push(currentLine.trim());
        currentLine = '';
        lastY = null;
      } else if (y !== null) {
        lastY = y;
      }
    }

    if (currentLine.trim()) lines.push(currentLine.trim());

    const cleanedPage = lines
      .join('\n')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    if (cleanedPage) {
      pageSections.push(
        totalPages > 1 ? `--- Page ${pageNum} ---\n\n${cleanedPage}` : cleanedPage
      );
    }

    onProgress?.(pageNum, totalPages);
  }

  const finalText = pageSections.join('\n\n\n').trim();
  const safeBase = pdfFile.name.replace(/\.pdf$/i, '').trim() || 'ebook';
  const txtFileName = `${safeBase}.txt`;
  const txtFile = new File([finalText], txtFileName, { type: 'text/plain;charset=utf-8' });
  const wordCount = finalText ? finalText.split(/\s+/).filter(Boolean).length : 0;

  return {
    text: finalText,
    pageCount: totalPages,
    wordCount,
    baseName: safeBase,
    txtFile,
  };
}

export function estimateReadingMinutes(wordCount: number): number {
  return Math.max(1, Math.round(wordCount / 220));
}

export function estimatePageCount(text: string): number {
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  return Math.max(1, Math.round(words / 275));
}
