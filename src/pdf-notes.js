import { mountButton } from '@openchamber/sdk/ui';
import { localizeError, t } from './i18n.js';
import { useReaderIcon } from './reader-icons.js';

export function paintHighlights(slot, notes) {
  const viewport = slot.pdfViewport;
  if (!viewport) return;
  slot.querySelector('.pdf-highlights')?.remove();
  const overlay = document.createElement('div');
  overlay.className = 'pdf-highlights';
  overlay.setAttribute('aria-hidden', 'true');
  const pageIndex = Number(slot.dataset.pdfPage) - 1;
  for (const { annotation } of notes?.highlights ?? []) {
    if (!Array.isArray(annotation?.highlightRects)) continue;
    for (const group of annotation.highlightRects) {
      if (group?.pageIndex !== pageIndex || !Array.isArray(group.rects)) continue;
      for (const rect of group.rects) {
        if (![rect?.x1, rect?.y1, rect?.x2, rect?.y2].every(Number.isFinite)) continue;
        const [a, b, c, d] = viewport.convertToViewportRectangle([rect.x1, rect.y1, rect.x2, rect.y2]);
        const mark = document.createElement('span');
        mark.style.left = `${Math.min(a, c)}px`;
        mark.style.top = `${Math.min(b, d)}px`;
        mark.style.width = `${Math.abs(a - c)}px`;
        mark.style.height = `${Math.abs(b - d)}px`;
        const color = annotation.highlightColor;
        mark.style.background = /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(color) ? color : '#FFD70080';
        overlay.append(mark);
      }
    }
  }
  if (overlay.childNodes.length) slot.querySelector('.pdf-page-surface')?.append(overlay);
}

export function mountNotes(reader, dock, area, service, goTo, openOriginal) {
  const header = document.createElement('header');
  header.className = 'pdf-note-header';
  const heading = document.createElement('strong');
  const toolbar = document.createElement('div');
  toolbar.className = 'actions';
  header.append(heading, toolbar);
  const content = document.createElement('div');
  content.className = 'pdf-note-content';
  dock.append(header, content);
  let request = 0;
  const close = () => { dock.hidden = true; };

  const controls = [
    ['refresh', 'refresh', () => void refresh()],
    ['external', 'addAtOriginal', openOriginal, true],
    ['close', 'close', close],
  ].map(([icon, key, onClick, showLabel]) => {
    const label = t(key);
    const handle = mountButton(toolbar, { label: showLabel ? label : '', onClick, size: 'sm', variant: 'ghost' });
    const button = toolbar.lastElementChild;
    useReaderIcon(button, icon, label);
    if (showLabel) button.classList.add('pdf-note-external');
    return () => {
      const translated = t(key);
      if (showLabel) handle.update({ label: translated });
      button.setAttribute('aria-label', translated);
      button.title = translated;
    };
  });
  heading.textContent = t('notes');

  function message(text) {
    const element = document.createElement('p');
    element.className = 'muted';
    element.textContent = text;
    content.append(element);
    return element;
  }

  function showList() {
    content.replaceChildren();
    if (reader.notesError) message(localizeError(reader.notesError));
    if (!reader.notes) {
      if (!reader.notesError) message(t('loadingNotes'));
      return;
    }
    if (reader.notes.body) {
      const title = document.createElement('h3');
      title.textContent = t('paperNotes');
      content.append(title);
      message(reader.notes.body);
    }
    for (const entry of reader.notes.highlights) {
      const page = entry.annotation?.anchorPosition?.pageIndex;
      const section = document.createElement('section');
      section.className = 'pdf-note-entry';
      if (Number.isSafeInteger(page) && page >= 0) {
        mountButton(section, { label: t('page', { n: page + 1 }), variant: 'ghost', size: 'sm', onClick: () => {
          close();
          goTo(page + 1);
        } });
      }
      for (const [tag, text] of [['blockquote', entry.annotation?.selectedText], ['p', entry.body]]) {
        if (typeof text !== 'string' || !text) continue;
        const node = document.createElement(tag);
        node.textContent = text;
        section.append(node);
      }
      content.append(section);
    }
    if (!reader.notes.body && !reader.notes.highlights.length) message(t('noNotes'));
  }

  async function refresh() {
    const current = ++request;
    try {
      reader.notesError = '';
      const notes = await service('GET', '/notes', undefined, { version: reader.noteVersion });
      if (request !== current || !dock.isConnected) return;
      reader.notes = notes;
      for (const slot of area.querySelectorAll('.pdf-sheet')) paintHighlights(slot, notes);
    } catch (error) {
      if (request !== current || !dock.isConnected) return;
      reader.notesError = error.message || t('notesFailed');
    }
    if (!dock.hidden) showList();
  }

  return {
    open() {
      if (!dock.hidden) return close();
      dock.hidden = false;
      showList();
      void refresh();
    },
    close,
    refresh,
    translate() {
      heading.textContent = t('notes');
      controls.forEach(update => update());
      if (!dock.hidden) showList();
    },
  };
}
