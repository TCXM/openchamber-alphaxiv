import assert from 'node:assert/strict';
import test from 'node:test';
import { pdfCitation, pdfCitationDraft, visiblePdfQuote } from '../src/pdf-citation.js';
import { setLocale } from '../src/i18n.js';

test('a private paper reference uses the MCP lookup URL without exposing its page text', () => {
  const id = 'd351c081-59ab-4f7a-b4d3-3d463df82066';
  const paper = { id, title: 'Private paper', page: `https://www.alphaxiv.org/private/${id}`, privatePdf: true };
  const citation = pdfCitation(paper, 5);
  assert.match(citation.id, /^Private paper · p\. 5/);
  assert.equal(citation.url, `${paper.page}#page=5`);
  assert.match(citation.text, /PDF page 5/);
  assert.ok(citation.text.includes(`https://www.alphaxiv.org/abs/${id}`));
  assert.doesNotMatch(citation.text, /Quoted text/);
});

test('selected sentences are distinct references and preserve the source version', () => {
  setLocale('zh-CN');
  const paper = { id: '1706.03762', title: 'Paper', page: 'https://www.alphaxiv.org/abs/1706.03762', pdf: 'https://arxiv.org/pdf/1706.03762' };
  const first = pdfCitation(paper, 1, { text: 'Sentence one.', first: 4, last: 5 }, 7);
  const second = pdfCitation(paper, 1, { text: 'Sentence two.', first: 4, last: 5 }, 7);
  assert.notEqual(first.id, second.id);
  assert.notEqual(first.url, second.url);
  assert.match(first.text, /PDF 第 4–5 页/);
  assert.match(first.text, /1706\.03762v7/);
  assert.doesNotMatch(first.text, /Sentence one/);
  assert.match(first.id, /^“Sentence one\.” · 第 4–5 页/);
  assert.equal(first.title, paper.title);
  assert.equal(first.data.page, 4);
});

test('renders the selected text as a visible Markdown quote without interpreting its syntax', () => {
  assert.equal(visiblePdfQuote({ text: 'Current\n\n[A] *text*' }), '> Current\n>\n> \\[A\\] \\*text\\*');
  assert.equal(visiblePdfQuote({ text: 'Multi-modal data.\n1. A point\n- A term' }), '> Multi-modal data.\n> 1\\. A point\n> \\- A term');
  assert.equal(visiblePdfQuote(null), '');
});

test('leaves a blank paragraph after the reference without wrapping the URL in punctuation', () => {
  const citation = { url: 'https://www.alphaxiv.org/abs/1706.03762#page=4-abc' };
  const draft = pdfCitationDraft(citation, { text: 'Selected text.' });
  assert.equal(draft, `> Selected text.\n\n${citation.url}\n\n`);
  assert.equal(pdfCitationDraft(citation), `${citation.url}\n\n`);
});
