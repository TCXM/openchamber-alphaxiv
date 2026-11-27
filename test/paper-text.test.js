import assert from 'node:assert/strict';
import test from 'node:test';
import { extractArxivArticle, readPaperText } from '../service/paper-text.js';
import { textBlocks } from '../src/paper-view.js';

test('non-arXiv papers cannot enter the text extraction path', async () => {
  await assert.rejects(readPaperText('d351c081-59ab-4f7a-b4d3-3d463df82066'), { status: 400 });
});

test('keeps reading structure without loading images or upstream scripts', () => {
  const id = '2406.09246v3';
  const html = `<article class="ltx_document">
    <h1>Title</h1><p>${'Article paragraph. '.repeat(40)}</p>
    <figure id="fig1"><img src="${id}/chart.png" width="320" onerror="bad()"><figcaption>Figure 1</figcaption></figure>
    <a href="#fig1">Figure 1</a><img src="https://other.example/pixel.png">
    <script>bad()</script><math><mfrac><mi>x</mi><mi>y</mi></mfrac></math>
    <table><tbody><tr><td colspan="2">Result</td></tr></tbody></table>
  </article>`;
  const rendered = extractArxivArticle(html, `https://arxiv.org/html/${id}`, id);
  assert.match(rendered, /data-paper-image="https:\/\/arxiv\.org\/html\/2406\.09246v3\/chart\.png"/);
  assert.match(rendered, /href="#paper-fig1"/);
  assert.match(rendered, /<mfrac><mi>x<\/mi><mi>y<\/mi><\/mfrac>/);
  assert.match(rendered, /colspan="2"/);
  assert.doesNotMatch(rendered, /(?:\bsrc=|other\.example|onerror|<script|bad\(\))/);
  assert.equal(extractArxivArticle('<p>No article</p>', 'https://arxiv.org/html/test', id), '');
});

test('reflows prose and keeps extracted math and numeric rows separate', () => {
  assert.deepEqual(textBlocks('2 Related Work\nA paragraph\nthat continues.\n\n√\nd\nk\n\nLoRA 68.2 ± 7.5% 97.6 59.7 GB\n'), [
    { kind: 'heading', text: '2 Related Work' },
    { kind: 'paragraph', text: 'A paragraph that continues.' },
    { kind: 'literal', text: '√\nd\nk' },
    { kind: 'literal', text: 'LoRA 68.2 ± 7.5% 97.6 59.7 GB' },
  ]);
});
