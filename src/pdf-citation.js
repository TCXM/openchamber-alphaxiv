import { localeTag } from './i18n.js';

function shortHash(value) {
  let hash = 2166136261;
  for (const char of value) hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
  return (hash >>> 0).toString(36);
}

function previewOf(value, limit) {
  const valueOnOneLine = value.trim().replace(/\s+/gu, ' ');
  if (valueOnOneLine.length <= limit) return valueOnOneLine;
  let prefix = '';
  for (const char of valueOnOneLine) {
    if (prefix.length + char.length >= limit) break;
    prefix += char;
  }
  return `${prefix.trimEnd()}…`;
}

export function pdfCitation(paper, page, selection, version) {
  const first = selection?.first ?? page;
  const last = selection?.last ?? first;
  const pages = first === last ? String(first) : `${first}–${last}`;
  const quote = selection?.text.trim() ?? '';
  const excerpt = quote.slice(0, 2000);
  const id = version && paper.pdf ? `${paper.id.replace(/v\d+$/, '')}v${version}` : paper.id;
  const mcpUrl = `https://www.alphaxiv.org/abs/${id}`;
  // Preserve the existing URLs. The host displays the attachment ID before its
  // title, so put readable text first and the deduplication key at the end.
  const anchor = excerpt ? `${first}-${shortHash(excerpt)}` : String(first);
  const chinese = localeTag() === 'zh-CN';
  const pageLabel = chinese ? `第 ${pages} 页` : `p. ${pages}`;
  const displayId = excerpt
    ? `“${previewOf(excerpt, 58)}” · ${pageLabel} · ${previewOf(paper.title, 34)}`
    : `${previewOf(paper.title, 80)} · ${pageLabel}`;
  const fingerprint = shortHash(JSON.stringify([id, first, last, excerpt]));
  return {
    providerId: 'alphaxiv-library',
    id: `${displayId} · ${fingerprint}`,
    title: excerpt ? paper.title : pageLabel,
    url: `${paper.page}#page=${anchor}`,
    text: [
      chinese ? `alphaXiv 论文：${paper.title}（PDF 第 ${pages} 页）` : `alphaXiv paper: ${paper.title} (PDF page ${pages})`,
      chinese ? `查阅原文：用 alphaXiv MCP 的 get_paper_content（url: ${mcpUrl}，fullText: true）。`
        : `Retrieve the source with alphaXiv MCP get_paper_content (url: ${mcpUrl}, fullText: true).`,
    ].filter(Boolean).join('\n'),
    data: {
      kind: 'pdf-citation', paperId: id, paperTitle: paper.title, page: first,
      type: paper.privatePdf ? 'private' : 'public',
    },
  };
}

export function textCitation(paper, view, selection, version) {
  const id = version && paper.pdf ? `${paper.id.replace(/v\d+$/, '')}v${version}` : paper.id;
  const source = paper.pdf ? `https://www.alphaxiv.org/abs/${id}` : paper.page;
  const mcpUrl = `https://www.alphaxiv.org/abs/${id}`;
  const chinese = localeTag() === 'zh-CN';
  const label = view === 'abstract' ? (chinese ? '摘要' : 'Abstract') : (chinese ? '正文' : 'Full text');
  const section = selection?.section;
  const location = section ? `${label} · ${previewOf(section, 70)}` : label;
  const quote = selection?.text.trim().slice(0, 2000) ?? '';
  const fingerprint = shortHash(JSON.stringify([id, view, selection?.anchor, quote]));
  return {
    providerId: 'alphaxiv-library',
    id: `${quote ? `“${previewOf(quote, 58)}”` : previewOf(paper.title, 80)} · ${label} · ${fingerprint}`,
    title: quote ? paper.title : location,
    url: `${source}#text=${fingerprint}`,
    text: [
      chinese ? `alphaXiv 论文：${paper.title}（${location}）` : `alphaXiv paper: ${paper.title} (${location})`,
      chinese ? `查阅原文：用 alphaXiv MCP 的 get_paper_content（url: ${mcpUrl}，fullText: true）。`
        : `Retrieve the source with alphaXiv MCP get_paper_content (url: ${mcpUrl}, fullText: true).`,
    ].join('\n'),
    data: {
      kind: 'text-citation', paperId: id, paperTitle: paper.title, view,
      ...(selection?.anchor ? { anchor: selection.anchor } : {}),
      type: paper.privatePdf ? 'private' : 'public',
    },
  };
}

export function visiblePdfQuote(selection) {
  const quote = selection?.text.trim();
  if (!quote) return '';
  const excerpt = quote.slice(0, 2000).replace(/\r\n?/g, '\n');
  const text = excerpt + (quote.length > excerpt.length ? '…' : '');
  return text.split('\n').map(line => {
    // Treat the selected PDF text as a literal quote, not Markdown syntax.
    const literal = line.trim().replace(/[\\`*_[\]<>~]/g, '\\$&')
      .replace(/^([#+-])(?=\s|$)/u, '\\$1')
      .replace(/^(\d+)([.)])(?=\s)/u, '$1\\$2');
    return literal ? `> ${literal}` : '>';
  }).join('\n');
}

export function pdfCitationDraft(citation, selection) {
  const quote = visiblePdfQuote(selection);
  // The host's append mode preserves a blank paragraph after inserted text.
  // Keep the source on its own line and let the user continue below.
  return [quote, citation.url].filter(Boolean).join('\n\n') + '\n\n';
}
