import { mountButton } from '@openchamber/sdk/ui';
import { t } from './i18n.js';

function cardElement(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  return node;
}

export function identity({ name, avatar }, organization = false) {
  const item = cardElement('span', 'explore-identity');
  if (!organization || avatar) {
    const initials = Array.from(name.trim())[0]?.toLocaleUpperCase();
    const icon = cardElement('span', `explore-avatar${organization ? ' explore-org-icon' : ''}`, initials);
    icon.setAttribute('aria-hidden', 'true');
    if (avatar) {
      const img = document.createElement('img');
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.referrerPolicy = 'no-referrer';
      img.addEventListener('error', () => img.remove(), { once: true });
      img.src = avatar;
      icon.append(img);
    }
    item.append(icon);
  }
  item.append(cardElement('span', 'explore-identity-name', name));
  return item;
}

export function paperCard(paper, { openPaper, openUrl, claimVideo }) {
  const card = cardElement('article', 'explore-card');
  card.addEventListener('click', event => {
    if (event.defaultPrevented || event.target.closest('button, a, video')) return;
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed && selection.getRangeAt(0).intersectsNode(card)) return;
    openPaper();
  });
  const authors = paper.authors;
  if (paper.followed) {
    const followed = authors.find(author => author.name.toLowerCase() === paper.followed.toLowerCase());
    const note = cardElement('div', 'explore-followed muted');
    note.append(identity(followed ?? { name: paper.followed }), document.createTextNode(t('followedAuthor')));
    card.append(note);
  }
  const heading = cardElement('h2', 'explore-card-title');
  mountButton(heading, { label: paper.title, variant: 'ghost', onClick: openPaper });
  card.append(heading);
  for (const [entries, organizations] of [[paper.organizations, true], [authors, false]]) {
    if (!entries.length) continue;
    const row = cardElement('div', `explore-identities${organizations ? ' muted' : ''}`);
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', t(organizations ? 'affiliations' : 'authors'));
    for (const entry of entries) row.append(identity(entry, organizations));
    if (!organizations && paper.moreAuthors) row.append(cardElement('span', 'muted', t('moreAuthors')));
    card.append(row);
  }
  if (paper.description) card.append(cardElement('p', 'explore-description', paper.description));

  const media = cardElement('div', 'explore-media');
  const images = [...new Set([paper.cover, paper.preview].filter(Boolean))];
  const preview = document.createElement('img');
  preview.className = 'explore-preview';
  preview.alt = t('paperPreview');
  preview.loading = 'lazy';
  preview.decoding = 'async';
  preview.referrerPolicy = 'no-referrer';
  function nextImage() {
    const url = images.shift();
    if (url) {
      preview.classList.toggle('explore-paper-page', url === paper.preview);
      preview.src = url;
    } else preview.remove();
  }
  if (images.length) {
    preview.addEventListener('error', nextImage);
    nextImage();
    media.append(preview);
  }
  card.append(media);

  const controls = cardElement('div', 'explore-card-footer');
  if (paper.date) {
    const date = cardElement('time', 'muted', paper.date);
    date.dateTime = paper.date;
    controls.append(date);
  }
  if (paper.video) {
    const { url, poster, captions, seconds } = paper.video;
    const duration = seconds > 0 ? ` · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : '';
    const watchLabel = `${t('watchExplainer')}${duration}`;
    const playback = mountButton(controls, { label: watchLabel, size: 'sm', variant: 'secondary', onClick: toggleVideo });
    const button = controls.lastElementChild;
    let video;
    function stopVideo() {
      if (!video) return;
      video.pause();
      video.remove();
      video = null;
      preview.hidden = false;
      playback.update({ label: watchLabel });
      button.setAttribute('aria-expanded', 'false');
    }
    function toggleVideo() {
      if (video) {
        stopVideo();
        return;
      }
      claimVideo(stopVideo);
      video = document.createElement('video');
      video.controls = true;
      video.playsInline = true;
      video.crossOrigin = 'anonymous';
      video.preload = 'none';
      video.setAttribute('aria-label', t('watchExplainer'));
      if (poster) video.poster = poster;
      if (captions) {
        const track = document.createElement('track');
        track.kind = 'captions';
        track.label = t('captions');
        track.src = captions;
        video.append(track);
      }
      video.addEventListener('error', event => {
        if (event.currentTarget !== video) return;
        stopVideo();
        playback.update({ label: t('openExplainer'), onClick: () => openUrl(url) });
      }, { once: true });
      preview.hidden = true;
      media.append(video);
      playback.update({ label: t('closeExplainer') });
      button.setAttribute('aria-expanded', 'true');
      video.src = url;
      void video.play().catch(() => {});
    }
    button.setAttribute('aria-expanded', 'false');
  }
  if (controls.childElementCount) card.append(controls);
  return card;
}
