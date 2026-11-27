import { hasPageSelection, renderPage } from './reader.js';
import { t } from './i18n.js';

export const minZoom = .5;
export const maxZoom = 4;

export function mountPdfScroll(area, pdf, firstPage, initialPage, onPage, onRender, onZoom) {
  const list = document.createElement('div');
  list.className = 'pdf-pages';
  const viewport = firstPage.getViewport({ scale: 1 });
  const initialRatio = viewport.height / viewport.width;
  const pages = Array.from({ length: pdf.numPages }, (_, index) => {
    const slot = document.createElement('div');
    slot.className = 'pdf-sheet';
    slot.dataset.pdfPage = index + 1;
    slot.setAttribute('role', 'group');
    slot.setAttribute('aria-label', t('page', { n: index + 1 }));
    list.append(slot);
    return { number: index + 1, slot, ratio: initialRatio };
  });
  area.replaceChildren(list);
  let current = initialPage;
  let width = 0;
  let zoom = 1;
  let active = 0;
  let frame = 0;
  let disposed = false;
  let redrawTimer;
  let pinching = null;

  function position() {
    const slot = pages[current - 1].slot;
    return { number: current, fraction: (area.scrollTop - slot.offsetTop) / slot.offsetHeight };
  }

  function restore({ number, fraction }) {
    const slot = pages[number - 1].slot;
    area.scrollTop = number === 1 && fraction === 0 ? 0 : slot.offsetTop + fraction * slot.offsetHeight;
  }

  function clear(page) {
    page.job?.abort();
    page.rendered = false;
    page.slot.pdfViewport = null;
    page.slot.replaceChildren();
  }

  function scalePreview(page) {
    const surface = page.slot.pdfViewport;
    if (surface) page.slot.style.setProperty('--pdf-page-scale', String(width / surface.width));
  }

  function resize(anchor = width ? position() : { number: initialPage, fraction: 0 }) {
    const next = Math.max(120, Math.min(area.clientWidth - 16, 1100)) * zoom;
    if (Math.abs(next - width) < .5) return;
    width = next;
    list.style.setProperty('--pdf-width', `${width}px`);
    for (const page of pages) {
      page.job?.abort();
      page.rendered = false;
      page.slot.style.height = `${width * page.ratio}px`;
      scalePreview(page);
    }
    restore(anchor);
    clearTimeout(redrawTimer);
    redrawTimer = setTimeout(() => { redrawTimer = undefined; schedule(); }, 130);
    schedule();
  }

  function schedule() {
    if (!disposed && !frame) frame = requestAnimationFrame(update);
  }

  function update() {
    frame = 0;
    const point = area.scrollTop + Math.min(100, area.clientHeight * .22);
    let low = 0;
    let high = pages.length - 1;
    while (low < high) {
      const mid = Math.floor((low + high + 1) / 2);
      if (pages[mid].slot.offsetTop <= point) low = mid;
      else high = mid - 1;
    }
    const atBottom = area.scrollHeight > area.clientHeight && area.scrollTop + area.clientHeight >= area.scrollHeight - 2;
    current = atBottom ? pages.length : low + 1;
    onPage(current);

    const bounds = { top: area.scrollTop - area.clientHeight, bottom: area.scrollTop + 2 * area.clientHeight };
    const nearby = [];
    for (const page of pages) {
      const top = page.slot.offsetTop;
      if (top + page.slot.offsetHeight < bounds.top || top > bounds.bottom) {
        if (page.slot.hasChildNodes() || page.job) clear(page);
      } else nearby.push(page);
    }
    nearby.sort((a, b) => Math.abs(a.number - current) - Math.abs(b.number - current));
    if (pinching || redrawTimer) return;
    const selection = window.getSelection();
    for (const page of nearby) {
      if (active >= 2) break;
      if (hasPageSelection(page.slot, selection)) continue;
      if (!page.rendered && !page.job) void draw(page);
    }
  }

  async function draw(page) {
    const job = new AbortController();
    page.job = job;
    active += 1;
    try {
      const source = page.number === 1 ? firstPage : await pdf.getPage(page.number);
      if (job.signal.aborted) return;
      const viewport = source.getViewport({ scale: 1 });
      const ratio = viewport.height / viewport.width;
      if (ratio !== page.ratio) {
        const anchor = position();
        page.ratio = ratio;
        page.slot.style.height = `${width * ratio}px`;
        if (page.number <= anchor.number) restore(anchor);
      }
      const rendered = await renderPage(source, page.slot, width, job.signal);
      if (!job.signal.aborted && rendered) {
        page.rendered = true;
        onRender?.(page.slot);
      }
    } catch {
      if (!job.signal.aborted) {
        const notice = document.createElement('span');
        notice.className = 'pdf-page-error';
        notice.textContent = t('pageFailed');
        page.slot.replaceChildren(notice);
        page.rendered = true;
      }
    } finally {
      page.job = null;
      active -= 1;
      schedule();
    }
  }

  const observer = new ResizeObserver(() => resize());
  observer.observe(area);
  area.addEventListener('scroll', schedule, { passive: true });
  const gesture = new AbortController();
  const listen = { signal: gesture.signal };
  document.addEventListener('selectionchange', schedule, listen);
  function focalPoint(x, y) {
    const bounds = area.getBoundingClientRect();
    const top = area.scrollTop + y - bounds.top;
    const slot = pages.findLast(page => page.slot.offsetTop <= top)?.slot ?? pages[0].slot;
    const box = slot.getBoundingClientRect();
    return {
      number: Number(slot.dataset.pdfPage),
      vertical: (y - box.top) / box.height,
      horizontal: (x - box.left) / box.width,
    };
  }
  function setZoom(value, point, anchor) {
    const bounds = area.getBoundingClientRect();
    const x = point?.x ?? bounds.left + area.clientWidth / 2;
    const y = point?.y ?? bounds.top + area.clientHeight / 2;
    const focus = anchor ?? focalPoint(x, y);
    zoom = Math.min(maxZoom, Math.max(minZoom, value));
    resize();
    const box = pages[focus.number - 1].slot.getBoundingClientRect();
    area.scrollTop += box.top + focus.vertical * box.height - y;
    area.scrollLeft += box.left + focus.horizontal * box.width - x;
    schedule();
    onZoom?.(zoom);
  }
  function touchPoints(event) {
    const [a, b] = Array.from(event.touches);
    return {
      x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2,
      distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
    };
  }
  area.addEventListener('touchstart', event => {
    if (event.touches.length !== 2) return;
    const point = touchPoints(event);
    pinching = { zoom, distance: Math.max(1, point.distance), focus: focalPoint(point.x, point.y) };
  }, { ...listen, passive: true });
  area.addEventListener('touchmove', event => {
    if (!pinching || event.touches.length !== 2) return;
    if (event.cancelable) event.preventDefault();
    const point = touchPoints(event);
    setZoom(pinching.zoom * point.distance / pinching.distance, point, pinching.focus);
  }, { ...listen, passive: false });
  const finishPinch = event => {
    if (event.touches.length >= 2 || !pinching) return;
    pinching = null;
    schedule();
  };
  area.addEventListener('touchend', finishPinch, listen);
  area.addEventListener('touchcancel', finishPinch, listen);
  // Chromium exposes trackpad pinch as a Ctrl+wheel sequence.
  area.addEventListener('wheel', event => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? area.clientHeight : 1);
    setZoom(zoom * Math.exp(-delta * .007), { x: event.clientX, y: event.clientY });
  }, { ...listen, passive: false });
  // Safari desktop trackpads use proprietary gesture events.
  let safariGesture;
  area.addEventListener('gesturestart', event => {
    if (pinching) return;
    event.preventDefault();
    safariGesture = { zoom, focus: focalPoint(event.clientX, event.clientY) };
  }, listen);
  area.addEventListener('gesturechange', event => {
    if (!safariGesture || pinching) return;
    event.preventDefault();
    setZoom(safariGesture.zoom * event.scale, { x: event.clientX, y: event.clientY }, safariGesture.focus);
  }, listen);
  area.addEventListener('gestureend', () => { safariGesture = null; }, listen);
  resize();
  return {
    goTo(number) {
      current = number;
      restore({ number, fraction: 0 });
      schedule();
    },
    setZoom,
    translate() {
      for (const { slot, number } of pages) {
        slot.setAttribute('aria-label', t('page', { n: number }));
        slot.querySelector('canvas')?.setAttribute('aria-label', t('pdfPage', { n: number }));
        const notice = slot.querySelector('.pdf-page-error');
        if (notice) notice.textContent = t('pageFailed');
      }
    },
    dispose() {
      disposed = true;
      gesture.abort();
      clearTimeout(redrawTimer);
      observer.disconnect();
      area.removeEventListener('scroll', schedule);
      cancelAnimationFrame(frame);
      for (const page of pages) clear(page);
    },
  };
}
