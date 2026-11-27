import katex from 'katex';
import { mountBanner, mountButton, mountSelect } from '@openchamber/sdk/ui';
import { localeTag, t } from './i18n.js';
import { paperLanguages } from './paper-languages.js';
import { identity } from './explore-card.js';

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function button(root, label, onClick, variant = 'ghost') {
  return mountButton(root, { label, onClick, size: 'sm', variant });
}

function renderMath(body, text, openPage) {
  for (const part of text.split(/(\$\$[^\r\n]+?\$\$|(?<![\\$])\$[^\r\n$]+?\$|\[p[1-9]\d{0,4}\])/g)) {
    if (!part) continue;
    const page = /^\[p(\d+)\]$/.exec(part);
    if (page && openPage) {
      const citation = element('button', 'paper-inline-citation', part);
      citation.type = 'button';
      citation.setAttribute('aria-label', t('viewPdfPage', { n: page[1] }));
      citation.addEventListener('click', () => openPage(Number(page[1])));
      body.append(citation);
      continue;
    }
    if (part.startsWith('$') && part.endsWith('$') && part.length > 2 && part.length <= 2000) {
      const displayMode = part.startsWith('$$');
      const formula = element('span');
      try {
        katex.render(part.slice(displayMode ? 2 : 1, displayMode ? -2 : -1), formula, {
          output: 'mathml', displayMode, trust: false, maxExpand: 200, maxSize: 10,
        });
        body.append(formula);
        continue;
      } catch { /* Leave unsupported formula syntax readable. */ }
    }
    body.append(document.createTextNode(part));
  }
}

export function mountPaperDetails(root, view, { call, open, openUrl, openFullText, openPage, requestSummary, copy, folders, save }) {
  const details = view.summary;
  const lang = view.language ?? 'original';
  const article = element('div', 'abstract-main');
  const info = element('aside', 'abstract-info');
  const layout = element('div', 'abstract-layout');
  layout.append(article, info);
  root.append(layout);

  const toolbar = element('div', 'abstract-toolbar muted');
  if (details.published) toolbar.append(element('time', '', t('paperSubmitted', { date: details.published })));
  article.append(toolbar);
  const title = element('h1');
  const abstract = element('p', 'paper-abstract');
  abstract.dataset.paperCitable = '';
  const notice = element('p', 'muted');
  notice.setAttribute('role', 'status');
  const overview = element('section', 'abstract-overview');
  const overviewContent = element('div', 'abstract-overview-content');
  const overviewStatus = element('p', 'muted');
  overviewStatus.setAttribute('role', 'status');
  const overviewHeader = element('div', 'abstract-overview-header');
  overviewHeader.append(element('h2', '', t('paperAiOverview')));
  const overviewActions = element('div', 'actions');
  overviewHeader.append(overviewActions);
  button(overviewActions, t('copyOverview'), () => copy(overviewContent.innerText, 'overviewCopied'));
  const copyOverview = overviewActions.lastElementChild;
  button(overviewActions, t('requestPaperSummary'), requestSummary, 'secondary');
  const summaryAction = overviewActions.lastElementChild;
  copyOverview.hidden = true;
  summaryAction.hidden = true;
  const overviewSource = element('p', 'muted', t('paperAiSource'));
  overviewSource.hidden = true;
  overview.append(overviewHeader, overviewSource, overviewStatus, overviewContent);
  const display = (translation, status = '') => {
    notice.hidden = !status;
    notice.textContent = status;
    title.textContent = translation?.title || details.title || view.paper.title;
    abstract.replaceChildren();
    abstract.lang = translation ? view.language : '';
    abstract.dir = 'auto';
    renderMath(abstract, translation?.abstract || details.abstract, openPage);
    if (!abstract.textContent) abstract.textContent = t('noAbstract');
  };
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const image = entry.target;
      observer.unobserve(image);
      void call('GET', '/paper/figure', undefined, { path: image.dataset.path }).then(({ mime, data }) => {
        if (!image.isConnected) return;
        image.src = `data:${mime};base64,${data}`;
        image.closest('button').disabled = false;
      }).catch(() => image.closest('button')?.remove());
    }
  }, { root: root.closest('#paper-scroll'), rootMargin: '200px' });
  view.lifecycle.signal.addEventListener('abort', () => observer.disconnect(), { once: true });
  const translate = code => {
    view.language = code;
    view.translations ??= new Map();
    const language = code === 'original' ? 'en' : code;
    const id = view.paper.pdf ? `${details.id}v${details.version}` : details.id;
    const active = () => article.isConnected && view.language === code;
    const load = async selected => {
      if (view.translations.has(selected)) return view.translations.get(selected);
      const result = await call('GET', '/paper/translation', undefined, { id, lang: selected });
      view.translations.set(selected, result);
      return result;
    };
    const showOverview = (result, status = '', loading = false) => {
      if (!active()) return;
      overviewStatus.textContent = status;
      overviewStatus.hidden = !status;
      copyOverview.hidden = !result?.overview?.length;
      overviewSource.hidden = copyOverview.hidden;
      summaryAction.hidden = loading || !copyOverview.hidden;
      observer.disconnect();
      overviewContent.replaceChildren();
      let list;
      for (const block of result?.overview ?? []) {
        if (block.tag === 'figure') {
          list = undefined;
          const figure = element('figure', 'overview-figure');
          const image = element('img');
          image.alt = block.alt;
          image.dataset.path = block.path;
          const zoom = element('button', 'overview-figure-zoom');
          zoom.type = 'button';
          zoom.disabled = true;
          zoom.setAttribute('aria-label', block.alt ? `${t('enlargeFigure')}: ${block.alt}` : t('enlargeFigure'));
          zoom.addEventListener('click', () => {
            const dialog = element('dialog', 'overview-figure-dialog');
            dialog.setAttribute('aria-label', zoom.getAttribute('aria-label'));
            const close = element('div');
            button(close, t('close'), () => dialog.close());
            dialog.append(close, image.cloneNode());
            dialog.addEventListener('close', () => dialog.remove(), { once: true });
            dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
            root.append(dialog);
            dialog.showModal();
          });
          zoom.append(image);
          figure.append(zoom);
          if (block.text) {
            const caption = element('figcaption');
            renderMath(caption, block.text, openPage);
            figure.append(caption);
          }
          overviewContent.append(figure);
          observer.observe(image);
          continue;
        }
        if (block.tag === 'li' && !list) {
          list = element('ul');
          overviewContent.append(list);
        } else if (block.tag !== 'li') list = undefined;
        const tag = block.tag === 'h2' ? 'h3' : block.tag === 'h3' ? 'h4' : block.tag;
        const node = element(tag);
        renderMath(node, block.text, openPage);
        (list ?? overviewContent).append(node);
      }
    };
    const paintAbstract = result => {
      if (code === 'original') display(result?.title === details.title && result.abstract ? result : null);
      else if (!result?.abstract || (code !== 'en' && result.title === details.title && result.abstract === details.abstract)) {
        display(null, t('translationUnavailable'));
      } else display(result);
    };
    const cached = view.translations.get(language);
    if (cached || code === 'original') paintAbstract(cached);
    else display(null, t('loadingTranslation'));
    showOverview(null, t('loadingOverview'), true);
    void load(language).catch(() => null).then(async result => {
      if (!active()) return;
      paintAbstract(result);
      if (result?.overview?.length) showOverview(result);
      else {
        const fallback = language === 'en' ? null : await load('en').catch(() => null);
        showOverview(fallback, fallback?.overview?.length ? t('overviewEnglish') : t('overviewUnavailable'));
      }
    });
  };
  if (!view.paper.privatePdf) {
    const languageSlot = element('div', 'abstract-language');
    toolbar.append(languageSlot);
    const language = mountSelect(languageSlot, {
      label: t('abstractLanguage'), value: lang, searchable: true, searchPlaceholder: t('searchLanguages'),
      options: paperLanguages.map(([id, label]) => ({ id, label: id === 'original' ? t('sourceLanguage') : label })),
      onChange: id => { language.update({ value: id }); translate(id); },
    });
  }
  article.append(title);
  if (Number.isSafeInteger(details.rank) && details.rank > 0) {
    article.append(element('div', 'abstract-rank', t('trendingRank', { n: details.rank })));
  }
  for (const [entries, organizations] of [[details.organizations, true], [details.authors ?? view.paper.authors, false]]) {
    if (!entries?.length) continue;
    const row = element('div', 'explore-identities');
    for (const entry of entries) {
      const item = identity(entry, organizations);
      if (!entry.slug) {
        row.append(item);
        continue;
      }
      const section = organizations ? 'organizations' : 'researchers';
      button(row, entry.name, () => openUrl(`https://www.alphaxiv.org/${section}/${entry.slug}`));
      row.lastElementChild.replaceChildren(item);
    }
    if (!organizations && (details.moreAuthors || view.paper.moreAuthors)) row.append(element('span', 'muted', t('moreAuthors')));
    article.append(row);
  }
  article.append(element('h2', '', t('paperAbstract')), notice, abstract);
  if (view.paper.privatePdf) display(null);
  else translate(lang);

  const actions = element('div', 'abstract-actions');
  article.append(actions);
  button(actions, t('viewPaper'), openFullText, 'default');
  const number = new Intl.NumberFormat(localeTag());
  const source = view.paper.page;
  const discussion = element('details', 'abstract-discussion');
  if (source) {
    if (Number.isSafeInteger(details.likes)) button(actions, t('paperLikes', { n: number.format(details.likes) }), () => openUrl(source));
    if (Number.isSafeInteger(details.discussions)) {
      button(actions, t('paperDiscussions', { n: number.format(details.discussions) }), () => {
        discussion.open = !discussion.open;
        if (discussion.open) discussion.scrollIntoView({ block: 'nearest' });
      });
    }
    button(actions, t('sharePaper'), () => copy(source, 'paperLinkCopied'));
  }
  if (save && !view.paper.privatePdf) {
    const slot = element('div', 'abstract-save');
    const status = element('div');
    actions.append(slot);
    article.append(status);
    const control = mountSelect(slot, {
      label: t('savePaper'), value: 'choose',
      options: [{ id: 'choose', label: t('savePaper'), disabled: true }, ...folders.map(folder => ({ id: folder.id, label: folder.name }))],
      onChange: id => {
        if (id === 'choose') return;
        control.update({ value: 'choose', disabled: true });
        status.replaceChildren();
        void save(details.id, id).then(() => {
          if (status.isConnected) mountBanner(status, { tone: 'success', title: t('paperSaved') });
        }).catch(() => {
          if (status.isConnected) mountBanner(status, { tone: 'error', title: t('paperSaveFailed') });
        }).finally(() => control.update({ disabled: false }));
      },
    });
  }
  if (!view.paper.privatePdf) article.append(overview);
  if (details.video) mountMedia(article, details.video, openUrl);
  if (source && Number.isSafeInteger(details.discussions)) {
    discussion.append(element('summary', '', t('paperDiscussions', { n: number.format(details.discussions) })));
    for (const comment of details.comments ?? []) {
      const entry = element('div', 'abstract-comment');
      if (comment.author) entry.append(element('strong', '', comment.author));
      entry.append(element('p', '', comment.body));
      discussion.append(entry);
    }
    button(discussion, t('openDiscussion'), () => openUrl(source));
    article.append(discussion);
  }

  info.append(element('h2', '', t('paperInfo')));
  if (Number.isSafeInteger(details.views)) info.append(element('p', 'muted', t('paperViewsCount', { n: number.format(details.views) })));
  if (view.paper.pdf && details.versions?.length > 1) {
    const slot = element('div');
    info.append(slot);
    mountSelect(slot, {
      label: t('paperVersion'), value: String(details.version),
      options: details.versions.map(version => ({ id: String(version), label: `v${version}` })),
      onChange: id => open({ ...view.paper, id: `${details.id}v${id}`, page: `https://www.alphaxiv.org/abs/${details.id}v${id}`, pdf: `https://arxiv.org/pdf/${details.id}v${id}` }),
    });
  } else if (details.version) info.append(element('p', 'muted', `${t('paperVersion')} · v${details.version}`));
  if (details.bibtex) {
    const citation = element('details', 'abstract-bibtex');
    citation.append(element('summary', '', 'BibTeX'), element('pre', '', details.bibtex));
    button(citation, t('copyBibtex'), () => copy(details.bibtex, 'bibtexCopied'));
    info.append(citation);
  }
  if (details.audio) mountAudio(info, details.audio, openUrl);
  if (!view.paper.privatePdf && source) {
    button(info, t('sitePaperTools'), () => openUrl(source));
  }
  for (const link of details.links ?? []) button(info, `${link.label} ↗`, () => openUrl(link.url));
  if (details.related?.length) {
    info.append(element('h3', '', t('relatedPapers')));
    const slot = element('div', 'abstract-related');
    info.append(slot);
    const rows = [];
    for (const paper of details.related) {
      button(slot, paper.title, () => open(paper));
      const row = slot.lastElementChild;
      if (paper.preview) {
        const cover = element('img');
        cover.alt = '';
        cover.loading = 'lazy';
        cover.src = paper.preview;
        cover.addEventListener('error', () => cover.remove(), { once: true });
        row.prepend(cover);
      }
      if (paper.date) row.lastElementChild.append(element('small', 'muted', paper.date));
      rows.push(row);
    }
    if (rows.length > 3) {
      const extra = rows.slice(3);
      const more = element('div');
      info.append(more);
      let expanded = false;
      const toggle = button(more, t('showMoreRelated'), () => {
        expanded = !expanded;
        update();
      });
      function update() {
        for (const row of extra) row.hidden = !expanded;
        toggle.update({ label: t(expanded ? 'showLessRelated' : 'showMoreRelated') });
        more.firstElementChild.setAttribute('aria-expanded', String(expanded));
      }
      update();
    }
  }
}

function mountMedia(root, { url, poster, captions }, openUrl) {
  const section = element('section', 'abstract-video');
  section.append(element('h2', '', t('videoExplainer')));
  const slot = element('div', 'abstract-video-preview');
  button(slot, t('watchExplainer'), () => {
    const video = element('video');
    video.controls = true;
    video.playsInline = true;
    video.crossOrigin = 'anonymous';
    if (poster) video.poster = poster;
    if (captions) {
      const track = element('track');
      track.kind = 'captions';
      track.label = t('captions');
      track.src = captions;
      video.append(track);
    }
    video.addEventListener('error', () => {
      slot.replaceChildren();
      button(slot, t('openExplainer'), () => openUrl(url));
    }, { once: true });
    slot.replaceChildren(video);
    video.src = url;
    void video.play().catch(() => {});
  }, 'secondary');
  section.append(slot);
  root.append(section);
}

function mountAudio(root, url, openUrl) {
  const slot = element('div', 'abstract-audio');
  root.append(slot);
  button(slot, t('listenPaper'), () => {
    const audio = element('audio');
    audio.controls = true;
    audio.setAttribute('aria-label', t('listenPaper'));
    audio.addEventListener('error', () => {
      slot.replaceChildren();
      button(slot, t('openAudio'), () => openUrl(url));
    }, { once: true });
    slot.replaceChildren(audio);
    audio.src = url;
    void audio.play().catch(() => {});
  });
}
