import { paperLinks } from '../src/library.js';
import { LibraryError } from './mcp.js';
import { fetchBounded } from './paper-text.js';

const origin = 'https://api.alphaxiv.org';
const pageSize = 20;
const sorts = { 'for-you': 'ForYou', hot: 'Hot', recent: 'Recent' };
const validCursor = cursor => /^[\w:-]{1,256}$/.test(cursor);
const thumbnails = 'https://thumbnails.assets.alphaxiv.org';
const explainers = 'https://explainers.assets.alphaxiv.org';
const profileAssets = ['https://user.assets.alphaxiv.org', 'https://proxy.assets.alphaxiv.org'];

function assetUrl(value, ...origins) {
  if (typeof value !== 'string' || value.length > 2048) return '';
  const url = URL.parse(value);
  return url && origins.includes(url.origin) && !url.username && !url.password ? url.href : '';
}

export function cardMedia(entry, { authorLimit = 3, organizationLimit = 2 } = {}) {
  const authorEntries = Array.isArray(entry.full_authors_v2) ? entry.full_authors_v2 : [];
  const names = Array.isArray(entry.authors) ? entry.authors.filter(name => typeof name === 'string') : [];
  const authors = (authorEntries.length ? authorEntries : names.map(full_name => ({ full_name })))
    .filter(author => typeof author?.full_name === 'string' && author.full_name.trim())
    .slice(0, authorLimit)
    .map(author => ({
      name: author.full_name.slice(0, 100), avatar: assetUrl(author.researcher?.photoUrl, ...profileAssets),
      slug: typeof author.researcher?.slug === 'string' && /^[a-z0-9-]{1,120}$/i.test(author.researcher.slug) ? author.researcher.slug : '',
    }));
  const organizations = (Array.isArray(entry.organization_info) ? entry.organization_info : [])
    .map(affiliation => ({
      name: affiliation?.organization?.short_name || affiliation?.organization?.name || affiliation?.name,
      avatar: assetUrl(affiliation?.organization?.icon_url, ...profileAssets),
      slug: typeof affiliation?.organization?.slug === 'string' && /^[a-z0-9-]{1,120}$/i.test(affiliation.organization.slug) ? affiliation.organization.slug : '',
    }))
    .filter(org => typeof org.name === 'string' && org.name.trim())
    .slice(0, organizationLimit)
    .map(org => ({ ...org, name: org.name.slice(0, 100) }));
  const context = entry.recommendation_context;
  const followed = Array.isArray(context?.followed_authors)
    ? context.followed_authors.find(author => typeof author?.name === 'string' && author.name.trim())?.name.slice(0, 100)
    : '';
  const blob = entry.card_preview_blob_id;
  const cover = typeof blob === 'string' && /^[\da-f-]{36}$/i.test(blob) ? `${thumbnails}/card-previews/${blob}.webp` : '';
  const preview = assetUrl(entry.image_url, thumbnails);
  const video = entry.video_explainer;
  const videoUrl = assetUrl(video?.videoUrl, explainers);
  return {
    authors, moreAuthors: Math.max(names.length, authorEntries.length) > authors.length, organizations, followed,
    cover, preview,
    video: videoUrl ? {
      url: videoUrl,
      poster: assetUrl(video.videoThumbnailUrl, explainers),
      captions: assetUrl(video.videoCaptionUrl, explainers),
      seconds: Number.isFinite(video.durationSeconds) ? Math.floor(video.durationSeconds) : 0,
    } : null,
  };
}

export async function readExplore(params, { key, request = fetch } = {}) {
  const query = (params.get('q') ?? '').trim();
  const order = params.get('sort') ?? 'hot';
  const topic = params.get('topic') ?? '';
  const rawPage = params.get('page') ?? '0';
  const cursor = params.get('cursor') ?? '';
  if (query.length > 200 || !Object.hasOwn(sorts, order) || !/^\d{1,3}$/.test(rawPage)
    || (topic && !/^[a-z-]{2,12}(?:\.[a-z]{2})?$/i.test(topic)) || (cursor && !validCursor(cursor))) {
    throw new LibraryError(400, 'Invalid Explore filters.');
  }
  const personal = !query && order === 'for-you';
  if (personal && !key) throw new LibraryError(401, 'Connect alphaXiv to view For You.');
  const page = Number(rawPage);
  const url = new URL(query ? '/v1/search/paper' : '/papers/v3/feed', origin);
  url.search = new URLSearchParams(query ? { q: query } : {
    pageNum: String(page), pageSize: String(pageSize), sort: sorts[order],
    interval: '30 Days', topics: JSON.stringify(!personal && topic ? [topic] : []),
  });
  if (personal) {
    url.searchParams.set('linkBlogs', 'true');
    if (cursor) url.searchParams.set('feedCursor', cursor);
  }
  const response = await request(url, {
    redirect: 'error', signal: AbortSignal.timeout(10_000),
    ...(personal ? { headers: { Authorization: `Bearer ${key}` } } : {}),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new LibraryError(502, 'alphaXiv Explore is temporarily unavailable.');
  }
  const payload = JSON.parse((await fetchBounded(response, 4_000_000)).toString('utf8'));
  const entries = query ? payload : payload?.papers;
  if (!Array.isArray(entries)) throw new LibraryError(502, 'Unrecognized alphaXiv Explore response.');
  const papers = [];
  for (const entry of entries.slice(0, pageSize + 1)) {
    const id = entry?.universal_paper_id;
    const links = paperLinks(id);
    if (!links.page || typeof entry.title !== 'string') continue;
    const description = entry.feed_description || entry.abstract;
    papers.push({
      id, ...links, title: entry.title.slice(0, 500),
      date: typeof entry.publication_date === 'string' ? entry.publication_date.slice(0, 10) : '',
      ...cardMedia(entry),
      description: typeof description === 'string' ? description.replace(/\s+/gu, ' ').trim().slice(0, 360) : '',
    });
  }
  const nextCursor = personal && typeof payload.feedCursor === 'string' && validCursor(payload.feedCursor) ? payload.feedCursor : '';
  const hasMore = !query && entries.length >= pageSize && page < 999 && (!personal || Boolean(nextCursor));
  return { papers, nextPage: hasMore ? page + 1 : null, cursor: nextCursor };
}
