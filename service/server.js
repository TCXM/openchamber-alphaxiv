import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { fetchLibrary, LibraryError, saveLibraryPaper } from './mcp.js';
import { pdfChunkSize, readPdfChunk, resolveAlphaPdfSource } from './private-pdf.js';
import { listFigures, readFigure, readPaperText } from './paper-text.js';
import { readPaperDetails, readPaperTranslation } from './paper-details.js';
import { paperLinks } from '../src/library.js';
import { noteVersion, readNotes } from './notes.js';
import { readExplore } from './explore.js';
import { createPaperCache, paperCacheTtl } from '../src/paper-cache.js';

const { OPENCHAMBER_SERVICE_PORT, OPENCHAMBER_SERVICE_TOKEN, OPENCHAMBER_SERVICE_DATA_DIR } = process.env;
const port = Number(OPENCHAMBER_SERVICE_PORT);
if (!port || !OPENCHAMBER_SERVICE_TOKEN || !OPENCHAMBER_SERVICE_DATA_DIR) {
  throw new Error('Start this service through OpenChamber.');
}
const expected = Buffer.from(`Bearer ${OPENCHAMBER_SERVICE_TOKEN}`);
const keyPath = join(OPENCHAMBER_SERVICE_DATA_DIR, 'alphaxiv.key');
const pdfs = new Map();
const maxReaders = 16;
const readerTtl = 10 * 60 * 1000;
const keyId = key => createHash('sha256').update(key).digest('hex');
const paperCache = createPaperCache({ maxEntries: 96, maxBytes: 28 * 1024 * 1024 });
const privateCache = createPaperCache({ maxEntries: 64, maxBytes: 16 * 1024 * 1024 });
const pdfCache = createPaperCache({ maxEntries: 96, maxBytes: 40 * 1024 * 1024 });

function cachedPaper(path, params, load, account) {
  const cache = account ? privateCache : paperCache;
  return cache.get(JSON.stringify([path, account, ...params]), paperCacheTtl[path], load);
}

function cachedChunk(asset, start, total, account) {
  const cache = account ? privateCache : pdfCache;
  return cache.get(JSON.stringify(['pdf-chunk', account, asset.href, start, total]), readerTtl,
    () => readPdfChunk(asset, start, start + pdfChunkSize - 1, total));
}

const getKey = () => readFile(keyPath, 'utf8').catch(error => {
  if (error.code !== 'ENOENT') throw error;
  return null;
});

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

async function readKey(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk.toString();
    if (body.length > 4096) throw new LibraryError(400, 'API key 太长。');
  }
  let key;
  try {
    key = JSON.parse(body).key?.trim();
  } catch {
    throw new LibraryError(400, '无法读取 API key。');
  }
  if (!key || !/^[!-~]{12,2048}$/.test(key)) throw new LibraryError(400, '请输入有效的 API key。');
  return key;
}

async function saveKey(key) {
  await mkdir(OPENCHAMBER_SERVICE_DATA_DIR, { recursive: true, mode: 0o700 });
  const temp = `${keyPath}.${randomUUID()}`;
  try {
    await writeFile(temp, key, { flag: 'wx', mode: 0o600 });
    await rename(temp, keyPath);
  } finally {
    await rm(temp, { force: true });
  }
}

createServer(async (req, res) => {
  const actual = Buffer.from(req.headers.authorization ?? '');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return json(res, 401, { error: 'Unauthorized' });
  }
  try {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (req.method === 'GET' && req.url === '/health') return json(res, 200, { ok: true });
    if (req.method === 'GET' && url.pathname === '/explore') {
      const personal = url.searchParams.get('sort') === 'for-you' && !url.searchParams.get('q')?.trim();
      return json(res, 200, await readExplore(url.searchParams, { key: personal ? await getKey() : null }));
    }
    if (req.method === 'GET' && req.url === '/library') {
      const key = await getKey();
      if (!key) return json(res, 200, { connected: false });
      return json(res, 200, { connected: true, ...await fetchLibrary(key) });
    }
    if (req.method === 'POST' && req.url === '/account') {
      const key = await readKey(req);
      const library = await fetchLibrary(key);
      await saveKey(key);
      pdfs.clear();
      privateCache.clear();
      return json(res, 200, { connected: true, ...library });
    }
    if (req.method === 'DELETE' && req.url === '/account') {
      await rm(keyPath, { force: true });
      pdfs.clear();
      privateCache.clear();
      return json(res, 200, { connected: false });
    }
    if (req.method === 'GET' && url.pathname === '/paper/abstract') {
      const isPrivate = url.searchParams.get('private') === 'true';
      const id = url.searchParams.get('id') ?? '';
      const key = isPrivate ? await getKey() : null;
      if (isPrivate && !key) throw new LibraryError(401, '请先连接 alphaXiv 账号。');
      const details = await cachedPaper(url.pathname, [id], () => readPaperDetails(id, isPrivate, key), key ? keyId(key) : null);
      if (key && await getKey() !== key) throw new LibraryError(401, '请先连接 alphaXiv 账号。');
      return json(res, 200, details);
    }
    if (req.method === 'GET' && url.pathname === '/paper/translation') {
      const id = url.searchParams.get('id') ?? '';
      const lang = url.searchParams.get('lang') ?? '';
      return json(res, 200, await cachedPaper(url.pathname, [id, lang], () => readPaperTranslation(id, lang)));
    }
    if (req.method === 'POST' && url.pathname === '/paper/save') {
      const key = await getKey();
      if (!key) throw new LibraryError(401, 'Connect alphaXiv to save a paper.');
      const id = url.searchParams.get('id') ?? '';
      const folder = url.searchParams.get('folder') ?? '';
      if (!paperLinks(id).page || (folder && !/^[\da-f]{8}-[\da-f]{4}-7[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(folder))) {
        throw new LibraryError(400, 'Invalid paper or folder.');
      }
      return json(res, 200, await saveLibraryPaper(key, id, folder));
    }
    if (req.method === 'GET' && ['/paper/text', '/paper/figures'].includes(url.pathname)) {
      const id = url.searchParams.get('id') ?? '';
      if (url.pathname === '/paper/text') return json(res, 200, await cachedPaper(url.pathname, [id], () => readPaperText(id)));
      const version = Number(url.searchParams.get('version'));
      return json(res, 200, await cachedPaper(url.pathname, [id, version], async () => ({ figures: await listFigures(id, version) })));
    }
    if (req.method === 'GET' && url.pathname === '/paper/figure') {
      const path = url.searchParams.get('path') ?? '';
      return json(res, 200, await cachedPaper(url.pathname, [path], () => readFigure(path)));
    }
    if (req.method === 'GET' && url.pathname === '/notes/version') {
      return json(res, 200, await noteVersion(url.searchParams.get('id') ?? '', await getKey()));
    }
    if (req.method === 'GET' && url.pathname === '/notes') {
      const version = url.searchParams.get('version') ?? '';
      return json(res, 200, await readNotes(version, await getKey()));
    }
    if (req.method === 'GET' && url.pathname === '/pdf/open') {
      const isPrivate = url.searchParams.get('public') !== 'true';
      const key = isPrivate ? await getKey() : null;
      if (isPrivate && !key) throw new LibraryError(401, '请先连接 alphaXiv 账号。');
      const account = key ? keyId(key) : null;
      const id = url.searchParams.get('id') ?? '';
      const cache = account ? privateCache : pdfCache;
      const { asset, versionId } = await cache.get(JSON.stringify(['pdf-source', account, id]), 5 * 60_000,
        () => resolveAlphaPdfSource(id, key, fetch, isPrivate));
      const first = await cachedChunk(asset, 0, undefined, account);
      if (key && await getKey() !== key) throw new LibraryError(401, '请先连接 alphaXiv 账号。');
      for (const [id, entry] of pdfs) {
        if (entry.expires <= Date.now()) pdfs.delete(id);
      }
      if (pdfs.size >= maxReaders) pdfs.delete(pdfs.keys().next().value);
      const handle = randomUUID();
      pdfs.set(handle, { asset, total: first.total, keyId: account, expires: Date.now() + readerTtl });
      return json(res, 200, { ...first, handle, chunkSize: pdfChunkSize, versionId });
    }
    if (req.method === 'GET' && url.pathname === '/pdf/chunk') {
      const handle = url.searchParams.get('handle');
      const entry = pdfs.get(handle);
      const key = entry?.keyId ? await getKey() : null;
      if (!entry || entry.expires <= Date.now() || (entry.keyId && (!key || entry.keyId !== keyId(key)))) {
        pdfs.delete(handle);
        throw new LibraryError(410, '阅读连接已过期，请重新打开这篇论文。');
      }
      const rawOffset = url.searchParams.get('start') ?? '';
      const start = Number(rawOffset);
      if (!/^\d+$/.test(rawOffset) || !Number.isSafeInteger(start) || start % pdfChunkSize !== 0 || start >= entry.total) {
        throw new LibraryError(400, 'PDF 位置无效。');
      }
      entry.expires = Date.now() + readerTtl;
      const chunk = await cachedChunk(entry.asset, start, entry.total, entry.keyId);
      if (entry.keyId && await getKey() !== key) throw new LibraryError(410, '阅读连接已过期，请重新打开这篇论文。');
      return json(res, 200, chunk);
    }
    return json(res, 404, { error: 'Not found' });
  } catch (error) {
    return json(res, error instanceof LibraryError ? error.status : 502, {
      error: error instanceof LibraryError ? error.message : '暂时无法连接 alphaXiv，请检查服务端网络后重试。',
    });
  }
}).listen(port, '127.0.0.1');
