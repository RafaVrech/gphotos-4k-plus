'use strict';

(function () {
  if (window.__gp4kContentLoaded) return;
  window.__gp4kContentLoaded = true;

  const Proto = window.GP4KProto;
  const BRIDGE_REQ = 'GP4K_BRIDGE_REQ';
  const BRIDGE_RES = 'GP4K_BRIDGE_RES';
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const DEFAULT_SETTINGS = {
    useUnifiedPlayer: true,
    autoUpgrade4K: true,
    autoUpgradeMaxMB: 600,
    showFilterBar: true,
    showStatsHud: false,
    preferFastStartDirect: false,
    defaultLoop: false
  };

  let settings = { ...DEFAULT_SETTINGS };
  let currentUrl = '';
  let currentMediaKey = null;
  let currentGridFilter = 'all';
  let activePopover = null;
  let toastTimer = null;
  let bridgeSeq = 0;

  // Per-item cleanup state
  let activeAbortController = null;
  let activeBlobUrl = null;
  let activeResizeObserver = null;
  let activeResizeHandler = null;
  let activeAudioCtx = null;
  let activeGainNode = null;
  let activeMediaElement = null;
  let activeIframe = null;
  let activeOverlay = null;
  let activePill = null;
  let activeExifPanel = null;
  let activePhotoLightbox = null;
  let activeFilterDock = null;
  let activeStatsTimer = null;
  let hideControlsTimer = null;
  let iframeMuteTimer = null;
  let iframeRestoreTimer = null;
  let activeNativeSpinner = null;
  let keydownHandler = null;
  let gridObserver = null;

  // Search dock state
  const QUICK_TAGS = ['2026', '2025', '2024', '4K', 'RAW', 'HDR', 'MP4'];
  let lastAutoFilledSearchLabel = '';
  const selectedFilters = new Set();
  const excludedFilters = new Set();
  const selectedQuickTags = new Set();
  const peopleInclude = new Set();
  const peopleExclude = new Set();
  let peopleMatchMode = 'and'; // 'and' | 'or'
  let minResFilter = 'all'; // 'all' | '4k' | '1080p'
  let orientFilter = 'all'; // 'all' | 'landscape' | 'portrait'
  let dateFromFilter = '';
  let dateToFilter = '';
  let includeArchive = false;
  let dockCollapsed = false;
  try {
    dockCollapsed = localStorage.getItem('gp4k_dock_collapsed') === '1';
  } catch {
    dockCollapsed = false;
  }
  let dockHeaderRefs = null;
  let dockMountRetryTimer = null;
  let searchInputKeydownHandler = null;
  let cachedPeopleList = null;
  let peopleByKey = new Map();
  let peopleLoadPromise = null;
  let activePeoplePopover = null;
  let dockRefreshFn = null;

  // Power Results Grid state
  let activePowerOverlay = null;
  let activePowerResizeHandler = null;
  let activePowerScrollObserver = null;
  let powerSearchSeq = 0;
  const powerResultCache = new Map();

  // Player state
  let isUsing4K = false;
  let activeMode = 'native'; // 'web' | '4k' | 'native'
  let currentWebStream = null;
  let currentHdrStreams = null;
  let activeMseSession = null;
  let activeBg4KBlobUrl = null;
  let activeBg4KMp4Info = null;
  let bg4KProgressText = '';
  let currentInfo = null;
  let currentResolved = null;
  let abLoopA = null;
  let abLoopB = null;
  let currentBoost = 1;
  let statsHudVisible = false;
  let statsHudEl = null;
  let pendingSeekTime = null;
  let seekUpgradeProgress = null;
  let seekUpgradeInFlight = false;
  let currentController = null;
  let liveMeasuredFps = 0;
  let activeVfcId = null;

  // ==================== Trusted-Types Safe DOM Helpers ====================

  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') {
        node.className = v;
      } else if (k === 'text') {
        node.textContent = String(v);
      } else if (k === 'style' && typeof v === 'object') {
        Object.assign(node.style, v);
      } else if (k.startsWith('on') && typeof v === 'function') {
        node.addEventListener(k.slice(2).toLowerCase(), v);
      } else {
        node.setAttribute(k, v === true ? '' : String(v));
      }
    }
    const list = Array.isArray(children) ? children : [children];
    for (const c of list) {
      if (c === null || c === undefined || c === false) continue;
      if (typeof c === 'string' || typeof c === 'number') {
        node.appendChild(document.createTextNode(String(c)));
      } else {
        node.appendChild(c);
      }
    }
    return node;
  }

  function svgEl(paths, viewBox = '0 0 24 24') {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', viewBox);
    svg.setAttribute('class', 'gp4k-svg-icon');
    svg.setAttribute('fill', 'currentColor');
    svg.setAttribute('aria-hidden', 'true');
    for (const p of paths) {
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', p);
      svg.appendChild(path);
    }
    return svg;
  }

  const ICONS = {
    play: ['M8 5v14l11-7z'],
    pause: ['M6 19h4V5H6v14zm8-14v14h4V5h-4z'],
    stepBack: ['M15.41 7.41 14 6l-6 6 6 6 1.41-1.41L10.83 12z'],
    stepFwd: ['M10 6 8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z'],
    loop: ['M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z'],
    camera: ['M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4z', 'M9 2 7.17 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-3.17L15 2H9zm3 15a5 5 0 1 1 0-10 5 5 0 0 1 0 10z'],
    pip: ['M19 11h-8v6h8v-6zm4 8V4.98C23 3.88 22.1 3 21 3H3c-1.1 0-2 .88-2 1.98V19c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2zm-2 .02H3V4.97h18v14.05z'],
    fullscreen: ['M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z'],
    volume: ['M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z'],
    stats: ['M3 13h2v-2H3v2zm0 4h2v-2H3v2zm0-8h2V7H3v2zm4 4h14v-2H7v2zm0 4h14v-2H7v2zM7 7v2h14V7H7z'],
    download: ['M5 20h14v-2H5v2zM19 9h-4V3H9v6H5l7 7 7-7z'],
    copy: ['M16 1H4a2 2 0 0 0-2 2v14h2V3h12V1zm3 4H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2zm0 16H8V7h11v14z'],
    close: ['M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z'],
    search: ['M15.5 14h-.79l-.28-.27A6.471 6.471 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z'],
    people: ['M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z'],
    zoomIn: ['M15.5 14h-.79l-.28-.27A6.471 6.471 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14zm.5-7H9v2H7v1h2v2h1v-2h2V9h-2z']
  };

  function showToast(text, durationMs = 2600) {
    const existing = document.querySelector('.gp4k-toast');
    if (existing) existing.remove();
    if (toastTimer) clearTimeout(toastTimer);
    const toast = el('div', { class: 'gp4k-toast', text });
    document.body.appendChild(toast);
    toastTimer = setTimeout(() => toast.remove(), durationMs);
  }

  // ==================== Bridge & Background Messaging ====================

  function callPageBridge(action, payload = {}, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      const id = `gp4k_${Date.now()}_${++bridgeSeq}`;
      const timer = setTimeout(() => {
        window.removeEventListener('message', onMsg);
        reject(new Error(`Bridge timeout for ${action}`));
      }, timeoutMs);

      function onMsg(event) {
        if (event.source !== window) return;
        const msg = event.data;
        if (!msg || msg.type !== BRIDGE_RES || msg.id !== id) return;
        clearTimeout(timer);
        window.removeEventListener('message', onMsg);
        if (msg.ok) resolve(msg.data);
        else reject(new Error(msg.error || 'Bridge error'));
      }

      window.addEventListener('message', onMsg);
      window.postMessage({ type: BRIDGE_REQ, id, action, ...payload }, location.origin);
    });
  }

  function sendBg(msg) {
    return new Promise((resolve, reject) => {
      try {
        chrome.runtime.sendMessage(msg, (res) => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
          } else {
            resolve(res);
          }
        });
      } catch (err) {
        reject(err);
      }
    });
  }

  async function loadSettings() {
    try {
      const res = await sendBg({ type: 'GET_SETTINGS' });
      if (res && res.ok && res.settings) {
        settings = { ...DEFAULT_SETTINGS, ...res.settings };
      }
    } catch {
      // use defaults
    }
  }

  // ==================== Route Parsing & Cleanup ====================

  function extractMediaKey(pathname) {
    const m = pathname.match(/\/photo\/([A-Za-z0-9_-]+)/);
    return m ? m[1] : null;
  }

  function isGridRoute(pathname) {
    if (extractMediaKey(pathname)) return false;
    return (
      pathname === '/' ||
      pathname.startsWith('/search/') ||
      pathname.startsWith('/album/') ||
      pathname.startsWith('/share/') ||
      pathname.startsWith('/archive') ||
      pathname.startsWith('/documents') ||
      pathname.startsWith('/unsaved') ||
      pathname.startsWith('/trash') ||
      pathname.startsWith('/favorites') ||
      pathname.startsWith('/people') ||
      pathname.startsWith('/places')
    );
  }

  function closePopover() {
    if (activePopover) {
      activePopover.remove();
      activePopover = null;
    }
    activePeoplePopover = null;
  }

  function ensurePeopleLoaded(forceRefresh = false) {
    if (cachedPeopleList && !forceRefresh) return Promise.resolve(cachedPeopleList);
    if (peopleLoadPromise && !forceRefresh) return peopleLoadPromise;
    peopleLoadPromise = callPageBridge('FETCH_PEOPLE', { forceRefresh }, 20000)
      .then((list) => {
        const arr = Array.isArray(list) ? list : [];
        cachedPeopleList = arr;
        peopleByKey = new Map(arr.map((p) => [p.key, p]));
        return arr;
      })
      .finally(() => {
        peopleLoadPromise = null;
      });
    return peopleLoadPromise;
  }

  function getPersonLabel(key) {
    const p = peopleByKey.get(key);
    if (p && p.name) return p.name;
    return `Person ${String(key).slice(-4)}`;
  }

  function formatCompactCount(n) {
    if (!Number.isFinite(n) || n <= 0) return '0';
    if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k`;
    return String(n);
  }

  function createAvatarNode(person, sizeClass, fallbackClass, fallbackChar) {
    if (person && person.avatar) {
      const img = el('img', {
        class: sizeClass,
        src: `${person.avatar}=w96-h96-c`,
        alt: person.name || 'Person',
        loading: 'lazy'
      });
      img.addEventListener('error', () => {
        const fb = el('span', {
          class: `${sizeClass} ${fallbackClass}`,
          text: fallbackChar
        });
        img.replaceWith(fb);
      }, { once: true });
      return img;
    }
    return el('span', {
      class: `${sizeClass} ${fallbackClass}`,
      text: fallbackChar
    });
  }

  function syncDockStateFromSpec(spec) {
    selectedFilters.clear();
    excludedFilters.clear();
    peopleInclude.clear();
    peopleExclude.clear();
    selectedQuickTags.clear();
    if (!spec) {
      peopleMatchMode = 'and';
      minResFilter = 'all';
      orientFilter = 'all';
      dateFromFilter = '';
      dateToFilter = '';
      return;
    }
    for (const k of spec.pIn || []) peopleInclude.add(k);
    for (const k of spec.pEx || []) peopleExclude.add(k);
    peopleMatchMode = spec.pMode === 'or' ? 'or' : 'and';
    for (const f of spec.fIn || []) {
      if (Proto.FILTERS[f]) selectedFilters.add(f);
    }
    for (const f of spec.fEx || []) {
      if (Proto.FILTERS[f] && !selectedFilters.has(f)) excludedFilters.add(f);
    }
    for (const t of spec.tags || []) selectedQuickTags.add(t);
    minResFilter = spec.minRes === '4k' || spec.minRes === '1080p' ? spec.minRes : 'all';
    orientFilter = spec.orient === 'landscape' || spec.orient === 'portrait' ? spec.orient : 'all';
    dateFromFilter = spec.dateFrom || '';
    dateToFilter = spec.dateTo || '';
  }

  function syncDockStateFromSearchUrl(pathname) {
    const decoded = Proto.decodeSearchUrl(pathname);
    if (!decoded) {
      lastAutoFilledSearchLabel = '';
      return false;
    }

    selectedFilters.clear();
    excludedFilters.clear();
    peopleInclude.clear();
    peopleExclude.clear();
    selectedQuickTags.clear();
    peopleMatchMode = 'and';
    minResFilter = 'all';
    orientFilter = 'all';
    dateFromFilter = '';
    dateToFilter = '';

    for (const f of decoded.filters || []) {
      if (Proto.FILTERS[f]) selectedFilters.add(f);
    }
    for (const k of decoded.people || []) {
      peopleInclude.add(k);
    }
    for (const t of decoded.textClauses || []) {
      if (QUICK_TAGS.includes(t)) selectedQuickTags.add(t);
    }
    includeArchive = Boolean(decoded.includeArchive);

    const isAutoLabel =
      decoded.filters.length > 0 ||
      decoded.people.length > 0 ||
      decoded.textClauses.every((t) => QUICK_TAGS.includes(t));
    lastAutoFilledSearchLabel = isAutoLabel && decoded.label ? decoded.label : '';

    if (peopleInclude.size > 0) {
      ensurePeopleLoaded()
        .then(() => {
          if (dockRefreshFn) dockRefreshFn();
        })
        .catch(() => {});
    }
    return true;
  }

  function cleanupPowerResults() {
    powerSearchSeq++;
    if (activePowerScrollObserver) {
      activePowerScrollObserver.disconnect();
      activePowerScrollObserver = null;
    }
    if (activePowerResizeHandler) {
      window.removeEventListener('resize', activePowerResizeHandler);
      activePowerResizeHandler = null;
    }
    if (activePowerOverlay) {
      activePowerOverlay.remove();
      activePowerOverlay = null;
    }
  }

  function clearPowerHashFromUrl() {
    if (location.hash && location.hash.startsWith('#gp4k=')) {
      history.replaceState(null, '', location.pathname + location.search);
      currentUrl = location.href;
    }
  }

  function formatPowerDateLabel(timestampMs, tzOffsetMs) {
    if (!Number.isFinite(timestampMs) || timestampMs <= 0) return 'Unknown date';
    const d = new Date(timestampMs + (Number.isFinite(tzOffsetMs) ? tzOffsetMs : 0));
    try {
      return d.toLocaleDateString(undefined, {
        weekday: 'short',
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC'
      });
    } catch {
      return d.toISOString().slice(0, 10);
    }
  }

  function mountPowerResultsView(spec, hash) {
    cleanupPowerResults();
    const mySeq = powerSearchSeq;

    const overlay = el('div', {
      class: `gp4k-power-results${isLightTheme() ? ' gp4k-light' : ''}`
    });

    function positionPowerOverlay() {
      const header = document.querySelector('[role="menubar"], header, .R8Z2bc');
      const headerRect = header ? header.getBoundingClientRect() : null;
      const top = headerRect && headerRect.bottom > 20 ? Math.round(headerRect.bottom) : 64;

      const nav = document.querySelector('nav, [role="navigation"], .YisXre');
      const navRect = nav ? nav.getBoundingClientRect() : null;
      const navCs = nav ? getComputedStyle(nav) : null;
      const navVisible = Boolean(
        !location.pathname.startsWith('/search/') &&
        nav &&
        navRect &&
        navCs &&
        navCs.visibility !== 'hidden' &&
        navCs.display !== 'none' &&
        navCs.opacity !== '0' &&
        navRect.width > 80 &&
        navRect.right < window.innerWidth * 0.4
      );
      const left = navVisible ? Math.round(navRect.right) : 0;

      overlay.style.top = `${top}px`;
      overlay.style.left = `${left}px`;
    }

    positionPowerOverlay();
    activePowerResizeHandler = () => positionPowerOverlay();
    window.addEventListener('resize', activePowerResizeHandler);

    const textClauses = [...(spec.tags || [])];
    if (spec.q) textClauses.push(spec.q);
    const pIn = spec.pIn || [];
    const pEx = spec.pEx || [];
    const fIn = spec.fIn || [];
    const fEx = spec.fEx || [];
    const pMode = spec.pMode === 'or' ? 'or' : 'and';

    let dateFromMs = null;
    if (spec.dateFrom) {
      const [y, m, d] = spec.dateFrom.split('-').map(Number);
      dateFromMs = new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
    }
    let dateToMs = null;
    if (spec.dateTo) {
      const [y, m, d] = spec.dateTo.split('-').map(Number);
      dateToMs = new Date(y, m - 1, d, 23, 59, 59, 999).getTime();
    }

    let state = powerResultCache.get(hash);
    if (!state) {
      const hasPositive = pIn.length > 0 || fIn.length > 0 || textClauses.length > 0;
      const isOrMode = pMode === 'or' && pIn.length >= 2;
      const mode = isOrMode ? 'or' : hasPositive ? 'ezk' : 'timeline';

      const posStreams = [];
      if (mode === 'or') {
        for (const key of pIn) {
          posStreams.push({
            kind: 'ezk',
            filterJspb: Proto.buildSearchFilterJspb({ people: [key], filters: fIn, textClauses }),
            buffer: [],
            idx: 0,
            nextToken: null,
            started: false,
            done: false
          });
        }
      } else if (mode === 'ezk') {
        posStreams.push({
          kind: 'ezk',
          filterJspb: Proto.buildSearchFilterJspb({ people: pIn, filters: fIn, textClauses }),
          buffer: [],
          idx: 0,
          nextToken: null,
          started: false,
          done: false
        });
      } else {
        posStreams.push({
          kind: 'timeline',
          filterJspb: null,
          buffer: [],
          idx: 0,
          nextToken: null,
          started: false,
          done: false
        });
      }

      const exCursors = [];
      for (const exKey of pEx) {
        const filterJspb =
          mode === 'ezk'
            ? Proto.buildSearchFilterJspb({
                people: pIn.includes(exKey) ? pIn : [...pIn, exKey],
                filters: fIn,
                textClauses
              })
            : Proto.buildSearchFilterJspb({ people: [exKey] });
        exCursors.push({
          label: getPersonLabel(exKey),
          filterJspb,
          keys: new Set(),
          minTs: Infinity,
          nextToken: null,
          started: false,
          done: false
        });
      }
      for (const exFilter of fEx) {
        const filterJspb =
          mode === 'ezk'
            ? Proto.buildSearchFilterJspb({
                people: pIn,
                filters: fIn.includes(exFilter) ? fIn : [...fIn, exFilter],
                textClauses
              })
            : Proto.buildSearchFilterJspb({ filters: [exFilter] });
        exCursors.push({
          label: Proto.FILTERS[exFilter]?.label || exFilter,
          filterJspb,
          keys: new Set(),
          minTs: Infinity,
          nextToken: null,
          started: false,
          done: false
        });
      }

      state = {
        mode,
        posStreams,
        exCursors,
        seenKeys: new Set(),
        accepted: [],
        scannedCount: 0,
        excludedCount: 0,
        done: false,
        loading: false,
        scrollTop: 0
      };
      if (powerResultCache.size >= 6) {
        const oldestKey = powerResultCache.keys().next().value;
        if (oldestKey !== undefined) powerResultCache.delete(oldestKey);
      }
      powerResultCache.set(hash, state);
    }

    const summaryEl = el('div', { class: 'gp4k-pr-summary' });
    const statsTextEl = el('span', { class: 'gp4k-pr-stats' });
    const closeBtn = el('button', {
      type: 'button',
      class: 'gp4k-btn',
      text: 'Close ×',
      title: 'Return to normal Google Photos view',
      onClick: () => {
        cleanupPowerResults();
        clearPowerHashFromUrl();
      }
    });

    const headerBar = el('div', { class: 'gp4k-pr-header' }, [
      summaryEl,
      el('div', { class: 'gp4k-pr-stats' }, [statsTextEl, closeBtn])
    ]);

    const bodyEl = el('div', { class: 'gp4k-pr-body' });
    const emptyEl = el('div', { class: 'gp4k-pr-empty', text: 'Scanning matching items…' });
    const loadMoreBtn = el('button', {
      type: 'button',
      class: 'gp4k-btn gp4k-btn-primary',
      text: 'Load more',
      onClick: () => loadNextBatch()
    });
    const footerEl = el('div', { class: 'gp4k-pr-footer' }, [loadMoreBtn]);
    const sentinelEl = el('div', { class: 'gp4k-pr-sentinel' });

    overlay.appendChild(headerBar);
    overlay.appendChild(bodyEl);
    overlay.appendChild(emptyEl);
    overlay.appendChild(footerEl);
    overlay.appendChild(sentinelEl);
    document.body.appendChild(overlay);
    activePowerOverlay = overlay;

    // Group DOM containers by date label
    const dateGroups = new Map();
    let renderedCount = 0;

    function renderSummaryChips() {
      summaryEl.textContent = '';
      if (pMode === 'or' && pIn.length >= 2) {
        summaryEl.appendChild(el('span', { class: 'gp4k-badge', text: 'ANY (OR)' }));
      }
      for (const k of pIn) {
        const p = peopleByKey.get(k);
        const label = p && p.name ? p.name : getPersonLabel(k);
        summaryEl.appendChild(el('span', { class: 'gp4k-person-chip' }, [
          createAvatarNode(p, 'gp4k-person-chip-avatar', 'gp4k-person-chip-fallback', (label || '?').charAt(0).toUpperCase()),
          `+ ${label}`
        ]));
      }
      for (const k of pEx) {
        const p = peopleByKey.get(k);
        const label = p && p.name ? p.name : getPersonLabel(k);
        summaryEl.appendChild(el('span', { class: 'gp4k-person-chip gp4k-excluded' }, [
          createAvatarNode(p, 'gp4k-person-chip-avatar', 'gp4k-person-chip-fallback', (label || '?').charAt(0).toUpperCase()),
          `− ${label}`
        ]));
      }
      for (const f of fIn) {
        summaryEl.appendChild(el('span', { class: 'gp4k-chip gp4k-active', text: Proto.FILTERS[f]?.label || f }));
      }
      for (const f of fEx) {
        summaryEl.appendChild(el('span', { class: 'gp4k-chip gp4k-excluded', text: `− ${Proto.FILTERS[f]?.label || f}` }));
      }
      for (const t of textClauses) {
        summaryEl.appendChild(el('span', { class: 'gp4k-chip gp4k-chip-subtle gp4k-active', text: t }));
      }
      if (spec.minRes === '4k') summaryEl.appendChild(el('span', { class: 'gp4k-badge gp4k-badge-4k', text: '4K+' }));
      else if (spec.minRes === '1080p') summaryEl.appendChild(el('span', { class: 'gp4k-badge', text: '1080p+' }));
      if (spec.orient === 'landscape') summaryEl.appendChild(el('span', { class: 'gp4k-chip gp4k-active', text: 'Landscape' }));
      else if (spec.orient === 'portrait') summaryEl.appendChild(el('span', { class: 'gp4k-chip gp4k-active', text: 'Portrait' }));
      if (spec.dateFrom || spec.dateTo) {
        summaryEl.appendChild(el('span', {
          class: 'gp4k-chip gp4k-active',
          text: `${spec.dateFrom || '…'} → ${spec.dateTo || '…'}`
        }));
      }
    }

    function updateStatsUI() {
      const parts = [
        `Showing ${state.accepted.length}`,
        `Excluded ${state.excludedCount}`,
        `Scanned ${state.scannedCount}`
      ];
      if (state.loading) parts.push('Loading…');
      else if (state.done) parts.push('End');
      statsTextEl.textContent = parts.join(' • ');

      if (state.accepted.length > 0) {
        emptyEl.style.display = 'none';
      } else if (state.loading) {
        emptyEl.style.display = 'block';
        emptyEl.textContent = 'Scanning matching items…';
      } else if (state.done) {
        emptyEl.style.display = 'block';
        emptyEl.textContent = 'No matching photos or videos found.';
      } else {
        emptyEl.style.display = 'block';
        emptyEl.textContent = 'No matches yet in scanned range — click Scan more to keep searching.';
      }

      if (state.done) {
        footerEl.style.display = 'none';
      } else {
        footerEl.style.display = 'flex';
        loadMoreBtn.disabled = state.loading;
        loadMoreBtn.textContent = state.loading
          ? 'Scanning…'
          : state.accepted.length === 0
            ? 'Scan more'
            : 'Load more';
      }
    }

    function appendTile(item) {
      const label = formatPowerDateLabel(item.timestampMs, item.tzOffsetMs);
      let row = dateGroups.get(label);
      if (!row) {
        const group = el('div', { class: 'gp4k-pr-date-group' }, [
          el('div', { class: 'gp4k-pr-date-label', text: label })
        ]);
        row = el('div', { class: 'gp4k-pr-grid' });
        group.appendChild(row);
        bodyEl.appendChild(group);
        dateGroups.set(label, row);
      }

      const rawRatio = item.width > 0 && item.height > 0 ? item.width / item.height : 1.33;
      const ratio = Math.max(0.55, Math.min(2.4, rawRatio));
      const baseWidth = Math.round(190 * ratio);
      const is4K = Math.max(item.width || 0, item.height || 0) >= 3600 || Math.min(item.width || 0, item.height || 0) >= 2000;

      const badges = [];
      if (item.isVideo && is4K) badges.push(el('span', { class: 'gp4k-pr-badge gp4k-pr-badge-4k', text: '4K' }));
      if (item.isVideo) {
        const dur = item.durationMs > 0 ? Proto.formatDuration(item.durationMs / 1000) : 'Video';
        badges.push(el('span', { class: 'gp4k-pr-badge', text: dur }));
      }

      const children = [
        el('img', {
          class: 'gp4k-pr-thumb',
          src: `${item.baseUrl}=h320`,
          loading: 'lazy',
          alt: item.isVideo ? 'Video' : 'Photo'
        })
      ];
      if (badges.length > 0) {
        children.push(el('div', { class: 'gp4k-pr-badges' }, badges));
      }
      if (item.isFavorite) {
        children.push(el('span', { class: 'gp4k-pr-fav', text: '★' }));
      }

      const tile = el('a', {
        class: 'gp4k-pr-tile',
        href: `/photo/${item.key}`,
        style: { width: `${baseWidth}px`, flexGrow: String(ratio) }
      }, children);
      row.appendChild(tile);
    }

    function renderNewAccepted() {
      while (renderedCount < state.accepted.length) {
        appendTile(state.accepted[renderedCount++]);
      }
    }

    async function refillStream(stream) {
      if (stream.done) return;
      if (stream.started && !stream.nextToken) {
        stream.done = true;
        return;
      }
      const res =
        stream.kind === 'timeline'
          ? await callPageBridge('FETCH_TIMELINE_PAGE', { pageToken: stream.nextToken }, 25000)
          : await callPageBridge('FETCH_SEARCH_PAGE', {
              searchFilterJspb: stream.filterJspb,
              pageToken: stream.nextToken,
              pageSize: 200
            }, 25000);
      if (mySeq !== powerSearchSeq) return;
      stream.started = true;
      stream.buffer = Array.isArray(res && res.items) ? res.items : [];
      stream.idx = 0;
      stream.nextToken = res && typeof res.nextToken === 'string' ? res.nextToken : null;
      if (!stream.nextToken || stream.buffer.length === 0) {
        stream.done = true;
      }
    }

    async function advanceExclusionsTo(targetMinTs) {
      if (state.exCursors.length === 0) return;
      const tasks = state.exCursors.map(async (cursor) => {
        let pages = 0;
        while (
          !cursor.done &&
          (!cursor.started || cursor.minTs >= targetMinTs - 60000) &&
          pages < 12
        ) {
          if (mySeq !== powerSearchSeq) return;
          if (cursor.started && !cursor.nextToken) {
            cursor.done = true;
            return;
          }
          const res = await callPageBridge('FETCH_SEARCH_PAGE', {
            searchFilterJspb: cursor.filterJspb,
            pageToken: cursor.nextToken,
            pageSize: 500
          }, 25000);
          if (mySeq !== powerSearchSeq) return;
          cursor.started = true;
          const items = Array.isArray(res && res.items) ? res.items : [];
          for (const it of items) {
            cursor.keys.add(it.key);
            if (it.timestampMs > 0 && it.timestampMs < cursor.minTs) {
              cursor.minTs = it.timestampMs;
            }
          }
          cursor.nextToken = res && typeof res.nextToken === 'string' ? res.nextToken : null;
          if (!cursor.nextToken || items.length === 0) {
            cursor.done = true;
          }
          pages++;
        }
      });
      await Promise.all(tasks);
    }

    async function pullNextPositiveItems(maxItems = 200) {
      if (state.mode !== 'or') {
        const stream = state.posStreams[0];
        if (!stream) return [];
        if (stream.idx >= stream.buffer.length && !stream.done) {
          await refillStream(stream);
        }
        if (mySeq !== powerSearchSeq) return [];
        const batch = stream.buffer.slice(stream.idx);
        stream.idx = stream.buffer.length;
        return batch;
      }

      // K-way descending merge for OR mode
      const out = [];
      while (out.length < maxItems) {
        await Promise.all(
          state.posStreams.map((s) =>
            s.idx >= s.buffer.length && !s.done ? refillStream(s) : null
          )
        );
        if (mySeq !== powerSearchSeq) return [];

        let bestIdx = -1;
        let bestTs = -Infinity;
        for (let i = 0; i < state.posStreams.length; i++) {
          const s = state.posStreams[i];
          if (s.idx < s.buffer.length) {
            const ts = s.buffer[s.idx].timestampMs || 0;
            if (ts > bestTs) {
              bestTs = ts;
              bestIdx = i;
            }
          }
        }
        if (bestIdx === -1) break;
        const chosenStream = state.posStreams[bestIdx];
        out.push(chosenStream.buffer[chosenStream.idx++]);
      }
      return out;
    }

    function allPosStreamsDone() {
      return state.posStreams.every((s) => s.idx >= s.buffer.length && s.done);
    }

    function passesAttributeFilters(item) {
      if (spec.minRes === '4k') {
        const maxD = Math.max(item.width || 0, item.height || 0);
        const minD = Math.min(item.width || 0, item.height || 0);
        if (maxD < 3600 && minD < 2000) return false;
      } else if (spec.minRes === '1080p') {
        const maxD = Math.max(item.width || 0, item.height || 0);
        const minD = Math.min(item.width || 0, item.height || 0);
        if (maxD < 1800 && minD < 1000) return false;
      }
      if (spec.orient === 'landscape' && !(item.width > item.height)) return false;
      if (spec.orient === 'portrait' && !(item.height > item.width)) return false;
      return true;
    }

    async function loadNextBatch() {
      if (state.loading || state.done || mySeq !== powerSearchSeq) return;
      state.loading = true;
      updateStatsUI();

      try {
        let added = 0;
        let pagesScanned = 0;
        const MAX_AUTO_PAGES = 6;

        while (added < 36 && pagesScanned < MAX_AUTO_PAGES && !state.done) {
          if (mySeq !== powerSearchSeq) return;
          const rawBatch = await pullNextPositiveItems(200);
          if (mySeq !== powerSearchSeq) return;
          if (rawBatch.length === 0) {
            if (allPosStreamsDone()) state.done = true;
            break;
          }

          pagesScanned++;
          const deduped = [];
          let batchMinTs = Infinity;
          for (const item of rawBatch) {
            if (state.seenKeys.has(item.key)) continue;
            state.seenKeys.add(item.key);
            deduped.push(item);
            if (item.timestampMs > 0 && item.timestampMs < batchMinTs) {
              batchMinTs = item.timestampMs;
            }
          }

          if (deduped.length > 0 && state.exCursors.length > 0 && Number.isFinite(batchMinTs)) {
            await advanceExclusionsTo(batchMinTs);
            if (mySeq !== powerSearchSeq) return;
          }

          for (const item of deduped) {
            state.scannedCount++;
            if (dateToMs !== null && item.timestampMs > dateToMs) {
              state.excludedCount++;
              continue;
            }
            if (dateFromMs !== null && item.timestampMs > 0 && item.timestampMs < dateFromMs) {
              state.done = true;
              break;
            }
            let excluded = false;
            for (const c of state.exCursors) {
              if (c.keys.has(item.key)) {
                excluded = true;
                break;
              }
            }
            if (excluded || !passesAttributeFilters(item)) {
              state.excludedCount++;
              continue;
            }
            state.accepted.push(item);
            added++;
          }

          if (!state.done && allPosStreamsDone()) {
            state.done = true;
          }
          renderNewAccepted();
          updateStatsUI();
        }
      } catch (err) {
        if (mySeq === powerSearchSeq) {
          showToast(`Power search error: ${err && err.message ? err.message : err}`);
        }
      } finally {
        if (mySeq === powerSearchSeq) {
          state.loading = false;
          renderNewAccepted();
          updateStatsUI();
        }
      }
    }

    overlay.addEventListener('scroll', () => {
      state.scrollTop = overlay.scrollTop;
    }, { passive: true });

    renderSummaryChips();
    renderNewAccepted();
    updateStatsUI();

    if (state.scrollTop > 0) {
      overlay.scrollTop = state.scrollTop;
    }

    if (pIn.length > 0 || pEx.length > 0) {
      ensurePeopleLoaded()
        .then(() => {
          if (mySeq !== powerSearchSeq) return;
          renderSummaryChips();
          if (dockRefreshFn) dockRefreshFn();
        })
        .catch(() => {});
    }

    activePowerScrollObserver = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          loadNextBatch();
        }
      },
      { root: overlay, rootMargin: '600px' }
    );
    activePowerScrollObserver.observe(sentinelEl);

    if (state.accepted.length < 36 && !state.done) {
      loadNextBatch();
    }
  }

  function cleanupMediaView() {
    exitStuckFullscreen(true);
    if (iframeMuteTimer) {
      clearInterval(iframeMuteTimer);
      iframeMuteTimer = null;
    }
    if (iframeRestoreTimer) {
      clearTimeout(iframeRestoreTimer);
      iframeRestoreTimer = null;
    }
    if (activeNativeSpinner) {
      activeNativeSpinner.style.display = '';
      activeNativeSpinner = null;
    }
    if (activeAbortController) {
      try { activeAbortController.abort(); } catch {}
      activeAbortController = null;
    }
    if (activeStatsTimer) {
      clearInterval(activeStatsTimer);
      activeStatsTimer = null;
    }
    if (hideControlsTimer) {
      clearTimeout(hideControlsTimer);
      hideControlsTimer = null;
    }
    if (activeResizeObserver) {
      activeResizeObserver.disconnect();
      activeResizeObserver = null;
    }
    if (activeResizeHandler) {
      window.removeEventListener('resize', activeResizeHandler);
      activeResizeHandler = null;
    }
    if (keydownHandler) {
      document.removeEventListener('keydown', keydownHandler, true);
      keydownHandler = null;
    }
    destroyMseSession();
    if (activeMediaElement) {
      if (activeVfcId !== null && typeof activeMediaElement.cancelVideoFrameCallback === 'function') {
        try { activeMediaElement.cancelVideoFrameCallback(activeVfcId); } catch {}
      }
      activeVfcId = null;
      liveMeasuredFps = 0;
      try {
        activeMediaElement.pause();
        activeMediaElement.removeAttribute('src');
        activeMediaElement.load();
      } catch {}
      activeMediaElement = null;
    }
    if (activeAudioCtx) {
      try { activeAudioCtx.close(); } catch {}
      activeAudioCtx = null;
      activeGainNode = null;
    }
    if (activeBg4KBlobUrl && activeBg4KBlobUrl !== activeBlobUrl) {
      try { URL.revokeObjectURL(activeBg4KBlobUrl); } catch {}
    }
    activeBg4KBlobUrl = null;
    activeBg4KMp4Info = null;
    bg4KProgressText = '';
    if (activeBlobUrl) {
      try { URL.revokeObjectURL(activeBlobUrl); } catch {}
      activeBlobUrl = null;
    }
    if (activeIframe) {
      activeIframe.style.visibility = '';
      activeIframe.style.pointerEvents = '';
      activeIframe = null;
    }
    if (activeOverlay) {
      activeOverlay.remove();
      activeOverlay = null;
    }
    if (activePill) {
      activePill.remove();
      activePill = null;
    }
    if (activeExifPanel) {
      activeExifPanel.remove();
      activeExifPanel = null;
    }
    if (activePhotoLightbox) {
      activePhotoLightbox.remove();
      activePhotoLightbox = null;
    }
    statsHudEl = null;
    isUsing4K = false;
    activeMode = 'native';
    currentWebStream = null;
    currentHdrStreams = null;
    currentInfo = null;
    currentResolved = null;
    abLoopA = null;
    abLoopB = null;
    currentBoost = 1;
    pendingSeekTime = null;
    seekUpgradeProgress = null;
    seekUpgradeInFlight = false;
    currentController = null;
  }

  function cleanupFilterDock() {
    closePopover();
    if (dockMountRetryTimer) {
      clearTimeout(dockMountRetryTimer);
      dockMountRetryTimer = null;
    }
    if (gridObserver) {
      gridObserver.disconnect();
      gridObserver = null;
    }
    if (dockHeaderRefs) {
      if (dockHeaderRefs.searchInput && searchInputKeydownHandler) {
        dockHeaderRefs.searchInput.removeEventListener('keydown', searchInputKeydownHandler, true);
      }
      if (dockHeaderRefs.headerRow) {
        dockHeaderRefs.headerRow.classList.remove('gp4k-header-host');
      }
      if (dockHeaderRefs.searchWrapper) {
        dockHeaderRefs.searchWrapper.classList.remove('gp4k-search-compact', 'gp4k-search-collapsed');
      }
      if (dockHeaderRefs.searchPill) {
        dockHeaderRefs.searchPill.classList.remove('gp4k-search-compact', 'gp4k-search-collapsed');
      }
      dockHeaderRefs = null;
    }
    searchInputKeydownHandler = null;
    dockRefreshFn = null;
    if (activeFilterDock) {
      activeFilterDock.remove();
      activeFilterDock = null;
    }
  }

  // ==================== Grid Filter (Client-Side Live Pills) ====================

  function applyLiveGridFilter() {
    const links = document.querySelectorAll('a[href*="/photo/"]');
    for (const a of links) {
      const card = a.closest('[data-latest-bg]') || a.parentElement;
      if (!card) continue;
      if (currentGridFilter === 'all') {
        card.classList.remove('gp4k-grid-hidden');
        continue;
      }
      const label = (a.getAttribute('aria-label') || '').toLowerCase();
      const isVid = /\b(v[ií]deo|movie)\b/i.test(label) || !!a.textContent.match(/\d+:\d+/);
      const isFav = /favorit/i.test(label);
      const isLand = /\b(paisagem|landscape)\b/i.test(label);
      const isPort = /\b(retrato|portrait)\b/i.test(label);

      let show = true;
      if (currentGridFilter === 'videos') show = isVid;
      else if (currentGridFilter === 'photos') show = !isVid;
      else if (currentGridFilter === 'landscape') show = isLand;
      else if (currentGridFilter === 'portrait') show = isPort;
      else if (currentGridFilter === 'favorites') show = isFav;

      card.classList.toggle('gp4k-grid-hidden', !show);
    }
  }

  function startGridObserver() {
    if (gridObserver) gridObserver.disconnect();
    gridObserver = new MutationObserver(() => {
      if (currentGridFilter !== 'all') applyLiveGridFilter();
    });
    gridObserver.observe(document.body, { childList: true, subtree: true });
  }

  // ==================== Inline Header Search Filter Dock ====================

  function isLightTheme() {
    try {
      const bg = getComputedStyle(document.body).backgroundColor || '';
      const m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      if (!m) return false;
      const lum = 0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3]);
      return lum > 150;
    } catch {
      return false;
    }
  }

  function findHeaderElements() {
    const searchInput = document.querySelector('input[role="combobox"], input[type="text"][aria-label]');
    if (!searchInput) return null;

    // Walk up to find the rounded search pill (Aul2T or 40..56px tall, >=180px wide)
    let searchPill = searchInput.closest('.Aul2T');
    if (!searchPill) {
      let node = searchInput.parentElement;
      for (let i = 0; i < 6 && node && node !== document.body; i++) {
        const r = node.getBoundingClientRect();
        if (r.height >= 40 && r.height <= 56 && r.width >= 180) {
          searchPill = node;
          if (node.parentElement && node.parentElement.parentElement) {
            const pStyle = getComputedStyle(node.parentElement.parentElement);
            if (pStyle.display === 'flex' && node.parentElement.parentElement.children.length >= 2) {
              break;
            }
          }
        }
        node = node.parentElement;
      }
    }
    if (!searchPill || !searchPill.parentElement) return null;

    const searchWrapper = searchPill.parentElement;
    const headerRow = searchWrapper.parentElement;
    if (!headerRow || headerRow === document.body) return null;

    const rightControls =
      searchWrapper.nextElementSibling && searchWrapper.nextElementSibling !== activeFilterDock
        ? searchWrapper.nextElementSibling
        : null;

    return { searchInput, searchPill, searchWrapper, headerRow, rightControls };
  }

  function mountFilterDock(retryCount = 0) {
    if (!settings.showFilterBar) return;
    if (activeFilterDock && activeFilterDock.isConnected) return;
    if (dockMountRetryTimer) {
      clearTimeout(dockMountRetryTimer);
      dockMountRetryTimer = null;
    }

    const refs = findHeaderElements();
    if (!refs) {
      // Wait for Google Photos header to render rather than floating over photos
      if (retryCount < 35) {
        dockMountRetryTimer = setTimeout(() => {
          dockMountRetryTimer = null;
          if (isGridRoute(location.pathname)) mountFilterDock(retryCount + 1);
        }, 300);
      }
      return;
    }

    dockHeaderRefs = refs;
    const { searchInput, searchPill, searchWrapper, headerRow, rightControls } = refs;

    function syncCompactClasses() {
      headerRow.classList.add('gp4k-header-host');
      searchWrapper.classList.add('gp4k-search-compact');
      searchPill.classList.add('gp4k-search-compact');
      searchWrapper.classList.toggle('gp4k-search-collapsed', dockCollapsed);
      searchPill.classList.toggle('gp4k-search-collapsed', dockCollapsed);
    }

    function executePowerSearch() {
      const tags = [...selectedQuickTags];
      const typed = (searchInput.value || '').trim();
      const q =
        typed &&
        !typed.startsWith('_') &&
        !(lastAutoFilledSearchLabel && typed === lastAutoFilledSearchLabel)
          ? typed
          : '';
      const pIn = [...peopleInclude];
      const pEx = [...peopleExclude];
      const fIn = [...selectedFilters];
      const fEx = [...excludedFilters];

      const hasAnyConstraint =
        pIn.length > 0 ||
        pEx.length > 0 ||
        fIn.length > 0 ||
        fEx.length > 0 ||
        tags.length > 0 ||
        Boolean(q) ||
        minResFilter !== 'all' ||
        orientFilter !== 'all' ||
        Boolean(dateFromFilter) ||
        Boolean(dateToFilter) ||
        includeArchive;

      if (!hasAnyConstraint) {
        showToast('Select a person, filter, or query first');
        return;
      }

      const needsPowerEngine =
        pEx.length > 0 ||
        fEx.length > 0 ||
        (peopleMatchMode === 'or' && pIn.length >= 2) ||
        minResFilter !== 'all' ||
        orientFilter !== 'all' ||
        Boolean(dateFromFilter) ||
        Boolean(dateToFilter);

      if (!needsPowerEngine) {
        cleanupPowerResults();
        clearPowerHashFromUrl();
        const textClauses = [...tags, ...(q ? [q] : [])];
        const url = Proto.buildSearchUrl(
          {
            filters: fIn,
            people: pIn.map((k) => ({ key: k, name: getPersonLabel(k) })),
            textClauses,
            includeArchive
          },
          location.origin
        );
        location.assign(url);
        return;
      }

      const spec = {
        pIn,
        pEx,
        pMode: peopleMatchMode,
        fIn,
        fEx,
        tags,
        q,
        minRes: minResFilter,
        orient: orientFilter,
        dateFrom: dateFromFilter,
        dateTo: dateToFilter
      };
      const hash = Proto.encodePowerQueryHash(spec);
      closePopover();
      history.pushState(null, '', location.pathname + location.search + hash);
      currentUrl = location.href;
      mountPowerResultsView(spec, hash);
    }

    // Intercept Enter in Google Photos' own search bar when Power Filters are active
    searchInputKeydownHandler = (e) => {
      if (e.key !== 'Enter') return;
      if (
        selectedFilters.size === 0 &&
        excludedFilters.size === 0 &&
        peopleInclude.size === 0 &&
        peopleExclude.size === 0 &&
        selectedQuickTags.size === 0 &&
        minResFilter === 'all' &&
        orientFilter === 'all' &&
        !dateFromFilter &&
        !dateToFilter &&
        !includeArchive
      ) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      executePowerSearch();
    };
    searchInput.addEventListener('keydown', searchInputKeydownHandler, true);

    const dock = el('div', { class: 'gp4k-filter-dock' });

    const extraFilterKeys = ['cinematic', 'stylized', 'specialVideo'];
    const primaryFilters = [
      'videos', 'favorites', 'screenshots', 'recent',
      'slowmo', 'motion360', 'panoramas', 'selfies',
      'movies', 'animations', 'collages'
    ];
    const quickTags = QUICK_TAGS;
    const gridModes = [
      ['all', 'All'],
      ['videos', 'Videos'],
      ['photos', 'Photos'],
      ['landscape', 'Landscape'],
      ['portrait', 'Portrait'],
      ['favorites', 'Fav']
    ];

    function getMoreActiveCount() {
      let count = selectedQuickTags.size + (includeArchive ? 1 : 0);
      if (currentGridFilter !== 'all') count++;
      if (minResFilter !== 'all') count++;
      if (orientFilter !== 'all') count++;
      if (dateFromFilter) count++;
      if (dateToFilter) count++;
      for (const k of extraFilterKeys) {
        if (selectedFilters.has(k) || excludedFilters.has(k)) count++;
      }
      return count;
    }

    function getTotalActiveCount() {
      return (
        selectedFilters.size +
        excludedFilters.size +
        peopleInclude.size +
        peopleExclude.size +
        selectedQuickTags.size +
        (includeArchive ? 1 : 0) +
        (minResFilter !== 'all' ? 1 : 0) +
        (orientFilter !== 'all' ? 1 : 0) +
        (dateFromFilter ? 1 : 0) +
        (dateToFilter ? 1 : 0)
      );
    }

    function toggleFilterInclude(fKey) {
      excludedFilters.delete(fKey);
      if (selectedFilters.has(fKey)) selectedFilters.delete(fKey);
      else selectedFilters.add(fKey);
    }

    function toggleFilterExclude(fKey) {
      selectedFilters.delete(fKey);
      if (excludedFilters.has(fKey)) excludedFilters.delete(fKey);
      else excludedFilters.add(fKey);
    }

    function renderDock() {
      closePopover();
      syncCompactClasses();

      const light = isLightTheme();
      dock.textContent = '';
      dock.className =
        'gp4k-filter-dock' +
        (dockCollapsed ? ' gp4k-collapsed' : '') +
        (light ? ' gp4k-light' : '');

      const totalActive = getTotalActiveCount();
      const brandChildren = [dockCollapsed ? '4K+ Filters ▸' : '4K+ ▾'];
      if (dockCollapsed && totalActive > 0) {
        brandChildren.push(el('span', { class: 'gp4k-count-dot', text: String(totalActive) }));
      }

      const brand = el(
        'button',
        {
          type: 'button',
          class: 'gp4k-brand-pill',
          title: dockCollapsed ? 'Expand inline Power Filters' : 'Collapse inline Power Filters',
          onClick: () => {
            dockCollapsed = !dockCollapsed;
            try {
              localStorage.setItem('gp4k_dock_collapsed', dockCollapsed ? '1' : '0');
            } catch {}
            renderDock();
          }
        },
        brandChildren
      );
      dock.appendChild(brand);

      if (dockCollapsed) {
        dockRefreshFn = null;
        return;
      }

      // People ▾ picker wrap
      const peopleWrap = el('div', { class: 'gp4k-popover-wrap' });
      const peopleBtn = el('button', {
        type: 'button',
        class: 'gp4k-btn',
        title: 'Filter by multiple people, combine (AND/OR), or exclude (−)'
      });

      function updatePeopleBtn() {
        peopleBtn.textContent = '';
        peopleBtn.appendChild(svgEl(ICONS.people));
        peopleBtn.appendChild(document.createTextNode('People ▾'));
        const inc = peopleInclude.size;
        const exc = peopleExclude.size;
        peopleBtn.classList.toggle('gp4k-active', inc > 0 || exc > 0);
        if (inc > 0) {
          peopleBtn.appendChild(el('span', { class: 'gp4k-count-dot', text: `+${inc}` }));
        }
        if (exc > 0) {
          peopleBtn.appendChild(el('span', { class: 'gp4k-count-dot gp4k-count-dot-red', text: `−${exc}` }));
        }
      }

      // Horizontally scrollable single-row chip strip
      const strip = el('div', { class: 'gp4k-chip-strip' });
      strip.addEventListener('wheel', (e) => {
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
          e.preventDefault();
          strip.scrollLeft += e.deltaY;
        }
      }, { passive: false });

      function renderStripContents() {
        strip.textContent = '';

        // Active people chips at start of strip
        for (const k of peopleInclude) {
          const p = peopleByKey.get(k);
          const name = p && p.name ? p.name : getPersonLabel(k);
          strip.appendChild(el('button', {
            type: 'button',
            class: 'gp4k-person-chip',
            title: `Included: ${name} (click to remove)`,
            onClick: () => {
              peopleInclude.delete(k);
              renderDock();
            }
          }, [
            createAvatarNode(p, 'gp4k-person-chip-avatar', 'gp4k-person-chip-fallback', name.charAt(0).toUpperCase()),
            `+ ${name}`
          ]));
        }
        for (const k of peopleExclude) {
          const p = peopleByKey.get(k);
          const name = p && p.name ? p.name : getPersonLabel(k);
          strip.appendChild(el('button', {
            type: 'button',
            class: 'gp4k-person-chip gp4k-excluded',
            title: `Excluded: ${name} (click to remove)`,
            onClick: () => {
              peopleExclude.delete(k);
              renderDock();
            }
          }, [
            createAvatarNode(p, 'gp4k-person-chip-avatar', 'gp4k-person-chip-fallback', name.charAt(0).toUpperCase()),
            `− ${name}`
          ]));
        }

        if (peopleInclude.size > 0 || peopleExclude.size > 0) {
          strip.appendChild(el('div', { class: 'gp4k-divider' }));
        }

        for (const fKey of primaryFilters) {
          const fDef = Proto.FILTERS[fKey];
          if (!fDef) continue;
          const isInc = selectedFilters.has(fKey);
          const isExc = excludedFilters.has(fKey);
          const chip = el('button', {
            type: 'button',
            class: `gp4k-chip${isInc ? ' gp4k-active' : ''}${isExc ? ' gp4k-excluded' : ''}`,
            text: isExc ? `− ${fDef.label}` : fDef.label,
            title: 'Click to include • Right-click or Shift+click to exclude',
            onClick: (e) => {
              if (e.shiftKey) toggleFilterExclude(fKey);
              else toggleFilterInclude(fKey);
              renderDock();
            }
          });
          chip.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            toggleFilterExclude(fKey);
            renderDock();
          });
          strip.appendChild(chip);
        }
      }

      const moreWrap = el('div', { class: 'gp4k-popover-wrap' });
      const moreBtn = el('button', {
        type: 'button',
        class: 'gp4k-btn',
        title: 'Extra filters, tags, power filters, live grid filter & hidden views'
      });

      const clearBtn = el('button', {
        type: 'button',
        class: 'gp4k-btn gp4k-btn-icon',
        text: '×',
        title: 'Clear selected filters',
        style: { display: totalActive > 0 ? 'inline-flex' : 'none' },
        onClick: () => {
          selectedFilters.clear();
          excludedFilters.clear();
          peopleInclude.clear();
          peopleExclude.clear();
          selectedQuickTags.clear();
          peopleMatchMode = 'and';
          minResFilter = 'all';
          orientFilter = 'all';
          dateFromFilter = '';
          dateToFilter = '';
          includeArchive = false;
          cleanupPowerResults();
          clearPowerHashFromUrl();
          renderDock();
        }
      });

      function updateMoreAndClearState() {
        const mc = getMoreActiveCount();
        moreBtn.textContent = '';
        moreBtn.appendChild(document.createTextNode('More ▾'));
        moreBtn.classList.toggle('gp4k-active', mc > 0);
        if (mc > 0) {
          moreBtn.appendChild(el('span', { class: 'gp4k-count-dot', text: String(mc) }));
        }
        clearBtn.style.display = getTotalActiveCount() > 0 ? 'inline-flex' : 'none';
      }

      function refreshDockSummary() {
        updatePeopleBtn();
        renderStripContents();
        updateMoreAndClearState();
      }
      dockRefreshFn = refreshDockSummary;

      peopleBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (activePeoplePopover) {
          closePopover();
          return;
        }
        closePopover();

        let searchTerm = '';
        let showUnnamed = false;

        const pop = el('div', { class: 'gp4k-popover gp4k-people-popover' });
        const modeAndBtn = el('button', {
          type: 'button',
          class: `gp4k-mode-btn${peopleMatchMode === 'and' ? ' gp4k-active' : ''}`,
          text: 'All (AND)',
          title: 'Show items containing ALL included people together'
        });
        const modeOrBtn = el('button', {
          type: 'button',
          class: `gp4k-mode-btn${peopleMatchMode === 'or' ? ' gp4k-active' : ''}`,
          text: 'Any (OR)',
          title: 'Show items containing ANY of the included people'
        });

        function syncModeButtons() {
          modeAndBtn.classList.toggle('gp4k-active', peopleMatchMode === 'and');
          modeOrBtn.classList.toggle('gp4k-active', peopleMatchMode === 'or');
        }
        modeAndBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          peopleMatchMode = 'and';
          syncModeButtons();
        });
        modeOrBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          peopleMatchMode = 'or';
          syncModeButtons();
        });

        pop.appendChild(el('div', { class: 'gp4k-people-header' }, [
          el('span', { class: 'gp4k-label-muted', text: 'People & Pets' }),
          el('div', { class: 'gp4k-mode-toggle' }, [modeAndBtn, modeOrBtn])
        ]));

        const selectedRow = el('div', { class: 'gp4k-people-selected' });
        pop.appendChild(selectedRow);

        const searchBox = el('input', {
          type: 'search',
          class: 'gp4k-people-search',
          placeholder: 'Search people...'
        });
        const unnamedBtn = el('button', {
          type: 'button',
          class: 'gp4k-chip gp4k-chip-subtle',
          text: 'Unnamed'
        });
        pop.appendChild(el('div', { class: 'gp4k-people-search-row' }, [searchBox, unnamedBtn]));

        const listEl = el('div', { class: 'gp4k-people-list' });
        pop.appendChild(listEl);

        const clearPplBtn = el('button', {
          type: 'button',
          class: 'gp4k-btn',
          text: 'Clear'
        });
        const applyBtn = el('button', {
          type: 'button',
          class: 'gp4k-btn gp4k-btn-primary',
          text: 'Apply',
          onClick: () => executePowerSearch()
        });
        pop.appendChild(el('div', { class: 'gp4k-people-footer' }, [clearPplBtn, applyBtn]));

        function renderSelectedPills() {
          selectedRow.textContent = '';
          const hasAny = peopleInclude.size > 0 || peopleExclude.size > 0;
          selectedRow.style.display = hasAny ? 'flex' : 'none';
          for (const k of peopleInclude) {
            const name = getPersonLabel(k);
            selectedRow.appendChild(el('button', {
              type: 'button',
              class: 'gp4k-person-chip',
              text: `+ ${name} ×`,
              onClick: (ev) => {
                ev.stopPropagation();
                peopleInclude.delete(k);
                renderSelectedPills();
                syncPeopleListRows();
                refreshDockSummary();
              }
            }));
          }
          for (const k of peopleExclude) {
            const name = getPersonLabel(k);
            selectedRow.appendChild(el('button', {
              type: 'button',
              class: 'gp4k-person-chip gp4k-excluded',
              text: `− ${name} ×`,
              onClick: (ev) => {
                ev.stopPropagation();
                peopleExclude.delete(k);
                renderSelectedPills();
                syncPeopleListRows();
                refreshDockSummary();
              }
            }));
          }
        }

        const rowRefs = new Map();
        function syncPeopleListRows() {
          for (const [k, refs] of rowRefs.entries()) {
            const isInc = peopleInclude.has(k);
            const isExc = peopleExclude.has(k);
            refs.row.classList.toggle('gp4k-is-inc', isInc);
            refs.row.classList.toggle('gp4k-is-exc', isExc);
            refs.incBtn.classList.toggle('gp4k-active', isInc);
            refs.excBtn.classList.toggle('gp4k-active', isExc);
          }
        }

        function renderPeopleList() {
          listEl.textContent = '';
          rowRefs.clear();
          if (!cachedPeopleList) {
            listEl.appendChild(el('div', { class: 'gp4k-label-muted', text: 'Loading people…', style: { padding: '12px 4px' } }));
            return;
          }

          const namedCount = cachedPeopleList.filter((p) => p.name).length;
          const unnamedCount = cachedPeopleList.length - namedCount;
          unnamedBtn.textContent = showUnnamed ? `Hide unnamed` : `Unnamed (${unnamedCount})`;
          unnamedBtn.classList.toggle('gp4k-active', showUnnamed);
          if (namedCount === 0 && !showUnnamed) showUnnamed = true;

          const qLower = searchTerm.trim().toLowerCase();
          let shown = 0;
          let unnamedIdx = 0;
          for (const p of cachedPeopleList) {
            if (!p.name) {
              unnamedIdx++;
              if (!showUnnamed) continue;
            }
            const displayName = p.name || `Unnamed #${unnamedIdx}`;
            if (qLower && !displayName.toLowerCase().includes(qLower)) continue;

            const isInc = peopleInclude.has(p.key);
            const isExc = peopleExclude.has(p.key);

            const incBtn = el('button', {
              type: 'button',
              class: `gp4k-act-btn gp4k-act-inc${isInc ? ' gp4k-active' : ''}`,
              text: '+',
              title: `Include ${displayName}`
            });
            const excBtn = el('button', {
              type: 'button',
              class: `gp4k-act-btn gp4k-act-exc${isExc ? ' gp4k-active' : ''}`,
              text: '−',
              title: `Exclude ${displayName}`
            });

            const toggleInc = (ev) => {
              ev.stopPropagation();
              peopleExclude.delete(p.key);
              if (peopleInclude.has(p.key)) peopleInclude.delete(p.key);
              else peopleInclude.add(p.key);
              renderSelectedPills();
              syncPeopleListRows();
              refreshDockSummary();
            };
            const toggleExc = (ev) => {
              ev.stopPropagation();
              peopleInclude.delete(p.key);
              if (peopleExclude.has(p.key)) peopleExclude.delete(p.key);
              else peopleExclude.add(p.key);
              renderSelectedPills();
              syncPeopleListRows();
              refreshDockSummary();
            };

            incBtn.addEventListener('click', toggleInc);
            excBtn.addEventListener('click', toggleExc);

            const row = el('div', {
              class: `gp4k-person-row${isInc ? ' gp4k-is-inc' : ''}${isExc ? ' gp4k-is-exc' : ''}`,
              onClick: toggleInc
            }, [
              createAvatarNode(p, 'gp4k-person-avatar', 'gp4k-person-avatar-fallback', displayName.charAt(0).toUpperCase()),
              el('div', { class: 'gp4k-person-meta' }, [
                el('span', { class: 'gp4k-person-name', text: displayName }),
                el('span', { class: 'gp4k-person-count', text: `${formatCompactCount(p.count)} items` })
              ]),
              el('div', { class: 'gp4k-person-actions' }, [incBtn, excBtn])
            ]);

            rowRefs.set(p.key, { row, incBtn, excBtn });
            listEl.appendChild(row);
            shown++;
          }

          if (shown === 0) {
            listEl.appendChild(el('div', { class: 'gp4k-label-muted', text: 'No matching people', style: { padding: '12px 4px' } }));
          }
        }

        searchBox.addEventListener('input', () => {
          searchTerm = searchBox.value || '';
          renderPeopleList();
        });
        unnamedBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          showUnnamed = !showUnnamed;
          renderPeopleList();
        });
        clearPplBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          peopleInclude.clear();
          peopleExclude.clear();
          peopleMatchMode = 'and';
          syncModeButtons();
          renderSelectedPills();
          syncPeopleListRows();
          refreshDockSummary();
        });

        renderSelectedPills();
        renderPeopleList();
        peopleWrap.appendChild(pop);
        activePopover = pop;
        activePeoplePopover = pop;

        ensurePeopleLoaded()
          .then(() => {
            if (activePeoplePopover !== pop) return;
            renderSelectedPills();
            renderPeopleList();
            refreshDockSummary();
          })
          .catch((err) => {
            if (activePeoplePopover !== pop) return;
            listEl.textContent = '';
            listEl.appendChild(el('div', {
              class: 'gp4k-label-muted',
              text: `Failed to load people: ${err && err.message ? err.message : err}`,
              style: { padding: '10px 4px' }
            }));
          });
      });

      peopleWrap.appendChild(peopleBtn);
      dock.appendChild(peopleWrap);
      dock.appendChild(strip);

      // More ▾ dropdown popover (Extra filters, Tags & Archive, Power Filters, Live Grid, Hidden Views)
      moreBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (activePopover && !activePeoplePopover) {
          closePopover();
          return;
        }
        closePopover();

        const pop = el('div', { class: 'gp4k-popover' });

        // Section 1: Extra protobuf filters (click include, right-click/Shift+click exclude)
        const extraChips = el('div', { class: 'gp4k-popover-chips' });
        for (const fKey of extraFilterKeys) {
          const fDef = Proto.FILTERS[fKey];
          if (!fDef) continue;
          const chip = el('button', {
            type: 'button',
            class: `gp4k-chip${selectedFilters.has(fKey) ? ' gp4k-active' : ''}${excludedFilters.has(fKey) ? ' gp4k-excluded' : ''}`,
            text: excludedFilters.has(fKey) ? `− ${fDef.label}` : fDef.label,
            title: 'Click to include • Right-click or Shift+click to exclude'
          });
          const syncExtra = () => {
            const isInc = selectedFilters.has(fKey);
            const isExc = excludedFilters.has(fKey);
            chip.classList.toggle('gp4k-active', isInc);
            chip.classList.toggle('gp4k-excluded', isExc);
            chip.textContent = isExc ? `− ${fDef.label}` : fDef.label;
            updateMoreAndClearState();
          };
          chip.addEventListener('click', (ev) => {
            ev.stopPropagation();
            if (ev.shiftKey) toggleFilterExclude(fKey);
            else toggleFilterInclude(fKey);
            syncExtra();
          });
          chip.addEventListener('contextmenu', (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            toggleFilterExclude(fKey);
            syncExtra();
          });
          extraChips.appendChild(chip);
        }
        pop.appendChild(el('div', { class: 'gp4k-popover-section' }, [
          el('span', { class: 'gp4k-label-muted', text: 'More Filters (right-click to exclude)' }),
          extraChips
        ]));

        // Section 2: Quick Tags & Archive
        const tagChips = el('div', { class: 'gp4k-popover-chips' });
        for (const tag of quickTags) {
          tagChips.appendChild(el('button', {
            type: 'button',
            class: `gp4k-chip gp4k-chip-subtle${selectedQuickTags.has(tag) ? ' gp4k-active' : ''}`,
            text: tag,
            onClick: (ev) => {
              ev.stopPropagation();
              if (selectedQuickTags.has(tag)) selectedQuickTags.delete(tag);
              else selectedQuickTags.add(tag);
              ev.currentTarget.classList.toggle('gp4k-active', selectedQuickTags.has(tag));
              updateMoreAndClearState();
            }
          }));
        }
        const archiveBtn = el('button', {
          type: 'button',
          class: `gp4k-chip gp4k-chip-subtle${includeArchive ? ' gp4k-active' : ''}`,
          text: includeArchive ? '✓ Archive' : '+ Archive',
          title: 'Include archived items (protobuf field 6)',
          onClick: (ev) => {
            ev.stopPropagation();
            includeArchive = !includeArchive;
            archiveBtn.textContent = includeArchive ? '✓ Archive' : '+ Archive';
            archiveBtn.classList.toggle('gp4k-active', includeArchive);
            updateMoreAndClearState();
          }
        });
        tagChips.appendChild(archiveBtn);
        pop.appendChild(el('div', { class: 'gp4k-popover-section' }, [
          el('span', { class: 'gp4k-label-muted', text: 'Tags & Archive' }),
          tagChips
        ]));

        // Section 3: Power Filters (Resolution, Orientation, Date Range)
        const resChips = el('div', { class: 'gp4k-popover-chips' });
        for (const [val, lbl] of [['all', 'Any res'], ['4k', '4K+'], ['1080p', '1080p+']]) {
          const btn = el('button', {
            type: 'button',
            class: `gp4k-chip gp4k-chip-subtle${minResFilter === val ? ' gp4k-active' : ''}`,
            text: lbl,
            onClick: (ev) => {
              ev.stopPropagation();
              minResFilter = val;
              for (const sib of resChips.children) sib.classList.remove('gp4k-active');
              btn.classList.add('gp4k-active');
              updateMoreAndClearState();
            }
          });
          resChips.appendChild(btn);
        }
        const oriChips = el('div', { class: 'gp4k-popover-chips' });
        for (const [val, lbl] of [['all', 'Any orient'], ['landscape', 'Landscape'], ['portrait', 'Portrait']]) {
          const btn = el('button', {
            type: 'button',
            class: `gp4k-chip gp4k-chip-subtle${orientFilter === val ? ' gp4k-active' : ''}`,
            text: lbl,
            onClick: (ev) => {
              ev.stopPropagation();
              orientFilter = val;
              for (const sib of oriChips.children) sib.classList.remove('gp4k-active');
              btn.classList.add('gp4k-active');
              updateMoreAndClearState();
            }
          });
          oriChips.appendChild(btn);
        }
        const fromInput = el('input', {
          type: 'date',
          class: 'gp4k-date-input',
          value: dateFromFilter
        });
        fromInput.addEventListener('change', () => {
          dateFromFilter = fromInput.value || '';
          updateMoreAndClearState();
        });
        const toInput = el('input', {
          type: 'date',
          class: 'gp4k-date-input',
          value: dateToFilter
        });
        toInput.addEventListener('change', () => {
          dateToFilter = toInput.value || '';
          updateMoreAndClearState();
        });
        pop.appendChild(el('div', { class: 'gp4k-popover-section' }, [
          el('span', { class: 'gp4k-label-muted', text: 'Power Filters' }),
          resChips,
          oriChips,
          el('div', { class: 'gp4k-date-row' }, [
            el('label', { class: 'gp4k-date-label' }, ['From', fromInput]),
            el('label', { class: 'gp4k-date-label' }, ['To', toInput])
          ])
        ]));

        // Section 4: Client-side Live Grid Filter
        const gridChips = el('div', { class: 'gp4k-popover-chips' });
        for (const [mode, label] of gridModes) {
          const gBtn = el('button', {
            type: 'button',
            class: `gp4k-chip gp4k-chip-subtle${currentGridFilter === mode ? ' gp4k-active' : ''}`,
            text: label,
            onClick: (ev) => {
              ev.stopPropagation();
              currentGridFilter = mode;
              applyLiveGridFilter();
              for (const sibling of gridChips.children) sibling.classList.remove('gp4k-active');
              gBtn.classList.add('gp4k-active');
              updateMoreAndClearState();
            }
          });
          gridChips.appendChild(gBtn);
        }
        pop.appendChild(el('div', { class: 'gp4k-popover-section' }, [
          el('span', { class: 'gp4k-label-muted', text: 'Live Grid Filter' }),
          gridChips
        ]));

        // Section 5: Hidden Views
        const hiddenList = el('div', { class: 'gp4k-popover-list' });
        for (const view of Proto.HIDDEN_VIEWS) {
          const href = view.url || `${location.origin}${view.path}`;
          const tag = view.url ? 'external' : view.path;
          hiddenList.appendChild(el('a', {
            class: 'gp4k-popover-item',
            href,
            target: view.url ? '_blank' : null,
            rel: view.url ? 'noopener noreferrer' : null,
            onClick: () => closePopover()
          }, [
            el('span', { text: view.label }),
            el('span', { class: 'gp4k-popover-tag', text: tag })
          ]));
        }
        pop.appendChild(el('div', { class: 'gp4k-popover-section' }, [
          el('span', { class: 'gp4k-label-muted', text: 'Hidden Views' }),
          hiddenList
        ]));

        moreWrap.appendChild(pop);
        activePopover = pop;
      });

      moreWrap.appendChild(moreBtn);
      dock.appendChild(moreWrap);
      dock.appendChild(clearBtn);

      // Compact primary Go / Search button reading Google Photos' own searchInput.value
      dock.appendChild(el('button', {
        type: 'button',
        class: 'gp4k-btn gp4k-btn-primary gp4k-btn-icon',
        title: 'Run combined Power Filter search',
        onClick: executePowerSearch
      }, [svgEl(ICONS.search)]));

      refreshDockSummary();
    }

    renderDock();
    headerRow.insertBefore(dock, rightControls || null);
    activeFilterDock = dock;
    startGridObserver();
  }

  // ==================== Video Frame / Player Helpers ====================

  function findVideoIframe() {
    const candidates = Array.from(
      document.querySelectorAll('iframe.VwdqIc, iframe[src*="youtube.googleapis.com/embed"]')
    );
    let best = null;
    let bestArea = 0;

    for (const f of candidates) {
      const r = f.getBoundingClientRect();
      if (r.width <= 100 || r.height <= 100) continue;
      if (r.right <= 50 || r.left >= window.innerWidth - 50) continue;

      const parent = f.parentElement;
      if (parent) {
        const pcs = getComputedStyle(parent);
        if (pcs.visibility === 'hidden' || pcs.display === 'none') continue;
      }

      const area = r.width * r.height;
      if (area >= bestArea) {
        best = f;
        bestArea = area;
      }
    }
    return best;
  }

  function waitForVideoIframe(timeoutMs = 7000) {
    return new Promise((resolve) => {
      const existing = findVideoIframe();
      if (existing) {
        resolve(existing);
        return;
      }
      const start = Date.now();
      const iv = setInterval(() => {
        if (currentMediaKey === null) {
          clearInterval(iv);
          resolve(null);
          return;
        }
        const f = findVideoIframe();
        if (f) {
          clearInterval(iv);
          resolve(f);
        } else if (Date.now() - start > timeoutMs) {
          clearInterval(iv);
          resolve(null);
        }
      }, 150);
    });
  }

  function getResolutionLabel(w, h) {
    const maxDim = Math.max(w || 0, h || 0);
    const minDim = Math.min(w || 0, h || 0);
    if (maxDim >= 7000 || minDim >= 4000) return '8K';
    if (maxDim >= 3600 || minDim >= 2000) return '4K';
    if (maxDim >= 2400 || minDim >= 1350) return '1440p';
    if (maxDim >= 1800 || minDim >= 1000) return '1080p';
    if (maxDim >= 1200 || minDim >= 680) return '720p';
    return h ? `${h}p` : 'SD';
  }

  function ensureGainNode(video) {
    if (activeGainNode) return activeGainNode;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      activeAudioCtx = new Ctx();
      const src = activeAudioCtx.createMediaElementSource(video);
      activeGainNode = activeAudioCtx.createGain();
      activeGainNode.gain.value = currentBoost;
      src.connect(activeGainNode);
      activeGainNode.connect(activeAudioCtx.destination);
      return activeGainNode;
    } catch {
      return null;
    }
  }

  function getBestWebStreamUrl(info) {
    if (!info || !info.streamBaseUrl) return null;
    const itags = Array.isArray(info.availableItags) ? info.availableItags : [];
    const best = itags.length > 0
      ? itags[0]
      : { itag: 37, width: info.transcodedWidth || 1920, height: info.transcodedHeight || 1080 };
    const label = getResolutionLabel(best.width, best.height);
    return {
      url: `${info.streamBaseUrl}=m${best.itag}`,
      itag: best.itag,
      width: best.width,
      height: best.height,
      label
    };
  }

  function sendYtCommand(iframe, func, args = []) {
    if (!iframe || !iframe.contentWindow) return;
    try {
      iframe.contentWindow.postMessage(
        JSON.stringify({ event: 'command', func, args }),
        '*'
      );
    } catch {}
  }

  function exitStuckFullscreen(force = false) {
    const fs = document.fullscreenElement;
    if (!fs) return;
    const isHiddenIframe =
      fs.tagName === 'IFRAME' &&
      (getComputedStyle(fs).visibility === 'hidden' || fs.getBoundingClientRect().width === 0);
    const isHiddenOverlay =
      fs.classList &&
      fs.classList.contains('gp4k-player-overlay') &&
      (!fs.isConnected || getComputedStyle(fs).display === 'none');
    if (force || !extractMediaKey(location.pathname) || isHiddenIframe || isHiddenOverlay) {
      try {
        document.exitFullscreen().catch(() => {});
      } catch {}
    }
  }

  function muteNativeIframe(iframe) {
    if (!iframe) return;
    if (document.fullscreenElement === iframe) {
      try {
        document.exitFullscreen().catch(() => {});
      } catch {}
    }
    if (iframeMuteTimer) {
      clearInterval(iframeMuteTimer);
      iframeMuteTimer = null;
    }
    if (iframeRestoreTimer) {
      clearTimeout(iframeRestoreTimer);
      iframeRestoreTimer = null;
    }
    iframe.style.visibility = 'hidden';
    iframe.style.pointerEvents = 'none';
    sendYtCommand(iframe, 'mute');
    sendYtCommand(iframe, 'pauseVideo');

    let pings = 0;
    iframeMuteTimer = setInterval(() => {
      pings++;
      if (!iframe.isConnected || activeMode === 'native' || pings > 6) {
        clearInterval(iframeMuteTimer);
        iframeMuteTimer = null;
        return;
      }
      sendYtCommand(iframe, 'mute');
      sendYtCommand(iframe, 'pauseVideo');
    }, 400);
  }

  function restoreNativeIframe(iframe, resumeTimeSec = 0) {
    if (iframeMuteTimer) {
      clearInterval(iframeMuteTimer);
      iframeMuteTimer = null;
    }
    if (iframeRestoreTimer) {
      clearTimeout(iframeRestoreTimer);
      iframeRestoreTimer = null;
    }
    if (!iframe) return;
    iframe.style.visibility = '';
    iframe.style.pointerEvents = '';
    sendYtCommand(iframe, 'unMute');
    if (Number.isFinite(resumeTimeSec) && resumeTimeSec > 0.5) {
      sendYtCommand(iframe, 'seekTo', [Math.floor(resumeTimeSec), true]);
    }
    sendYtCommand(iframe, 'playVideo');

    iframeRestoreTimer = setTimeout(() => {
      iframeRestoreTimer = null;
      if (!iframe.isConnected || activeMode !== 'native') return;
      sendYtCommand(iframe, 'unMute');
      sendYtCommand(iframe, 'playVideo');

      iframeRestoreTimer = setTimeout(() => {
        iframeRestoreTimer = null;
        if (!iframe.isConnected || activeMode !== 'native') return;
        const spinner = iframe.parentElement ? iframe.parentElement.querySelector('.yF8Bmb') : null;
        if (spinner) {
          const cs = getComputedStyle(spinner);
          if (cs.display !== 'none' && cs.visibility !== 'hidden') {
            spinner.style.display = 'none';
            activeNativeSpinner = spinner;
          }
        }
      }, 450);
    }, 250);
  }

  function capture4KFrame(video, info) {
    if (!video || !video.videoWidth || !video.videoHeight) {
      showToast('Video frame not ready yet');
      return;
    }
    try {
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const baseName =
        (info && info.exif && info.exif.filename)
          ? info.exif.filename.replace(/\.[^.]+$/, '')
          : `gphotos_${info ? info.mediaKey.slice(0, 10) : 'frame'}`;
      const stamp = Math.floor(video.currentTime * 100) / 100;
      const outName = `${baseName}_${video.videoWidth}x${video.videoHeight}_${stamp}s.png`;
      canvas.toBlob((blob) => {
        if (!blob) {
          showToast('Could not encode PNG snapshot');
          return;
        }
        const url = URL.createObjectURL(blob);
        const a = el('a', { href: url, download: outName });
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        showToast(`Saved ${video.videoWidth}×${video.videoHeight} PNG frame`);
      }, 'image/png');
    } catch {
      showToast('Switch to 4K Original to capture lossless PNG');
    }
  }

  function triggerOriginalDownload(url, filename) {
    if (!url) return;
    const a = el('a', { href: url, download: filename || '', target: '_blank', rel: 'noopener noreferrer' });
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function syncOverlayRect(overlay, iframe) {
    if (!overlay || !iframe) return;
    if (document.fullscreenElement === overlay) return;
    let target = iframe;
    let rect = target.getBoundingClientRect();
    const parentHidden =
      target.parentElement && getComputedStyle(target.parentElement).visibility === 'hidden';
    if (rect.width < 50 || rect.height < 50 || parentHidden) {
      const active = findVideoIframe();
      if (!active) return;
      target = active;
      rect = target.getBoundingClientRect();
    }
    if (rect.width < 50 || rect.height < 50) return;
    overlay.style.top = `${rect.top}px`;
    overlay.style.left = `${rect.left}px`;
    overlay.style.width = `${rect.width}px`;
    overlay.style.height = `${rect.height}px`;
  }

  function isVideoSeekable(video) {
    return Boolean(
      video &&
      video.seekable &&
      video.seekable.length > 0 &&
      video.seekable.end(video.seekable.length - 1) > 0.5
    );
  }

  function destroyMseSession() {
    if (activeMseSession) {
      try { activeMseSession.destroy(); } catch {}
      activeMseSession = null;
    }
  }

  function updateStatsHud(video, info, resolved, mp4Info) {
    if (!statsHudEl || !video) return;
    const seekable = isVideoSeekable(video);
    const isHdrStream = Boolean(currentHdrStreams && currentHdrStreams.isHdr);
    const sourceLabel =
      activeMode === '4k'
        ? (video.src.startsWith('blob:') ? (isHdrStream ? '4K HDR Original (Blob)' : '4K Original (Blob)') : '4K Original (Direct)')
        : (currentHdrStreams && activeMseSession
            ? `MSE ${currentHdrStreams.label} (${isHdrStream ? `${currentHdrStreams.transfer} VP9.2` : 'SDR'} + AAC)`
            : `Instant Web ${currentWebStream ? currentWebStream.label : '1080p'} (=m${currentWebStream ? currentWebStream.itag : 37})`);
    const fpsLabel =
      liveMeasuredFps > 0
        ? `${liveMeasuredFps.toFixed(1)} fps`
        : (activeMode !== '4k' && currentHdrStreams && currentHdrStreams.fps ? `~${currentHdrStreams.fps} fps` : '—');
    const rows = [
      ['Source', sourceLabel],
      ['Resolution', `${video.videoWidth || '—'} × ${video.videoHeight || '—'}`],
      ['FPS', fpsLabel],
      ['Original', `${info.origWidth || '—'} × ${info.origHeight || '—'}`],
      ['Size', Proto.formatBytes(resolved?.contentLength || info.fileSizeBytes)],
      ['Avg Bitrate', Proto.formatBitrate(resolved?.contentLength || info.fileSizeBytes, info.durationMs)],
      ['MP4 Layout', mp4Info ? (mp4Info.fastStart ? `Fast-Start (${mp4Info.ftypBrand || 'mp4'})` : 'moov-at-end') : '—'],
      ['Seekable', seekable ? (video.src.startsWith('blob:') ? 'Instant (Blob)' : 'Instant (HTTP 206)') : 'Locked (Direct 200 — buffering…)'],
      ['Speed / Boost', `${video.playbackRate.toFixed(2)}× / ${Math.round(currentBoost * 100)}%`],
      ['Ready / Buf', `${video.readyState} / ${video.buffered.length ? Proto.formatDuration(video.buffered.end(video.buffered.length - 1)) : '0:00'}`]
    ];
    if (typeof video.getVideoPlaybackQuality === 'function') {
      const q = video.getVideoPlaybackQuality();
      rows.push(['Frames', `${q.totalVideoFrames} (drop: ${q.droppedVideoFrames})`]);
    }
    statsHudEl.textContent = '';
    for (const [k, v] of rows) {
      statsHudEl.appendChild(
        el('div', { class: 'gp4k-stats-row' }, [
          el('span', { class: 'gp4k-stats-key', text: k }),
          el('span', { class: 'gp4k-stats-val', text: v })
        ])
      );
    }
  }

  // ==================== Unified Pro Video Overlay ====================

  function mountProVideoOverlay({ src, initialSrc, initialMode, webStream, hdrStreams, info, resolved, mp4Info, iframe }) {
    if (activeOverlay) {
      activeOverlay.remove();
      activeOverlay = null;
    }
    if (activeResizeObserver) {
      activeResizeObserver.disconnect();
      activeResizeObserver = null;
    }
    if (activeResizeHandler) {
      window.removeEventListener('resize', activeResizeHandler);
      activeResizeHandler = null;
    }
    if (activeStatsTimer) {
      clearInterval(activeStatsTimer);
      activeStatsTimer = null;
    }
    if (keydownHandler) {
      document.removeEventListener('keydown', keydownHandler, true);
      keydownHandler = null;
    }
    destroyMseSession();

    const startSrc = initialSrc || src || null;
    activeIframe = iframe;
    if (webStream) currentWebStream = webStream;
    if (hdrStreams) currentHdrStreams = hdrStreams;
    activeMode = initialMode || (startSrc && startSrc.startsWith('blob:') ? '4k' : 'web');
    isUsing4K = activeMode === '4k';

    const origResLabel = getResolutionLabel(info.origWidth, info.origHeight);
    const is4KPlus = Math.max(info.origWidth || 0, info.origHeight || 0) > 1920 || Math.min(info.origWidth || 0, info.origHeight || 0) > 1080;

    const video = el('video', {
      class: 'gp4k-video-el',
      src: startSrc,
      playsinline: true,
      autoplay: true,
      loop: Boolean(settings.defaultLoop),
      preload: 'auto'
    });
    activeMediaElement = video;

    const overlay = el('div', { class: 'gp4k-player-overlay' });
    activeOverlay = overlay;

    // Controls
    const scrubBuffered = el('div', { class: 'gp4k-scrub-buffered' });
    const scrubAb = el('div', { class: 'gp4k-scrub-ab', style: { display: 'none' } });
    const scrubPlayed = el('div', { class: 'gp4k-scrub-played' });
    const scrubThumb = el('div', { class: 'gp4k-scrub-thumb' });
    const scrubTrack = el('div', { class: 'gp4k-scrub-track' }, [scrubBuffered, scrubAb, scrubPlayed, scrubThumb]);
    const scrubRow = el('div', { class: 'gp4k-scrub-row' }, [scrubTrack]);

    const playBtn = el('button', { type: 'button', class: 'gp4k-ctrl-btn', title: 'Play / Pause (Space)' });
    function updatePlayIcon() {
      playBtn.textContent = '';
      playBtn.appendChild(svgEl(video.paused ? ICONS.play : ICONS.pause));
    }
    updatePlayIcon();
    playBtn.addEventListener('click', () => (video.paused ? video.play().catch(() => {}) : video.pause()));

    const timeReadout = el('span', { class: 'gp4k-time-readout', text: '0:00 / 0:00' });
    const seekStatusBadge = el('span', {
      class: 'gp4k-badge gp4k-badge-warn',
      style: { display: 'none' },
      text: ''
    });

    const getFrameStepSec = () => {
      const stepFps = liveMeasuredFps >= 45
        ? 60
        : (currentHdrStreams && currentHdrStreams.fps >= 45 ? currentHdrStreams.fps : 30);
      return 1 / stepFps;
    };

    const stepBackBtn = el('button', {
      type: 'button',
      class: 'gp4k-ctrl-btn',
      title: 'Step back 1 frame (,)',
      onClick: () => { video.pause(); seekTo(video.currentTime - getFrameStepSec()); }
    }, [svgEl(ICONS.stepBack)]);

    const stepFwdBtn = el('button', {
      type: 'button',
      class: 'gp4k-ctrl-btn',
      title: 'Step forward 1 frame (.)',
      onClick: () => { video.pause(); seekTo(video.currentTime + getFrameStepSec()); }
    }, [svgEl(ICONS.stepFwd)]);

    const speedSelect = el('select', { class: 'gp4k-ctrl-select', title: 'Playback speed' });
    for (const rate of [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3]) {
      speedSelect.appendChild(el('option', { value: String(rate), text: `${rate}×`, selected: rate === 1 }));
    }
    speedSelect.addEventListener('change', () => {
      video.playbackRate = Number(speedSelect.value) || 1;
    });

    const loopBtn = el('button', {
      type: 'button',
      class: `gp4k-ctrl-btn${video.loop ? ' gp4k-active' : ''}`,
      title: 'Loop (L)',
      onClick: () => {
        video.loop = !video.loop;
        loopBtn.classList.toggle('gp4k-active', video.loop);
      }
    }, [svgEl(ICONS.loop)]);

    const abBtn = el('button', {
      type: 'button',
      class: 'gp4k-ctrl-btn',
      text: 'A-B',
      title: 'Set A-B loop points (click: A → B → Clear)',
      onClick: () => {
        if (abLoopA === null) {
          abLoopA = video.currentTime;
          abBtn.textContent = 'A…';
          abBtn.classList.add('gp4k-active');
          showToast(`Loop A set at ${Proto.formatDuration(abLoopA)}`);
        } else if (abLoopB === null) {
          abLoopB = Math.max(abLoopA + 0.2, video.currentTime);
          abBtn.textContent = 'A-B ✓';
          showToast(`Loop A-B: ${Proto.formatDuration(abLoopA)} → ${Proto.formatDuration(abLoopB)}`);
        } else {
          abLoopA = null;
          abLoopB = null;
          abBtn.textContent = 'A-B';
          abBtn.classList.remove('gp4k-active');
          scrubAb.style.display = 'none';
          showToast('A-B loop cleared');
        }
        updateProgressUI();
      }
    });

    const volSlider = el('input', {
      type: 'range',
      class: 'gp4k-volume-slider',
      min: '0',
      max: '2',
      step: '0.05',
      value: '1',
      title: 'Volume (up to 200% boost)'
    });
    const volLabel = el('span', { class: 'gp4k-time-readout', text: '100%' });
    volSlider.addEventListener('input', () => {
      const val = Number(volSlider.value);
      currentBoost = val;
      volLabel.textContent = `${Math.round(val * 100)}%`;
      if (val <= 1) {
        video.volume = val;
        if (activeGainNode) activeGainNode.gain.value = 1;
      } else if (!video.src.startsWith('blob:')) {
        video.volume = 1;
        volSlider.value = '1';
        volLabel.textContent = '100%';
        currentBoost = 1;
        showToast('Volume boost >100% unlocks once 4K Original finishes buffering');
      } else {
        video.volume = 1;
        const g = ensureGainNode(video);
        if (g) {
          if (activeAudioCtx && activeAudioCtx.state === 'suspended') {
            activeAudioCtx.resume().catch(() => {});
          }
          g.gain.value = val;
        }
      }
    });

    const snapBtn = el('button', {
      type: 'button',
      class: 'gp4k-ctrl-btn',
      title: 'Capture full-res PNG frame',
      onClick: () => capture4KFrame(video, info)
    }, [svgEl(ICONS.camera), '4K PNG']);

    const pipBtn = el('button', {
      type: 'button',
      class: 'gp4k-ctrl-btn',
      title: 'Picture-in-Picture (P)',
      onClick: async () => {
        try {
          if (document.pictureInPictureElement) await document.exitPictureInPicture();
          else await video.requestPictureInPicture();
        } catch (err) {
          showToast(`PiP unavailable: ${err.message}`);
        }
      }
    }, [svgEl(ICONS.pip)]);

    statsHudVisible = Boolean(settings.showStatsHud);
    statsHudEl = el('div', { class: 'gp4k-stats-hud', style: { display: statsHudVisible ? 'block' : 'none' } });
    const statsBtn = el('button', {
      type: 'button',
      class: `gp4k-ctrl-btn${statsHudVisible ? ' gp4k-active' : ''}`,
      title: 'Stats for Nerds (S)',
      onClick: () => {
        statsHudVisible = !statsHudVisible;
        statsHudEl.style.display = statsHudVisible ? 'block' : 'none';
        statsBtn.classList.toggle('gp4k-active', statsHudVisible);
        if (statsHudVisible) updateStatsHud(video, info, resolved, mp4Info);
      }
    }, [svgEl(ICONS.stats)]);

    const qualityBtn = el('button', {
      type: 'button',
      class: 'gp4k-quality-btn',
      text: origResLabel,
      onClick: () => {
        if (activeMode === '4k' && currentWebStream) {
          swapSource(currentWebStream.url, 'web', null, false);
        } else if (activeBg4KBlobUrl) {
          swapSource(activeBg4KBlobUrl, '4k', activeBg4KMp4Info, false);
        } else if (seekUpgradeInFlight) {
          if (activeAbortController) {
            try { activeAbortController.abort(); } catch {}
          }
          seekUpgradeInFlight = false;
          bg4KProgressText = '';
          setSeekStatus('');
          updateQualityBtn();
          showToast('Background 4K upgrade cancelled');
        } else {
          startBackground4KUpgrade(info, controller);
        }
      }
    });

    const isHdrActive = Boolean(currentHdrStreams && currentHdrStreams.isHdr);
    const origBadgeText = isHdrActive ? `${origResLabel} HDR` : `${origResLabel} ORIGINAL`;

    function updateQualityBtn() {
      const webLabel = currentWebStream ? currentWebStream.label : '1080p';
      if (activeMode === '4k') {
        qualityBtn.className = 'gp4k-quality-btn gp4k-q-4k';
        qualityBtn.textContent = origBadgeText;
        qualityBtn.title = currentWebStream
          ? `Click to switch to instant ${webLabel} (keeps ${origResLabel} cached)`
          : `${origResLabel} Original active`;
      } else if (activeBg4KBlobUrl) {
        qualityBtn.className = 'gp4k-quality-btn';
        qualityBtn.textContent = `${webLabel} (${origResLabel} Ready)`;
        qualityBtn.title = `Click to switch instantly to ${origResLabel} Original`;
      } else if (seekUpgradeInFlight) {
        qualityBtn.className = 'gp4k-quality-btn gp4k-q-buffering';
        qualityBtn.textContent = `${webLabel} • ${origResLabel} ${bg4KProgressText || '…'}`;
        qualityBtn.title = `Buffering ${origResLabel} Original in background (click to cancel)`;
      } else if (is4KPlus) {
        qualityBtn.className = 'gp4k-quality-btn';
        qualityBtn.textContent = `${webLabel} → ${origResLabel}`;
        qualityBtn.title = `Click to load ${origResLabel} Original seamlessly in background`;
      } else {
        qualityBtn.className = 'gp4k-quality-btn';
        qualityBtn.textContent = `${webLabel} → Orig`;
        qualityBtn.title = 'Click to load original file in background';
      }
    }

    const fsBtn = el('button', {
      type: 'button',
      class: 'gp4k-ctrl-btn',
      title: 'Fullscreen (F)',
      onClick: async () => {
        try {
          if (document.fullscreenElement === overlay) {
            await document.exitFullscreen();
          } else {
            if (document.fullscreenElement) {
              await document.exitFullscreen();
            }
            await overlay.requestFullscreen();
          }
        } catch (err) {
          showToast(`Fullscreen failed: ${err.message}`);
        }
      }
    }, [svgEl(ICONS.fullscreen)]);

    const ctrlBar = el('div', { class: 'gp4k-ctrl-bar' }, [
      el('div', { class: 'gp4k-ctrl-group' }, [playBtn, stepBackBtn, stepFwdBtn, timeReadout, seekStatusBadge, loopBtn, abBtn]),
      el('div', { class: 'gp4k-ctrl-group' }, [
        svgEl(ICONS.volume), volSlider, volLabel,
        speedSelect, snapBtn, pipBtn, statsBtn, qualityBtn, fsBtn
      ])
    ]);

    const controls = el('div', { class: 'gp4k-controls' }, [scrubRow, ctrlBar]);
    overlay.appendChild(video);
    overlay.appendChild(controls);
    overlay.appendChild(statsHudEl);

    function setSeekStatus(text) {
      if (!text) {
        seekStatusBadge.textContent = '';
        seekStatusBadge.style.display = 'none';
      } else {
        seekStatusBadge.textContent = text;
        seekStatusBadge.style.display = 'inline-flex';
      }
    }

    function setBgProgress(pctLabel) {
      bg4KProgressText = pctLabel || '';
      updateQualityBtn();
    }

    function swapSource(newSrc, mode, mp4InfoUpdated, silent = false) {
      if (!newSrc && !(mode === 'web' && currentHdrStreams && window.GP4KMseHdr)) return;
      const saved = {
        time: pendingSeekTime !== null ? pendingSeekTime : video.currentTime,
        wasPlaying: !video.paused,
        rate: video.playbackRate,
        loop: video.loop,
        vol: Math.min(1, video.volume)
      };
      pendingSeekTime = null;
      seekUpgradeProgress = null;
      if (mode === '4k') {
        seekUpgradeInFlight = false;
        bg4KProgressText = '';
        if (mp4InfoUpdated) {
          mp4Info = mp4InfoUpdated;
          activeBg4KMp4Info = mp4InfoUpdated;
        }
      }
      if (mode === 'web' && !currentHdrStreams && activeGainNode) {
        activeGainNode.gain.value = 1;
        volSlider.value = String(Math.min(1, saved.vol));
        volLabel.textContent = `${Math.round(Math.min(1, saved.vol) * 100)}%`;
        currentBoost = Math.min(1, saved.vol);
      }

      destroyMseSession();
      activeMode = mode;
      isUsing4K = mode === '4k';

      const onReady = () => {
        video.removeEventListener('loadedmetadata', onReady);
        if (Number.isFinite(video.duration) && video.duration > 0) {
          video.currentTime = Math.max(0, Math.min(saved.time, video.duration));
        } else {
          video.currentTime = Math.max(0, saved.time);
        }
        video.playbackRate = saved.rate;
        video.loop = saved.loop;
        video.volume = saved.vol;
        setSeekStatus('');
        updateQualityBtn();
        updateProgressUI();
        if (statsHudVisible) updateStatsHud(video, info, resolved, mp4Info);
        renderStatusPill(info);
        if (saved.wasPlaying) {
          video.play().catch(() => {});
        }
      };

      video.addEventListener('loadedmetadata', onReady);

      if (mode === 'web' && currentHdrStreams && window.GP4KMseHdr) {
        window.GP4KMseHdr.createHdrMseSession(video, currentHdrStreams, {
          startTime: saved.time,
          onError: () => {
            if (currentWebStream && currentWebStream.url) {
              destroyMseSession();
              video.src = currentWebStream.url;
              video.load();
            }
          }
        }).then((sess) => {
          if (activeMode !== 'web' || video !== activeMediaElement) {
            sess.destroy();
            return;
          }
          activeMseSession = sess;
        }).catch(() => {
          if (currentWebStream && currentWebStream.url) {
            video.src = currentWebStream.url;
            video.load();
          }
        });
      } else {
        video.src = newSrc;
        video.load();
      }
      updateQualityBtn();

      if (!silent) {
        if (mode === '4k') showToast(`Upgraded to ${origBadgeText}`);
        else showToast(`Switched to instant ${currentWebStream ? currentWebStream.label : '1080p'} (${origResLabel} stays cached)`);
      }
    }

    function upgradeToBlob(blobUrl, mp4InfoUpdated) {
      if (activeBg4KBlobUrl && activeBg4KBlobUrl !== blobUrl) {
        try { URL.revokeObjectURL(activeBg4KBlobUrl); } catch {}
      }
      activeBg4KBlobUrl = blobUrl;
      activeBlobUrl = blobUrl;
      if (mp4InfoUpdated) activeBg4KMp4Info = mp4InfoUpdated;
      swapSource(blobUrl, '4k', mp4InfoUpdated, false);
    }

    function showNativePlayer() {
      const resumeAt = Number.isFinite(video.currentTime) ? video.currentTime : 0;
      video.pause();
      activeMode = 'native';
      isUsing4K = false;
      overlay.style.display = 'none';
      if (activePill) activePill.classList.remove('gp4k-pill-hidden');
      restoreNativeIframe(iframe, resumeAt);
      renderStatusPill(info);
    }

    function switchOverlayVisibility(showOverlay) {
      if (showOverlay) {
        overlay.style.display = 'flex';
        muteNativeIframe(iframe);
        activeMode = video.src && video.src.startsWith('blob:') ? '4k' : 'web';
        isUsing4K = activeMode === '4k';
        syncOverlayRect(overlay, iframe);
        updateQualityBtn();
      } else {
        showNativePlayer();
        return;
      }
      renderStatusPill(info);
    }

    const controller = {
      mediaKey: info.mediaKey,
      setSeekStatus,
      setBgProgress,
      updateQualityBtn,
      swapSource,
      upgradeToBlob,
      video,
      show: () => switchOverlayVisibility(true),
      hide: () => showNativePlayer(),
      toggle: () => {
        if (activeMode === '4k' && currentWebStream) {
          swapSource(currentWebStream.url, 'web', null, false);
        } else if (activeBg4KBlobUrl) {
          swapSource(activeBg4KBlobUrl, '4k', activeBg4KMp4Info, false);
        } else {
          switchOverlayVisibility(overlay.style.display === 'none');
        }
      }
    };
    currentController = controller;

    function updateProgressUI() {
      const dur = video.duration || 0;
      const cur = pendingSeekTime !== null ? pendingSeekTime : (video.currentTime || 0);
      const pct = dur > 0 ? Math.min(100, (cur / dur) * 100) : 0;
      scrubPlayed.style.width = `${pct}%`;
      scrubThumb.style.left = `${pct}%`;
      timeReadout.textContent = `${Proto.formatDuration(video.currentTime || 0)} / ${Proto.formatDuration(dur)}`;

      if (dur > 0 && video.buffered.length > 0) {
        const bEnd = video.buffered.end(video.buffered.length - 1);
        scrubBuffered.style.width = `${Math.min(100, (bEnd / dur) * 100)}%`;
      }
      if (dur > 0 && abLoopA !== null) {
        const aPct = (abLoopA / dur) * 100;
        const bPct = abLoopB !== null ? (abLoopB / dur) * 100 : aPct + 0.5;
        scrubAb.style.display = 'block';
        scrubAb.style.left = `${aPct}%`;
        scrubAb.style.width = `${Math.max(0.5, bPct - aPct)}%`;
      }
    }

    function seekTo(targetSec) {
      const dur = video.duration;
      if (!Number.isFinite(dur) || dur <= 0) return;
      const clamped = Math.max(0, Math.min(dur, targetSec));
      if (!isVideoSeekable(video)) {
        pendingSeekTime = clamped;
        const pct = Math.min(100, (clamped / dur) * 100);
        scrubPlayed.style.width = `${pct}%`;
        scrubThumb.style.left = `${pct}%`;
        if (seekUpgradeInFlight) {
          showToast(`Buffering 4K to unlock seeking (${seekUpgradeProgress || '…'}) — will jump to ${Proto.formatDuration(clamped)}`);
        } else {
          showToast('Buffering 4K in background to unlock seeking…');
          upgradeDirectStreamToBlob(info, resolved, controller);
        }
        return;
      }
      pendingSeekTime = null;
      video.currentTime = clamped;
      updateProgressUI();
    }

    // Scrubbing interaction (throttled for smooth 4K keyframe decoding)
    let scrubbing = false;
    let wasPlayingBeforeScrub = false;
    let lastDragSeekAt = 0;
    let lastDragTarget = 0;

    function previewScrubTime(sec) {
      const dur = video.duration || 0;
      if (dur <= 0) return;
      const pct = Math.min(100, Math.max(0, (sec / dur) * 100));
      scrubPlayed.style.width = `${pct}%`;
      scrubThumb.style.left = `${pct}%`;
      timeReadout.textContent = `${Proto.formatDuration(sec)} / ${Proto.formatDuration(dur)}`;
    }

    function seekFromEvent(e, isFinal = false) {
      const rect = scrubRow.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const dur = video.duration;
      if (!Number.isFinite(dur) || dur <= 0) return;
      const target = Math.max(0, Math.min(dur, ratio * dur));
      lastDragTarget = target;

      if (!isVideoSeekable(video)) {
        if (isFinal) seekTo(target);
        else previewScrubTime(target);
        return;
      }

      previewScrubTime(target);

      if (isFinal) {
        pendingSeekTime = null;
        video.currentTime = target;
        updateProgressUI();
        return;
      }

      const now = performance.now();
      if (video.seeking || now - lastDragSeekAt < 120) return;
      lastDragSeekAt = now;
      if (typeof video.fastSeek === 'function') {
        try {
          video.fastSeek(target);
        } catch {
          video.currentTime = target;
        }
      } else {
        video.currentTime = target;
      }
    }

    function finishScrub(e) {
      if (!scrubbing) return;
      scrubbing = false;
      if (e && typeof e.clientX === 'number') {
        seekFromEvent(e, true);
      } else if (isVideoSeekable(video)) {
        video.currentTime = lastDragTarget;
        updateProgressUI();
      } else {
        seekTo(lastDragTarget);
      }
      if (wasPlayingBeforeScrub) {
        wasPlayingBeforeScrub = false;
        video.play().catch(() => {});
      }
    }

    scrubRow.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      scrubbing = true;
      wasPlayingBeforeScrub = !video.paused;
      if (wasPlayingBeforeScrub) video.pause();
      scrubRow.setPointerCapture(e.pointerId);
      lastDragSeekAt = 0;
      seekFromEvent(e, false);
    });
    scrubRow.addEventListener('pointermove', (e) => {
      if (scrubbing) seekFromEvent(e, false);
    });
    scrubRow.addEventListener('pointerup', finishScrub);
    scrubRow.addEventListener('pointercancel', finishScrub);

    video.addEventListener('click', () => (video.paused ? video.play().catch(() => {}) : video.pause()));
    video.addEventListener('dblclick', () => fsBtn.click());
    video.addEventListener('play', updatePlayIcon);
    video.addEventListener('pause', updatePlayIcon);
    video.addEventListener('loadedmetadata', () => {
      updateProgressUI();
      if (statsHudVisible) updateStatsHud(video, info, resolved, mp4Info);
      renderStatusPill(info);
    });
    video.addEventListener('timeupdate', () => {
      if (abLoopA !== null && abLoopB !== null && video.currentTime >= abLoopB) {
        video.currentTime = abLoopA;
      }
      updateProgressUI();
    });
    video.addEventListener('progress', updateProgressUI);
    video.addEventListener('error', () => {
      const errCode = video.error ? video.error.code : 'unknown';
      if (activeMode === 'web') {
        showToast('Instant 1080p stream unavailable — using Google player');
        showNativePlayer();
      } else if (currentWebStream) {
        showToast(`4K playback error (code ${errCode}) — falling back to ${currentWebStream.label}`);
        swapSource(currentWebStream.url, 'web', null, true);
      } else {
        showToast(`4K playback error (code ${errCode}) — switching to Google player`);
        showNativePlayer();
      }
    });

    // Auto-hide controls & top pill together on idle (cinema mode)
    function pokeControls() {
      overlay.classList.remove('gp4k-controls-hidden');
      if (activePill) activePill.classList.remove('gp4k-pill-hidden');
      if (hideControlsTimer) clearTimeout(hideControlsTimer);
      if (!video.paused) {
        hideControlsTimer = setTimeout(() => {
          overlay.classList.add('gp4k-controls-hidden');
          if (activePill && activeMode !== 'native') activePill.classList.add('gp4k-pill-hidden');
        }, 2600);
      }
    }
    overlay.addEventListener('pointermove', pokeControls);
    overlay.addEventListener('pointerleave', () => {
      if (!video.paused) {
        overlay.classList.add('gp4k-controls-hidden');
        if (activePill && activeMode !== 'native') activePill.classList.add('gp4k-pill-hidden');
      }
    });

    // Keyboard shortcuts when Unified Player is active
    keydownHandler = (e) => {
      if (activeMode === 'native') return;
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target && e.target.isContentEditable)) return;

      if (e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        video.paused ? video.play().catch(() => {}) : video.pause();
        pokeControls();
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        e.stopPropagation();
        fsBtn.click();
      } else if (e.key === 'p' || e.key === 'P') {
        e.preventDefault();
        pipBtn.click();
      } else if (e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        loopBtn.click();
      } else if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        statsBtn.click();
      } else if (e.key === ',') {
        e.preventDefault();
        stepBackBtn.click();
        pokeControls();
      } else if (e.key === '.') {
        e.preventDefault();
        stepFwdBtn.click();
        pokeControls();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        seekTo(video.currentTime - 5);
        pokeControls();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        seekTo(video.currentTime + 5);
        pokeControls();
      }
    };
    document.addEventListener('keydown', keydownHandler, true);

    document.body.appendChild(overlay);
    syncOverlayRect(overlay, iframe);
    activeResizeObserver = new ResizeObserver(() => syncOverlayRect(overlay, iframe));
    activeResizeObserver.observe(iframe);
    activeResizeHandler = () => syncOverlayRect(overlay, iframe);
    window.addEventListener('resize', activeResizeHandler, { passive: true });

    if (typeof video.requestVideoFrameCallback === 'function') {
      let lastVfcFrames = null;
      let lastVfcMediaTime = null;
      const onVfc = (_now, metadata) => {
        if (video !== activeMediaElement) return;
        const frames = metadata.presentedFrames;
        const mTime = metadata.mediaTime;
        if (lastVfcFrames !== null && lastVfcMediaTime !== null) {
          const dt = mTime - lastVfcMediaTime;
          if (dt >= 0.5 && dt <= 2.0 && frames > lastVfcFrames) {
            liveMeasuredFps = (frames - lastVfcFrames) / dt;
            lastVfcFrames = frames;
            lastVfcMediaTime = mTime;
          } else if (dt < 0 || dt > 2.0) {
            // Reset window after seek or long pause
            lastVfcFrames = frames;
            lastVfcMediaTime = mTime;
          }
        } else {
          lastVfcFrames = frames;
          lastVfcMediaTime = mTime;
        }
        activeVfcId = video.requestVideoFrameCallback(onVfc);
      };
      activeVfcId = video.requestVideoFrameCallback(onVfc);
    }

    activeStatsTimer = setInterval(() => {
      if (statsHudVisible) updateStatsHud(video, info, resolved, mp4Info);
    }, 1000);

    switchOverlayVisibility(true);
    pokeControls();
    return controller;
  }

  // ==================== 4K Video Streaming Flow ====================

  const SLAB_BYTES = 8 * 1024 * 1024; // 8 MB coalesced Blob slabs (low V8 heap, fast IPC)
  const PROGRESS_THROTTLE_MS = 150;

  async function streamToBlob(url, { signal, contentType, totalBytes = 0, onProbe, onProgress } = {}) {
    const res = await fetch(url, {
      method: 'GET',
      credentials: 'omit',
      signal
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const reader = res.body.getReader();
    const blobParts = [];
    let pending = [];
    let pendingBytes = 0;
    let probeChunks = [];
    let probeBytes = 0;
    let probed = false;
    let received = 0;
    let mp4Info = null;
    const t0 = performance.now();
    let lastUiTick = 0;

    function flushSlab() {
      if (pending.length === 0) return;
      blobParts.push(new Blob(pending));
      pending = [];
      pendingBytes = 0;
    }

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      pending.push(value);
      pendingBytes += value.byteLength;
      received += value.byteLength;

      if (!probed && probeBytes < 262144) {
        const take = Math.min(value.byteLength, 262144 - probeBytes);
        probeChunks.push(take === value.byteLength ? value : value.subarray(0, take));
        probeBytes += take;
        if (probeBytes >= 64) {
          const probe = new Uint8Array(probeBytes);
          let pos = 0;
          for (const c of probeChunks) {
            probe.set(c, pos);
            pos += c.byteLength;
          }
          mp4Info = Proto.detectMp4FastStart(probe);
          probed = true;
          probeChunks = null; // release immediately
          if (onProbe) onProbe(mp4Info);
        }
      }

      if (pendingBytes >= SLAB_BYTES) {
        flushSlab();
      }

      const now = performance.now();
      if (onProgress && now - lastUiTick >= PROGRESS_THROTTLE_MS) {
        lastUiTick = now;
        const elapsedSec = Math.max(0.1, (now - t0) / 1000);
        const speedBytes = received / elapsedSec;
        const speedMB = (speedBytes / (1024 * 1024)).toFixed(1);
        const etaSec = totalBytes > received ? Math.ceil((totalBytes - received) / speedBytes) : 0;
        const pct = totalBytes > 0 ? Math.min(100, (received / totalBytes) * 100) : 0;
        onProgress({ received, totalBytes, speedMB, etaSec, pct });
      }
    }

    flushSlab();
    if (onProgress) {
      const elapsedSec = Math.max(0.1, (performance.now() - t0) / 1000);
      const speedMB = (received / elapsedSec / (1024 * 1024)).toFixed(1);
      onProgress({ received, totalBytes: totalBytes || received, speedMB, etaSec: 0, pct: 100 });
    }

    const blob = new Blob(blobParts, { type: contentType || 'video/mp4' });
    blobParts.length = 0;
    return { blob, mp4Info };
  }

  async function startBackground4KUpgrade(info, controller) {
    if (!info || !info.baseUrl || !controller || seekUpgradeInFlight) return;
    if (activeBg4KBlobUrl) {
      controller.swapSource(activeBg4KBlobUrl, '4k', activeBg4KMp4Info, false);
      return;
    }

    if (activeAbortController) {
      try { activeAbortController.abort(); } catch {}
    }
    activeAbortController = new AbortController();
    const signal = activeAbortController.signal;

    seekUpgradeInFlight = true;
    bg4KProgressText = '0%';
    controller.setBgProgress('0%');

    let resolved = currentResolved;
    try {
      if (!resolved || !resolved.finalUrl) {
        resolved = await sendBg({ type: 'RESOLVE_ORIGINAL_URL', url: `${info.baseUrl}=dv` });
        if (!resolved || !resolved.ok) {
          throw new Error((resolved && resolved.error) || 'Failed to resolve redirect URL');
        }
        currentResolved = resolved;
      }

      const totalBytes = resolved.contentLength || info.fileSizeBytes || 0;
      const { blob, mp4Info } = await streamToBlob(resolved.finalUrl, {
        signal,
        contentType: resolved.contentType,
        totalBytes,
        onProgress: ({ received, totalBytes: tb, pct }) => {
          const pctLabel = tb > 0 ? `${pct.toFixed(0)}%` : Proto.formatBytes(received);
          seekUpgradeProgress = pctLabel;
          controller.setBgProgress(pctLabel);
        }
      });

      const blobUrl = URL.createObjectURL(blob);
      controller.upgradeToBlob(blobUrl, mp4Info);
    } catch (err) {
      seekUpgradeInFlight = false;
      seekUpgradeProgress = null;
      bg4KProgressText = '';
      controller.setBgProgress('');
      if (err && err.name === 'AbortError') return;
      showToast(`Background 4K load failed: ${err.message}`);
    }
  }

  async function upgradeDirectStreamToBlob(info, resolved, controller) {
    if (seekUpgradeInFlight || !resolved || !resolved.finalUrl || !controller) return;
    seekUpgradeInFlight = true;
    seekUpgradeProgress = '0%';
    controller.setSeekStatus('Unlocking seek 0%…');

    if (activeAbortController) {
      try { activeAbortController.abort(); } catch {}
    }
    activeAbortController = new AbortController();
    const signal = activeAbortController.signal;
    const totalBytes = resolved.contentLength || info.fileSizeBytes || 0;

    try {
      const { blob, mp4Info } = await streamToBlob(resolved.finalUrl, {
        signal,
        contentType: resolved.contentType,
        totalBytes,
        onProgress: ({ received, totalBytes: tb, pct }) => {
          const pctLabel = tb > 0 ? `${pct.toFixed(0)}%` : Proto.formatBytes(received);
          seekUpgradeProgress = pctLabel;
          controller.setSeekStatus(`Unlocking seek ${pctLabel}…`);
        }
      });

      const blobUrl = URL.createObjectURL(blob);
      controller.upgradeToBlob(blobUrl, mp4Info);
    } catch (err) {
      seekUpgradeInFlight = false;
      seekUpgradeProgress = null;
      if (err && err.name === 'AbortError') return;
      controller.setSeekStatus('');
      showToast(`Seek buffer failed: ${err.message}`);
    }
  }

  async function start4KStream(info, { directMode = false } = {}) {
    if (!info || !info.baseUrl) {
      showToast('Original video URL unavailable');
      return;
    }

    if (
      currentController &&
      currentController.mediaKey === info.mediaKey &&
      activeOverlay &&
      activeOverlay.isConnected &&
      (activeBlobUrl || seekUpgradeInFlight)
    ) {
      currentController.show();
      return;
    }

    if (activeAbortController) {
      try { activeAbortController.abort(); } catch {}
    }
    activeAbortController = new AbortController();
    const signal = activeAbortController.signal;
    seekUpgradeInFlight = false;
    seekUpgradeProgress = null;
    pendingSeekTime = null;

    renderStatusPill(info, { state: 'resolving', text: 'Resolving original 4K URL…' });

    let resolved;
    try {
      resolved = await sendBg({ type: 'RESOLVE_ORIGINAL_URL', url: `${info.baseUrl}=dv` });
      if (!resolved || !resolved.ok) {
        throw new Error((resolved && resolved.error) || 'Failed to resolve redirect URL');
      }
      currentResolved = resolved;
    } catch (err) {
      renderStatusPill(info, { state: 'error', text: err.message });
      return;
    }

    const iframe = await waitForVideoIframe(5000);
    if (!iframe) {
      renderStatusPill(info, { state: 'error', text: 'Video player iframe not found' });
      return;
    }

    // Stream via fetch() + 8 MB slabbed Blob parts with throttled progress updates
    const totalBytes = resolved.contentLength || info.fileSizeBytes || 0;
    let backgroundController = null;
    let progressFill = null;
    let progressText = null;

    if (directMode) {
      backgroundController = mountProVideoOverlay({ src: resolved.finalUrl, info, resolved, mp4Info: null, iframe });
      seekUpgradeInFlight = true;
      seekUpgradeProgress = '0%';
      backgroundController.setSeekStatus('Unlocking seek 0%…');
      showToast('Playing instantly — buffering 4K in background to unlock seeking…');
    } else {
      progressFill = el('div', { class: 'gp4k-progress-fill' });
      progressText = el('span', { class: 'gp4k-pill-meta', text: `0 MB / ${Proto.formatBytes(totalBytes)}` });

      renderStatusPill(info, {
        state: 'buffering',
        progressEl: el('div', { class: 'gp4k-progress-wrap' }, [
          el('div', { class: 'gp4k-progress-track' }, [progressFill]),
          progressText,
          el('button', {
            type: 'button',
            class: 'gp4k-btn gp4k-btn-danger',
            text: 'Cancel',
            onClick: () => {
              if (activeAbortController) activeAbortController.abort();
              renderStatusPill(info, { state: 'idle' });
            }
          })
        ])
      });
    }

    try {
      const { blob, mp4Info } = await streamToBlob(resolved.finalUrl, {
        signal,
        contentType: resolved.contentType,
        totalBytes,
        onProbe: (probedInfo) => {
          if (!backgroundController && settings.preferFastStartDirect && probedInfo.fastStart) {
            backgroundController = mountProVideoOverlay({ src: resolved.finalUrl, info, resolved, mp4Info: probedInfo, iframe });
            seekUpgradeInFlight = true;
            backgroundController.setSeekStatus('Unlocking seek…');
            showToast('Fast-start MP4 — playing now, unlocking seek in background…');
          }
        },
        onProgress: ({ received, totalBytes: tb, speedMB, etaSec, pct }) => {
          if (backgroundController) {
            const pctLabel = tb > 0 ? `${pct.toFixed(0)}%` : Proto.formatBytes(received);
            seekUpgradeProgress = pctLabel;
            backgroundController.setSeekStatus(`Unlocking seek ${pctLabel}…`);
          } else if (progressFill && progressText) {
            progressFill.style.width = `${pct.toFixed(1)}%`;
            progressText.textContent =
              `${Proto.formatBytes(received)} / ${Proto.formatBytes(tb)} • ${speedMB} MB/s` +
              (etaSec > 0 ? ` • ${etaSec}s left` : '');
          }
        }
      });

      const blobUrl = URL.createObjectURL(blob);

      if (backgroundController) {
        backgroundController.upgradeToBlob(blobUrl, mp4Info);
      } else {
        if (activeBlobUrl) {
          try { URL.revokeObjectURL(activeBlobUrl); } catch {}
        }
        activeBlobUrl = blobUrl;
        mountProVideoOverlay({ src: activeBlobUrl, info, resolved, mp4Info, iframe });
        showToast(`4K original ready (${Proto.formatBytes(blob.size)})`);
      }
    } catch (err) {
      seekUpgradeInFlight = false;
      seekUpgradeProgress = null;
      if (err && err.name === 'AbortError') return;
      if (backgroundController) {
        backgroundController.setSeekStatus('');
        showToast(`Seek buffer failed: ${err.message}`);
      } else {
        renderStatusPill(info, { state: 'error', text: `Stream failed: ${err.message}` });
      }
    }
  }

  // ==================== Status Pill Renderer (Video & Photo) ====================

  function renderStatusPill(info, opts = {}) {
    if (activePill) {
      activePill.remove();
      activePill = null;
    }
    if (!info) return;

    const pill = el('div', { class: 'gp4k-media-pill' });

    if (info.isVideo) {
      const origResLabel = getResolutionLabel(info.origWidth, info.origHeight);
      const isHigherThan1080 = Math.max(info.origWidth || 0, info.origHeight || 0) > 1920 || Math.min(info.origWidth || 0, info.origHeight || 0) > 1080;
      const unifiedActive = Boolean(activeOverlay && activeOverlay.isConnected && activeMode !== 'native');
      const webLabel = currentWebStream ? currentWebStream.label : '1080p';
      const badgeClass = activeMode === '4k' || (!unifiedActive && isHigherThan1080) ? 'gp4k-badge gp4k-badge-4k' : 'gp4k-badge';

      pill.appendChild(el('span', {
        class: badgeClass,
        text: activeMode === '4k'
          ? (currentHdrStreams && currentHdrStreams.isHdr ? `${origResLabel} HDR` : `${origResLabel} ORIGINAL`)
          : (unifiedActive ? webLabel : origResLabel)
      }));

      const metaParts = [];
      if (info.origWidth && info.origHeight) metaParts.push(`${info.origWidth}×${info.origHeight}`);
      if (info.fileSizeBytes) metaParts.push(Proto.formatBytes(info.fileSizeBytes));
      if (info.fileSizeBytes && info.durationMs) {
        metaParts.push(`~${Proto.formatBitrate(info.fileSizeBytes, info.durationMs)}`);
      }
      if (!unifiedActive && info.transcodedHeight && isHigherThan1080) {
        metaParts.push(`web: ${info.transcodedHeight}p`);
      }
      pill.appendChild(el('span', { class: 'gp4k-pill-meta', text: metaParts.join(' • ') }));

      if (opts.state === 'resolving') {
        pill.appendChild(el('span', { class: 'gp4k-badge gp4k-badge-warn', text: opts.text || 'Resolving…' }));
      } else if (opts.state === 'error') {
        pill.appendChild(el('span', { class: 'gp4k-badge gp4k-badge-err', text: opts.text || 'Error' }));
        pill.appendChild(el('button', {
          type: 'button',
          class: 'gp4k-btn gp4k-btn-primary',
          text: 'Retry',
          onClick: () => start4KStream(info)
        }));
      } else if (opts.state === 'buffering' && opts.progressEl) {
        pill.appendChild(opts.progressEl);
      } else {
        const hasLoadedOverlay = Boolean(
          currentController &&
          currentController.mediaKey === info.mediaKey &&
          activeOverlay &&
          activeOverlay.isConnected
        );

        if (unifiedActive) {
          pill.appendChild(el('button', {
            type: 'button',
            class: 'gp4k-btn',
            text: 'YT',
            title: 'Fallback to Google Photos native YouTube embed',
            onClick: () => currentController.hide()
          }));
        } else if (hasLoadedOverlay && activeMode === 'native') {
          pill.appendChild(el('button', {
            type: 'button',
            class: 'gp4k-btn gp4k-btn-primary',
            text: activeBg4KBlobUrl ? `Pro Player (${origResLabel} Cached)` : 'Pro Player',
            onClick: () => currentController.show()
          }));
        } else if (!isUsing4K) {
          pill.appendChild(el('button', {
            type: 'button',
            class: 'gp4k-btn gp4k-btn-primary',
            text: `Stream ${origResLabel} Original`,
            onClick: () => start4KStream(info)
          }));
          pill.appendChild(el('button', {
            type: 'button',
            class: 'gp4k-btn',
            text: 'Instant',
            title: 'Start playing immediately and unlock seeking in background',
            onClick: () => start4KStream(info, { directMode: true })
          }));
        }
        pill.appendChild(el('button', {
          type: 'button',
          class: 'gp4k-btn',
          title: 'Copy direct 4K URL for MPV / VLC',
          onClick: async () => {
            try {
              const res = currentResolved || await sendBg({ type: 'RESOLVE_ORIGINAL_URL', url: `${info.baseUrl}=dv` });
              if (!res || !res.ok) throw new Error(res?.error || 'Resolve failed');
              currentResolved = res;
              await navigator.clipboard.writeText(res.finalUrl);
              showToast('Copied direct original URL for MPV / VLC');
            } catch (err) {
              showToast(`Copy failed: ${err.message}`);
            }
          }
        }, [svgEl(ICONS.copy), 'MPV/VLC']));

        pill.appendChild(el('button', {
          type: 'button',
          class: 'gp4k-btn',
          title: 'Download bit-for-bit original video',
          onClick: () => triggerOriginalDownload(`${info.baseUrl}=dv`, info.exif?.filename || `${info.mediaKey}.mp4`)
        }, [svgEl(ICONS.download), 'Original']));
      }
    } else {
      // Photo pill
      const dims = info.origWidth && info.origHeight ? `${info.origWidth}×${info.origHeight}` : 'Photo';
      const mp = info.origWidth && info.origHeight ? `${((info.origWidth * info.origHeight) / 1e6).toFixed(1)} MP` : null;
      pill.appendChild(el('span', { class: 'gp4k-badge', text: 'FULL-RES' }));
      pill.appendChild(el('span', {
        class: 'gp4k-pill-meta',
        text: [dims, mp, info.fileSizeBytes ? Proto.formatBytes(info.fileSizeBytes) : null].filter(Boolean).join(' • ')
      }));

      pill.appendChild(el('button', {
        type: 'button',
        class: 'gp4k-btn gp4k-btn-primary',
        onClick: () => openPhotoLightbox(info)
      }, [svgEl(ICONS.zoomIn), 'View =s0']));

      if (info.exif) {
        pill.appendChild(el('button', {
          type: 'button',
          class: 'gp4k-btn',
          text: 'EXIF',
          onClick: () => toggleExifPanel(info)
        }));
      }

      pill.appendChild(el('button', {
        type: 'button',
        class: 'gp4k-btn',
        title: 'Download original photo (=d)',
        onClick: () => triggerOriginalDownload(`${info.baseUrl}=d`, info.exif?.filename || `${info.mediaKey}.jpg`)
      }, [svgEl(ICONS.download), 'Original']));
    }

    document.body.appendChild(pill);
    activePill = pill;
  }

  // ==================== Photo Full-Res Lightbox & EXIF ====================

  function toggleExifPanel(info) {
    if (activeExifPanel) {
      activeExifPanel.remove();
      activeExifPanel = null;
      return;
    }
    const ex = info.exif || {};
    const rows = [
      ['File', ex.filename || '—'],
      ['Dimensions', `${info.origWidth || '—'} × ${info.origHeight || '—'}`],
      ['Size', Proto.formatBytes(info.fileSizeBytes)],
      ['Camera', [ex.cameraMake, ex.cameraModel].filter(Boolean).join(' ') || '—'],
      ['Aperture', ex.aperture ? `ƒ/${ex.aperture}` : '—'],
      ['Shutter', ex.exposure ? (ex.exposure < 1 ? `1/${Math.round(1 / ex.exposure)}s` : `${ex.exposure}s`) : '—'],
      ['Focal', ex.focalLength ? `${ex.focalLength} mm` : '—'],
      ['ISO', ex.iso ? String(ex.iso) : '—'],
      ['Location', ex.locationName || '—']
    ];
    const panel = el('div', { class: 'gp4k-exif-panel' }, [
      el('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' } }, [
        el('strong', { text: 'Original EXIF' }),
        el('button', {
          type: 'button',
          class: 'gp4k-ctrl-btn',
          onClick: () => { panel.remove(); activeExifPanel = null; }
        }, [svgEl(ICONS.close)])
      ]),
      ...rows.map(([k, v]) => el('div', { class: 'gp4k-stats-row' }, [
        el('span', { class: 'gp4k-stats-key', text: k }),
        el('span', { class: 'gp4k-stats-val', text: v })
      ]))
    ]);
    document.body.appendChild(panel);
    activeExifPanel = panel;
  }

  function openPhotoLightbox(info) {
    if (activePhotoLightbox) activePhotoLightbox.remove();
    const fullUrl = `${info.baseUrl}=s0`;
    let scale = 1;
    let tx = 0;
    let ty = 0;
    let dragging = false;
    let startX = 0;
    let startY = 0;

    const img = el('img', {
      class: 'gp4k-photo-lightbox-img',
      src: fullUrl,
      alt: info.exif?.filename || 'Full resolution photo'
    });

    const zoomLabel = el('span', { class: 'gp4k-pill-meta', text: '100%' });

    function applyTransform() {
      img.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
      zoomLabel.textContent = `${Math.round(scale * 100)}%`;
    }

    function fitToScreen() {
      if (!img.naturalWidth || !img.naturalHeight) return;
      scale = Math.min(1, window.innerWidth / img.naturalWidth, window.innerHeight / img.naturalHeight);
      tx = 0;
      ty = 0;
      applyTransform();
    }

    img.addEventListener('load', fitToScreen);
    img.addEventListener('pointerdown', (e) => {
      dragging = true;
      startX = e.clientX - tx;
      startY = e.clientY - ty;
      img.classList.add('gp4k-dragging');
      img.setPointerCapture(e.pointerId);
    });
    img.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      tx = e.clientX - startX;
      ty = e.clientY - startY;
      applyTransform();
    });
    img.addEventListener('pointerup', () => {
      dragging = false;
      img.classList.remove('gp4k-dragging');
    });

    const bar = el('div', { class: 'gp4k-photo-lightbox-bar' }, [
      el('span', { class: 'gp4k-badge gp4k-badge-4k', text: '=s0 ORIGINAL' }),
      el('span', { class: 'gp4k-pill-meta', text: `${info.origWidth || '—'}×${info.origHeight || '—'}` }),
      zoomLabel,
      el('button', { type: 'button', class: 'gp4k-btn', text: 'Fit', onClick: fitToScreen }),
      el('button', { type: 'button', class: 'gp4k-btn', text: '1:1', onClick: () => { scale = 1; tx = 0; ty = 0; applyTransform(); } }),
      el('button', {
        type: 'button',
        class: 'gp4k-btn',
        onClick: () => triggerOriginalDownload(`${info.baseUrl}=d`, info.exif?.filename || `${info.mediaKey}.jpg`)
      }, [svgEl(ICONS.download), 'Save']),
      el('button', {
        type: 'button',
        class: 'gp4k-btn',
        onClick: () => { lightbox.remove(); activePhotoLightbox = null; }
      }, [svgEl(ICONS.close)])
    ]);

    const lightbox = el('div', { class: 'gp4k-photo-lightbox' }, [img, bar]);
    lightbox.addEventListener('wheel', (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      scale = Math.max(0.1, Math.min(8, scale * factor));
      applyTransform();
    }, { passive: false });

    lightbox.addEventListener('click', (e) => {
      if (e.target === lightbox) {
        lightbox.remove();
        activePhotoLightbox = null;
      }
    });

    document.body.appendChild(lightbox);
    activePhotoLightbox = lightbox;
  }

  // ==================== Media Page Handler ====================

  async function handleMediaPage(mediaKey) {
    cleanupPowerResults();
    cleanupFilterDock();
    cleanupMediaView();
    currentMediaKey = mediaKey;

    try {
      const info = await callPageBridge('FETCH_MEDIA_INFO', { mediaKey });
      if (currentMediaKey !== mediaKey) return; // navigated away
      currentInfo = info;
      renderStatusPill(info);

      if (info.isVideo) {
        const sdrStream = getBestWebStreamUrl(info);
        currentWebStream = sdrStream;
        currentHdrStreams = null;
        const is4KPlus = Math.max(info.origWidth || 0, info.origHeight || 0) > 1920 || Math.min(info.origWidth || 0, info.origHeight || 0) > 1080;
        const sizeMB = info.fileSizeBytes ? info.fileSizeBytes / (1024 * 1024) : 0;

        if (settings.useUnifiedPlayer !== false && (sdrStream || info.hbut)) {
          const [iframe, hdrStreams] = await Promise.all([
            waitForVideoIframe(5000),
            window.GP4KMseHdr && info.hbut
              ? window.GP4KMseHdr.fetchHdrManifest(info.baseUrl, info.hbut).catch(() => null)
              : Promise.resolve(null)
          ]);
          if (currentMediaKey !== mediaKey) return;

          if (iframe && (hdrStreams || sdrStream)) {
            const webStream = hdrStreams
              ? {
                  url: sdrStream ? sdrStream.url : null,
                  itag: hdrStreams.videoFormat.itag,
                  width: hdrStreams.width,
                  height: hdrStreams.height,
                  label: hdrStreams.label,
                  isHdr: Boolean(hdrStreams.isHdr),
                  transfer: hdrStreams.transfer
                }
              : sdrStream;
            currentWebStream = webStream;
            currentHdrStreams = hdrStreams || null;

            const controller = mountProVideoOverlay({
              initialSrc: hdrStreams ? null : sdrStream.url,
              initialMode: 'web',
              webStream,
              hdrStreams: hdrStreams || null,
              info,
              resolved: null,
              mp4Info: null,
              iframe
            });

            if (hdrStreams) {
              const fallbackToSdr = () => {
                destroyMseSession();
                if (sdrStream && sdrStream.url) {
                  currentHdrStreams = null;
                  currentWebStream = sdrStream;
                  controller.swapSource(sdrStream.url, 'web', null, true);
                  showToast('HDR stream fallback to 1080p SDR');
                }
              };
              window.GP4KMseHdr.createHdrMseSession(controller.video, hdrStreams, {
                onError: fallbackToSdr
              }).then((sess) => {
                if (currentMediaKey !== mediaKey || activeMode !== 'web') {
                  sess.destroy();
                  return;
                }
                activeMseSession = sess;
              }).catch(fallbackToSdr);
            }

            if (is4KPlus && settings.autoUpgrade4K && sizeMB > 0 && sizeMB <= settings.autoUpgradeMaxMB) {
              startBackground4KUpgrade(info, controller);
            }
            return;
          }
        }

        if (is4KPlus && settings.autoUpgrade4K && sizeMB > 0 && sizeMB <= settings.autoUpgradeMaxMB) {
          start4KStream(info);
        }
      }
    } catch (err) {
      if (currentMediaKey !== mediaKey) return;
      showToast(`4K+ metadata error: ${err.message}`);
    }
  }

  // ==================== SPA Router Watcher ====================

  async function onRouteChange() {
    if (location.href === currentUrl) return;
    currentUrl = location.href;
    closePopover();

    const mediaKey = extractMediaKey(location.pathname);
    if (mediaKey) {
      await handleMediaPage(mediaKey);
      return;
    }

    currentMediaKey = null;
    exitStuckFullscreen(false);
    cleanupMediaView();

    if (isGridRoute(location.pathname)) {
      const powerSpec = Proto.decodePowerQueryHash(location.hash);
      if (powerSpec) {
        lastAutoFilledSearchLabel = '';
        syncDockStateFromSpec(powerSpec);
        if (dockRefreshFn) dockRefreshFn();
        mountFilterDock();
        mountPowerResultsView(powerSpec, location.hash);
      } else if (location.pathname.startsWith('/search/')) {
        cleanupPowerResults();
        syncDockStateFromSearchUrl(location.pathname);
        mountFilterDock();
        if (dockRefreshFn) dockRefreshFn();
      } else {
        lastAutoFilledSearchLabel = '';
        cleanupPowerResults();
        mountFilterDock();
      }
    } else {
      cleanupPowerResults();
      cleanupFilterDock();
    }
  }

  async function init() {
    await loadSettings();

    // Keep settings live if changed from popup
    try {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'sync') return;
        for (const [k, v] of Object.entries(changes)) {
          settings[k] = v.newValue;
        }
        if ('showFilterBar' in changes) {
          if (settings.showFilterBar && isGridRoute(location.pathname)) mountFilterDock();
          else cleanupFilterDock();
        }
      });
    } catch {
      // ignore
    }

    document.addEventListener('click', (e) => {
      if (activePopover && !activePopover.parentElement?.contains(e.target)) {
        closePopover();
      }
    });

    document.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement && activeOverlay && activeIframe) {
        syncOverlayRect(activeOverlay, activeIframe);
      }
      setTimeout(() => exitStuckFullscreen(false), 150);
    });

    window.addEventListener('popstate', onRouteChange);
    if (window.navigation && typeof window.navigation.addEventListener === 'function') {
      window.navigation.addEventListener('currententrychange', () => setTimeout(onRouteChange, 0));
    }
    setInterval(() => {
      if (location.href !== currentUrl) onRouteChange();
    }, 450);

    onRouteChange();
  }

  init();
})();
