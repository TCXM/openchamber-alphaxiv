import { parse } from 'parse5';
import { LibraryError } from './mcp.js';
import { privatePaperId } from './private-pdf.js';
import { isAlphaPdfId } from '../src/library.js';

const apiOrigin = 'https://api.alphaxiv.org';
const arxiv = 'https://arxiv.org';
const assetOrigin = 'https://paper-assets.alphaxiv.org';
const publicIdPattern = /^(\d{4}\.\d{4,5}|[a-z][a-z0-9.-]*\/\d{7})(?:v([1-9]\d*))?$/i;
const assetPathPattern = /^figures\/([\w.-]+(?:\/[\w.-]+)?v[1-9]\d*)\/([\w .()+%-]+\.(?:png|jpe?g|webp|gif))$/i;
const markup = new Set('section div header h1 h2 h3 h4 h5 h6 p span strong b i em cite small sup sub ul ol li dl dt dd blockquote pre code figure figcaption table caption thead tbody tfoot tr td th colgroup col br hr a img math semantics annotation mi mn mo mtext mspace mrow mfrac msqrt mroot msup msub msubsup munderover munder mover mtable mtr mtd mmultiscripts mprescripts mstyle mfenced merror mphantom none'.split(' '));
const excluded = new Set(['script', 'style', 'noscript', 'iframe', 'object', 'embed', 'nav', 'svg', 'annotation-xml', 'template', 'form']);
const classes = new Set('ltx_title ltx_abstract ltx_authors ltx_bibliography ltx_equation ltx_eqn_table ltx_tabular ltx_tag ltx_para'.split(' '));
const voidTags = new Set(['img', 'br', 'hr', 'col']);
const escape = value => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);

function findArticle(node) {
  if (node.tagName === 'article' && node.attrs.some(attr => attr.name === 'class' && attr.value.split(/\s+/).includes('ltx_document'))) return node;
  for (const child of node.childNodes ?? []) {
    const article = findArticle(child);
    if (article) return article;
  }
}

export function extractArxivArticle(html, source, versionedId) {
  const article = findArticle(parse(html));
  if (!article) return '';
  function render(node) {
    if (node.nodeName === '#text') return escape(node.value);
    const tag = node.tagName;
    if (excluded.has(tag)) return '';
    const children = () => (node.childNodes ?? []).map(render).join('');
    if (!markup.has(tag)) return children();
    const attr = Object.fromEntries(node.attrs.map(({ name, value }) => [name, value]));
    const safe = {};
    if (attr.id && /^[\w.:-]+$/.test(attr.id)) safe.id = `paper-${attr.id}`;
    if (attr.class) safe.class = attr.class.split(/\s+/).filter(value => classes.has(value)).join(' ');
    if (tag === 'a' && /^#[\w.:-]+$/.test(attr.href)) safe.href = `#paper-${attr.href.slice(1)}`;
    if (tag === 'img') {
      const url = attr.src && URL.parse(attr.src, source);
      if (url?.origin !== arxiv || !url.pathname.startsWith(`/html/${versionedId}/`)) return '';
      safe['data-paper-image'] = url.href;
      safe.alt = attr.alt ?? '';
      for (const dimension of ['width', 'height']) {
        if (/^[1-9]\d{0,4}$/.test(attr[dimension])) safe[dimension] = attr[dimension];
      }
    }
    for (const name of ['rowspan', 'colspan']) {
      if (['td', 'th', 'mtd'].includes(tag) && /^[1-9]\d{0,2}$/.test(attr[name])) safe[name] = attr[name];
    }
    if (tag === 'math' && attr.display === 'block') safe.display = 'block';
    if (tag === 'annotation' && attr.encoding === 'application/x-tex') safe.encoding = attr.encoding;
    const attributes = Object.entries(safe).map(([name, value]) => ` ${name}="${escape(value)}"`).join('');
    return `<${tag}${attributes}>${voidTags.has(tag) ? '' : `${children()}</${tag}>`}`;
  }
  const body = article.childNodes.map(render).join('');
  return body.trim().length > 500 && /<p[ >]/.test(body) ? body : '';
}

export async function fetchBounded(response, maxBytes) {
  if (!response.body || Number(response.headers.get('content-length')) > maxBytes) {
    await response.body?.cancel();
    throw new LibraryError(413, '文件太大，无法在工作台打开。');
  }
  const chunks = [];
  let size = 0;
  const reader = response.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, size);
      size += value.byteLength;
      if (size > maxBytes) throw new LibraryError(413, '文件太大，无法在工作台打开。');
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export async function getPaperJson(path, maxBytes = 4_000_000, headers) {
  const response = await fetch(`${apiOrigin}${path}`, {
    redirect: 'error', signal: AbortSignal.timeout(7000), headers,
  });
  if (!response.ok) {
    await response.body?.cancel();
    if ([401, 403, 404].includes(response.status)) throw new LibraryError(response.status, 'alphaXiv 没有可读取的内容。');
    throw new LibraryError(502, '无法读取 alphaXiv 正文。');
  }
  return JSON.parse((await fetchBounded(response, maxBytes)).toString('utf8'));
}

export async function readPaperAbstract(id, isPrivate, key) {
  const arxivId = publicIdPattern.exec(id);
  if (!(isPrivate ? privatePaperId.test(id) : arxivId || isAlphaPdfId(id))) {
    throw new LibraryError(400, 'Invalid paper identifier.');
  }
  if (isPrivate && !key) throw new LibraryError(401, '请先连接 alphaXiv 账号。');
  const paper = await getPaperJson(`/papers/v3/${id.split('/').map(encodeURIComponent).join('/')}`, 256_000,
    isPrivate ? { Authorization: `Bearer ${key}` } : undefined);
  if (paper?.type !== (isPrivate ? 'private' : 'public') || paper.universalId !== (arxivId?.[1] ?? id)
    || (arxivId?.[2] && Number(arxivId[2]) !== paper.versionOrder)) {
    throw new LibraryError(404, 'Paper metadata unavailable.');
  }
  return {
    id: paper.universalId, version: paper.versionOrder, versionId: paper.versionId, groupId: paper.groupId,
    title: typeof paper.title === 'string' ? paper.title : '',
    abstract: typeof paper.abstract === 'string' ? paper.abstract.trim() : '',
    bibtex: typeof paper.citationBibtex === 'string' ? paper.citationBibtex.slice(0, 8000) : '',
    published: Number.isFinite(paper.firstPublicationDate) && Math.abs(paper.firstPublicationDate) <= 8.64e15
      ? new Date(paper.firstPublicationDate).toISOString().slice(0, 10) : '',
  };
}

async function paperMetadata(id) {
  const publicId = publicIdPattern.exec(id);
  if (!publicId) throw new LibraryError(400, '只有 arXiv 论文支持正文模式。');
  const metadata = await getPaperJson(`/papers/v3/${id.split('/').map(encodeURIComponent).join('/')}`, 256_000);
  if (!metadata || metadata.universalId !== publicId[1] || metadata.type !== 'public'
    || !Number.isSafeInteger(metadata.versionOrder) || metadata.versionOrder < 1
    || (publicId[2] && Number(publicId[2]) !== metadata.versionOrder)
    || !privatePaperId.test(metadata.versionId ?? '') || !privatePaperId.test(metadata.groupId ?? '')) {
    throw new LibraryError(404, '找不到这一版本的正文。');
  }
  return { ...metadata, versionedId: `${metadata.universalId}v${metadata.versionOrder}` };
}

export async function readPaperText(id) {
  const paper = await paperMetadata(id);
  const url = `${arxiv}/html/${paper.versionedId}`;
  // Do not let a missing or slow HTML conversion hold up the text fallback.
  const rich = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(2000) })
    .then(async response => {
      if (!response.ok || !/^text\/html\b/i.test(response.headers.get('content-type') ?? '')) {
        await response.body?.cancel();
        return '';
      }
      return extractArxivArticle((await fetchBounded(response, 4_000_000)).toString('utf8'), url, paper.versionedId);
    })
    .catch(() => '');
  if (rich) return { source: 'arxiv', html: rich, version: paper.versionOrder };
  const fullText = await getPaperJson(`/papers/v3/${paper.versionId}/full-text`);
  const pages = (Array.isArray(fullText.pages) ? fullText.pages : [])
    .filter(page => Number.isSafeInteger(page?.pageNumber) && page.pageNumber > 0 && typeof page.text === 'string' && page.text.trim())
    .sort((a, b) => a.pageNumber - b.pageNumber)
    .map(({ pageNumber, text }) => ({ number: pageNumber, text }));
  if (!pages.length) throw new LibraryError(404, '这篇论文暂时没有可读取的正文。');
  return { source: 'alphaxiv', pages, version: paper.versionOrder };
}

export async function listFigures(id, version) {
  const paper = await paperMetadata(id);
  if (paper.versionOrder !== version) throw new LibraryError(404, '此版本没有可用的配图。');
  const { figures } = await getPaperJson(`/papers/v3/${paper.groupId}/figures`, 256_000);
  return (Array.isArray(figures) ? figures : [])
    .filter(path => typeof path === 'string' && assetPathPattern.exec(path)?.[1] === paper.versionedId)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

export async function readFigure(path) {
  const versionedId = assetPathPattern.exec(path)?.[1];
  const overviewImage = /^paper-figures\/([\da-f-]{36})\/([\da-f-]{36})\.(?:png|jpe?g|webp)$/i.exec(path);
  if (!(versionedId && publicIdPattern.test(versionedId))
    && !(overviewImage && privatePaperId.test(overviewImage[1]) && privatePaperId.test(overviewImage[2]))) {
    throw new LibraryError(400, '无法识别这张配图。');
  }
  const url = `${assetOrigin}/${path.split('/').map(encodeURIComponent).join('/')}`;
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10000) });
  const mime = response.headers.get('content-type')?.split(';')[0];
  if (!response.ok || !/^image\/(?:png|jpeg|gif|webp)$/.test(mime ?? '')) {
    await response.body?.cancel();
    throw new LibraryError(404, '配图暂不可用。');
  }
  return { mime, data: (await fetchBounded(response, 3_000_000)).toString('base64') };
}
