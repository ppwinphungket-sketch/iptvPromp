/* ==========================================================================
   Spatial Hybrid IPTV — Series Mode Controller (series.js)
   Handles library persistence, M3U import/export/restore, 40-ep ranges,
   Ctrl+K jump, HLS.js playback, Auto-Resume, Auto-Next, speed & Cinema Focus
   ========================================================================== */

(() => {
  'use strict';

  const STORAGE_KEY = 'spatial_hybrid_series';
  const RANGE_SIZE = 40;
  const RESUME_MIN_SECONDS = 5;
  const WATCHED_RATIO = 0.92;
  const SAVE_INTERVAL_MS = 2000;

  // Real playable public HLS test streams (CORS-enabled)
  const STREAM_POOL = [
    'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
    'https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8',
    'https://demo.unified-streaming.com/k8s/features/stable/video/tears-of-steel/tears-of-steel.ism/.m3u8',
    'https://test-streams.mux.dev/test_001/stream.m3u8',
  ];

  // Build episode list helper for realistic sample series
  function createSampleEpisodes(prefix, count, streamOffset, qualityLabel) {
    const episodes = [];
    for (let i = 1; i <= count; i++) {
      const url = STREAM_POOL[(i + streamOffset) % STREAM_POOL.length];
      episodes.push({
        id: `${prefix}-ep-${i}`,
        number: i,
        title: `ตอนที่ ${i} — บทที่ ${i}`,
        url,
        quality: qualityLabel,
      });
    }
    return episodes;
  }

  function createDefaultLibrary() {
    return [
      {
        id: 'sample-nebula-chronicles',
        title: 'Nebula Chronicles',
        poster: '',
        category: 'Sci-Fi',
        quality: '4K HDR',
        episodes: createSampleEpisodes('nebula', 52, 0, '4K HDR'),
      },
      {
        id: 'sample-crimson-horizon',
        title: 'Crimson Horizon',
        poster: '',
        category: 'Action Thriller',
        quality: '4K UHD',
        episodes: createSampleEpisodes('crimson', 48, 1, '4K UHD'),
      },
      {
        id: 'sample-jade-dynasty',
        title: 'มหากาพย์หุบเขาหยก',
        poster: '',
        category: 'Fantasy Drama',
        quality: 'FHD HDR',
        episodes: createSampleEpisodes('jade', 86, 2, 'FHD HDR'),
      },
      {
        id: 'sample-neon-detective',
        title: 'Neon Detective Tokyo',
        poster: '',
        category: 'Mystery Noir',
        quality: '4K HDR',
        episodes: createSampleEpisodes('neon', 42, 3, '4K HDR'),
      },
    ];
  }

  // =========================================================================
  // DOM References
  // =========================================================================

  const els = {
    appShell: document.getElementById('appShell'),
    seriesView: document.getElementById('seriesView'),
    libraryPanel: document.getElementById('libraryPanel'),
    seriesCount: document.getElementById('seriesCount'),
    seriesM3uInput: document.getElementById('seriesM3uInput'),
    seriesUrlBtn: document.getElementById('seriesUrlBtn'),
    seriesUrlBar: document.getElementById('seriesUrlBar'),
    seriesUrlInput: document.getElementById('seriesUrlInput'),
    seriesUrlLoadBtn: document.getElementById('seriesUrlLoadBtn'),
    seriesUrlCancelBtn: document.getElementById('seriesUrlCancelBtn'),
    seriesManageBtn: document.getElementById('seriesManageBtn'),
    seriesManageBar: document.getElementById('seriesManageBar'),
    seriesExportBtn: document.getElementById('seriesExportBtn'),
    seriesRestoreInput: document.getElementById('seriesRestoreInput'),
    seriesClearAllBtn: document.getElementById('seriesClearAllBtn'),
    seriesSearchInput: document.getElementById('seriesSearchInput'),
    seriesSearchClearBtn: document.getElementById('seriesSearchClearBtn'),
    seriesShelf: document.getElementById('seriesShelf'),
    seriesShelfEmpty: document.getElementById('seriesShelfEmpty'),

    toggleLibraryBtn: document.getElementById('toggleLibraryBtn'),
    currentEpisodeNumber: document.getElementById('currentEpisodeNumber'),
    qualityBadge: document.getElementById('qualityBadge'),
    currentEpisodeTitle: document.getElementById('currentEpisodeTitle'),
    cinemaFocusBtn: document.getElementById('cinemaFocusBtn'),
    seriesClock: document.getElementById('seriesClock'),

    seriesPlayerFrame: document.getElementById('seriesPlayerFrame'),
    seriesVideo: document.getElementById('seriesVideo'),
    seriesLoading: document.getElementById('seriesLoading'),
    seriesErrorBanner: document.getElementById('seriesErrorBanner'),

    prevEpisodeBtn: document.getElementById('prevEpisodeBtn'),
    seriesPlayPauseBtn: document.getElementById('seriesPlayPauseBtn'),
    nextEpisodeBtn: document.getElementById('nextEpisodeBtn'),
    seriesSpeedSelect: document.getElementById('seriesSpeedSelect'),
    seriesAspectSelect: document.getElementById('seriesAspectSelect'),
    seriesFullscreenBtn: document.getElementById('seriesFullscreenBtn'),

    seriesCurrentTime: document.getElementById('seriesCurrentTime'),
    seriesDuration: document.getElementById('seriesDuration'),
    seriesBufferedFill: document.getElementById('seriesBufferedFill'),
    seriesPlayedFill: document.getElementById('seriesPlayedFill'),
    seriesProgressBar: document.getElementById('seriesProgressBar'),
    autoNextBtn: document.getElementById('autoNextBtn'),

    pinnedPoster: document.getElementById('pinnedPoster'),
    pinnedPosterFallback: document.getElementById('pinnedPosterFallback'),
    pinnedTitle: document.getElementById('pinnedTitle'),
    pinnedMeta: document.getElementById('pinnedMeta'),
    pinnedProgressFill: document.getElementById('pinnedProgressFill'),
    pinnedProgressText: document.getElementById('pinnedProgressText'),
    rangeTabs: document.getElementById('rangeTabs'),
    jumpForm: document.getElementById('jumpForm'),
    jumpInput: document.getElementById('jumpInput'),
    episodeGrid: document.getElementById('episodeGrid'),

    seriesCardTemplate: document.getElementById('seriesCardTemplate'),
    episodeBtnTemplate: document.getElementById('episodeBtnTemplate'),
  };

  if (!els.seriesView || !els.seriesVideo) {
    return;
  }

  // =========================================================================
  // Application State
  // =========================================================================

  let state = {
    library: [],
    activeSeriesId: null,
    activeEpisodeId: null,
    activeRangeIndex: 0,
    progress: {}, // { [episodeKey]: { time, duration, watched, updatedAt } }
    autoNext: true,
    playbackRate: 1,
    aspectRatio: 'contain',
    searchQuery: '',
    manageMode: false,
    libraryCollapsed: false,
  };

  let hlsInstance = null;
  let lastProgressSave = 0;
  let isSeeking = false;
  let toastTimer = null;
  let pendingResumeTime = 0;

  // =========================================================================
  // Security & Formatting Helpers
  // =========================================================================

  function isSafeUrl(raw) {
    if (!raw || typeof raw !== 'string') return false;
    try {
      const parsed = new URL(raw.trim(), window.location.href);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }

  function stripExtension(filename) {
    return String(filename || 'ซีรีส์นำเข้า')
      .replace(/\.(m3u8?|txt|json)$/i, '')
      .replace(/[_]+/g, ' ')
      .trim() || 'ซีรีส์นำเข้า';
  }

  function makeId(prefix) {
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
    const total = Math.floor(seconds);
    const hrs = Math.floor(total / 3600);
    const mins = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    const mm = String(mins).padStart(2, '0');
    const ss = String(secs).padStart(2, '0');
    return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
  }

  function getEpisodeProgressKey(episode) {
    return episode ? (episode.id || episode.url) : '';
  }

  function escapeM3uAttr(value) {
    return String(value || '').replace(/"/g, "'").replace(/\r?\n/g, ' ').trim();
  }

  // Lightweight floating glass toast notification
  function showToast(message) {
    let toast = document.getElementById('seriesToast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'seriesToast';
      toast.className = 'glass-pill';
      toast.setAttribute('role', 'status');
      toast.setAttribute('aria-live', 'polite');
      toast.style.cssText = [
        'position:fixed',
        'left:50%',
        'bottom:24px',
        'transform:translateX(-50%)',
        'z-index:9999',
        'padding:10px 18px',
        'font-size:13px',
        'font-weight:600',
        'color:#f1f5f9',
        'pointer-events:none',
        'opacity:0',
        'transition:opacity 220ms ease',
      ].join(';');
      document.body.appendChild(toast);
    }

    toast.textContent = message;
    toast.style.opacity = '1';
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toast.style.opacity = '0';
    }, 2600);
  }

  // Accessible in-app glass confirmation modal (replaces window.confirm)
  function confirmAction({ title, message, confirmLabel = 'ยืนยัน', danger = true }) {
    return new Promise((resolve) => {
      const dialog = document.createElement('dialog');
      dialog.className = 'glass-panel';
      dialog.setAttribute('aria-modal', 'true');
      dialog.style.cssText = [
        'margin:auto',
        'max-width:400px',
        'width:calc(100% - 32px)',
        'padding:22px',
        'color:#f1f5f9',
        'background:rgba(14,20,40,0.92)',
        'backdrop-filter:blur(28px) saturate(160%)',
        'border:1px solid rgba(56,189,248,0.4)',
        'border-radius:22px',
      ].join(';');

      const heading = document.createElement('h3');
      heading.textContent = title;
      heading.style.cssText = 'margin:0 0 8px;font-size:17px;font-weight:700;';

      const body = document.createElement('p');
      body.textContent = message;
      body.style.cssText = 'margin:0 0 20px;font-size:13.5px;color:rgba(226,232,240,0.8);line-height:1.5;';

      const actions = document.createElement('div');
      actions.style.cssText = 'display:flex;justify-content:flex-end;gap:10px;';

      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'action-btn';
      cancelBtn.textContent = 'ยกเลิก';

      const okBtn = document.createElement('button');
      okBtn.type = 'button';
      okBtn.className = danger ? 'action-btn action-btn-danger' : 'action-btn action-btn-primary';
      okBtn.textContent = confirmLabel;

      actions.append(cancelBtn, okBtn);
      dialog.append(heading, body, actions);
      document.body.appendChild(dialog);

      let settled = false;
      const finish = (result) => {
        if (settled) return;
        settled = true;
        if (dialog.open) dialog.close();
        dialog.remove();
        resolve(result);
      };

      cancelBtn.addEventListener('click', () => finish(false));
      okBtn.addEventListener('click', () => finish(true));
      dialog.addEventListener('cancel', (e) => {
        e.preventDefault();
        finish(false);
      });
      dialog.addEventListener('click', (e) => {
        if (e.target === dialog) finish(false);
      });

      if (typeof dialog.showModal === 'function') {
        dialog.showModal();
      } else {
        dialog.setAttribute('open', '');
      }
      cancelBtn.focus();
    });
  }

  // =========================================================================
  // Persistence (localStorage: spatial_hybrid_series)
  // =========================================================================

  function loadState() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.library)) {
          state.library = parsed.library;
          state.activeSeriesId = parsed.activeSeriesId || null;
          state.activeEpisodeId = parsed.activeEpisodeId || null;
          state.progress = parsed.progress && typeof parsed.progress === 'object' ? parsed.progress : {};
          state.autoNext = typeof parsed.autoNext === 'boolean' ? parsed.autoNext : true;
          state.playbackRate = Number.isFinite(parsed.playbackRate) ? parsed.playbackRate : 1;
          state.aspectRatio = typeof parsed.aspectRatio === 'string' ? parsed.aspectRatio : 'contain';
          return;
        }
      }
    } catch {
      // Fallback to default library if corrupted
    }

    state.library = createDefaultLibrary();
    if (state.library.length > 0) {
      state.activeSeriesId = state.library[0].id;
      state.activeEpisodeId = state.library[0].episodes[0]?.id || null;
    }
    saveState();
  }

  function saveState() {
    try {
      const payload = {
        library: state.library,
        activeSeriesId: state.activeSeriesId,
        activeEpisodeId: state.activeEpisodeId,
        progress: state.progress,
        autoNext: state.autoNext,
        playbackRate: state.playbackRate,
        aspectRatio: state.aspectRatio,
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (err) {
      showToast('บันทึกข้อมูลลงเครื่องไม่สำเร็จ (พื้นที่เต็ม)');
    }
  }

  // =========================================================================
  // M3U Parser & Exporter
  // =========================================================================

  function parseExtinfAttributes(extinfLine) {
    const attrs = {};
    const regex = /([a-zA-Z0-9_-]+)\s*=\s*"([^"]*)"/g;
    let match;
    while ((match = regex.exec(extinfLine)) !== null) {
      attrs[match[1].toLowerCase()] = match[2].trim();
    }
    const commaIdx = extinfLine.lastIndexOf(',');
    const displayTitle = commaIdx >= 0 ? extinfLine.slice(commaIdx + 1).trim() : '';
    return { attrs, displayTitle };
  }

  function parseM3uText(text, fallbackGroupName) {
    const lines = String(text || '').split(/\r?\n/);
    const entries = [];
    let currentMeta = null;

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;

      if (line.startsWith('#EXTINF')) {
        currentMeta = parseExtinfAttributes(line);
      } else if (line.startsWith('#')) {
        continue;
      } else if (isSafeUrl(line)) {
        const groupTitle = currentMeta?.attrs['group-title']?.trim() || fallbackGroupName;
        const logo = currentMeta?.attrs['tvg-logo']?.trim() || '';
        const title = currentMeta?.displayTitle || '';
        entries.push({
          groupTitle: groupTitle || fallbackGroupName || 'ซีรีส์นำเข้า',
          logo: isSafeUrl(logo) ? logo : '',
          title,
          url: line,
        });
        currentMeta = null;
      }
    }

    return entries;
  }

  function appendEntriesToLibrary(entries, defaultSeriesTitle) {
    if (!entries.length) {
      return { addedSeries: 0, addedEpisodes: 0, skippedDuplicates: 0 };
    }

    const existingUrls = new Set();
    const seriesByTitle = new Map();

    for (const series of state.library) {
      seriesByTitle.set(series.title.toLowerCase(), series);
      for (const ep of series.episodes) {
        if (ep.url) existingUrls.add(ep.url.trim());
      }
    }

    let addedSeries = 0;
    let addedEpisodes = 0;
    let skippedDuplicates = 0;

    for (const entry of entries) {
      const cleanUrl = entry.url.trim();
      if (existingUrls.has(cleanUrl)) {
        skippedDuplicates++;
        continue;
      }

      const seriesName = (entry.groupTitle || defaultSeriesTitle || 'ซีรีส์นำเข้า').trim();
      const seriesKey = seriesName.toLowerCase();
      let series = seriesByTitle.get(seriesKey);

      if (!series) {
        series = {
          id: makeId('series'),
          title: seriesName,
          poster: entry.logo || '',
          category: 'M3U Imported',
          quality: 'HD',
          episodes: [],
        };
        state.library.push(series);
        seriesByTitle.set(seriesKey, series);
        addedSeries++;
      } else if (!series.poster && entry.logo) {
        series.poster = entry.logo;
      }

      const nextNum = series.episodes.length + 1;
      series.episodes.push({
        id: makeId('ep'),
        number: nextNum,
        title: entry.title || `ตอนที่ ${nextNum}`,
        url: cleanUrl,
        quality: detectQuality(entry.title, cleanUrl),
      });

      existingUrls.add(cleanUrl);
      addedEpisodes++;
    }

    return { addedSeries, addedEpisodes, skippedDuplicates };
  }

  function detectQuality(title, url) {
    const sample = `${title || ''} ${url || ''}`.toUpperCase();
    if (sample.includes('4K') || sample.includes('2160')) return '4K HDR';
    if (sample.includes('1080') || sample.includes('FHD')) return 'FHD';
    if (sample.includes('720') || sample.includes('HD')) return 'HD';
    return 'HD';
  }

  function buildLibraryM3u() {
    const lines = ['#EXTM3U'];
    for (const series of state.library) {
      const group = escapeM3uAttr(series.title);
      const logo = escapeM3uAttr(series.poster);
      for (const ep of series.episodes) {
        const title = (ep.title || `EP ${ep.number}`).replace(/\r?\n/g, ' ').trim();
        const logoPart = logo ? ` tvg-logo="${logo}"` : '';
        lines.push(`#EXTINF:-1${logoPart} group-title="${group}",${title}`);
        lines.push(ep.url);
      }
    }
    return lines.join('\n') + '\n';
  }

  function exportLibraryAsM3u() {
    if (!state.library.length) {
      showToast('ไม่มีซีรีส์ให้สำรองข้อมูล');
      return;
    }
    const content = buildLibraryM3u();
    const blob = new Blob([content], { type: 'audio/x-mpegurl;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const stamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `spatial-series-backup-${stamp}.m3u`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast(`สำรองข้อมูล ${state.library.length} เรื่องเป็นไฟล์ .m3u เรียบร้อย`);
  }

  // =========================================================================
  // Lookup Helpers
  // =========================================================================

  function getActiveSeries() {
    return state.library.find((s) => s.id === state.activeSeriesId) || null;
  }

  function getActiveEpisode() {
    const series = getActiveSeries();
    if (!series) return null;
    return series.episodes.find((ep) => ep.id === state.activeEpisodeId) || null;
  }

  function getFilteredLibrary() {
    const q = state.searchQuery.trim().toLowerCase();
    if (!q) return state.library;
    return state.library.filter((s) => {
      return (
        s.title.toLowerCase().includes(q) ||
        (s.category && s.category.toLowerCase().includes(q))
      );
    });
  }

  function getEpisodeStatus(episode) {
    if (!episode) return 'unwatched';
    if (episode.id === state.activeEpisodeId) return 'playing';
    const record = state.progress[getEpisodeProgressKey(episode)];
    if (!record) return 'unwatched';
    if (record.watched) return 'watched';
    if (record.time >= RESUME_MIN_SECONDS) return 'in-progress';
    return 'unwatched';
  }

  function getSeriesWatchedCount(series) {
    if (!series) return 0;
    let count = 0;
    for (const ep of series.episodes) {
      if (state.progress[getEpisodeProgressKey(ep)]?.watched) count++;
    }
    return count;
  }

  // =========================================================================
  // Rendering
  // =========================================================================

  function renderAll() {
    renderLibraryShelf();
    renderPinnedSeriesCard();
    renderRangeTabs();
    renderEpisodeGrid();
    syncControlsState();
  }

  function renderLibraryShelf() {
    const total = state.library.length;
    if (els.seriesCount) {
      els.seriesCount.textContent = `${total} เรื่อง`;
    }

    const items = getFilteredLibrary();
    els.seriesShelf.innerHTML = '';

    if (!items.length) {
      const empty = els.seriesShelfEmpty
        ? els.seriesShelfEmpty.cloneNode(true)
        : document.createElement('div');
      empty.hidden = false;
      empty.className = 'empty-state';
      if (total > 0 && state.searchQuery.trim()) {
        empty.innerHTML = '';
        const p = document.createElement('p');
        p.textContent = 'ไม่พบซีรีส์ที่ค้นหา';
        const small = document.createElement('small');
        small.textContent = 'ลองเปลี่ยนคำค้นหาหรือล้างช่องค้นหา';
        empty.append(p, small);
      }
      els.seriesShelf.appendChild(empty);
      return;
    }

    const frag = document.createDocumentFragment();

    for (const series of items) {
      const card = buildSeriesCard(series);
      frag.appendChild(card);
    }

    els.seriesShelf.appendChild(frag);
  }

  const SERIES_THEMES = [
    {
      bg: 'radial-gradient(circle at 24% 18%, rgba(56,189,248,0.72), rgba(79,70,229,0.56) 54%, rgba(12,18,44,0.92) 100%)',
      glow: 'rgba(56, 189, 248, 0.5)',
    },
    {
      bg: 'radial-gradient(circle at 24% 18%, rgba(244,114,182,0.68), rgba(168,85,247,0.58) 54%, rgba(20,12,44,0.92) 100%)',
      glow: 'rgba(168, 85, 247, 0.5)',
    },
    {
      bg: 'radial-gradient(circle at 24% 18%, rgba(52,211,153,0.68), rgba(14,165,233,0.56) 54%, rgba(8,26,38,0.92) 100%)',
      glow: 'rgba(52, 211, 153, 0.48)',
    },
    {
      bg: 'radial-gradient(circle at 24% 18%, rgba(251,191,36,0.68), rgba(249,115,22,0.52) 54%, rgba(36,16,32,0.92) 100%)',
      glow: 'rgba(251, 191, 36, 0.48)',
    },
    {
      bg: 'radial-gradient(circle at 24% 18%, rgba(34,211,238,0.68), rgba(168,85,247,0.56) 54%, rgba(14,18,48,0.92) 100%)',
      glow: 'rgba(34, 211, 238, 0.48)',
    },
  ];

  function getSeriesTheme(title) {
    let hash = 0;
    const str = String(title || '');
    for (let i = 0; i < str.length; i++) {
      hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
    }
    return SERIES_THEMES[hash % SERIES_THEMES.length];
  }

  function getSeriesInitials(title) {
    const clean = String(title || 'SR')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .trim();
    if (!clean) return 'SR';
    const words = clean.split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
      return (Array.from(words[0])[0] + Array.from(words[1])[0]).toUpperCase();
    }
    return Array.from(words[0]).slice(0, 2).join('').toUpperCase();
  }

  function populateEmblemFallback(container, series) {
    container.innerHTML = '';
    const gem = document.createElement('span');
    gem.className = 'poster-emblem-gem';
    gem.textContent = getSeriesInitials(series?.title);
    container.appendChild(gem);

    if (series?.category || series?.quality) {
      const tag = document.createElement('span');
      tag.className = 'poster-emblem-tag';
      tag.textContent = series.category || series.quality;
      container.appendChild(tag);
    }
  }

  function buildSeriesCard(series) {
    // Use div wrapper inside button-like semantics so nested delete button is valid HTML
    const theme = getSeriesTheme(series.title);
    const wrapper = document.createElement('div');
    wrapper.className = 'series-card';
    wrapper.setAttribute('role', 'listitem');
    wrapper.tabIndex = 0;
    wrapper.dataset.seriesId = series.id;
    wrapper.style.setProperty('--series-bg', theme.bg);
    wrapper.style.setProperty('--series-glow', theme.glow);

    if (series.id === state.activeSeriesId) {
      wrapper.classList.add('is-active');
      wrapper.setAttribute('aria-current', 'true');
    }

    const posterWrap = document.createElement('span');
    posterWrap.className = 'series-card-poster-wrap';

    const fallback = document.createElement('span');
    fallback.className = 'series-card-fallback';
    fallback.setAttribute('aria-hidden', 'true');
    populateEmblemFallback(fallback, series);
    posterWrap.appendChild(fallback);

    if (series.poster && isSafeUrl(series.poster)) {
      const img = document.createElement('img');
      img.className = 'series-card-poster';
      img.src = series.poster;
      img.alt = series.title;
      img.loading = 'lazy';
      img.addEventListener('load', () => {
        fallback.hidden = true;
      });
      img.addEventListener('error', () => {
        img.remove();
        fallback.hidden = false;
      });
      posterWrap.appendChild(img);
    }

    // Delete button (🗑️) top-right
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'series-card-delete';
    delBtn.title = `ลบเรื่อง ${series.title}`;
    delBtn.setAttribute('aria-label', `ลบเรื่อง ${series.title}`);
    delBtn.textContent = '🗑️';
    delBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      handleDeleteSeries(series.id);
    });

    const body = document.createElement('span');
    body.className = 'series-card-body';

    const titleEl = document.createElement('strong');
    titleEl.className = 'series-card-title';
    titleEl.textContent = series.title;

    const watched = getSeriesWatchedCount(series);
    const metaEl = document.createElement('span');
    metaEl.className = 'series-card-meta';
    metaEl.textContent = watched > 0
      ? `${series.episodes.length} ตอน · ดูแล้ว ${watched}`
      : `${series.episodes.length} ตอน`;

    body.append(titleEl, metaEl);
    wrapper.append(posterWrap, delBtn, body);

    wrapper.addEventListener('click', () => selectSeries(series.id));
    wrapper.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        selectSeries(series.id);
      }
    });

    return wrapper;
  }

  function renderPinnedSeriesCard() {
    const series = getActiveSeries();
    if (!series) {
      els.pinnedTitle.textContent = 'ยังไม่ได้เลือกเรื่อง';
      els.pinnedMeta.textContent = 'เลือกเรื่องจากคลังซีรีส์ด้านซ้าย';
      els.pinnedProgressFill.style.width = '0%';
      els.pinnedProgressText.textContent = '0 / 0 ตอน';
      els.pinnedPoster.hidden = true;
      els.pinnedPoster.removeAttribute('src');
      els.pinnedPosterFallback.hidden = false;
      return;
    }

    els.pinnedTitle.textContent = series.title;
    const total = series.episodes.length;
    const watched = getSeriesWatchedCount(series);
    const pct = total > 0 ? Math.round((watched / total) * 100) : 0;

    els.pinnedMeta.textContent = [series.category || 'Series', series.quality || 'HD', `${total} ตอน`]
      .filter(Boolean)
      .join(' · ');
    els.pinnedProgressFill.style.width = `${pct}%`;
    els.pinnedProgressText.textContent = `${watched} / ${total} ตอน (${pct}%)`;

    const theme = getSeriesTheme(series.title);
    const pinnedCard = els.pinnedPosterFallback.closest('.pinned-series-card');
    if (pinnedCard) {
      pinnedCard.style.setProperty('--series-bg', theme.bg);
      pinnedCard.style.setProperty('--series-glow', theme.glow);
    }
    populateEmblemFallback(els.pinnedPosterFallback, series);

    if (series.poster && isSafeUrl(series.poster)) {
      els.pinnedPoster.hidden = false;
      els.pinnedPosterFallback.hidden = true;
      els.pinnedPoster.src = series.poster;
      els.pinnedPoster.alt = `โปสเตอร์ ${series.title}`;
      els.pinnedPoster.onerror = () => {
        els.pinnedPoster.hidden = true;
        els.pinnedPosterFallback.hidden = false;
      };
    } else {
      els.pinnedPoster.hidden = true;
      els.pinnedPoster.removeAttribute('src');
      els.pinnedPosterFallback.hidden = false;
    }
  }

  function renderRangeTabs() {
    const series = getActiveSeries();
    els.rangeTabs.innerHTML = '';

    if (!series || !series.episodes.length) return;

    const total = series.episodes.length;
    const rangeCount = Math.ceil(total / RANGE_SIZE);

    if (state.activeRangeIndex >= rangeCount) {
      state.activeRangeIndex = 0;
    }

    const frag = document.createDocumentFragment();
    for (let i = 0; i < rangeCount; i++) {
      const start = i * RANGE_SIZE + 1;
      const end = Math.min((i + 1) * RANGE_SIZE, total);
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.className = 'range-tab';
      tab.setAttribute('role', 'tab');
      tab.textContent = `EP ${start}-${end}`;
      const isActive = i === state.activeRangeIndex;
      tab.classList.toggle('is-active', isActive);
      tab.setAttribute('aria-selected', String(isActive));

      tab.addEventListener('click', () => {
        state.activeRangeIndex = i;
        renderRangeTabs();
        renderEpisodeGrid();
      });

      frag.appendChild(tab);
    }

    els.rangeTabs.appendChild(frag);
  }

  function renderEpisodeGrid() {
    const series = getActiveSeries();
    els.episodeGrid.innerHTML = '';

    if (!series || !series.episodes.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      const p = document.createElement('p');
      p.textContent = 'ยังไม่มีรายการตอน';
      empty.appendChild(p);
      els.episodeGrid.appendChild(empty);
      return;
    }

    const startIdx = state.activeRangeIndex * RANGE_SIZE;
    const slice = series.episodes.slice(startIdx, startIdx + RANGE_SIZE);
    const frag = document.createDocumentFragment();

    for (const ep of slice) {
      let btn;
      if (els.episodeBtnTemplate?.content?.firstElementChild) {
        btn = els.episodeBtnTemplate.content.firstElementChild.cloneNode(true);
      } else {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'episode-btn ep-btn';
        btn.setAttribute('role', 'listitem');
        const dot = document.createElement('span');
        dot.className = 'episode-btn-dot';
        const num = document.createElement('span');
        num.className = 'episode-btn-num';
        btn.append(dot, num);
      }

      btn.dataset.episodeId = ep.id;
      btn.dataset.episodeNumber = String(ep.number);
      btn.title = ep.title || `ตอนที่ ${ep.number}`;

      const numEl = btn.querySelector('.episode-btn-num');
      if (numEl) numEl.textContent = String(ep.number);

      const status = getEpisodeStatus(ep);
      btn.classList.remove('is-playing', 'is-watched', 'is-in-progress');
      btn.removeAttribute('data-status');

      if (status === 'playing') {
        btn.classList.add('is-playing');
        btn.dataset.status = 'playing';
      } else if (status === 'watched') {
        btn.classList.add('is-watched');
        btn.dataset.status = 'watched';
      } else if (status === 'in-progress') {
        btn.classList.add('is-in-progress');
        btn.dataset.status = 'in-progress';
      }

      btn.addEventListener('click', () => playEpisode(series.id, ep.id, { autoplay: true }));
      frag.appendChild(btn);
    }

    els.episodeGrid.appendChild(frag);
  }

  function updateEpisodeHeader(series, episode) {
    if (!series || !episode) {
      els.currentEpisodeNumber.textContent = 'EP —';
      els.currentEpisodeTitle.textContent = 'เลือกซีรีส์และตอนเพื่อเริ่มรับชม';
      els.qualityBadge.textContent = '4K HDR';
      return;
    }

    els.currentEpisodeNumber.textContent = `EP ${episode.number}`;
    els.currentEpisodeTitle.textContent = `${series.title} · ${episode.title || `ตอนที่ ${episode.number}`}`;
    els.qualityBadge.textContent = episode.quality || series.quality || 'HD';
  }

  function syncControlsState() {
    els.autoNextBtn.classList.toggle('is-active', state.autoNext);
    els.autoNextBtn.setAttribute('aria-checked', String(state.autoNext));
    els.seriesSpeedSelect.value = String(state.playbackRate);
    els.seriesVideo.playbackRate = state.playbackRate;
    els.seriesAspectSelect.value = state.aspectRatio;
    els.seriesPlayerFrame.dataset.aspect = state.aspectRatio;
  }

  // =========================================================================
  // Playback Engine (HLS.js + Auto-Resume + Auto-Next)
  // =========================================================================

  function destroyHls() {
    if (hlsInstance) {
      hlsInstance.destroy();
      hlsInstance = null;
    }
  }

  function setLoading(isLoading) {
    els.seriesLoading.hidden = !isLoading;
  }

  function setError(message) {
    if (!message) {
      els.seriesErrorBanner.hidden = true;
      els.seriesErrorBanner.textContent = '';
    } else {
      els.seriesErrorBanner.textContent = message;
      els.seriesErrorBanner.hidden = false;
    }
  }

  function saveCurrentEpisodeProgress(force = false) {
    const episode = getActiveEpisode();
    if (!episode) return;

    const now = Date.now();
    if (!force && now - lastProgressSave < SAVE_INTERVAL_MS) return;
    lastProgressSave = now;

    const video = els.seriesVideo;
    const duration = video.duration;
    const current = video.currentTime;
    if (!Number.isFinite(current) || current < 1) return;

    const key = getEpisodeProgressKey(episode);
    const existing = state.progress[key] || {};
    const hasDuration = Number.isFinite(duration) && duration > 0;
    const isWatched = Boolean(existing.watched) || (hasDuration && current / duration >= WATCHED_RATIO);

    state.progress[key] = {
      time: isWatched ? 0 : current,
      duration: hasDuration ? duration : (existing.duration || 0),
      watched: isWatched,
      updatedAt: now,
    };

    saveState();
  }

  function selectSeries(seriesId) {
    const series = state.library.find((s) => s.id === seriesId);
    if (!series) return;

    saveCurrentEpisodeProgress(true);
    state.activeSeriesId = series.id;

    // Resume last watched/in-progress episode of this series, or default to EP 1
    let targetEp = series.episodes[0] || null;
    let latestTime = -1;
    for (const ep of series.episodes) {
      const rec = state.progress[getEpisodeProgressKey(ep)];
      if (rec && rec.updatedAt > latestTime) {
        latestTime = rec.updatedAt;
        targetEp = ep;
      }
    }

    if (targetEp) {
      const idx = series.episodes.indexOf(targetEp);
      state.activeRangeIndex = Math.floor(Math.max(0, idx) / RANGE_SIZE);
      playEpisode(series.id, targetEp.id, { autoplay: false });
    } else {
      state.activeEpisodeId = null;
      state.activeRangeIndex = 0;
      updateEpisodeHeader(series, null);
      renderAll();
      saveState();
    }
  }

  function playEpisode(seriesId, episodeId, { autoplay = true } = {}) {
    const series = state.library.find((s) => s.id === seriesId);
    if (!series) return;
    const epIndex = series.episodes.findIndex((e) => e.id === episodeId);
    if (epIndex < 0) return;
    const episode = series.episodes[epIndex];

    saveCurrentEpisodeProgress(true);

    state.activeSeriesId = series.id;
    state.activeEpisodeId = episode.id;
    state.activeRangeIndex = Math.floor(epIndex / RANGE_SIZE);

    updateEpisodeHeader(series, episode);
    renderLibraryShelf();
    renderPinnedSeriesCard();
    renderRangeTabs();
    renderEpisodeGrid();
    saveState();

    // Check saved resume position
    const saved = state.progress[getEpisodeProgressKey(episode)];
    pendingResumeTime = saved && !saved.watched && saved.time >= RESUME_MIN_SECONDS ? saved.time : 0;

    loadStream(episode.url, autoplay);
  }

  function loadStream(url, autoplay) {
    destroyHls();
    setError('');
    setLoading(true);

    const video = els.seriesVideo;
    video.pause();
    video.removeAttribute('src');
    video.load();

    if (!isSafeUrl(url)) {
      setLoading(false);
      setError('ลิงก์สตรีมไม่ถูกต้องหรือไม่รองรับ');
      return;
    }

    const isM3u8 = /\.m3u8(\?|$)/i.test(url) || url.includes('.m3u8');

    const startPlayback = () => {
      video.playbackRate = state.playbackRate;
      if (pendingResumeTime > 0 && Number.isFinite(video.duration)) {
        const safeTarget = Math.min(pendingResumeTime, Math.max(0, video.duration - 2));
        if (safeTarget >= RESUME_MIN_SECONDS) {
          video.currentTime = safeTarget;
          showToast(`เล่นต่อจาก ${formatTime(safeTarget)}`);
        }
        pendingResumeTime = 0;
      } else if (pendingResumeTime > 0) {
        video.currentTime = pendingResumeTime;
        showToast(`เล่นต่อจาก ${formatTime(pendingResumeTime)}`);
        pendingResumeTime = 0;
      }

      if (autoplay) {
        video.play().catch(() => {
          // Browser autoplay policy may block until user interacts
          updatePlayPauseButton();
        });
      }
      updatePlayPauseButton();
    };

    if (isM3u8 && window.Hls && window.Hls.isSupported()) {
      hlsInstance = new window.Hls({
        enableWorker: true,
        lowLatencyMode: false,
      });

      hlsInstance.attachMedia(video);
      hlsInstance.on(window.Hls.Events.MEDIA_ATTACHED, () => {
        hlsInstance.loadSource(url);
      });

      hlsInstance.on(window.Hls.Events.MANIFEST_PARSED, () => {
        setLoading(false);
        startPlayback();
      });

      hlsInstance.on(window.Hls.Events.ERROR, (_, data) => {
        if (!data?.fatal) return;
        if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR) {
          setError('เชื่อมต่อสตรีมขัดข้อง กำลังลองใหม่...');
          hlsInstance.startLoad();
        } else if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR) {
          hlsInstance.recoverMediaError();
        } else {
          setLoading(false);
          setError('ไม่สามารถเล่นสตรีมนี้ได้ (อาจติด CORS หรือลิงก์หมดอายุ)');
          destroyHls();
        }
      });
    } else if (isM3u8 && video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = url;
      video.addEventListener(
        'loadedmetadata',
        () => {
          setLoading(false);
          startPlayback();
        },
        { once: true }
      );
    } else {
      video.src = url;
      video.addEventListener(
        'loadedmetadata',
        () => {
          setLoading(false);
          startPlayback();
        },
        { once: true }
      );
    }
  }

  function stepEpisode(delta) {
    const series = getActiveSeries();
    if (!series || !series.episodes.length) return;
    const idx = series.episodes.findIndex((e) => e.id === state.activeEpisodeId);
    const nextIdx = idx < 0 ? 0 : idx + delta;
    if (nextIdx < 0 || nextIdx >= series.episodes.length) {
      showToast(delta > 0 ? 'ถึงตอนสุดท้ายแล้ว' : 'อยู่ที่ตอนแรกแล้ว');
      return;
    }
    playEpisode(series.id, series.episodes[nextIdx].id, { autoplay: true });
  }

  function updatePlayPauseButton() {
    els.seriesPlayPauseBtn.textContent = els.seriesVideo.paused ? '▶ เล่น' : '⏸ พัก';
  }

  function updateProgressUI() {
    if (isSeeking) return;
    const video = els.seriesVideo;
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    const current = Number.isFinite(video.currentTime) ? video.currentTime : 0;
    const pct = duration > 0 ? Math.min(100, (current / duration) * 100) : 0;

    els.seriesProgressBar.value = pct.toFixed(2);
    els.seriesPlayedFill.style.width = `${pct}%`;
    els.seriesCurrentTime.textContent = formatTime(current);
    els.seriesDuration.textContent = formatTime(duration);

    if (duration > 0 && video.buffered.length > 0) {
      const bufEnd = video.buffered.end(video.buffered.length - 1);
      const bufPct = Math.min(100, (bufEnd / duration) * 100);
      els.seriesBufferedFill.style.width = `${bufPct}%`;
    } else {
      els.seriesBufferedFill.style.width = '0%';
    }
  }

  // =========================================================================
  // Library Actions (Import, Delete, Manage, Clear, Jump)
  // =========================================================================

  async function handleImportFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;

    let totalSeries = 0;
    let totalEpisodes = 0;
    let totalSkipped = 0;

    for (const file of files) {
      const text = await file.text();
      const fallbackName = stripExtension(file.name);
      const entries = parseM3uText(text, fallbackName);
      const result = appendEntriesToLibrary(entries, fallbackName);
      totalSeries += result.addedSeries;
      totalEpisodes += result.addedEpisodes;
      totalSkipped += result.skippedDuplicates;
    }

    if (totalEpisodes === 0 && totalSkipped === 0) {
      showToast('ไม่พบลิงก์วิดีโอที่ถูกต้องในไฟล์ M3U');
      return;
    }

    if (!state.activeSeriesId && state.library.length > 0) {
      state.activeSeriesId = state.library[0].id;
      state.activeEpisodeId = state.library[0].episodes[0]?.id || null;
    }

    saveState();
    renderAll();

    const skipNote = totalSkipped > 0 ? ` (ข้ามซ้ำ ${totalSkipped})` : '';
    showToast(`เพิ่มแล้ว ${totalSeries} เรื่อง / ${totalEpisodes} ตอน${skipNote}`);
  }

  async function handleImportFromUrl() {
    const url = els.seriesUrlInput.value.trim();
    if (!isSafeUrl(url)) {
      showToast('กรุณากรอก URL เพลย์ลิสต์ที่ขึ้นต้นด้วย http:// หรือ https://');
      return;
    }

    els.seriesUrlLoadBtn.disabled = true;
    els.seriesUrlLoadBtn.textContent = 'กำลังโหลด...';

    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const urlName = stripExtension(url.split('?')[0].split('/').pop() || 'เพลย์ลิสต์ออนไลน์');
      const entries = parseM3uText(text, urlName);
      const result = appendEntriesToLibrary(entries, urlName);

      if (result.addedEpisodes === 0 && result.skippedDuplicates === 0) {
        showToast('ไม่พบรายการสตรีมใน URL นี้');
      } else {
        saveState();
        renderAll();
        els.seriesUrlInput.value = '';
        els.seriesUrlBar.hidden = true;
        els.seriesUrlBtn.setAttribute('aria-expanded', 'false');
        const skipNote = result.skippedDuplicates > 0 ? ` (ข้ามซ้ำ ${result.skippedDuplicates})` : '';
        showToast(`นำเข้า ${result.addedSeries} เรื่อง / ${result.addedEpisodes} ตอน${skipNote}`);
      }
    } catch {
      showToast('โหลด URL ไม่สำเร็จ (อาจติดสิทธิ์ CORS หรือลิงก์ใช้งานไม่ได้)');
    } finally {
      els.seriesUrlLoadBtn.disabled = false;
      els.seriesUrlLoadBtn.textContent = 'โหลด';
    }
  }

  async function handleRestoreBackup(file) {
    if (!file) return;
    const text = await file.text();

    if (/\.json$/i.test(file.name)) {
      try {
        const parsed = JSON.parse(text);
        const list = Array.isArray(parsed) ? parsed : parsed?.library;
        if (Array.isArray(list)) {
          state.library = list;
          if (parsed?.progress && typeof parsed.progress === 'object') {
            state.progress = parsed.progress;
          }
          state.activeSeriesId = list[0]?.id || null;
          state.activeEpisodeId = list[0]?.episodes?.[0]?.id || null;
          state.activeRangeIndex = 0;
          saveState();
          renderAll();
          updateEpisodeHeader(getActiveSeries(), getActiveEpisode());
          showToast(`กู้คืนข้อมูลสำเร็จ (${list.length} เรื่อง)`);
          return;
        }
      } catch {
        showToast('ไฟล์สำรอง JSON ไม่ถูกต้อง');
        return;
      }
    }

    const entries = parseM3uText(text, stripExtension(file.name));
    const result = appendEntriesToLibrary(entries, stripExtension(file.name));
    saveState();
    renderAll();
    showToast(`กู้คืนเพิ่ม ${result.addedSeries} เรื่อง / ${result.addedEpisodes} ตอน`);
  }

  async function handleDeleteSeries(seriesId) {
    const target = state.library.find((s) => s.id === seriesId);
    if (!target) return;

    const confirmed = await confirmAction({
      title: 'ลบซีรีส์ออกจากคลัง',
      message: `ต้องการลบเรื่อง "${target.title}" (${target.episodes.length} ตอน) ออกจากคลังหรือไม่? เรื่องอื่นจะไม่ได้รับผลกระทบ`,
      confirmLabel: 'ลบเรื่องนี้',
      danger: true,
    });

    if (!confirmed) return;

    const wasActive = state.activeSeriesId === seriesId;
    state.library = state.library.filter((s) => s.id !== seriesId);

    if (wasActive) {
      destroyHls();
      els.seriesVideo.pause();
      els.seriesVideo.removeAttribute('src');
      els.seriesVideo.load();
      setLoading(false);
      setError('');

      const next = state.library[0] || null;
      state.activeSeriesId = next?.id || null;
      state.activeEpisodeId = next?.episodes?.[0]?.id || null;
      state.activeRangeIndex = 0;
      updateEpisodeHeader(next, getActiveEpisode());
      updateProgressUI();
      updatePlayPauseButton();
    }

    saveState();
    renderAll();
    showToast(`ลบเรื่อง "${target.title}" เรียบร้อย`);
  }

  async function handleClearAll() {
    if (!state.library.length) {
      showToast('คลังซีรีส์ว่างอยู่แล้ว');
      return;
    }

    const confirmed = await confirmAction({
      title: 'ล้างคลังซีรีส์ทั้งหมด',
      message: `คุณกำลังจะลบซีรีส์ทั้งหมด ${state.library.length} เรื่องออกจากเครื่อง การกระทำนี้ไม่สามารถย้อนกลับได้`,
      confirmLabel: 'ล้างทั้งหมด',
      danger: true,
    });

    if (!confirmed) return;

    destroyHls();
    els.seriesVideo.pause();
    els.seriesVideo.removeAttribute('src');
    els.seriesVideo.load();
    setLoading(false);
    setError('');

    state.library = [];
    state.activeSeriesId = null;
    state.activeEpisodeId = null;
    state.activeRangeIndex = 0;
    state.progress = {};

    saveState();
    renderAll();
    updateEpisodeHeader(null, null);
    updateProgressUI();
    updatePlayPauseButton();
    showToast('ล้างคลังซีรีส์ทั้งหมดแล้ว');
  }

  function handleJumpToEpisode(rawValue) {
    const series = getActiveSeries();
    if (!series || !series.episodes.length) return;

    const num = parseInt(String(rawValue).replace(/[^\d]/g, ''), 10);
    if (!Number.isFinite(num) || num < 1) {
      showToast('กรุณากรอกเลขตอนที่ต้องการไป');
      return;
    }

    const epIndex = series.episodes.findIndex((e) => e.number === num);
    if (epIndex < 0) {
      showToast(`ไม่พบตอนที่ ${num} (มีทั้งหมด ${series.episodes.length} ตอน)`);
      return;
    }

    const targetEp = series.episodes[epIndex];
    els.jumpInput.value = '';
    playEpisode(series.id, targetEp.id, { autoplay: true });

    // Scroll active episode button into view
    window.requestAnimationFrame(() => {
      const btn = els.episodeGrid.querySelector(`[data-episode-id="${targetEp.id}"]`);
      if (btn) btn.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
  }

  function toggleManageMode(force) {
    state.manageMode = typeof force === 'boolean' ? force : !state.manageMode;
    document.body.classList.toggle('manage-active', state.manageMode);
    els.seriesManageBar.hidden = !state.manageMode;
    els.seriesManageBtn.setAttribute('aria-expanded', String(state.manageMode));
  }

  function toggleCinemaFocus(force) {
    const next = typeof force === 'boolean' ? force : !document.body.classList.contains('cinema-focus');
    document.body.classList.toggle('cinema-focus', next);
    els.cinemaFocusBtn.setAttribute('aria-pressed', String(next));
  }

  function toggleFullscreen(targetEl) {
    if (!document.fullscreenElement) {
      targetEl.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  function updateClock() {
    const now = new Date();
    const formatted = now.toLocaleTimeString('th-TH', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    if (els.seriesClock) els.seriesClock.textContent = formatted;
  }

  // Fallback mode-rail switcher (guarded so tv.js never double-binds)
  function bindModeRailIfNeeded() {
    const rail = document.getElementById('modeRail');
    if (!rail || rail.dataset.modeBound === 'true') return;
    rail.dataset.modeBound = 'true';

    const tvView = document.getElementById('tvView');
    const tvBtn = document.getElementById('modeTvBtn');
    const seriesBtn = document.getElementById('modeSeriesBtn');

    function setMode(mode) {
      const isTv = mode === 'tv';
      if (els.appShell) els.appShell.dataset.activeMode = mode;
      if (tvView) tvView.hidden = !isTv;
      els.seriesView.hidden = isTv;
      tvView?.classList.toggle('is-active', isTv);
      els.seriesView.classList.toggle('is-active', !isTv);

      if (tvBtn) {
        tvBtn.classList.toggle('is-active', isTv);
        tvBtn.setAttribute('aria-selected', String(isTv));
      }
      if (seriesBtn) {
        seriesBtn.classList.toggle('is-active', !isTv);
        seriesBtn.setAttribute('aria-selected', String(!isTv));
      }

      if (isTv) {
        saveCurrentEpisodeProgress(true);
        els.seriesVideo.pause();
      } else {
        const tvVideo = document.getElementById('tvVideo');
        tvVideo?.pause();
      }
    }

    rail.querySelectorAll('.mode-btn[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => setMode(btn.dataset.mode));
    });
  }

  // =========================================================================
  // Event Binding
  // =========================================================================

  function bindEvents() {
    // M3U multi-file append import
    els.seriesM3uInput.addEventListener('change', async (e) => {
      await handleImportFiles(e.target.files);
      e.target.value = '';
    });

    // URL loader bar toggle & submit
    els.seriesUrlBtn.addEventListener('click', () => {
      const willOpen = els.seriesUrlBar.hidden;
      els.seriesUrlBar.hidden = !willOpen;
      els.seriesUrlBtn.setAttribute('aria-expanded', String(willOpen));
      if (willOpen) els.seriesUrlInput.focus();
    });

    els.seriesUrlCancelBtn.addEventListener('click', () => {
      els.seriesUrlBar.hidden = true;
      els.seriesUrlBtn.setAttribute('aria-expanded', 'false');
    });

    els.seriesUrlLoadBtn.addEventListener('click', handleImportFromUrl);
    els.seriesUrlInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleImportFromUrl();
      }
    });

    // Manage mode toggle & backup/clear
    els.seriesManageBtn.addEventListener('click', () => toggleManageMode());
    els.seriesExportBtn.addEventListener('click', exportLibraryAsM3u);
    els.seriesRestoreInput.addEventListener('change', async (e) => {
      await handleRestoreBackup(e.target.files?.[0]);
      e.target.value = '';
    });
    els.seriesClearAllBtn.addEventListener('click', handleClearAll);

    // Search
    els.seriesSearchInput.addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      els.seriesSearchClearBtn.hidden = !state.searchQuery;
      renderLibraryShelf();
    });
    els.seriesSearchClearBtn.addEventListener('click', () => {
      state.searchQuery = '';
      els.seriesSearchInput.value = '';
      els.seriesSearchClearBtn.hidden = true;
      renderLibraryShelf();
      els.seriesSearchInput.focus();
    });

    // Collapse left library column
    els.toggleLibraryBtn.addEventListener('click', () => {
      state.libraryCollapsed = !state.libraryCollapsed;
      els.seriesView.classList.toggle('is-library-collapsed', state.libraryCollapsed);
      els.toggleLibraryBtn.setAttribute('aria-expanded', String(!state.libraryCollapsed));
    });

    // Cinema Focus
    els.cinemaFocusBtn.addEventListener('click', () => toggleCinemaFocus());

    // Floating player controls
    els.prevEpisodeBtn.addEventListener('click', () => stepEpisode(-1));
    els.nextEpisodeBtn.addEventListener('click', () => stepEpisode(1));
    els.seriesPlayPauseBtn.addEventListener('click', () => {
      if (!els.seriesVideo.currentSrc && getActiveSeries() && getActiveEpisode()) {
        playEpisode(state.activeSeriesId, state.activeEpisodeId, { autoplay: true });
        return;
      }
      if (els.seriesVideo.paused) {
        els.seriesVideo.play().catch(() => {});
      } else {
        els.seriesVideo.pause();
      }
    });

    els.seriesSpeedSelect.addEventListener('change', (e) => {
      const rate = parseFloat(e.target.value);
      if (Number.isFinite(rate)) {
        state.playbackRate = rate;
        els.seriesVideo.playbackRate = rate;
        saveState();
        showToast(`ความเร็วการเล่น ${rate}x`);
      }
    });

    els.seriesAspectSelect.addEventListener('change', (e) => {
      state.aspectRatio = e.target.value;
      els.seriesPlayerFrame.dataset.aspect = state.aspectRatio;
      saveState();
    });

    els.seriesFullscreenBtn.addEventListener('click', () => toggleFullscreen(els.seriesPlayerFrame));

    // Progress bar seeking
    els.seriesProgressBar.addEventListener('input', (e) => {
      isSeeking = true;
      const pct = parseFloat(e.target.value);
      els.seriesPlayedFill.style.width = `${pct}%`;
      if (Number.isFinite(els.seriesVideo.duration) && els.seriesVideo.duration > 0) {
        els.seriesCurrentTime.textContent = formatTime((pct / 100) * els.seriesVideo.duration);
      }
    });

    els.seriesProgressBar.addEventListener('change', (e) => {
      const pct = parseFloat(e.target.value);
      if (Number.isFinite(els.seriesVideo.duration) && els.seriesVideo.duration > 0) {
        els.seriesVideo.currentTime = (pct / 100) * els.seriesVideo.duration;
      }
      isSeeking = false;
      saveCurrentEpisodeProgress(true);
    });

    // Auto-Next toggle
    els.autoNextBtn.addEventListener('click', () => {
      state.autoNext = !state.autoNext;
      syncControlsState();
      saveState();
      showToast(state.autoNext ? 'เปิด Auto-Next แล้ว' : 'ปิด Auto-Next แล้ว');
    });

    // Jump to episode form + Ctrl+K shortcut
    els.jumpForm.addEventListener('submit', (e) => {
      e.preventDefault();
      handleJumpToEpisode(els.jumpInput.value);
    });

    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        if (!els.seriesView.hidden) {
          e.preventDefault();
          els.jumpInput.focus();
          els.jumpInput.select();
        }
      } else if (e.key === 'Escape' && document.body.classList.contains('cinema-focus')) {
        toggleCinemaFocus(false);
      }
    });

    // Native <video> lifecycle events
    const video = els.seriesVideo;
    video.addEventListener('play', updatePlayPauseButton);
    video.addEventListener('pause', () => {
      updatePlayPauseButton();
      saveCurrentEpisodeProgress(true);
      renderEpisodeGrid();
      renderPinnedSeriesCard();
    });
    video.addEventListener('waiting', () => setLoading(true));
    video.addEventListener('playing', () => setLoading(false));
    video.addEventListener('timeupdate', () => {
      updateProgressUI();
      saveCurrentEpisodeProgress(false);
    });
    video.addEventListener('progress', updateProgressUI);
    video.addEventListener('error', () => {
      if (video.currentSrc) {
        setLoading(false);
        setError('เกิดข้อผิดพลาดในการโหลดวิดีโอ ลองเปลี่ยนตอนหรือตรวจสอบลิงก์');
      }
    });
    video.addEventListener('ended', () => {
      const ep = getActiveEpisode();
      if (ep) {
        state.progress[getEpisodeProgressKey(ep)] = {
          time: 0,
          duration: Number.isFinite(video.duration) ? video.duration : 0,
          watched: true,
          updatedAt: Date.now(),
        };
        saveState();
        renderEpisodeGrid();
        renderPinnedSeriesCard();
        renderLibraryShelf();
      }
      if (state.autoNext) {
        showToast('กำลังเล่นตอนถัดไป...');
        stepEpisode(1);
      }
    });

    window.addEventListener('beforeunload', () => saveCurrentEpisodeProgress(true));
  }

  // =========================================================================
  // Initialize
  // =========================================================================

  function init() {
    loadState();
    bindModeRailIfNeeded();
    bindEvents();
    updateClock();
    window.setInterval(updateClock, 1000);

    const activeSeries = getActiveSeries();
    const activeEpisode = getActiveEpisode();
    if (activeSeries && activeEpisode) {
      const idx = activeSeries.episodes.indexOf(activeEpisode);
      state.activeRangeIndex = Math.floor(Math.max(0, idx) / RANGE_SIZE);
    }

    renderAll();
    updateEpisodeHeader(activeSeries, activeEpisode);
    updatePlayPauseButton();
    updateProgressUI();

    // Preload active episode metadata without forcing unexpected autoplay sound
    if (activeSeries && activeEpisode) {
      const saved = state.progress[getEpisodeProgressKey(activeEpisode)];
      pendingResumeTime = saved && !saved.watched && saved.time >= RESUME_MIN_SECONDS ? saved.time : 0;
      loadStream(activeEpisode.url, false);
    }

    // Expose tiny read/control API for interoperability with tv.js
    window.SeriesApp = {
      pause: () => els.seriesVideo.pause(),
      saveProgress: () => saveCurrentEpisodeProgress(true),
      toggleCinemaFocus,
      exportM3u: exportLibraryAsM3u,
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
