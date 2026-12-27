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
        shape: 'rect',
        goalMode: 'center_star',
        widthMm: 120,
        depthMm: 120,
        complexity: 14,
        algorithm: 'backtracker',
        braidPct: 0,
        wallHeightMm: 4.0,
        wallThicknessMm: 1.6,
        outerWallExtraMm: 0.6,
        baseHeightMm: 2.0,
        wallJoin: 'round',
        hangingLoop: 'none',
        entrancePos: 'bottom_center',
        markerRaiseMm: 1.2,
        stylusMode: 'flat_wand',
        stylusTipRatio: 62,
        stylusLengthMm: 95,
        stylusGripMm: 9.5,
        stylusEyelet: true
      }
    }
  },
  {
    id: 'circular-star',
    title: 'Circular Labyrinth Ring',
    preview: '◎ 🌀',
    meta: '135 mm round · 8 rings · Multi-Color',
    badge: 'Circular',
    viewMode: 'layers',
    snapshot: {
      seed: 'ring-88',
      palette: 'obsidian',
      cfg: {
        shape: 'polar',
        goalMode: 'center_star',
        widthMm: 135,
        depthMm: 135,
        complexity: 8,
        algorithm: 'prim',
        braidPct: 0,
        wallHeightMm: 4.5,
        wallThicknessMm: 1.6,
        outerWallExtraMm: 0.8,
        baseHeightMm: 2.2,
        wallJoin: 'round',
        hangingLoop: 'none',
        entrancePos: 'bottom_center',
        markerRaiseMm: 1.4,
        stylusMode: 'flat_wand',
        stylusTipRatio: 60,
        stylusLengthMm: 95,
        stylusGripMm: 9.5,
        stylusEyelet: true
      }
    }
  },
  {
    id: 'travel-tether',
    title: 'Pocket Travel Exit Maze',
    preview: '🚪 🔑',
    meta: '85×85 mm · 10×10 · Tether Eyelet',
    badge: 'Travel',
    viewMode: 'studio',
    snapshot: {
      seed: 'trip-7',
      palette: 'ivory',
      cfg: {
        shape: 'rect',
        goalMode: 'outer_exit',
        widthMm: 85,
        depthMm: 85,
        complexity: 10,
        algorithm: 'kruskal',
        braidPct: 10,
        wallHeightMm: 3.5,
        wallThicknessMm: 1.4,
        outerWallExtraMm: 0.6,
        baseHeightMm: 1.8,
        wallJoin: 'round',
        hangingLoop: 'top_left',
        entrancePos: 'bottom_center',
        markerRaiseMm: 1.1,
        stylusMode: 'flat_wand',
        stylusTipRatio: 62,
        stylusLengthMm: 80,
        stylusGripMm: 8.5,
        stylusEyelet: true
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