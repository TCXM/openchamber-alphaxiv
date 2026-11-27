import { getDocument, PDFDataRangeTransport, TextLayer } from 'pdfjs-dist/legacy/build/pdf.mjs';
import * as pdfWorker from 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import { t } from './i18n.js';

// An extension frame cannot load a worker script through the relay. PDF.js can
// use its bundled worker code in the same frame, with no extra asset requests.
globalThis.pdfjsWorker = pdfWorker;

const options = {
  isEvalSupported: false,
  useWasm: false,
  disableFontFace: false,
  useSystemFonts: true,
};

export function openPdf(url, onProgress) {
  const task = getDocument({ ...options, url });
  task.onProgress = onProgress;
  return task;
}

export function openPrivatePdf(first, fetchChunk, onError) {
  const { total, chunkSize, handle } = first;
  const decode = base64 => Uint8Array.from(atob(base64), char => char.charCodeAt(0));
  const initial = decode(first.data);
  const range = new PDFDataRangeTransport(total, initial, initial.length === total);
  let stopped = false;
  range.abort = () => { stopped = true; };
  range.requestDataRange = (begin, end) => {
    void (async () => {
      const data = new Uint8Array(end - begin);
      for (let start = begin; start < end && !stopped; start += chunkSize) {
        const chunk = await fetchChunk(handle, start);
        data.set(decode(chunk.data), start - begin);
      }
      if (!stopped) range.onDataRange(begin, data);
    })().catch(error => {
      if (!stopped) onError(error);
    });
  };
  return getDocument({ ...options, range, rangeChunkSize: chunkSize, disableAutoFetch: true, disableStream: true });
}

export function hasPageSelection(slot, selection = window.getSelection()) {
  return selection && !selection.isCollapsed
    && (slot.contains(selection.anchorNode) || slot.contains(selection.focusNode));
}

export async function renderPage(page, slot, width, signal) {
  const original = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: width / original.width });
  // Two nearby pages can render concurrently. Keep their backing stores bounded
  // while giving high-density displays more room than the old 2×/12 MP cap.
  const compact = window.matchMedia('(pointer: coarse)').matches;
  const maxPixels = compact ? 16_000_000 : 32_000_000;
  const maxSide = compact ? 4096 : 8192;
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 3,
    maxSide / Math.max(viewport.width, viewport.height),
    Math.sqrt(maxPixels / (viewport.width * viewport.height)));
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-label', t('pdfPage', { n: page.pageNumber }));
  canvas.width = Math.max(1, Math.floor(viewport.width * pixelRatio));
  canvas.height = Math.max(1, Math.floor(viewport.height * pixelRatio));
  const text = document.createElement('div');
  text.className = 'textLayer';
  text.style.setProperty('--total-scale-factor', String(viewport.scale * viewport.userUnit));
  const render = page.render({
    canvas, viewport,
    transform: [canvas.width / viewport.width, 0, 0, canvas.height / viewport.height, 0, 0],
  });
  const layer = new TextLayer({ textContentSource: page.streamTextContent({ includeMarkedContent: true }), container: text, viewport });
  const abort = () => { render.cancel(); layer.cancel(); };
  signal.addEventListener('abort', abort, { once: true });
  try {
    await render.promise;
    if (hasPageSelection(slot)) {
      // Replacing an existing text layer during a zoom redraw clears its selection.
      return false;
    }
    if (!signal.aborted) {
      const surface = document.createElement('div');
      surface.className = 'pdf-page-surface';
      surface.style.width = `${viewport.width}px`;
      surface.style.height = `${viewport.height}px`;
      surface.append(canvas, text);
      slot.replaceChildren(surface);
      slot.pdfViewport = viewport;
      slot.style.setProperty('--pdf-page-scale', String(slot.clientWidth / viewport.width));
    }
    // A broken or unavailable text layer must not hide the rendered page.
    if (!signal.aborted) await layer.render().catch(() => {});
    return true;
  } finally {
    signal.removeEventListener('abort', abort);
  }
}
