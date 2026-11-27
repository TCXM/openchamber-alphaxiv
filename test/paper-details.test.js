import assert from 'node:assert/strict';
import test from 'node:test';
import { extractLocalizedAbstract } from '../service/paper-details.js';

test('extracts the requested abstract and a single copy of the math source', () => {
  const markup = `<h1>标题</h1>
    <div class="prose-selection-surface" lang="en"><p>Original abstract</p></div>
    <div class="prose-selection-surface" lang="zh"><p>公式
      <math><semantics><mi>x</mi><annotation encoding="application/x-tex">x</annotation></semantics></math><span aria-hidden="true">x</span>
      <script>irrelevant()</script></p></div>
    <section id="overview"><h2>Overview label</h2>
      <div class="prose-selection-surface" lang="zh"><div class="markdown-content">
        <h2>概述小节</h2><p>AI 内容<button><sup>[p<!-- -->16]</sup></button><button>Copy</button></p>
        <figure><img src="https://paper-assets.alphaxiv.org/paper-figures/01a21620-ca17-76d5-b6ba-5b0d56ed716a/01a21643-bcf7-769f-b048-86db58b73a63.png" alt="示意图"><figcaption>说明</figcaption></figure>
        <figure><img src="https://example.org/untrusted.png"></figure>
      </div></div>
      <div class="prose-selection-surface" lang="ja"><div class="markdown-content"><p>詳細</p></div></div>
    </section>`;
  const translation = extractLocalizedAbstract(markup, 'zh');
  assert.equal(translation.title, '标题');
  assert.match(translation.abstract, /^公式\s+\$x\$$/);
  assert.deepEqual(translation.overview, [
    { tag: 'h2', text: '概述小节' },
    { tag: 'p', text: 'AI 内容[p16]' },
    { tag: 'figure', path: 'paper-figures/01a21620-ca17-76d5-b6ba-5b0d56ed716a/01a21643-bcf7-769f-b048-86db58b73a63.png', alt: '示意图', text: '说明' },
  ]);
  assert.equal(extractLocalizedAbstract(markup, 'ja').abstract, '');
});
