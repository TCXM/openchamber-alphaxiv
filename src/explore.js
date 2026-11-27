import { mountButton, mountEmpty, mountSearchField, mountSelect, mountSpinner, mountTabs } from '@openchamber/sdk/ui';
import { paperCard } from './explore-card.js';
import { t } from './i18n.js';

const topics = [
  ['', 'allTopics'], ['cs.RO', 'roboticsFolder'], ['cs.AI', 'artificialIntelligence'],
  ['cs.CV', 'computerVision'], ['cs.LG', 'machineLearning'], ['cs.CL', 'languageProcessing'],
];
const state = { sort: null, topic: '', draft: '', query: '', results: null, scrollTop: 0 };
const button = (root, label, onClick, variant = 'ghost') => mountButton(root, { label, onClick, variant, size: 'sm' });
let stopVideo;

export function leaveExplore() {
  stopVideo?.();
  stopVideo = undefined;
  state.scrollTop = window.scrollY;
}

export function resetExploreAccount() {
  state.sort = null;
  state.results = null;
  state.scrollTop = 0;
}

export function mountExplore(root, { searchSlot, call, connected, onPaper, openUrl }) {
  stopVideo?.();
  stopVideo = undefined;
  state.sort ??= connected ? 'for-you' : 'hot';
  searchSlot.innerHTML = '<div class="explore-search" role="search"><div id="explore-query"></div><div id="explore-search-action"></div></div>';
  root.innerHTML = `<main id="explore" class="explore">
    <div class="explore-filters"><div id="explore-sort"></div><div id="explore-topic"></div></div>
    <div id="explore-clear" hidden></div>
    <section id="explore-results" aria-label="${t('papers')}"></section>
    <div id="explore-status" role="status"></div>
    <div id="explore-more"></div>
  </main>`;
  const panel = root.querySelector('#explore');
  const list = panel.querySelector('#explore-results');
  const status = panel.querySelector('#explore-status');
  const more = panel.querySelector('#explore-more');
  const rendered = new Set();
  let renderedResults;
  const filters = panel.querySelector('.explore-filters');
  const topicSlot = panel.querySelector('#explore-topic');
  const clear = panel.querySelector('#explore-clear');
  const field = searchSlot.querySelector('#explore-query');
  const search = mountSearchField(field, {
    label: t('searchExplore'), placeholder: t('searchExplorePlaceholder'), value: state.draft,
    onChange: value => {
      state.draft = value;
      search.update({ value });
      if (!value.trim() && state.query) runSearch();
    },
  });
  const input = field.querySelector('input');
  input.maxLength = 200;
  input.enterKeyHint = 'search';
  input.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    runSearch();
  });
  const searchAction = searchSlot.querySelector('#explore-search-action');
  button(searchAction, t('findPapers'), runSearch, 'secondary');
  const searchButton = searchAction.querySelector('button');
  searchButton.setAttribute('aria-label', t('findPapers'));
  searchButton.title = t('findPapers');
  searchButton.insertAdjacentHTML('afterbegin', '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 4 4"/></svg>');
  button(clear, t('backToFeed'), () => {
    state.draft = '';
    search.update({ value: '' });
    runSearch();
    input.focus();
  });
  const tabs = mountTabs(panel.querySelector('#explore-sort'), {
    activeId: state.sort, items: [
      ...(connected ? [{ id: 'for-you', label: t('forYou') }] : []),
      { id: 'hot', label: t('hotPapers') }, { id: 'recent', label: t('recentPapers') },
    ],
    onChange: sort => {
      state.sort = sort;
      tabs.update({ activeId: sort });
      panel.querySelector('[role="tab"][aria-selected="true"]').focus();
      reset();
    },
  });
  const topicPicker = mountSelect(topicSlot, {
    label: t('feedTopic'), value: state.topic || 'all',
    options: topics.map(([id, label]) => ({ id: id || 'all', label: t(label) })),
    onChange: id => {
      state.topic = id === 'all' ? '' : id;
      topicPicker.update({ value: id });
      reset();
    },
  });

  function paint() {
    if (!panel.isConnected) return;
    const { papers, pending, failed, nextPage } = state.results;
    filters.hidden = Boolean(state.query);
    topicSlot.hidden = state.sort === 'for-you';
    clear.hidden = !state.query;
    if (renderedResults !== state.results) {
      stopVideo?.();
      stopVideo = undefined;
      renderedResults = state.results;
      rendered.clear();
      list.replaceChildren();
      list.setAttribute('aria-label', t(state.query ? 'searchResults' : 'explore'));
    }
    status.replaceChildren();
    more.replaceChildren();
    for (const [id, paper] of papers) {
      if (rendered.has(id)) continue;
      rendered.add(id);
      list.append(paperCard(paper, {
        openPaper: () => {
          leaveExplore();
          onPaper(paper);
        },
        openUrl,
        claimVideo: stop => {
          stopVideo?.();
          stopVideo = stop;
        },
      }));
    }
    if (pending) mountSpinner(status, { label: t(state.query ? 'searchingExplore' : 'loadingExplore'), size: 'sm' });
    else if (failed) mountEmpty(status, { title: t('exploreFailed'), action: { label: t('retry'), onClick: load } });
    else if (!papers.size) mountEmpty(status, { title: t(state.query ? 'noMatches' : state.sort === 'for-you' ? 'emptyForYou' : 'emptyFeed') });
    if (!pending && !failed && nextPage !== null) button(more, t('loadMore'), load, 'secondary');
  }

  function runSearch() {
    const query = state.draft.trim();
    if (query === state.query && state.results && !state.results.failed) return;
    state.query = query;
    reset();
  }

  function reset() {
    state.results = { papers: new Map(), pending: null, failed: false, nextPage: 0, cursor: '' };
    state.scrollTop = 0;
    window.scrollTo(0, 0);
    load();
  }

  function load() {
    const results = state.results;
    if (results.pending || results.nextPage === null) return;
    results.failed = false;
    results.pending = call('GET', '/explore', undefined, {
      sort: state.sort, topic: state.topic, q: state.query, page: String(results.nextPage), cursor: results.cursor,
    }).then(({ papers, nextPage, cursor }) => {
      const before = results.papers.size;
      for (const paper of papers) results.papers.set(paper.id, paper);
      results.nextPage = results.papers.size > before ? nextPage : null;
      results.cursor = cursor;
    }).catch(() => { results.failed = true; }).finally(() => { results.pending = null; });
    watch(results);
    paint();
  }

  function watch(results) {
    void results.pending.then(() => {
      if (state.results === results) paint();
    });
  }

  if (state.results) {
    paint();
    if (state.results.pending) watch(state.results);
    window.scrollTo(0, state.scrollTop);
  } else reset();
}
