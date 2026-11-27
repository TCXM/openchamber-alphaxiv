const badCharacters = /[\u0000-\u0008\u000E-\u001F\u007F-\u009F]/gu;
const heading = /^(?:abstract|references|acknowledg(?:e)?ments|appendix(?:\s+[A-Z])?|\d+(?:\.\d+)*\s+[A-Z][^.!?]{2,75})$/i;
const mathCharacters = /[=±√∑∫≤≥×]|[₀-₉⁰-⁹]/u;

export function textBlocks(text) {
  const blocks = [];
  let paragraph = [];
  let literal = [];
  const flushParagraph = () => {
    if (paragraph.length) blocks.push({ kind: 'paragraph', text: paragraph.join(' ') });
    paragraph = [];
  };
  const flushLiteral = () => {
    if (literal.length) blocks.push({ kind: 'literal', text: literal.join('\n') });
    literal = [];
  };
  let inTable = false;
  for (const raw of text.replace(badCharacters, ' ').replace(/[\uE000-\uF8FF]/gu, '�').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) {
      flushParagraph();
      flushLiteral();
      inTable = false;
    } else if (heading.test(line) && line.length < 76 && line.split(/\s+/).length < 12
      && (!/^\d/.test(line) || /^\d+(?:\.\d+)*\s+[A-Z]/.test(line))) {
      flushParagraph();
      flushLiteral();
      blocks.push({ kind: 'heading', text: line });
      inTable = false;
    } else if ((line.length < 24 && (mathCharacters.test(line) || /^[\wα-ω]{1,3}$/u.test(line)))
      || /^\s{2,}\S.*\s{2,}\S/.test(raw)
      || (inTable && line.length <= 85 && /\d/.test(line))
      || (line.match(/\d+(?:\.\d+)?/g)?.length >= 3 && line.length < 88)) {
      flushParagraph();
      literal.push(line);
      inTable ||= line.match(/\d+(?:\.\d+)?/g)?.length >= 3;
    } else {
      flushLiteral();
      if (/^(?:Fig(?:ure)?\.?|Table)\s+[A-Z]?\d+[.:]/i.test(line)) {
        flushParagraph();
        inTable = /^Table/i.test(line);
      } else if (paragraph.join(' ').length > 350 && /[.!?]$/.test(paragraph.at(-1) ?? '') && /^\p{Lu}/u.test(line)) {
        flushParagraph();
      }
      paragraph.push(line);
    }
  }
  flushParagraph();
  flushLiteral();
  return blocks;
}

export function renderExtractedPages(article, pages, openPdfPage) {
  const content = document.createDocumentFragment();
  for (const page of pages) {
    const section = document.createElement('section');
    section.className = 'paper-page';
    section.id = `extract-page-${page.number}`;
    const jump = document.createElement('button');
    jump.className = 'paper-page-link';
    jump.type = 'button';
    jump.textContent = t('page', { n: page.number });
    jump.title = t('viewPdfPage', { n: page.number });
    jump.setAttribute('aria-label', jump.title);
    jump.addEventListener('click', () => openPdfPage(page.number));
    section.append(jump);
    for (const block of textBlocks(page.text)) {
      const node = document.createElement({ heading: 'h2', paragraph: 'p', literal: 'pre' }[block.kind]);
      node.textContent = block.text;
      section.append(node);
    }
    content.append(section);
  }
  article.append(content);
}

export function loadArxivImages(article) {
  for (const image of article.querySelectorAll('img[data-paper-image]')) {
    image.loading = 'lazy';
    image.decoding = 'async';
    image.referrerPolicy = 'no-referrer';
    image.src = image.dataset.paperImage;
    image.removeAttribute('data-paper-image');
  }
}

export function mountFigures(section, paths, getImage, scrollRoot) {
  const queue = [];
  const names = new Map();
  let active = 0;
  let stopped = false;
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      observer.unobserve(entry.target);
      queue.push(entry.target);
    }
    pump();
  }, { root: scrollRoot, rootMargin: '320px 0px' });
  function pump() {
    while (!stopped && active < 3 && queue.length) {
      const slot = queue.shift();
      active += 1;
      void getImage(names.get(slot)).then(({ mime, data }) => {
        if (stopped) return;
        const image = document.createElement('img');
        image.alt = t('figure');
        image.decoding = 'async';
        image.src = `data:${mime};base64,${data}`;
        slot.replaceChildren(image);
      }).catch(() => {
        if (!stopped) slot.textContent = t('figureUnavailable');
      }).finally(() => {
        active -= 1;
        pump();
      });
    }
  }
  for (const path of paths) {
    const slot = document.createElement('figure');
    slot.className = 'paper-figure-slot';
    slot.textContent = t('loadingFigure');
    names.set(slot, path);
    section.append(slot);
    observer.observe(slot);
  }
  return () => {
    stopped = true;
    observer.disconnect();
  };
}
import { t } from './i18n.js';
