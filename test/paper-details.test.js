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
        <h2>概述小节</h2><p>AI 内容</p>
      </div></div>
      <div class="prose-selection-surface" lang="ja"><div class="markdown-content"><p>詳細</p></div></div>
    </section>`;
  const translation = extractLocalizedAbstract(markup, 'zh');
  assert.equal(translation.title, '标题');
  assert.match(translation.abstract, /^公式\s+\$x\$$/);
  assert.deepEqual(translation.overview, [{ tag: 'h2', text: '概述小节' }, { tag: 'p', text: 'AI 内容' }]);
  assert.equal(extractLocalizedAbstract(markup, 'ja').abstract, '');
});
