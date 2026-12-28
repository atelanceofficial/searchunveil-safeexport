import { getDocument } from 'unpdf/pdfjs';
import { csvWriter, serveReader } from './common.js';

serveReader(async (file, config, progress) => {
  // Extract text from local PDF bytes only. No page rendering, scripts,
  // remote fonts, external links, attachments or interactive forms.
  const task = getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    isEvalSupported: false,
    useWasm: false,
    enableXfa: false,
    disableFontFace: true,
    useSystemFonts: false,
    useWorkerFetch: false,
    verbosity: 0,
  });
  const output = csvWriter();
  output.row(['Sayfa', 'Metin']);
  let found = false;
  try {
    const pdf = await task.promise;
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const content = await page.getTextContent();
      let line = '';
      const flush = () => {
        if (line.trim()) {
          output.row([n, line]);
          found = true;
        }
        line = '';
      };
      for (const item of content.items) {
        if (typeof item.str !== 'string') continue;
        line += item.str;
        if (item.hasEOL) flush();
      }
      flush();
      page.cleanup();
      progress(n, pdf.numPages, n + ' / ' + pdf.numPages + ' sayfa');
    }
  } finally {
    await task.destroy();
  }
  return found
    ? { blob: output.finish() }
    : { issue: 'Bu PDF’de seçilebilir metin yok. Sayfalar taranmış görüntüyse önce bir metin tanıma (OCR) programından geçirin.' };
});
