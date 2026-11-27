const modern = /^\d{4}\.\d{4,5}(?:v\d+)?$/;
const legacy = /^[a-z][a-z0-9.-]*\/\d{7}(?:v\d+)?$/i;
const alphaId = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const alphaSlug = /^\d{4}\.[a-z0-9][a-z0-9-]{0,110}$/i;
export const isAlphaPdfId = id => alphaId.test(id) || alphaSlug.test(id);

export function paperLinks(id, type) {
  if (typeof id !== 'string') return {};
  if (type === 'private') {
    if (!/^[\w-]{1,120}$/.test(id)) return {};
    return { page: `https://www.alphaxiv.org/private/${id}`, privatePdf: true };
  }
  if (modern.test(id) || legacy.test(id)) {
    return {
      page: `https://www.alphaxiv.org/abs/${id}`,
      pdf: `https://arxiv.org/pdf/${id}`,
    };
  }
  if (isAlphaPdfId(id) || /^[\w-]{1,120}$/.test(id)) {
    return { page: `https://www.alphaxiv.org/abs/${id}`, ...(isAlphaPdfId(id) ? { alphaPdf: true } : {}) };
  }
  return {};
}

export function parseFolders(folders) {
  const byId = new Map();
  for (const value of folders ?? []) {
    if (typeof value?.folder_id !== 'string' || byId.has(value.folder_id)) continue;
    const papers = [];
    for (const paper of Array.isArray(value.papers) ? value.papers : []) {
      const id = paper?.universal_paper_id ?? paper?.id;
      if (typeof id !== 'string') continue;
      papers.push({
        id,
        title: typeof paper.title === 'string' ? paper.title : id,
        date: typeof paper.publication_date === 'string' ? paper.publication_date.slice(0, 10) : '',
        ...paperLinks(id, paper.type),
      });
    }
    byId.set(value.folder_id, {
      id: value.folder_id,
      name: typeof value.name === 'string' ? value.name : value.folder_id,
      type: typeof value.type === 'string' ? value.type : 'custom',
      parent: value.parent_id,
      total: Number.isInteger(value.paper_count) ? value.paper_count : papers.length,
      truncated: value.papers_truncated === true,
      papers,
    });
  }
  const ordered = [];
  const visited = new Set();
  const visit = (folder, depth) => {
    if (visited.has(folder.id)) return;
    visited.add(folder.id);
    ordered.push({ ...folder, depth });
    for (const child of byId.values()) {
      if (child.parent === folder.id) visit(child, depth + 1);
    }
  };
  for (const folder of byId.values()) {
    if (!byId.has(folder.parent)) visit(folder, 0);
  }
  for (const folder of byId.values()) visit(folder, 0);
  return ordered;
}

export const demoFolders = parseFolders([
  {
    folder_id: 'demo-reading', name: 'readingFolder', paper_count: 3,
    papers: [
      { universal_paper_id: '1706.03762', title: 'Attention Is All You Need', publication_date: '2017-06-12', type: 'public' },
      { universal_paper_id: '2304.02643', title: 'Segment Anything', publication_date: '2023-04-05', type: 'public' },
      { universal_paper_id: '2406.09246', title: 'OpenVLA: An Open-Source Vision-Language-Action Model', publication_date: '2024-06-13', type: 'public' },
    ],
  },
  {
    folder_id: 'demo-robotics', parent_id: 'demo-reading', name: 'roboticsFolder', paper_count: 2,
    papers: [
      { universal_paper_id: '2406.09246', title: 'OpenVLA: An Open-Source Vision-Language-Action Model', publication_date: '2024-06-13', type: 'public' },
      { universal_paper_id: '2410.24164', title: 'π₀: A Vision-Language-Action Flow Model for General Robot Control', publication_date: '2024-10-31', type: 'public' },
    ],
  },
]);
