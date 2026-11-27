import { LibraryError } from './mcp.js';
import { isAlphaPdfId } from '../src/library.js';

const apiOrigin = 'https://api.alphaxiv.org';
const assetOrigin = 'https://pdfs.assets.alphaxiv.org';
export const pdfChunkSize = 512 * 1024;
const maxPdfSize = 50 * 1024 * 1024;
export const privatePaperId = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const timeout = () => AbortSignal.timeout(12_000);

export async function resolveAlphaPdf(id, key, request = fetch, isPrivate = true) {
  return (await resolveAlphaPdfSource(id, key, request, isPrivate)).asset;
}

export async function resolveAlphaPdfSource(id, key, request = fetch, isPrivate = true) {
  if (!(isPrivate ? privatePaperId.test(id) : isAlphaPdfId(id))) throw new LibraryError(400, '无法识别这篇论文的编号。');
  const headers = isPrivate && key ? { Authorization: `Bearer ${key}` } : {};
  const metadata = await request(`${apiOrigin}/papers/v3/${id}`, {
    headers, signal: timeout(), redirect: 'error',
  });
  if (!metadata.ok) {
    await metadata.body?.cancel();
    if ([401, 403, 404].includes(metadata.status)) throw new LibraryError(403, '当前 alphaXiv 账号无法访问这篇论文。');
    throw new LibraryError(502, '无法读取 alphaXiv 论文信息。');
  }
  const paper = await metadata.json();
  if (paper.type !== (isPrivate ? 'private' : 'public') || paper.universalId !== id || !Number.isSafeInteger(paper.versionOrder) || paper.versionOrder < 1) {
    throw new LibraryError(404, 'alphaXiv 没有返回可读取的论文版本。');
  }
  const pdf = await request(`${apiOrigin}/papers/v3/pdf/${id}v${paper.versionOrder}`, {
    headers, signal: timeout(), redirect: 'manual',
  });
  await pdf.body?.cancel();
  const location = pdf.headers.get('location');
  const asset = location && /^[\x21-\x7e]+$/.test(location) ? URL.parse(location) : null;
  if (![301, 302, 303, 307, 308].includes(pdf.status) || asset?.origin !== assetOrigin || asset.username || asset.password) {
    throw new LibraryError(502, 'alphaXiv 未返回可读取的 PDF，请尝试在原站打开。');
  }
  return { asset, versionId: paper.versionId };
}

export async function readPdfChunk(asset, start, end, expectedTotal, request = fetch) {
  // Keep the API credential on api.alphaxiv.org; the PDF CDN gets only Range.
  const response = await request(asset, {
    headers: { Range: `bytes=${start}-${end}` }, signal: timeout(), redirect: 'error',
  });
  const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get('content-range') ?? '');
  const total = Number(range?.[3]);
  const last = Math.min(end, total - 1);
  if (response.status !== 206 || !range || Number(range[1]) !== start || Number(range[2]) !== last
    || (expectedTotal !== undefined && total !== expectedTotal) || total > maxPdfSize || last < start || !response.body) {
    await response.body?.cancel();
    if (total > maxPdfSize) throw new LibraryError(413, '这份 PDF 超过 50 MB，请在原站打开。');
    throw new LibraryError(502, 'alphaXiv 未能读取这段 PDF，请重试或在原站打开。');
  }
  const bytes = Buffer.alloc(last - start + 1);
  const reader = response.body.getReader();
  let offset = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (offset + value.byteLength > bytes.length) throw new LibraryError(502, 'alphaXiv 返回的 PDF 长度异常。');
      bytes.set(value, offset);
      offset += value.byteLength;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  if (offset !== bytes.length || (start === 0 && !bytes.subarray(0, 1024).includes('%PDF-'))) {
    throw new LibraryError(502, 'alphaXiv 未返回有效的 PDF。');
  }
  return { data: bytes.toString('base64'), total };
}
