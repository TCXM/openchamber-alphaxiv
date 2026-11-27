import { parse } from 'parse5';
import { paperLinks } from '../src/library.js';
import { paperLanguages } from '../src/paper-languages.js';
import { cardMedia } from './explore.js';
import { LibraryError } from './mcp.js';
import { fetchBounded, getPaperJson, readPaperAbstract } from './paper-text.js';
import { privatePaperId } from './private-pdf.js';

const encoded = id => id.split('/').map(encodeURIComponent).join('/');
const optional = path => getPaperJson(path).catch(() => null);
const audioOrigin = 'https://audio.assets.alphaxiv.org';

export async function readPaperDetails(id, isPrivate, key) {
  const summary = await readPaperAbstract(id, isPrivate, key);
  const versioned = paperLinks(summary.id).pdf ? `${summary.id}v${summary.version}` : summary.id;
  if (isPrivate) return summary;
  const [preview, legacy, extras, similar, audio] = await Promise.all([
    optional(`/papers/v3/${encoded(versioned)}/preview`),
    optional(`/papers/v3/legacy/${encoded(versioned)}`),
    privatePaperId.test(summary.groupId) ? optional(`/papers/v3/${summary.groupId}/extras`) : null,
    optional(`/papers/v3/${encoded(summary.id)}/similar-papers?limit=10`),
    privatePaperId.test(summary.versionId) ? optional(`/papers/v3/${summary.versionId}/audio-summary`) : null,
  ]);
  const group = legacy?.paper?.paper_group;
  const metrics = group?.metrics;
  const versions = Array.isArray(group?.versions) ? group.versions
    .filter(v => !v.withdrawn && Number.isSafeInteger(v.order) && v.order > 0)
    .map(v => v.order).sort((a, b) => b - a) : [];
  const related = (Array.isArray(similar) ? similar : []).flatMap(entry => {
    const id = entry?.universal_paper_id;
    const links = paperLinks(id);
    return links.page && typeof entry.title === 'string'
      ? [{ id, ...links, title: entry.title.slice(0, 500),
        date: typeof entry.publication_date === 'string' ? entry.publication_date.slice(0, 10) : '',
        preview: cardMedia(entry).preview }]
      : [];
  }).slice(0, 10);
  const links = (Array.isArray(extras?.links) ? extras.links : []).flatMap(entry => {
    const url = typeof entry?.url === 'string' ? URL.parse(entry.url) : null;
    return url?.protocol === 'https:' && !url.username && !url.password
      ? [{ url: url.href, label: String(entry.title || entry.label || url.hostname).slice(0, 120) }] : [];
  }).slice(0, 12);
  const media = cardMedia({ ...preview, video_explainer: preview?.video_explainer ?? extras?.videoExplainer },
    { authorLimit: 20, organizationLimit: 8 });
  const comments = Array.isArray(legacy?.comments) ? legacy.comments
    .filter(comment => comment?.tag === 'general' && typeof comment.body === 'string' && !comment.parentCommentId)
    .slice(0, 5).map(comment => ({
      author: String(comment.author?.realName || comment.author?.username || '').slice(0, 100),
      body: comment.body.slice(0, 1600),
    })) : [];
  return {
    ...summary, ...media, versions, related, links,
    rank: extras?.trendingRank,
    views: metrics?.visits_count?.all,
    likes: metrics?.public_total_votes,
    discussions: metrics?.questions_count ?? metrics?.comments_count,
    comments,
    audio: privatePaperId.test(audio?.fileId) ? `${audioOrigin}/files/${audio.fileId}.mp3` : '',
  };
}

const attr = (node, name) => node.attrs?.find(item => item.name === name)?.value;
const hasClass = (node, name) => attr(node, 'class')?.split(/\s+/).includes(name);
function find(node, match) {
  if (match(node)) return node;
  for (const child of node.childNodes ?? []) {
    const found = find(child, match);
    if (found) return found;
  }
}
function text(node) {
  if (!node || ['script', 'style', 'svg'].includes(node.tagName)) return '';
  if (node.tagName === 'button') {
    const citation = (node.childNodes ?? []).map(text).join('').trim();
    return /^\[p[1-9]\d{0,4}\]$/.test(citation) ? citation : '';
  }
  if (node.nodeName === '#text') return node.value;
  if (node.tagName === 'math') {
    const annotation = find(node, el => el.tagName === 'annotation' && attr(el, 'encoding') === 'application/x-tex');
    return annotation ? `$${text(annotation)}$` : (node.childNodes ?? []).map(text).join('');
  }
  if (attr(node, 'aria-hidden') === 'true') return '';
  return (node.childNodes ?? []).map(text).join('');
}

export function extractLocalizedAbstract(html, lang) {
  const document = parse(html);
  const title = text(find(document, node => node.tagName === 'h1')).trim();
  const body = find(document, node => hasClass(node, 'prose-selection-surface') && attr(node, 'lang') === lang
    && !find(node, child => hasClass(child, 'markdown-content')));
  const paragraphs = [];
  function collect(node) {
    if (node.tagName === 'p') paragraphs.push(text(node).trim());
    else for (const child of node.childNodes ?? []) collect(child);
  }
  if (body) collect(body);
  const abstract = paragraphs.filter(Boolean).join('\n\n');
  const overview = find(document, node => node.tagName === 'section' && attr(node, 'id') === 'overview');
  const prose = overview && find(overview, node => hasClass(node, 'prose-selection-surface') && attr(node, 'lang') === lang);
  const content = prose && find(prose, node => hasClass(node, 'markdown-content'));
  const blocks = [];
  function collectOverview(node) {
    if (node.tagName === 'figure') {
      const image = find(node, child => child.tagName === 'img');
      const url = image && URL.parse(attr(image, 'src'));
      const path = url?.pathname.slice(1);
      if (url?.origin === 'https://paper-assets.alphaxiv.org' && /^paper-figures\/[\da-f-]{36}\/[\da-f-]{36}\.(?:png|jpe?g|webp)$/i.test(path)) {
        blocks.push({ tag: 'figure', path, alt: (attr(image, 'alt') ?? '').slice(0, 500),
          text: text(find(node, child => child.tagName === 'figcaption')).trim() });
      }
    } else if (['h2', 'h3', 'h4', 'p', 'li', 'blockquote', 'pre'].includes(node.tagName)) {
      const body = text(node).trim();
      if (body) blocks.push({ tag: node.tagName, text: body });
    } else {
      for (const child of node.childNodes ?? []) collectOverview(child);
    }
  }
  if (content) collectOverview(content);
  return { title, abstract, overview: blocks };
}

export async function readPaperTranslation(id, lang) {
  if (!paperLanguages.some(([code]) => code === lang && code !== 'original')
    || (!paperLinks(id).pdf && !paperLinks(id).alphaPdf)) throw new LibraryError(400, 'Invalid translation request.');
  const response = await fetch(`https://www.alphaxiv.org/${lang === 'en' ? '' : `${lang}/`}abs/${encoded(id)}`, {
    signal: AbortSignal.timeout(10_000), redirect: 'error',
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new LibraryError(response.status, 'Translation unavailable.');
  }
  return extractLocalizedAbstract((await fetchBounded(response, 3_000_000)).toString('utf8'), lang);
}
