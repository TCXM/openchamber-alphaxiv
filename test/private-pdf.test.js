import assert from 'node:assert/strict';
import test from 'node:test';
import { readPdfChunk, resolveAlphaPdf } from '../service/private-pdf.js';

const id = 'd351c081-59ab-4f7a-b4d3-3d463df82066';
const asset = 'https://pdfs.assets.alphaxiv.org/example.pdf';

test('authorizes the private version before resolving the CDN location', async () => {
  const requests = [];
  const url = await resolveAlphaPdf(id, 'test-key', async (url, options) => {
    requests.push({ url, options });
    if (requests.length === 1) {
      return Response.json({ type: 'private', universalId: id, versionOrder: 3 });
    }
    return new Response(null, { status: 302, headers: { Location: asset } });
  });
  assert.equal(url.href, asset);
  assert.deepEqual(requests.map(request => request.url), [
    `https://api.alphaxiv.org/papers/v3/${id}`, `https://api.alphaxiv.org/papers/v3/pdf/${id}v3`,
  ]);
  assert(requests.every(request => request.options.headers.Authorization === 'Bearer test-key'));
  assert.equal(requests[1].options.redirect, 'manual');
  await assert.rejects(resolveAlphaPdf(id, 'test-key', async () => new Response(null, { status: 404 })), { status: 403 });
});

test('rejects off-origin PDF redirects', async () => {
  await assert.rejects(resolveAlphaPdf(id, 'test-key', async url => (
    url.includes('/pdf/')
      ? Response.redirect('https://example.org/file.pdf')
      : Response.json({ type: 'private', universalId: id, versionOrder: 1 })
  )), { status: 502 });
});

test('resolves a public alphaXiv PDF anonymously and rejects private papers on that path', async () => {
  const publicId = '2611.example-paper';
  const url = await resolveAlphaPdf(publicId, 'test-key', async (url, { headers }) => {
    assert.deepEqual(headers, {});
    if (url.endsWith(`/${publicId}`)) {
      return Response.json({ type: 'public', universalId: publicId, versionOrder: 1 });
    }
    assert(url.endsWith(`/pdf/${publicId}v1`));
    return Response.redirect(asset);
  }, false);
  assert.equal(url.href, asset);
  await assert.rejects(resolveAlphaPdf(id, null, async url => {
    assert(!url.includes('/pdf/'));
    return Response.json({ type: 'private', universalId: id, versionOrder: 1 });
  }, false), { status: 404 });
});

test('reads a bounded range from the CDN without passing credentials', async () => {
  const body = '%PDF-1.7';
  const data = await readPdfChunk(new URL(asset), 0, 1023, undefined, async (url, options) => {
    assert.equal(url.href, asset);
    assert.deepEqual(options.headers, { Range: 'bytes=0-1023' });
    return new Response(body, { status: 206, headers: { 'Content-Range': 'bytes 0-7/8' } });
  });
  assert.equal(data.total, 8);
  assert.equal(Buffer.from(data.data, 'base64').toString(), body);
  await assert.rejects(readPdfChunk(new URL(asset), 0, 1023, undefined, async () => new Response(body)), { status: 502 });
});
