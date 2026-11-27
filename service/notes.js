import { LibraryError } from './mcp.js';
import { fetchBounded } from './paper-text.js';
import { privatePaperId as uuid } from './private-pdf.js';

const origin = 'https://api.alphaxiv.org';
const arxivId = /^(?:\d{4}\.\d{4,5}|[a-z][a-z0-9.-]*\/\d{7})(?:v[1-9]\d*)?$/i;

async function requestNotes(path, key) {
  if (!key) throw new LibraryError(401, '请先在论文库连接 alphaXiv 账号。');
  const response = await fetch(`${origin}${path}`, {
    headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(9000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    const message = response.status === 401 || response.status === 403
      ? '当前 alphaXiv 账号未获授权。' : `alphaXiv 批注请求未成功（HTTP ${response.status}）。`;
    throw new LibraryError(response.status, message);
  }
  if (response.status === 204) return null;
  const bytes = await fetchBounded(response, 3_000_000);
  return bytes.length ? JSON.parse(bytes.toString('utf8')) : null;
}

export async function noteVersion(id, key) {
  if (!uuid.test(id) && !arxivId.test(id)) throw new LibraryError(400, '无法识别论文版本。');
  const paper = await requestNotes(`/papers/v3/${id.split('/').map(encodeURIComponent).join('/')}`, key);
  if (!uuid.test(paper?.versionId ?? '') || !uuid.test(paper?.groupId ?? '') || !Number.isSafeInteger(paper.versionOrder)) {
    throw new LibraryError(404, '未找到对应的 alphaXiv 论文版本。');
  }
  return { versionId: paper.versionId, groupId: paper.groupId, versionOrder: paper.versionOrder };
}

export async function readNotes(versionId, key) {
  const version = await noteVersion(versionId, key);
  if (version.versionId !== versionId) throw new LibraryError(404, '未找到对应的 alphaXiv 论文版本。');
  const notes = await requestNotes(`/papers/v3/groups/${version.groupId}/notes`, key);
  return {
    body: typeof notes?.body === 'string' ? notes.body : '',
    highlights: (Array.isArray(notes?.highlights) ? notes.highlights : []).filter(note => note?.paperVersionId === versionId),
  };
}
