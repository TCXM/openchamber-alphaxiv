const endpoint = 'https://api.alphaxiv.org/mcp/v1';

export class LibraryError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function unwrap(message, name) {
  if (message.error || message.result?.isError) {
    throw new LibraryError(502, 'alphaXiv 无法读取论文库，请稍后重试。');
  }
  const text = message.result?.content?.find(part => part.type === 'text')?.text;
  if (name === 'save_papers_to_folder') {
    if (!message.result) throw new LibraryError(502, 'alphaXiv did not confirm the save.');
    return { saved: true };
  }
  return message.result?.structuredContent?.folders ? message.result.structuredContent : JSON.parse(text ?? 'null');
}

export async function fetchLibrary(key, request = fetch) {
  const result = await callMcp(key, 'list_library', { include_papers: true }, request);
  if (!Array.isArray(result?.folders)) throw new LibraryError(502, 'alphaXiv 返回了无法识别的书库格式。');
  return { folders: result.folders };
}

export function saveLibraryPaper(key, id, folder) {
  return callMcp(key, 'save_papers_to_folder', {
    paper_ids_or_urls: [id], ...(folder ? { folder_id: folder } : {}),
  });
}

async function callMcp(key, name, args, request = fetch) {
  const response = await request(endpoint, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(12_000),
    headers: {
      Authorization: `Bearer ${key}`,
      Accept: 'application/json, text/event-stream',
      'Content-Type': 'application/json',
      'MCP-Protocol-Version': '2025-11-25',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  });
  if (response.status === 401 || response.status === 403) {
    await response.body?.cancel();
    throw new LibraryError(401, 'alphaXiv 拒绝了当前 API key，请检查或重新连接。');
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new LibraryError(502, `alphaXiv 请求失败（HTTP ${response.status}）。`);
  }
  if (!response.body) throw new LibraryError(502, 'alphaXiv 返回了空响应。');
  const sse = response.headers.get('content-type')?.includes('text/event-stream');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let pending = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        pending += decoder.decode();
        if (!sse) return unwrap(JSON.parse(pending), name);
        break;
      }
      bytes += value.byteLength;
      if (bytes > 5_000_000) throw new LibraryError(502, '论文库响应过大。');
      pending += decoder.decode(value, { stream: true });
      if (!sse) continue;
      let boundary;
      while ((boundary = /\r?\n\r?\n/.exec(pending))) {
        const event = pending.slice(0, boundary.index);
        pending = pending.slice(boundary.index + boundary[0].length);
        const data = event.split(/\r?\n/)
          .filter(line => line.startsWith('data:'))
          .map(line => line.slice(5).replace(/^ /, '')).join('\n');
        if (!data) continue;
        const message = JSON.parse(data);
        if (message.id === 1) return unwrap(message, name);
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  throw new LibraryError(502, 'alphaXiv 未返回书库结果。');
}
