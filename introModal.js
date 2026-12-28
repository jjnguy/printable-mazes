const STORAGE_KEY_INTRO_SEEN = 'printable_mazes_intro_seen_v1';

export const INTRO_EXAMPLES = [
  {
    id: 'classic-star',
    title: 'Classic Central Star Sanctuary',
    preview: '▦ ⭐',
    meta: '120×120 mm · 14×14 · Star Goal',
    badge: 'Classic',
    viewMode: 'studio',
    snapshot: {
      seed: 'star-42',
      palette: 'terracotta',
      cfg: {
        sizeMm: 120,
        complexity: 14,
        goalMode: 'center_star',
        braidPct: 0,
        entrancePos: 'bottom_center',
        captiveBall: false,
        twoSided: false,
        portalCount: 1,
        qrCode: false
      }
    }
  },
  {
    id: 'captive-ball',
    title: 'Captive Rolling Ball Maze',
    preview: '⚪ ⭐',
    meta: '125×125 mm · 12×12 · Ball + Lip',
    badge: 'Ball',
    viewMode: 'layers',
    snapshot: {
      seed: 'roller-12',
      palette: 'slate',
      cfg: {
        sizeMm: 125,
        complexity: 12,
        goalMode: 'center_star',
        braidPct: 0,
        entrancePos: 'bottom_center',
        captiveBall: true,
        twoSided: false,
        portalCount: 1,
        qrCode: false
      }
    }
  },
  {
    id: 'qr-wall',
    title: 'Side-Wall QR Code Maze',
    preview: '📱 ⭐',
    meta: '120×120 mm · 12×12 · Debossed QR',
    badge: 'QR Share',
    viewMode: 'layers',
    snapshot: {
      seed: 'qr-2026',
      palette: 'ivory',
      cfg: {
        sizeMm: 120,
        complexity: 12,
        goalMode: 'center_star',
        braidPct: 0,
        entrancePos: 'bottom_center',
        captiveBall: false,
        twoSided: false,
        portalCount: 1,
        qrCode: true
      }
    }
  }
];

export function initIntroModal({ dialogEl, openBtnEl, closeBtnEls, examplesContainerEl, buildExampleHref, onSelectExample }) {
  if (!dialogEl) {
    return {
      open() {},
      maybeOpenOnFirstVisit() {}
    };
  }

  function hasSeenIntro() {
    try {
      return window.localStorage.getItem(STORAGE_KEY_INTRO_SEEN) === '1';
    } catch (e) {
      return false;
    }
  }

  function markIntroSeen() {
    try {
      window.localStorage.setItem(STORAGE_KEY_INTRO_SEEN, '1');
    } catch (e) {}
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function renderExamples() {
    if (!examplesContainerEl) return;

    examplesContainerEl.innerHTML = INTRO_EXAMPLES.map(ex => {
      const href = typeof buildExampleHref === 'function' ? buildExampleHref(ex) : '#';
      return `
        <a class="intro-ex-card" href="${escapeHtml(href)}" data-example-id="${escapeHtml(ex.id)}">
          <div class="intro-ex-top">
            <span class="intro-ex-badge">${escapeHtml(ex.badge)}</span>
            <span class="intro-ex-arrow" aria-hidden="true">↗</span>
          </div>
          <div class="intro-ex-preview">${escapeHtml(ex.preview)}</div>
          <div class="intro-ex-title">${escapeHtml(ex.title)}</div>
          <div class="intro-ex-meta">${escapeHtml(ex.meta)}</div>
        </a>
      `;
    }).join('');
  }

  function open() {
    if (!dialogEl.open) dialogEl.showModal();
  }

  function close() {
    if (dialogEl.open) dialogEl.close();
  }

  renderExamples();

  if (examplesContainerEl) {
    examplesContainerEl.addEventListener('click', e => {
      const card = e.target.closest('.intro-ex-card');
      if (!card) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;

      const exampleId = card.dataset.exampleId;
      const example = INTRO_EXAMPLES.find(ex => ex.id === exampleId);
      if (example) {
        e.preventDefault();
        markIntroSeen();
        close();
        if (typeof onSelectExample === 'function') onSelectExample(example);
      }
    });
  }

  if (openBtnEl) {
    openBtnEl.addEventListener('click', open);
  }

  if (closeBtnEls) {
    const closeBtnArray = Array.isArray(closeBtnEls) ? closeBtnEls : Array.from(closeBtnEls);
    closeBtnArray.forEach(btn => {
      btn.addEventListener('click', close);
    });
  }

  dialogEl.addEventListener('click', e => {
    if (e.target === dialogEl && dialogEl.open) close();
  });

  dialogEl.addEventListener('close', markIntroSeen);

  return {
    open,
    maybeOpenOnFirstVisit() {
      if (!hasSeenIntro()) open();
    }
  };
}