import { mountButton } from '@openchamber/sdk/ui';
import { localizeError, t } from './i18n.js';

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

export function mountNotes(reader, dock, service, goTo, openOriginal) {
  const toolbar = document.createElement('div');
  toolbar.className = 'actions';
  const content = document.createElement('div');
  content.className = 'pdf-note-content';
  dock.append(toolbar, content);
  let request = 0;
  const close = () => { dock.hidden = true; };
  const button = (label, onClick, variant = 'ghost') => mountButton(toolbar, { label, onClick, size: 'sm', variant });

  function message(text) {
    const element = document.createElement('p');
    element.className = 'muted';
    element.textContent = text;
    content.append(element);
    return element;
  }

  function showList() {
    dock.hidden = false;
    toolbar.replaceChildren();
    content.replaceChildren();
    button(t('refresh'), () => void refresh());
    button(t('addAtOriginal'), openOriginal);
    button(t('close'), close);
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
      for (const slot of dock.parentElement.querySelectorAll('.pdf-sheet')) paintHighlights(slot, notes);
    } catch (error) {
      if (request !== current || !dock.isConnected) return;
      reader.notesError = error.message || t('notesFailed');
    }
    if (!dock.hidden) showList();
  }

  return {
    open() {
      if (!dock.hidden) return close();
      showList();
      void refresh();
    },
    refresh,
    translate: () => { if (!dock.hidden) showList(); },
  };
}
