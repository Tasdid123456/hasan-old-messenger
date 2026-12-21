(() => {
  if (window.__rockyCallBackgroundReady) return;
  window.__rockyCallBackgroundReady = true;

  const STYLE_ID = 'rocky-call-auto-style';
  const nameUrlCache = new Map();
  let scanQueued = false;
  let scanTimer = 0;
  let wasCallActive = false;

  function ensureMobileViewport() {
    if (!document.head) return;
    let meta = document.querySelector('meta[name="viewport"]');
    const desired = 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no';
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'viewport';
      meta.content = desired;
      document.head.appendChild(meta);
    } else if (meta.content !== desired) {
      meta.content = desired;
    }
  }

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      html, body {
        max-width: 100vw !important;
        overflow-x: hidden !important;
      }

      /* Android Phone Style 2-Column Vertical Call Grid */
      .rocky-call-stage-wrap {
        width: 100% !important;
        max-width: 100vw !important;
        overflow-y: auto !important;
        overflow-x: hidden !important;
        display: block !important;
        box-sizing: border-box !important;
      }

      .rocky-call-grid {
        display: grid !important;
        grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
        gap: 8px !important;
        width: 100% !important;
        max-width: 100vw !important;
        height: auto !important;
        min-height: 0 !important;
        max-height: none !important;
        padding: 8px !important;
        margin: 0 auto !important;
        box-sizing: border-box !important;
        align-content: start !important;
        align-items: stretch !important;
        justify-items: stretch !important;
        overflow-y: auto !important;
        overflow-x: hidden !important;
        transform: none !important;
        position: relative !important;
        left: auto !important;
        right: auto !important;
        top: auto !important;
      }

      .rocky-call-grid-single {
        grid-template-columns: minmax(0, 1fr) !important;
      }

      .rocky-call-item {
        position: relative !important;
        inset: auto !important;
        left: auto !important;
        right: auto !important;
        top: auto !important;
        bottom: auto !important;
        transform: none !important;
        width: 100% !important;
        min-width: 0 !important;
        max-width: 100% !important;
        height: 225px !important;
        min-height: 195px !important;
        max-height: 44vh !important;
        margin: 0 !important;
        padding: 0 !important;
        opacity: 1 !important;
        visibility: visible !important;
        border-radius: 16px !important;
        overflow: hidden !important;
        box-sizing: border-box !important;
      }

      .rocky-call-item-two {
        height: 300px !important;
        min-height: 240px !important;
        max-height: 54vh !important;
      }

      .rocky-call-item-single {
        width: 100% !important;
        max-width: 100% !important;
        height: 420px !important;
        min-height: 300px !important;
        max-height: 68vh !important;
        margin: 0 auto !important;
        border-radius: 18px !important;
        overflow: hidden !important;
      }

      /* Always-on Call Profile Background */
      .rocky-call-bg-active {
        background-color: #0b1811 !important;
        background-size: cover !important;
        background-position: center !important;
        background-repeat: no-repeat !important;
        border-radius: 16px !important;
        overflow: hidden !important;
        box-shadow: inset 0 0 0 1.5px rgba(50, 232, 117, 0.42), 0 4px 14px rgba(0, 0, 0, 0.45) !important;
      }

      .rocky-call-bg-active video {
        opacity: 0 !important;
        pointer-events: none !important;
      }

      .rocky-call-bg-transparent {
        background-color: transparent !important;
        background-image: none !important;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function isVisible(el) {
    if (!el || !el.getBoundingClientRect) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 18 && r.height >= 18;
  }

  function mediaURL(el) {
    if (!el) return '';
    const candidates = [
      el.currentSrc,
      el.src,
      el.getAttribute('src'),
      el.getAttribute('data-src'),
      el.getAttribute('data-original'),
      el.getAttribute('poster')
    ];
    for (const raw of candidates) {
      const src = (raw || '').trim();
      if (!src) continue;
      if (/^data:image\/svg/i.test(src)) continue;
      if (/emoji|favicon|messenger_logo|blank\.(gif|png)/i.test(src)) continue;
      if (el.tagName === 'IMG' && el.naturalWidth > 0 && el.naturalWidth < 24) continue;
      if (/^(https?:|\/|blob:|data:image\/)/i.test(src)) {
        return src;
      }
    }
    return '';
  }

  function bgImageFromStyle(el) {
    if (!el) return '';
    const bg = getComputedStyle(el).backgroundImage || '';
    const m = bg.match(/url\(["']?(.*?)["']?\)/);
    if (!m || !m[1]) return '';
    const src = m[1].trim();
    if (!src || /^data:image\/svg/i.test(src)) return '';
    if (/emoji|favicon|messenger_logo/i.test(src)) return '';
    return src;
  }

  function hasCallControls(node) {
    if (!node || !node.querySelectorAll) return false;
    const controls = node.querySelectorAll('[aria-label], button, [role="button"]');
    let matchCount = 0;
    for (const c of controls) {
      const label = (c.getAttribute('aria-label') || c.innerText || '').trim().toLowerCase();
      if (/^(leave call|end call|hang up|mute|unmute|turn (on|off) (camera|video|microphone|audio)|disable|enable|কল শেষ|কল কাটুন|মাইক্রোফোন)/.test(label)) {
        matchCount++;
        if (matchCount >= 2) return true;
      }
    }
    return false;
  }

  function countParticipantMedia(container) {
    let mediaCount = 0;
    const videos = container.querySelectorAll('video:not([controls])');
    for (const v of videos) {
      const r = v.getBoundingClientRect();
      if (r.width >= 40 && r.height >= 40) {
        mediaCount++;
        if (mediaCount > 1) return mediaCount;
      }
    }
    if (mediaCount === 0) {
      const imgs = container.querySelectorAll('img');
      for (const img of imgs) {
        const r = img.getBoundingClientRect();
        if (r.width >= 28 && r.height >= 28 && mediaURL(img)) {
          mediaCount++;
          if (mediaCount > 1) return mediaCount;
        }
      }
    }
    return mediaCount;
  }

  function findTileForElement(mediaEl) {
    let node = mediaEl && mediaEl.parentElement;
    let bestTile = null;

    for (let i = 0; i < 16 && node && node !== document.body && node !== document.documentElement; i++, node = node.parentElement) {
      const r = node.getBoundingClientRect();
      if (r.width < 65 || r.height < 65) continue;
      if (hasCallControls(node)) break;
      if (countParticipantMedia(node) > 1) break;
      if (r.height > window.innerHeight * 0.84 && r.width > window.innerWidth * 0.94) break;
      bestTile = node;
    }
    return bestTile;
  }

  function callActive() {
    const path = (window.location.pathname || '').toLowerCase();
    if (path.includes('/groupcall') || path.includes('/call') || path.includes('/room')) {
      return true;
    }

    const btns = document.querySelectorAll('[aria-label]');
    for (const b of btns) {
      const lbl = (b.getAttribute('aria-label') || '').trim().toLowerCase();
      if (/^(leave call|end call|hang up|mute microphone|unmute microphone|turn (off|on) (camera|video)|কল শেষ|কল কাটুন)/.test(lbl) && isVisible(b)) {
        return true;
      }
    }

    const callVideos = [...document.querySelectorAll('video:not([controls])')].some(v => {
      const r = v.getBoundingClientRect();
      return r.width >= 70 && r.height >= 70;
    });
    if (callVideos) return true;

    const txt = (document.body?.innerText || '').toLowerCase();
    return /(people in call|leave call|end call|call controls|কলের সদস্য|গ্রুপ কল)/.test(txt);
  }

  function extractParticipantKey(tile) {
    const label = (tile.getAttribute('aria-label') || '').trim();
    if (label) return label;
    const text = (tile.innerText || '').split('\n')[0]?.trim();
    if (text && text.length >= 2 && text.length <= 40) return text;
    return '';
  }

  function findBestImageInTile(tile) {
    let bestUrl = '';
    let bestArea = 0;

    for (const img of tile.querySelectorAll('img')) {
      const url = mediaURL(img);
      if (!url) continue;
      const r = img.getBoundingClientRect();
      const area = Math.max(1, r.width * r.height);
      if (area >= bestArea) {
        bestArea = area;
        bestUrl = url;
      }
    }

    if (!bestUrl) {
      for (const vid of tile.querySelectorAll('video[poster]')) {
        const url = mediaURL(vid);
        if (url) {
          bestUrl = url;
          break;
        }
      }
    }

    if (!bestUrl) {
      const bgSelf = bgImageFromStyle(tile);
      if (bgSelf) bestUrl = bgSelf;
    }

    if (!bestUrl) {
      for (const el of tile.querySelectorAll('[style*="background-image"]')) {
        const bg = bgImageFromStyle(el);
        if (bg) {
          bestUrl = bg;
          break;
        }
      }
    }

    const key = extractParticipantKey(tile);
    if (bestUrl) {
      tile.dataset.rockyCachedUrl = bestUrl;
      if (key) nameUrlCache.set(key, bestUrl);
      return bestUrl;
    }

    if (tile.dataset.rockyCachedUrl) return tile.dataset.rockyCachedUrl;
    if (key && nameUrlCache.has(key)) return nameUrlCache.get(key);
    return '';
  }

  function clearOpaqueBackdrop(card) {
    const cardRect = card.getBoundingClientRect();
    if (cardRect.width < 40 || cardRect.height < 40) return;

    for (const d of card.querySelectorAll('div')) {
      if (d.classList.contains('rocky-call-bg-transparent')) continue;
      const r = d.getBoundingClientRect();
      // Only clear backdrop layers covering most of the card, never small name/status pills
      if (r.width >= cardRect.width * 0.72 && r.height >= cardRect.height * 0.72) {
        const bg = getComputedStyle(d).backgroundColor;
        if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') {
          d.classList.add('rocky-call-bg-transparent');
        }
      }
    }
  }

  function applyLayoutAndBackgrounds() {
    ensureMobileViewport();
    injectStyle();

    // 1. Collect all participant tiles
    const tileSet = new Set();
    const candidates = document.querySelectorAll('video:not([controls]), img');

    for (const el of candidates) {
      const r = el.getBoundingClientRect();
      if (el.tagName === 'VIDEO') {
        if (r.width < 45 || r.height < 45) continue;
      } else {
        if (r.width < 26 || r.height < 26 || !mediaURL(el)) continue;
      }
      const tile = findTileForElement(el);
      if (tile) tileSet.add(tile);
    }

    const tiles = [...tileSet];
    if (tiles.length === 0) return;

    // 2. Find common Grid Container so we can enforce Android 2-column vertical layout
    const ancestorCounts = new Map();
    for (const tile of tiles) {
      let cur = tile.parentElement;
      for (let depth = 0; depth < 5 && cur && cur !== document.body; depth++, cur = cur.parentElement) {
        if (hasCallControls(cur)) break;
        ancestorCounts.set(cur, (ancestorCounts.get(cur) || 0) + 1);
      }
    }

    let gridContainer = null;
    for (const [el, count] of ancestorCounts) {
      if (count >= 2 && count === tiles.length) {
        gridContainer = el;
        break;
      }
    }
    if (!gridContainer) {
      for (const [el, count] of ancestorCounts) {
        if (count >= 2) {
          gridContainer = el;
          break;
        }
      }
    }

    const cardsToStyle = [];

    if (gridContainer) {
      if (!gridContainer.classList.contains('rocky-call-grid')) {
        gridContainer.classList.add('rocky-call-grid');
      }
      if (gridContainer.parentElement && !hasCallControls(gridContainer.parentElement)) {
        if (!gridContainer.parentElement.classList.contains('rocky-call-stage-wrap')) {
          gridContainer.parentElement.classList.add('rocky-call-stage-wrap');
        }
      }

      const directItems = [];
      for (const child of gridContainer.children) {
        const holdsTile = tiles.some(t => child === t || child.contains(t));
        if (holdsTile) directItems.push(child);
      }

      if (directItems.length === 1) {
        gridContainer.classList.add('rocky-call-grid-single');
      } else {
        gridContainer.classList.remove('rocky-call-grid-single');
      }

      for (const item of directItems) {
        if (!item.classList.contains('rocky-call-item')) {
          item.classList.add('rocky-call-item');
        }
        if (directItems.length === 1) {
          item.classList.add('rocky-call-item-single');
          item.classList.remove('rocky-call-item-two');
        } else if (directItems.length === 2) {
          item.classList.add('rocky-call-item-two');
          item.classList.remove('rocky-call-item-single');
        } else {
          item.classList.remove('rocky-call-item-two', 'rocky-call-item-single');
        }
        cardsToStyle.push(item);
      }
    } else {
      for (const tile of tiles) {
        if (tiles.length === 1 && !tile.classList.contains('rocky-call-item-single')) {
          tile.classList.add('rocky-call-item-single');
        }
        cardsToStyle.push(tile);
      }
    }

    // 3. Apply always-on background image to every card
    for (const card of cardsToStyle) {
      if (!card || !card.isConnected) continue;
      if (!card.classList.contains('rocky-call-bg-active')) {
        card.classList.add('rocky-call-bg-active');
      }
      clearOpaqueBackdrop(card);

      const url = findBestImageInTile(card);
      if (url) {
        const targetBg = `url("${url.replace(/"/g, '%22')}")`;
        if (card.dataset.rockyAppliedBg !== targetBg) {
          card.dataset.rockyAppliedBg = targetBg;
          card.style.backgroundImage = targetBg;
          card.style.backgroundSize = 'cover';
          card.style.backgroundPosition = 'center';
          card.style.backgroundRepeat = 'no-repeat';
        }
      }
    }
  }

  function cleanupWhenCallEnds() {
    for (const el of document.querySelectorAll('.rocky-call-bg-active')) {
      el.classList.remove('rocky-call-bg-active');
      el.style.backgroundImage = '';
      delete el.dataset.rockyAppliedBg;
    }
    for (const cls of ['rocky-call-grid', 'rocky-call-grid-single', 'rocky-call-item', 'rocky-call-item-two', 'rocky-call-item-single', 'rocky-call-stage-wrap', 'rocky-call-bg-transparent']) {
      for (const el of document.querySelectorAll('.' + cls)) {
        el.classList.remove(cls);
      }
    }
  }

  function update() {
    ensureMobileViewport();
    injectStyle();
    const active = callActive();
    if (active) {
      applyLayoutAndBackgrounds();
      if (!wasCallActive) {
        wasCallActive = true;
        clearInterval(scanTimer);
        scanTimer = setInterval(() => {
          if (callActive()) {
            applyLayoutAndBackgrounds();
          }
        }, 500);
      }
    } else if (wasCallActive) {
      wasCallActive = false;
      clearInterval(scanTimer);
      cleanupWhenCallEnds();
    }
  }

  function queueUpdate() {
    if (scanQueued) return;
    scanQueued = true;
    requestAnimationFrame(() => {
      scanQueued = false;
      update();
    });
  }

  const observer = new MutationObserver(queueUpdate);
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['src', 'srcset', 'poster', 'aria-label']
  });
  window.addEventListener('resize', queueUpdate, { passive: true });
  update();
})();
