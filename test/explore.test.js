import assert from 'node:assert/strict';
import test from 'node:test';
import { readExplore } from '../service/explore.js';

test('For You requires the connected account and forwards the upstream pagination cursor', async () => {
  const params = new URLSearchParams({ sort: 'for-you', page: '1', cursor: '123:19', topic: 'cs.RO' });
  const request = async (url, options) => {
    assert.equal(options.headers.Authorization, 'Bearer fixture-key');
    assert.equal(url.searchParams.get('sort'), 'ForYou');
    assert.equal(url.searchParams.get('pageNum'), '1');
    assert.equal(url.searchParams.get('feedCursor'), '123:19');
    assert.equal(url.searchParams.get('topics'), '[]');
    assert.equal(url.searchParams.get('linkBlogs'), 'true');
    return Response.json({
      papers: Array.from({ length: 20 }, (_, i) => ({ universal_paper_id: `2611.${10000 + i}`, title: `Paper ${i}` })),
      feedCursor: '123:39',
    });
  };
  await assert.rejects(readExplore(params, { request }), { status: 401 });
  const result = await readExplore(params, { key: 'fixture-key', request });
  assert.equal(result.papers.length, 20);
  assert.equal(result.nextPage, 2);
  assert.equal(result.cursor, '123:39');
});

test('public search does not send the account credential even from the For You tab', async () => {
  const result = await readExplore(new URLSearchParams({ sort: 'for-you', q: 'robotics' }), {
    key: 'fixture-key',
    request: async (url, options) => {
      assert.equal(url.pathname, '/v1/search/paper');
      assert.equal(url.searchParams.get('q'), 'robotics');
      assert.equal(options.headers, undefined);
      return Response.json([]);
    },
  });
  assert.deepEqual(result, { papers: [], nextPage: null, cursor: '' });
});

test('feed cards use alphaXiv assets and leave out unrecognized media URLs', async () => {
  const { papers: [paper] } = await readExplore(new URLSearchParams(), {
    request: async () => Response.json({ papers: [{
      universal_paper_id: '2611.12345',
      title: 'A paper',
      full_authors_v2: [{ full_name: 'Researcher', researcher: { photoUrl: 'https://proxy.assets.alphaxiv.org/photo' } }],
      image_url: 'https://thumbnails.assets.alphaxiv.org.example.com/preview.png',
      card_preview_blob_id: '01a1d616-d27b-70b8-bfc2-9e356d68a685',
      video_explainer: {
        videoUrl: 'https://explainers.assets.alphaxiv.org/example.mp4',
        videoCaptionUrl: 'https://example.com/captions.vtt',
      },
    }] }),
  });
  assert.equal(paper.authors[0].avatar, 'https://proxy.assets.alphaxiv.org/photo');
  assert.equal(paper.cover, 'https://thumbnails.assets.alphaxiv.org/card-previews/01a1d616-d27b-70b8-bfc2-9e356d68a685.webp');
  assert.equal(paper.preview, '');
  assert.equal(paper.video.url, 'https://explainers.assets.alphaxiv.org/example.mp4');
  assert.equal(paper.video.captions, '');
});
