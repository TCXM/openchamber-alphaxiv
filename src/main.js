import { connectHost } from '@openchamber/sdk';
import {
  applyHostReady, mountBanner, mountButton, mountEmpty, mountList,
  mountSearchField, mountSpinner, mountTabs, mountTextField,
} from '@openchamber/sdk/ui';
import { demoFolders, paperLinks, parseFolders } from './library.js';
import { openPdf, openPrivatePdf } from './reader.js';
import { useReaderIcon } from './reader-icons.js';
import { maxZoom, minZoom, mountPdfScroll } from './pdf-scroll.js';
import { pdfCitation, pdfCitationDraft, textCitation } from './pdf-citation.js';
import { mountNotes, paintHighlights } from './pdf-notes.js';
import { localizeError, localeTag, setLocale, t } from './i18n.js';
import { leaveExplore, mountExplore, resetExploreAccount } from './explore.js';
import { mountPaperDetails } from './paper-details.js';
import { createPaperCache, paperCacheTtl } from './paper-cache.js';

const app = document.querySelector('#app');
const standalone = window.parent === window;
const host = standalone ? null : connectHost();
let hostSurface;
const state = {
  folders: [], folder: '', search: '', connected: false, demo: standalone,
  busy: false, refreshing: false, account: false, error: '', reader: null, exploring: false,
};
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);

function folderPapers() {
  if (state.folder) return state.folders.find(folder => folder.id === state.folder)?.papers ?? [];
  return [...new Map(state.folders.flatMap(folder => folder.papers.map(paper => [paper.id, paper]))).values()];
}

const folderName = folder => folder ? (state.demo ? t(folder.name) : folder.name) : t('allPapers');

function drawPapers() {
  const folder = state.folders.find(item => item.id === state.folder);
  const query = state.search.trim().toLowerCase();
  const papers = folderPapers().filter(paper => `${paper.title} ${paper.id}`.toLowerCase().includes(query));
  const truncated = folder ? folder.truncated : state.folders.some(item => item.truncated);
  const list = app.querySelector('#paper-list');
  list.replaceChildren();
  list.setAttribute('aria-label', folderName(folder));
  app.querySelector('#collection-title').textContent = folderName(folder);
  app.querySelector('#paper-count').textContent = t('paperCount', { n: papers.length });
  app.querySelector('#truncated').hidden = !truncated;
  if (!papers.length) {
    mountEmpty(list, { title: t(query ? 'noMatches' : 'noPapers') });
    return;
  }
  mountList(list, {
    ariaLabel: t('papers'),
    items: papers.map(paper => ({
      id: paper.id, title: paper.title, subtitle: paper.date || paper.id,
      meta: paper.privatePdf ? t('privatePdf') : paper.alphaPdf ? 'PDF' : paper.pdf ? '' : t('original'),
    })),
    onSelect: id => void readPaper(papers.find(paper => paper.id === id)),
  });
}

const folderIcons = {
  all: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  'private-papers': '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/>',
  'default-to-read': '<path d="M6 4h12v16l-6-4-6 4z"/>',
  'default-reading': '<path d="M12 6v14M12 6C8 3 5 4 3 5v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-2-1-5-2-9 1Z"/>',
  'default-completed': '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  'default-publications': '<path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6"/>',
  custom: '<path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
};

function mountFolderNavigation() {
  const nav = app.querySelector('#folders');
  const rows = nav.querySelector('#folder-rows');
  const toggleSlot = app.querySelector('#folders-toggle');
  const toggleLabel = () => `${t('folders')} · ${folderName(state.folders.find(folder => folder.id === state.folder))}`;
  const toggle = action(toggleSlot, toggleLabel(), () => showFolders(!nav.classList.contains('is-open')));
  const toggleButton = toggleSlot.querySelector('button');
  toggleButton.setAttribute('aria-controls', nav.id);
  function showFolders(open) {
    nav.classList.toggle('is-open', open);
    toggleButton.setAttribute('aria-expanded', String(open));
  }
  showFolders(false);
  const buttons = new Map();
  const addRow = (section, folder, depth = 0) => {
    const id = folder?.id ?? '';
    const label = folderName(folder);
    action(section, label, () => {
      buttons.get(state.folder)?.removeAttribute('aria-current');
      state.folder = id;
      buttons.get(id).setAttribute('aria-current', 'true');
      toggle.update({ label: toggleLabel() });
      showFolders(false);
      if (toggleButton.getClientRects().length) toggleButton.focus();
      drawPapers();
    });
    const button = section.lastElementChild;
    buttons.set(id, button);
    button.title = label;
    if (id === state.folder) button.setAttribute('aria-current', 'true');
    button.style.setProperty('--folder-depth', Math.min(depth, 4));
    const type = folder?.type ?? 'all';
    const icon = Object.hasOwn(folderIcons, type) ? folderIcons[type] : folderIcons.custom;
    button.insertAdjacentHTML('afterbegin', `<svg class="folder-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icon}</svg>`);
    if (folder) {
      const count = document.createElement('span');
      count.className = 'folder-count';
      count.textContent = folder.total;
      button.append(count);
    }
  };
  const reading = state.folders.filter(folder => folder.type.startsWith('default-'));
  const privateFolders = state.folders.filter(folder => folder.type === 'private-papers');
  const collections = state.folders.filter(folder => !folder.type.startsWith('default-') && folder.type !== 'private-papers');
  const collectionDepths = new Map();
  for (const folder of collections) {
    collectionDepths.set(folder.id, folder.depth ? (collectionDepths.get(folder.parent) ?? -1) + 1 : 0);
  }
  const paint = value => {
    rows.replaceChildren();
    buttons.clear();
    const query = value.trim().toLowerCase();
    const matches = folder => folderName(folder).toLowerCase().includes(query);
    const visible = new Set(collections.filter(matches).map(folder => folder.id));
    for (const folder of [...collections].reverse()) {
      if (visible.has(folder.id) && collectionDepths.get(folder.id)) visible.add(folder.parent);
    }
    const addGroup = (label, folders) => {
      if (!folders.length) return;
      const group = document.createElement('div');
      group.className = 'folder-group';
      if (label) {
        const heading = document.createElement('h2');
        heading.textContent = t(label);
        group.append(heading);
      }
      for (const folder of folders) addRow(group, folder, collectionDepths.get(folder?.id));
      rows.append(group);
    };
    addGroup('', [...(folderName().toLowerCase().includes(query) ? [null] : []), ...privateFolders.filter(matches)]);
    addGroup('readingLists', reading.filter(matches));
    addGroup('collections', collections.filter(folder => visible.has(folder.id)));
    if (!rows.childElementCount) mountEmpty(rows, { title: t('noFolders') });
  };
  if (state.folders.length > 8) {
    const search = mountSearchField(nav.querySelector('#folder-search'), {
      label: t('searchFolders'), placeholder: t('searchFolders'), value: '',
      onChange: value => { search.update({ value }); paint(value); },
    });
  }
  paint('');
}

function drawLibrary(root) {
  const showLibrary = state.connected || state.demo;
  const toolbarSearch = app.querySelector('#home-search');
  toolbarSearch?.replaceChildren();
  const hasAccountDialog = showLibrary && !standalone;
  const showSetup = hasAccountDialog || (!showLibrary && !state.busy);
  const setup = showSetup ? `<section class="setup" id="library-setup" aria-labelledby="setup-title">
      <div class="setup-heading"><h2 id="setup-title">${t(hasAccountDialog ? 'account' : 'connectTitle')}</h2>${hasAccountDialog ? '<div id="account-close"></div>' : ''}</div>
      <p class="muted">${t('connectHelp')}</p>
      <form id="connect"><div id="key-field"></div><div id="connect-action"></div></form>
      <div id="setup-actions" class="actions"></div>
    </section>` : '';
  root.innerHTML = `<div class="library">
    <div id="library-status"></div>
    ${showLibrary ? `<div class="library-layout">
      <div class="library-navigation">
        <div id="folders-toggle"></div>
        <nav id="folders" aria-label="${t('folders')}"><div id="folder-search"></div><div id="folder-rows"></div></nav>
      </div>
      <div class="library-body">
        ${state.demo ? `<p class="muted">${t('demo')}</p>` : ''}
        <div class="collection-heading">
          <h2 id="collection-title"></h2><span id="paper-count" class="muted"></span>
          ${standalone ? '' : '<div id="library-actions" class="actions"></div>'}
        </div>
        ${toolbarSearch ? '' : '<div id="search"></div>'}
        <p id="truncated" class="muted" hidden>${t('limit')}</p>
        <section id="paper-list"></section>
      </div>
    </div>${hasAccountDialog ? `<dialog class="account-dialog" id="library-account-dialog" aria-labelledby="setup-title">
      <div id="account-status"></div>${setup}
    </dialog>` : ''}` : setup}
  </div>`;

  const status = app.querySelector('#library-status');
  const showLoading = state.busy && !state.refreshing;
  status.hidden = !showLoading && !state.error;
  if (state.error) mountBanner(status, { tone: 'error', title: localizeError(state.error) });
  if (showLoading) mountSpinner(status, { label: t('loadingLibrary'), size: 'sm' });
  const dialog = root.querySelector('#library-account-dialog');
  let openAccount;
  if (dialog) {
    const statusSlot = dialog.querySelector('#account-status');
    const library = root.firstElementChild;
    const closeSlot = dialog.querySelector('#account-close');
    action(closeSlot, '', () => dialog.close());
    useReaderIcon(closeSlot.firstElementChild, 'close', t('closeAccount'));
    dialog.addEventListener('close', () => {
      if (!dialog.isConnected || dialog.open) return;
      state.account = false;
      library.prepend(status);
      root.querySelector('#library-account').focus({ preventScroll: true });
    });
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return;
      const { left, top, right, bottom } = dialog.getBoundingClientRect();
      if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) dialog.close();
    });
    openAccount = () => {
      state.account = true;
      statusSlot.append(status);
      dialog.showModal();
    };
  }
  if (showSetup) {
    const form = app.querySelector('#connect');
    const field = app.querySelector('#key-field');
    const keyField = mountTextField(field, {
      label: 'API key', value: '', password: true, disabled: state.busy,
      onChange: value => keyField.update({ value }),
    });
    const input = field.querySelector('input');
    input.maxLength = 2048;
    input.required = true;
    input.autocomplete = 'off';
    input.spellcheck = false;
    const submit = () => {
      if (!form.reportValidity() || state.busy) return;
      const key = input.value.trim();
      if (!key) return;
      keyField.update({ value: '' });
      void updateAccount('POST', key);
    };
    form.addEventListener('submit', event => {
      event.preventDefault();
      submit();
    });
    mountButton(app.querySelector('#connect-action'), { label: t('connect'), size: 'sm', disabled: state.busy, onClick: submit });
    const actions = app.querySelector('#setup-actions');
    const demo = () => {
      Object.assign(state, { demo: true, folders: demoFolders, folder: '', search: '', account: false, error: '' });
      drawLibrary(root);
    };
    if (!state.demo) action(actions, t('openAlphaArrow'), () => external('https://www.alphaxiv.org/'));
    if (state.connected) action(actions, t('disconnect'), () => void updateAccount('DELETE'), state.busy);
    else if (!state.demo) action(actions, t('tryDemo'), demo, state.busy);
  }

  if (!showLibrary) return;
  mountFolderNavigation();
  if (!standalone) {
    const actions = app.querySelector('#library-actions');
    const iconAction = (label, path, onClick) => {
      action(actions, label, onClick, state.busy);
      const button = actions.lastElementChild;
      button.title = label;
      button.setAttribute('aria-label', label);
      button.insertAdjacentHTML('afterbegin', `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`);
      return button;
    };
    if (state.connected) {
      const refresh = iconAction(t('refresh'), 'M20 8a8 8 0 0 0-14-2L3 9m0-5v5h5m-4 7a8 8 0 0 0 14 2l3-3m0 5v-5h-5', () => void updateAccount());
      refresh.id = 'library-refresh';
      refresh.setAttribute('aria-busy', String(state.refreshing));
    }
    const account = iconAction(t('account'), 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z', openAccount);
    account.id = 'library-account';
    account.setAttribute('aria-haspopup', 'dialog');
    account.setAttribute('aria-controls', dialog.id);
    if (state.account) openAccount();
  }
  const search = mountSearchField(toolbarSearch ?? root.querySelector('#search'), {
    label: t('search'), placeholder: t('searchPlaceholder'), value: state.search,
    onChange: value => {
      state.search = value;
      search.update({ value });
      drawPapers();
    },
  });
  drawPapers();
}

let libraryScrollTop = 0;

function drawHome() {
  if (standalone) {
    drawLibrary(app);
    return;
  }
  app.innerHTML = '<div id="home-toolbar"><div id="home-tabs"></div><div id="home-search"></div></div><div id="home-content" role="tabpanel"></div>';
  const navigation = app.querySelector('#home-tabs');
  const search = app.querySelector('#home-search');
  const content = app.querySelector('#home-content');
  const activeId = () => state.exploring ? 'explore' : 'library';
  const tabs = mountTabs(navigation, {
    activeId: activeId(),
    items: [{ id: 'library', label: t('libraryTab') }, { id: 'explore', label: t('explore') }],
    onChange: id => {
      if (state.exploring) leaveExplore();
      else libraryScrollTop = window.scrollY;
      state.exploring = id === 'explore';
      tabs.update({ activeId: id });
      drawTab();
      navigation.querySelector('[aria-selected="true"]').focus({ preventScroll: true });
    },
  });
  navigation.querySelector('[role="tablist"]').setAttribute('aria-label', t('library'));
  drawTab();

  function drawTab() {
    for (const tab of navigation.querySelectorAll('[role="tab"]')) {
      tab.id = `home-tab-${tab.dataset.id}`;
      tab.setAttribute('aria-controls', content.id);
    }
    content.setAttribute('aria-labelledby', `home-tab-${activeId()}`);
    if (state.exploring) {
      mountExplore(content, { searchSlot: search, call, connected: state.connected, onPaper: readPaper, openUrl: external });
    } else {
      drawLibrary(content);
      window.scrollTo(0, libraryScrollTop);
    }
  }
}

function action(root, label, onClick, disabled = false) {
  return mountButton(root, { label, onClick, disabled, size: 'sm', variant: 'ghost' });
}

const paperCache = createPaperCache({ maxEntries: 40, maxBytes: 12 * 1024 * 1024 });

function call(method, path, body, query) {
  const load = async () => {
    const response = await host.serviceRequest({ method, path, query, ...(body ? { body: JSON.stringify(body) } : {}) });
    const result = JSON.parse(response.body);
    if (response.status !== 200) throw new Error(result.error ?? t('readFailed'));
    return result;
  };
  const ttl = method === 'GET' && query?.private !== 'true' && paperCacheTtl[path];
  if (!ttl) return load();
  const key = JSON.stringify([path, Object.entries(query ?? {}).sort()]);
  return paperCache.get(key, ttl, load);
}

async function updateAccount(method = 'GET', key) {
  if (!host || state.busy) return;
  state.error = '';
  state.busy = true;
  state.refreshing = method === 'GET' && state.connected;
  let accountUpdated = false;
  if (!state.reader && !state.exploring) drawLibrary(app.querySelector('#home-content'));
  try {
    const result = await call(method, method === 'GET' ? '/library' : '/account', key ? { key } : undefined);
    if (method !== 'GET' || state.connected !== (result.connected === true)) resetExploreAccount();
    state.connected = result.connected === true;
    state.demo = false;
    state.folders = parseFolders(result.folders);
    if (!state.folders.some(folder => folder.id === state.folder)) state.folder = '';
    if (method !== 'GET') {
      accountUpdated = state.account;
      state.account = false;
    }
  } catch (error) {
    state.error = error.message || t('readFailed');
  } finally {
    state.busy = false;
    state.refreshing = false;
    if (!state.reader) {
      drawHome();
      if (accountUpdated) app.querySelector('#library-account, #key-field input')?.focus({ preventScroll: true });
    }
  }
}

function external(url) {
  if (!url) return;
  if (!host) window.open(url, '_blank', 'noopener');
  else void host.openUrl(url).catch(error => host.toast({ kind: 'error', message: error.message }).catch(() => {}));
}

function drawTextReader(view) {
  app.innerHTML = `<section class="reader text-reader" aria-label="${escape(view.paper.title)}">
    <header class="reader-head">
      <div id="text-back"></div>
      <div id="paper-tabs"></div>
      <strong title="${escape(view.paper.title)}">${escape(view.paper.title)}</strong>
      <div id="text-actions" class="actions"><div id="text-ask"></div></div>
    </header>
    <div id="paper-scroll">
      <div id="paper-text" class="paper-text"></div>
    </div>
    <div class="pdf-selection-action" id="text-selection-action" role="group" aria-label="${t('selectionActions')}" hidden></div>
  </section>`;
  const back = app.querySelector('#text-back');
  action(back, '', () => leaveReader(view));
  useReaderIcon(back.firstElementChild, 'left', t('back'));
  const actions = app.querySelector('#text-actions');
  if (host && view.paper.page) {
    view.ask = action(app.querySelector('#text-ask'), t('ask'), () => void askAboutPaper(view), view.asking);
  }
  if (view.paper.page) {
    action(actions, '', () => external(view.paper.page));
    useReaderIcon(actions.lastElementChild, 'external', t('openAlpha'));
  }
}

function mountPaperTabs(activeId, onChange, panel) {
  const slot = app.querySelector('#paper-tabs');
  const items = () => [
    ...(host ? [{ id: 'abstract', label: t('paperAbstract') }] : []),
    { id: 'pdf', label: 'PDF' },
  ];
  const tabs = mountTabs(slot, { activeId, items: items(), onChange });
  function connectTabs() {
    slot.querySelector('[role="tablist"]').setAttribute('aria-label', t('paperViews'));
    for (const tab of slot.querySelectorAll('[role="tab"]')) {
      tab.id = `paper-tab-${tab.dataset.id}`;
      tab.setAttribute('aria-controls', panel.id);
    }
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', `paper-tab-${activeId}`);
  }
  connectTabs();
  return () => {
    tabs.update({ items: items() });
    connectTabs();
  };
}

function focusPaperTab() {
  app.querySelector('#paper-tabs [aria-selected="true"]').focus({ preventScroll: true });
}

function paperQuery(view) {
  return { id: view.paper.id };
}

function showText(view) {
  view.lifecycle?.abort();
  view.lifecycle = new AbortController();
  state.reader = view;
  drawTextReader(view);
  const scroll = app.querySelector('#paper-scroll');
  const article = app.querySelector('#paper-text');
  if (view.ask) mountSelectionAction(view, {
    area: scroll, toolbar: app.querySelector('#text-selection-action'),
    getSelection: () => textSelection(article),
  });
  mountPaperTabs('abstract', () => {
    void readPdf(view, view.pdfPage);
    app.querySelector('#reader-navigation-toggle button').focus({ preventScroll: true });
  }, scroll);
  renderAbstract();

  function renderAbstract() {
    if (state.reader !== view || !article.isConnected) return;
    article.replaceChildren();
    if (view.summaryError) {
      mountEmpty(article, { title: t('abstractFailed'), action: { label: t('retry'), onClick: () => {
        view.summaryError = false;
        renderAbstract();
      } } });
      return;
    }
    if (!view.summary) {
      mountSpinner(article, { label: t('loadingAbstract'), size: 'sm' });
      view.summaryLoading ??= call('GET', '/paper/abstract', undefined, {
        ...paperQuery(view), ...(view.paper.privatePdf ? { private: 'true' } : {}),
      }).then(summary => { view.summary = summary; })
        .catch(() => { view.summaryError = true; })
        .finally(() => { view.summaryLoading = null; });
      void view.summaryLoading.then(renderAbstract);
      return;
    }
    article.classList.add('paper-details');
    mountPaperDetails(article, view, {
      call,
      open: paper => {
        if (!paper) return;
        if (!paper.pdf && !paper.alphaPdf) { external(paper.page); return; }
        rememberPaperScroll(view);
        showText({ mode: 'text', paper, language: view.language, previous: view });
      },
      openFullText: () => void readPdf(view, view.pdfPage),
      openPage: view.paper.pdf || view.paper.alphaPdf ? page => void readPdf(view, page) : undefined,
      requestSummary: () => void askAboutPaper(view, undefined, t('summaryPrompt', { language: new Intl.DisplayNames([localeTag()], { type: 'language' }).of(
        view.language && view.language !== 'original' ? view.language : localeTag(),
      ) })),
      openUrl: external,
      copy: async (text, message) => {
        try {
          await navigator.clipboard.writeText(text);
          await host.toast({ kind: 'success', message: t(message) });
        } catch {
          await host.toast({ kind: 'info', message: t('copyPaperInfo'), copy: { text } }).catch(() => {});
        }
      },
      folders: [{ id: 'default', name: t('wantToRead') }, ...state.folders
        .filter(folder => folder.type === 'custom' || folder.type === 'default-reading' || folder.type === 'default-completed')],
      save: state.connected ? async (id, folder) => {
        await call('POST', '/paper/save', undefined, { id, ...(folder === 'default' ? {} : { folder }) });
        void updateAccount();
      } : null,
    });
    scroll.scrollTop = view.scrollTop ?? 0;
  }
}

function rememberPaperScroll(view) {
  const scroll = app.querySelector('#paper-scroll');
  view.scrollTop = scroll.scrollTop;
  view.lifecycle.abort();
}

function drawReader(reader) {
  app.innerHTML = `<section class="reader pdf-reader" aria-label="${escape(reader.paper.title)}">
    <div class="pdf-area" id="pdf-area"></div>
    <div class="pdf-selection-action" id="pdf-selection-action" role="group" data-label="selectionActions" hidden></div>
    <div class="reader-controls reader-navigation">
      <div id="reader-back"></div>
      <div class="reader-toggle" id="reader-navigation-toggle"></div>
      <div class="reader-tools" id="reader-navigation" role="group" data-label="paperActions" hidden>
        <strong class="pdf-tools-title" title="${escape(reader.paper.title)}">${escape(reader.paper.title)}</strong>
        <div class="pdf-paper-actions">
          <div id="paper-tabs"></div>
          <div class="actions"><div id="reader-ask"></div><div id="reader-notes"></div><div id="reader-original"></div></div>
        </div>
      </div>
      <aside class="pdf-notes" id="pdf-notes" data-label="alphaNotes" hidden></aside>
    </div>
    <div class="reader-controls reader-page-controls" hidden>
      <div class="reader-toggle" id="reader-tools-toggle"></div>
      <div class="reader-tools" id="reader-tools" role="group" data-label="pdfToolbar" hidden>
        <div class="pdf-page-tools">
          <div class="pdf-tool-group">
            <div id="reader-prev"></div>
            <label class="page-input oc-sdk"><input class="oc-sdk-input" id="page-number" data-label="pageNumber" type="number" min="1" inputmode="numeric" disabled> / <span id="page-count">—</span></label>
            <div id="reader-next"></div>
          </div>
          <div class="pdf-tool-group">
            <div id="reader-zoom-out"></div><output id="reader-scale" class="muted" aria-live="off">100%</output><div id="reader-zoom-in"></div><div id="reader-fit"></div>
          </div>
          <div id="pdf-paper" class="pdf-tool-group pdf-paper-colors" role="radiogroup" data-label="pdfPaperColor"></div>
        </div>
      </div>
    </div>
  </section>`;
  const pageControls = app.querySelector('.reader-page-controls');
  const area = app.querySelector('#pdf-area');
  const paperColor = app.querySelector('#pdf-paper');
  const paperColors = { original: 'paperColorOriginal', sepia: 'paperColorSepia', gray: 'paperColorGray' };
  const colorKey = 'pdf-paper-color';
  const swatches = Object.entries(paperColors).map(([id, label]) => {
    const swatch = document.createElement('label');
    swatch.className = 'pdf-paper-swatch';
    swatch.dataset.color = id;
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = colorKey;
    input.value = id;
    swatch.append(input, document.createElement('span'));
    paperColor.append(swatch);
    return { swatch, input, label };
  });
  const applyColor = color => {
    const value = typeof color === 'string' && Object.hasOwn(paperColors, color) ? color : 'original';
    area.dataset.paperColor = value;
    for (const { input } of swatches) input.checked = input.value === value;
  };
  let colorChanged = false;
  paperColor.addEventListener('change', event => {
    const color = event.target.value;
    colorChanged = true;
    applyColor(color);
    if (host) void host.storage.set(colorKey, color).catch(() => {});
    else localStorage.setItem(colorKey, color);
  }, { signal: reader.lifecycle.signal });
  let openControls;
  const mountDisclosure = (id, label, name = label) => {
    const slot = app.querySelector(`#${id}-toggle`);
    const panel = app.querySelector(`#${id}`);
    const handle = mountButton(slot, { label, size: 'sm', variant: 'ghost', onClick: () => {
      const wasOpen = openControls === disclosure;
      openControls?.close();
      if (wasOpen) return;
      if (id === 'reader-navigation') reader.notesPanel?.close();
      panel.hidden = false;
      button.setAttribute('aria-expanded', 'true');
      openControls = disclosure;
    } });
    const button = slot.querySelector('button');
    useReaderIcon(button, 'left', name);
    button.setAttribute('aria-controls', id);
    button.setAttribute('aria-expanded', 'false');
    const disclosure = { handle, button, container: slot.parentElement, close: () => {
      panel.hidden = true;
      button.setAttribute('aria-expanded', 'false');
      openControls = undefined;
    } };
    return disclosure;
  };
  const navigation = mountDisclosure('reader-navigation', 'PDF', t('paperActions'));
  const paging = mountDisclosure('reader-tools', '', t('pdfToolbar'));
  const options = { signal: reader.lifecycle.signal };
  document.addEventListener('pointerdown', event => {
    if (openControls && !openControls.container.contains(event.target)) openControls.close();
  }, options);
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !openControls) return;
    event.preventDefault();
    const { button, close } = openControls;
    close();
    button.focus();
  }, options);
  reader.updateToolsToggle = () => {
    pageControls.hidden = !reader.pdf;
    if (!reader.pdf) {
      if (openControls === paging) paging.close();
      return;
    }
    const n = `${reader.number} / ${reader.pdf.numPages}`;
    paging.handle.update({ label: n });
    const label = t('pageControls', { n });
    paging.button.setAttribute('aria-label', label);
    paging.button.title = label;
  };
  const translations = [() => {
    navigation.button.setAttribute('aria-label', t('paperActions'));
    navigation.button.title = t('paperActions');
    for (const { swatch, input, label } of swatches) {
      swatch.title = t(label);
      input.setAttribute('aria-label', t(label));
    }
  }];
  applyColor('original');
  const control = (id, icon, key, onClick, disabled) => {
    const root = app.querySelector(`#reader-${id}`);
    const handle = action(root, icon ? '' : t(key), onClick, disabled);
    const button = root.querySelector('button');
    if (icon) useReaderIcon(button, icon, t(key));
    translations.push(() => {
      if (!icon) handle.update({ label: t(key) });
      button.setAttribute('aria-label', t(key));
      button.title = t(key);
    });
    return handle;
  };
  const backLabel = reader.textView ? 'returnToAbstract' : 'returnToLibrary';
  control('back', 'left', backLabel, () => leaveReader(reader));
  if (reader.paper.page) {
    control('original', 'external', 'openAlpha', () => external(reader.paper.page));
  }
  translations.push(mountPaperTabs('pdf', () => {
    const view = reader.textView ?? { mode: 'text', paper: reader.paper };
    if (reader.pdf) view.pdfPage = reader.number;
    closePdf(reader);
    showText(view);
    focusPaperTab();
  }, app.querySelector('#pdf-area')));
  if (host) {
    reader.ask = control('ask', null, 'ask', () => void askAboutPaper(reader), true);
    const notes = mountNotes(reader, app.querySelector('#pdf-notes'), area, call, page => pageTo(reader, page), () => {
      const baseId = reader.paper.id.replace(/v\d+$/, '');
      const id = reader.noteVersionOrder ? `${baseId}v${reader.noteVersionOrder}` : reader.paper.id;
      external(`https://www.alphaxiv.org/pdf/${id}?page=${reader.number}`);
    });
    reader.notesPanel = notes;
    reader.noteButton = control('notes', null, 'notes', () => {
      navigation.close();
      navigation.button.focus();
      notes.open();
    }, true);
    translations.push(mountSelectionAction(reader, {
      toolbar: app.querySelector('#pdf-selection-action'), area: app.querySelector('#pdf-area'),
      getSelection: () => reader.pdf && pdfSelection(),
    }));
  }
  const zoom = amount => {
    reader.scroller?.setZoom(amount === 0 ? 1 : reader.zoom * amount);
  };
  reader.controls = [
    control('prev', 'left', 'previous', () => pageTo(reader, reader.number - 1), true),
    control('next', 'right', 'next', () => pageTo(reader, reader.number + 1), true),
    control('zoom-out', 'minus', 'zoomOut', () => zoom(.8), true),
    control('zoom-in', 'plus', 'zoomIn', () => zoom(1.25), true),
    control('fit', 'fit', 'fit', () => zoom(0), true),
  ];
  reader.translate = () => {
    translations.forEach(update => update());
    app.querySelectorAll('[data-label]').forEach(node => node.setAttribute('aria-label', t(node.dataset.label)));
    reader.scroller?.translate();
    reader.notesPanel?.translate();
    if (reader.pdf) updatePdfControls(reader);
    else {
      reader.updateToolsToggle();
      showPdfMessage(reader, reader.error ?? t('loadingPdf'), Boolean(reader.error));
    }
  };
  reader.translate();
  if (host) {
    void host.storage.get(colorKey).then(color => {
      if (!reader.lifecycle.signal.aborted && !colorChanged) applyColor(color);
    }).catch(() => {});
  } else applyColor(localStorage.getItem(colorKey));
}

function pdfSelection() {
  const selection = window.getSelection();
  const layer = node => (node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement)?.closest('#pdf-area .textLayer');
  const first = Number(layer(selection?.anchorNode)?.closest('.pdf-sheet')?.dataset.pdfPage);
  const last = Number(layer(selection?.focusNode)?.closest('.pdf-sheet')?.dataset.pdfPage);
  const text = Number.isInteger(first) && Number.isInteger(last) ? selection.toString().trim() : '';
  return text ? { text, first: Math.min(first, last), last: Math.max(first, last) } : null;
}

function textSelection(article) {
  const selection = window.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  const element = node => node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
  const start = element(range.startContainer);
  const end = element(range.endContainer);
  const body = start?.closest('[data-paper-citable]');
  if (!body || !article.contains(body) || !body.contains(end)) return null;
  const text = selection.toString().trim();
  if (!text) return null;
  const section = start.closest('section[id^="paper-"], section.paper-page');
  const heading = section?.querySelector(':scope > h2, :scope > h3, :scope > h4, :scope > .paper-page-link');
  return { text, anchor: section?.id, section: section?.contains(end) ? heading?.textContent.trim() : undefined };
}

function mountSelectionAction(reader, { toolbar, area, getSelection }) {
  let picked = null;
  let visibleSelection = null;
  let pressing = false;
  const selectionPointers = new Set();
  let touchSelecting = false;
  let settleTimer;
  const commit = () => {
    const selection = picked ?? visibleSelection;
    pressing = false;
    picked = null;
    visibleSelection = null;
    toolbar.hidden = true;
    if (selection) {
      window.getSelection()?.removeAllRanges();
      void askAboutPaper(reader, selection);
    }
  };
  const cite = action(toolbar, t('cite'), commit);
  const update = () => {
    if (pressing || selectionPointers.size || touchSelecting || settleTimer !== undefined || state.reader !== reader) return;
    const selection = getSelection();
    if (!reader.paper.page || !selection) {
      visibleSelection = null;
      toolbar.hidden = true;
      return;
    }
    const range = window.getSelection().getRangeAt(0);
    const bounds = area.getBoundingClientRect();
    const visible = [...range.getClientRects()].filter(r => r.width && r.height
      && r.bottom > bounds.top && r.top < bounds.bottom && r.right > bounds.left && r.left < bounds.right);
    const rect = visible.at(-1);
    toolbar.hidden = !rect;
    visibleSelection = rect ? selection : null;
    if (!rect) return;
    const width = toolbar.offsetWidth;
    const height = toolbar.offsetHeight;
    const left = Math.min(Math.max(bounds.left + 4, rect.right - width), bounds.right - width - 4);
    const top = rect.top - height - 6 >= bounds.top ? rect.top - height - 6 : Math.min(rect.bottom + 10, bounds.bottom - height);
    toolbar.style.left = `${left}px`;
    toolbar.style.top = `${top}px`;
  };
  const options = { signal: reader.lifecycle.signal };
  const hide = () => {
    visibleSelection = null;
    toolbar.hidden = true;
  };
  const settleSelection = () => {
    clearTimeout(settleTimer);
    // Native selection handles can update the range just after release.
    settleTimer = setTimeout(() => {
      settleTimer = undefined;
      update();
    }, 100);
  };
  area.addEventListener('pointerdown', event => {
    if (event.pointerType === 'touch' || event.button !== 0) return;
    selectionPointers.add(event.pointerId);
    hide();
  }, options);
  const releasePointer = event => {
    if (selectionPointers.delete(event.pointerId)) settleSelection();
  };
  window.addEventListener('pointerup', releasePointer, { ...options, capture: true });
  window.addEventListener('pointercancel', releasePointer, { ...options, capture: true });
  area.addEventListener('touchstart', () => {
    touchSelecting = true;
    hide();
  }, { ...options, passive: true });
  const releaseTouch = event => {
    if (!touchSelecting || event.touches.length) return;
    touchSelecting = false;
    settleSelection();
  };
  window.addEventListener('touchend', releaseTouch, { ...options, passive: true, capture: true });
  window.addEventListener('touchcancel', releaseTouch, { ...options, passive: true, capture: true });
  window.addEventListener('blur', () => {
    if (!selectionPointers.size && !touchSelecting) return;
    selectionPointers.clear();
    touchSelecting = false;
    settleSelection();
  }, options);
  reader.lifecycle.signal.addEventListener('abort', () => clearTimeout(settleTimer), { once: true });
  toolbar.addEventListener('pointerdown', event => {
    picked = visibleSelection;
    pressing = Boolean(picked);
    if (pressing) event.preventDefault();
  }, options);
  toolbar.addEventListener('pointerup', event => {
    if (!pressing) return;
    event.preventDefault();
    commit();
  }, options);
  toolbar.addEventListener('pointercancel', () => { pressing = false; picked = null; update(); }, options);
  document.addEventListener('pointerup', event => {
    if (pressing && !toolbar.contains(event.target)) { pressing = false; picked = null; update(); }
  }, options);
  document.addEventListener('selectionchange', () => {
    if (pressing) return;
    hide();
    settleSelection();
  }, options);
  area.addEventListener('scroll', update, { ...options, passive: true });
  window.addEventListener('resize', update, options);
  return () => { cite.update({ label: t('cite') }); update(); };
}

async function askAboutPaper(reader, selected, question = '') {
  const isPdf = reader.mode === 'pdf';
  if (!reader.paper.page || reader.asking || (isPdf && !reader.pdf)) return;
  reader.asking = true;
  reader.ask.update({ loading: true });
  try {
    const citation = isPdf
      ? pdfCitation(reader.paper, reader.number, selected, reader.textView?.summary?.version)
      : textCitation(reader.paper, 'abstract', selected, reader.summary?.version);
    await host.compose({ text: pdfCitationDraft(citation, selected) + question, mode: 'append' });
    await host.attach(citation);
    if (state.reader !== reader) return;
    if (hostSurface === 'page') {
      if (reader.saveTimer) {
        clearTimeout(reader.saveTimer);
        reader.saveTimer = undefined;
        await savePosition(reader).catch(() => {});
      }
      await host.close();
    }
  } catch {
    if (state.reader === reader) await host.toast({ kind: 'error', message: t('citeFailed') }).catch(() => {});
  } finally {
    reader.asking = false;
    reader.ask.update({ loading: false });
  }
}

function showPdfMessage(reader, message, fallback = false) {
  const area = app.querySelector('#pdf-area');
  area.replaceChildren();
  if (fallback) {
    const url = reader.paper.pdf ?? reader.paper.page;
    mountEmpty(area, {
      title: localizeError(message),
      action: url ? { label: t(reader.paper.pdf ? 'openPdf' : 'openAlphaArrow'), onClick: () => external(url) } : undefined,
    });
  } else {
    const row = document.createElement('div');
    row.className = 'pdf-status';
    area.append(row);
    reader.status = mountSpinner(row, { label: message, size: 'sm' });
  }
}

function leaveReader(reader) {
  state.reader = null;
  if (reader.mode === 'text') {
    reader.lifecycle.abort();
    if (reader.previous) showText(reader.previous);
    else drawHome();
    return;
  }
  closePdf(reader);
  if (reader.textView) {
    if (reader.pdf) reader.textView.pdfPage = reader.number;
    showText(reader.textView);
  } else drawHome();
}

function closePdf(reader) {
  if (reader.saveTimer) {
    clearTimeout(reader.saveTimer);
    void savePosition(reader).catch(() => {});
  }
  reader.lifecycle.abort();
  reader.scroller?.dispose();
  void reader.task?.destroy().catch(() => {});
}

async function savePosition(reader) {
  const key = `page:${reader.paper.id}`;
  if (host) await host.storage.set(key, reader.number);
  else localStorage.setItem(key, String(reader.number));
}

function schedulePosition(reader) {
  clearTimeout(reader.saveTimer);
  reader.saveTimer = setTimeout(() => {
    reader.saveTimer = undefined;
    void savePosition(reader).catch(() => {});
  }, 300);
}

function updatePdfControls(reader) {
  reader.updateToolsToggle();
  if (!reader.pdf) return;
  const input = document.querySelector('#page-number');
  if (document.activeElement !== input) input.value = reader.number;
  const scale = document.querySelector('#reader-scale');
  const percentage = new Intl.NumberFormat(localeTag(), { style: 'percent' }).format(reader.zoom);
  scale.value = percentage;
  scale.setAttribute('aria-label', t('zoomLevel', { n: percentage }));
  const disabled = [reader.number <= 1, reader.number >= reader.pdf.numPages, reader.zoom <= minZoom, reader.zoom >= maxZoom, reader.zoom === 1];
  reader.controls.forEach((control, index) => control.update({ disabled: disabled[index] }));
}

function readPaper(paper) {
  if (!paper) return;
  if (paper.pdf && host) showText({ mode: 'text', paper });
  else if (paper.pdf || paper.privatePdf || paper.alphaPdf) void readPdf({ paper });
  else external(paper.page);
}

async function readPdf(view, targetPage) {
  const { paper } = view;
  const textView = view.mode === 'text' ? view : null;
  if (textView) rememberPaperScroll(textView);
  const reader = { mode: 'pdf', textView, paper, number: 1, zoom: 1, lifecycle: new AbortController() };
  state.reader = reader;
  drawReader(reader);
  try {
    if (!paper.pdf) {
      const first = await call('GET', '/pdf/open', undefined, { id: paper.id, ...(paper.alphaPdf ? { public: 'true' } : {}) });
      if (state.reader !== reader) return;
      reader.noteVersion = first.versionId;
      reader.task = openPrivatePdf(first, (handle, start) => (
        call('GET', '/pdf/chunk', undefined, { handle, start: String(start) })
      ), error => {
        if (state.reader !== reader || reader.error) return;
        reader.error = error.message || t('pdfFailed');
        reader.scroller?.dispose();
        reader.pdf = null;
        reader.updateToolsToggle();
        reader.ask?.update({ disabled: true });
        reader.controls.forEach(control => control.update({ disabled: true }));
        app.querySelector('#page-number').disabled = true;
        showPdfMessage(reader, reader.error, true);
        void reader.task.destroy().catch(() => {});
      });
    } else {
      let version = view.summary?.version;
      if (host) {
        const id = version ? `${paper.id.replace(/v\d+$/, '')}v${version}` : paper.id;
        const source = await call('GET', '/notes/version', undefined, { id }).catch(() => null);
        if (state.reader !== reader) return;
        if (source) {
          version = source.versionOrder;
          reader.noteVersion = source.versionId;
          reader.noteVersionOrder = version;
        }
      }
      const pdfUrl = version ? `${paper.pdf.replace(/v\d+$/, '')}v${version}` : paper.pdf;
      reader.task = openPdf(pdfUrl, ({ loaded, total }) => {
        if (state.reader === reader && !reader.pdf && total > 0) {
          reader.status.update({ label: `${t('loadingPdf')} ${Math.min(100, Math.round(loaded / total * 100))}%` });
        }
      });
    }
    const position = host ? host.storage.get(`page:${paper.id}`) : Promise.resolve(Number(localStorage.getItem(`page:${paper.id}`)));
    const [pdf, saved] = await Promise.all([reader.task.promise, position.catch(() => null)]);
    if (state.reader !== reader) return;
    const page = targetPage ?? saved;
    if (Number.isInteger(page) && page >= 1 && page <= pdf.numPages) reader.number = page;
    const first = await pdf.getPage(1);
    if (state.reader !== reader || reader.error) return;
    reader.pdf = pdf;
    document.querySelector('#page-count').textContent = pdf.numPages;
    const input = document.querySelector('#page-number');
    input.disabled = false;
    input.max = pdf.numPages;
    reader.ask?.update({ disabled: !paper.page });
    if (reader.noteVersion) {
      reader.noteButton?.update({ disabled: false });
      void reader.notesPanel?.refresh();
    }
    updatePdfControls(reader);
    reader.scroller = mountPdfScroll(app.querySelector('#pdf-area'), pdf, first, reader.number, number => {
      if (number === reader.number) return;
      reader.number = number;
      updatePdfControls(reader);
      schedulePosition(reader);
    }, slot => paintHighlights(slot, reader.notes), zoom => {
      reader.zoom = zoom;
      updatePdfControls(reader);
    });
  } catch (error) {
    if (state.reader === reader && !reader.error) {
      reader.error = !paper.pdf ? error.message || t('pdfFailed') : t('pdfFailed');
      showPdfMessage(reader, reader.error, true);
    }
  }
}

function pageTo(reader, number) {
  if (!reader.pdf || !Number.isInteger(number)) return;
  reader.scroller?.goTo(Math.max(1, Math.min(reader.pdf.numPages, number)));
}

app.addEventListener('focusout', event => {
  if (event.target.id !== 'page-number' || state.reader?.mode !== 'pdf') return;
  if (Number(event.target.value) !== state.reader.number) pageTo(state.reader, Number(event.target.value));
  updatePdfControls(state.reader);
});
window.addEventListener('keydown', event => {
  if (state.reader?.mode !== 'pdf') return;
  if (event.key === 'Enter' && event.target.id === 'page-number') {
    event.target.blur();
    return;
  }
  if (event.target.closest?.('input, textarea, button') || pdfSelection() || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
  event.preventDefault();
  pageTo(state.reader, state.reader.number + (event.key === 'ArrowLeft' ? -1 : 1));
});
if (standalone) {
  setLocale(navigator.language);
  document.documentElement.lang = localeTag();
  document.title = t('library');
  state.folders = demoFolders;
  drawHome();
} else {
  drawHome();
  let initialized = false;
  let openCitationId = null;
  host.onReady(context => {
    hostSurface = context.surface;
    applyHostReady(context, document.documentElement);
    const changed = setLocale(context.locale);
    document.documentElement.lang = localeTag();
    document.title = t('library');
    if (initialized && changed) {
      const reader = state.reader;
      if (reader?.mode === 'pdf') reader.translate();
      else if (reader?.mode === 'text') {
        rememberPaperScroll(reader);
        showText(reader);
      } else {
        const draft = app.querySelector('#key-field input')?.value;
        drawHome();
        if (draft) {
          const input = app.querySelector('#key-field input');
          if (input) input.value = draft;
        }
      }
    }
    if (initialized) return;
    initialized = true;
    void updateAccount();
  });
  host.onItem(item => {
    const data = item?.providerId === 'alphaxiv-library' ? item.data : null;
    if (!data) {
      openCitationId = null;
      return;
    }
    if (item.id === openCitationId || typeof data.paperId !== 'string' || typeof data.paperTitle !== 'string') return;
    const links = paperLinks(data.paperId, data.type);
    if (!links.pdf && !links.privatePdf && !links.alphaPdf) return;
    const current = state.reader;
    const paper = { id: data.paperId, title: data.paperTitle, ...links };
    if (data.kind === 'text-citation') {
      if (!(data.view === 'abstract' || (links.pdf && data.view === 'text'))) return;
      openCitationId = item.id;
      if (current) leaveReader(current);
      if (data.view === 'text') {
        // Old HTML references have no PDF page; extracted-text references may carry one.
        const page = /^extract-page-(\d+)$/.exec(data.anchor ?? '');
        void readPdf({ paper }, page ? Number(page[1]) : undefined);
      } else showText({ mode: 'text', paper });
      return;
    }
    if (data.kind !== 'pdf-citation' || !Number.isSafeInteger(data.page) || data.page < 1) return;
    openCitationId = item.id;
    if (current?.mode === 'pdf' && current.paper.id === data.paperId && current.scroller) {
      pageTo(current, data.page);
      return;
    }
    if (current) leaveReader(current);
    void readPdf({ paper }, data.page);
  });
}
