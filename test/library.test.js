import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchLibrary, LibraryError } from '../service/mcp.js';
import { parseFolders, paperLinks } from '../src/library.js';

test('reads alphaXiv MCP text results from a split SSE stream', async () => {
  const folders = [{ folder_id: 'test', name: '论文' }];
  const wire = `: heartbeat\r\n\r\nevent: message\r\ndata: ${JSON.stringify({
    jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: JSON.stringify({ folders }) }] },
  })}\r\n\r\n`;
  const bytes = new TextEncoder().encode(wire);
  const request = async (url, options) => {
    assert.equal(url, 'https://api.alphaxiv.org/mcp/v1');
    assert.equal(options.headers.Accept, 'application/json, text/event-stream');
    assert.equal(options.redirect, 'error');
    assert.deepEqual(JSON.parse(options.body).params, { name: 'list_library', arguments: { include_papers: true } });
    return new Response(new ReadableStream({
      start(controller) {
        for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
        controller.close();
      },
    }), { headers: { 'Content-Type': 'text/event-stream' } });
  };
  assert.deepEqual(await fetchLibrary('test-key', request), { folders });
});

test('distinguishes missing authorization from a valid empty library', async () => {
  await assert.rejects(fetchLibrary('test-key', async () => new Response(null, { status: 401 })), {
    name: 'Error', status: 401,
  });
  const empty = Response.json({ id: 1, result: { structuredContent: { folders: [] } } });
  assert.deepEqual(await fetchLibrary('test-key', async () => empty), { folders: [] });
  await assert.rejects(fetchLibrary('test-key', async () => Response.json({ id: 1, error: {} })), LibraryError);
});

test('orders nested folders, preserves truncated counts and keeps private PDF links on alphaXiv', () => {
  const folders = parseFolders([
    { folder_id: 'child', parent_id: 'root', name: 'Child', paper_count: 51, papers_truncated: true, papers: [
      { universal_paper_id: '1706.03762', title: 'Transformer', type: 'public' },
      { universal_paper_id: 'some-private-id', title: 'Private paper', type: 'private' },
    ] },
    { folder_id: 'root', name: 'Root' },
  ]);
  assert.deepEqual(folders.map(f => [f.id, f.depth]), [['root', 0], ['child', 1]]);
  assert.equal(folders[1].total, 51);
  assert.equal(folders[1].truncated, true);
  assert.equal(folders[1].papers[0].pdf, 'https://arxiv.org/pdf/1706.03762');
  assert.equal(folders[1].papers[1].pdf, undefined);
  assert.equal(folders[1].papers[1].privatePdf, true);
  assert.equal(folders[1].papers[1].page, 'https://www.alphaxiv.org/private/some-private-id');
  assert.deepEqual(paperLinks('//example.org/secret'), {});
});
