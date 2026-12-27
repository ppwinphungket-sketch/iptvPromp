/* ==========================================================================
   Spatial Hybrid IPTV — Live TV & Mode Switcher Controller (tv.js)
   Handles Live TV / Series mode switching (localStorage persisted),
   M3U import/URL/clear (spatial_hybrid_tv), group-title filtering,
   favorites (★), 3D Jewel Logo Tiles + monogram fallback + 3 backgrounds,
   and HLS.js live playback with prev/next channel, aspect ratio & fullscreen
   ========================================================================== */

(() => {
  'use strict';

  const TV_STORAGE_KEY = 'spatial_hybrid_tv';
  const MODE_STORAGE_KEY = 'spatial_hybrid_mode';

  const ASPECT_MODES = [
    { value: 'contain', label: 'พอดีจอ' },
    { value: 'cover', label: 'เต็มกรอบ' },
    { value: 'fill', label: 'ยืดเต็ม' },
    { value: '16-9', label: '16:9' },
    { value: '21-9', label: '21:9' },
    { value: '4-3', label: '4:3' },
  ];

  const LOGO_BG_MODES = ['dark', 'light', 'glass'];

  // Sample Live TV channels using real playable CORS-enabled HLS streams
  function createDefaultChannels() {
    return [
      {
        id: 'sample-tv-bunny',
        name: 'Horizon Cinema 4K',
        group: 'ภาพยนตร์',
        logo: '',
        url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
      },
      {
        id: 'sample-tv-bipbop',
        name: 'Spatial Lab Live',
        group: 'วิทยาศาสตร์',
        logo: '',
        url: 'https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8',
      },
      {
        id: 'sample-tv-tears',
        name: 'Obsidian Sci-Fi HD',
        group: 'บันเทิง',
        logo: '',
        url: 'https://demo.unified-streaming.com/k8s/features/stable/video/tears-of-steel/tears-of-steel.ism/.m3u8',
      },
      {
        id: 'sample-tv-news',
        name: 'Global Pulse News',
        group: 'ข่าวสาร',
        logo: '',
        url: 'https://test-streams.mux.dev/test_001/stream.m3u8',
      },
      {
        id: 'sample-tv-akamai',
        name: 'Aurora Test Channel',
        group: 'กีฬา',
        logo: '',
        url: 'https://cph-p2p-msl.akamaized.net/hls/live/2000341/test/master.m3u8',
      },
      {
        id: 'sample-tv-sintel',
        name: 'Velvet Drama Live',
        group: 'ภาพยนตร์',
        logo: '',
        url: 'https://bitdash-a.akamaihd.net/content/sintel/hls/playlist.m3u8',
      },
    ];
  }

  // =========================================================================
  // DOM References
  // =========================================================================

  const els = {
    appShell: document.getElementById('appShell'),
    modeRail: document.getElementById('modeRail'),
    modeTvBtn: document.getElementById('modeTvBtn'),
    modeSeriesBtn: document.getElementById('modeSeriesBtn'),
    tvView: document.getElementById('tvView'),
    seriesView: document.getElementById('seriesView'),

    tvCurrentChannel: document.getElementById('tvCurrentChannel'),
    tvCurrentGroup: document.getElementById('tvCurrentGroup'),
    tvClock: document.getElementById('tvClock'),

    tvPlayerFrame: document.getElementById('tvPlayerFrame'),
    tvVideo: document.getElementById('tvVideo'),
    tvLoading: document.getElementById('tvLoading'),
    tvErrorBanner: document.getElementById('tvErrorBanner'),

    tvFloatingControls: document.getElementById('tvFloatingControls'),
    tvPlayPauseBtn: document.getElementById('tvPlayPauseBtn'),
    tvMuteBtn: document.getElementById('tvMuteBtn'),
    tvVolumeSlider: document.getElementById('tvVolumeSlider'),
    tvAspectBtn: document.getElementById('tvAspectBtn'),
    tvFullscreenBtn: document.getElementById('tvFullscreenBtn'),

    tvLogoPedestal: document.getElementById('tvLogoPedestal'),
    tvLogoJewel3D: document.getElementById('tvLogoJewel3D'),
    tvChannelLogo: document.getElementById('tvChannelLogo'),
    tvChannelMonogram: document.getElementById('tvChannelMonogram'),
    tvPedestalName: document.getElementById('tvPedestalName'),
    tvPedestalMeta: document.getElementById('tvPedestalMeta'),
    tvLogoBgSwitcher: document.getElementById('tvLogoBgSwitcher'),

    tvChannelCount: document.getElementById('tvChannelCount'),
    tvM3uInput: document.getElementById('tvM3uInput'),
    tvUrlBtn: document.getElementById('tvUrlBtn'),
    tvUrlBar: document.getElementById('tvUrlBar'),
    tvUrlInput: document.getElementById('tvUrlInput'),
    tvUrlLoadBtn: document.getElementById('tvUrlLoadBtn'),
    tvUrlCancelBtn: document.getElementById('tvUrlCancelBtn'),
    tvClearBtn: document.getElementById('tvClearBtn'),

    tvSearchInput: document.getElementById('tvSearchInput'),
    tvSearchClearBtn: document.getElementById('tvSearchClearBtn'),
    tvGroupTabs: document.getElementById('tvGroupTabs'),
    tvChannelList: document.getElementById('tvChannelList'),
    tvChannelEmpty: document.getElementById('tvChannelEmpty'),
  };

  if (!els.tvView || !els.tvVideo) {
    return;
  }

  // Dynamic prev/next channel buttons inside #tvFloatingControls
  let prevChannelBtn = null;
  let nextChannelBtn = null;

  // =========================================================================
  // Application State
  // =========================================================================

  let state = {
    channels: [],
    favorites: [], // array of channel IDs / URLs
    activeChannelId: null,
    selectedGroup: 'all', // 'all' | 'favorites' | <group-title>
    searchQuery: '',
    logoBg: 'glass', // 'dark' | 'light' | 'glass'
    aspectIndex: 0,
    volume: 1,
    muted: false,
  };

  let hlsInstance = null;
  let toastTimer = null;

  // =========================================================================
  // Helpers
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

  function makeId(prefix) {
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  // Generate clean 2-3 character monogram for missing/broken channel logos
  function buildMonogram(name) {
    const clean = String(name || 'TV')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .trim();
    if (!clean) return 'TV';
    const words = clean.split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
      return (Array.from(words[0])[0] + Array.from(words[1])[0]).toUpperCase();
    }
    return Array.from(words[0]).slice(0, 3).join('').toUpperCase();
  }

  // Deterministic vibrant crystal palette for 3D Jewel Logo Tiles
  function monogramPalette(name) {
    const palettes = [
      {
        gradient: 'linear-gradient(135deg, #7dd3fc 0%, #38bdf8 48%, #818cf8 100%)',
        glow: 'rgba(56, 189, 248, 0.5)',
      },
      {
        gradient: 'linear-gradient(135deg, #e879f9 0%, #a855f7 52%, #f472b6 100%)',
        glow: 'rgba(168, 85, 247, 0.52)',
      },
      {
        gradient: 'linear-gradient(135deg, #6ee7b7 0%, #34d399 48%, #38bdf8 100%)',
        glow: 'rgba(52, 211, 153, 0.48)',
      },
      {
        gradient: 'linear-gradient(135deg, #fde68a 0%, #fbbf24 50%, #fb7185 100%)',
        glow: 'rgba(251, 191, 36, 0.48)',
      },
      {
        gradient: 'linear-gradient(135deg, #67e8f9 0%, #22d3ee 45%, #c084fc 100%)',
        glow: 'rgba(34, 211, 238, 0.5)',
      },
    ];
    let hash = 0;
    const str = String(name || '');
    for (let i = 0; i < str.length; i++) {
      hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
    }
    return palettes[hash % palettes.length];
  }

  function showToast(message) {
    let toast = document.getElementById('tvToast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'tvToast';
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
    }, 2400);
  }

  function confirmAction({ title, message, confirmLabel = 'ยืนยัน' }) {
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
      okBtn.className = 'action-btn action-btn-danger';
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
  // Persistence (localStorage: spatial_hybrid_tv & spatial_hybrid_mode)
  // =========================================================================

  function loadState() {
    try {
      const raw = window.localStorage.getItem(TV_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.channels)) {
          state.channels = parsed.channels;
          state.favorites = Array.isArray(parsed.favorites) ? parsed.favorites : [];
          state.activeChannelId = parsed.activeChannelId || null;
          state.logoBg = LOGO_BG_MODES.includes(parsed.logoBg) ? parsed.logoBg : 'dark';
          state.aspectIndex = Number.isInteger(parsed.aspectIndex) ? parsed.aspectIndex : 0;
          state.volume = Number.isFinite(parsed.volume) ? Math.min(1, Math.max(0, parsed.volume)) : 1;
          state.muted = Boolean(parsed.muted);
          return;
        }
      }
    } catch {
      // Fallback to default channels if corrupted
    }

    state.channels = createDefaultChannels();
    state.activeChannelId = state.channels[0]?.id || null;
    saveState();
  }

  function saveState() {
    try {
      const payload = {
        channels: state.channels,
        favorites: state.favorites,
        activeChannelId: state.activeChannelId,
        logoBg: state.logoBg,
        aspectIndex: state.aspectIndex,
        volume: state.volume,
        muted: state.muted,
      };
      window.localStorage.setItem(TV_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      showToast('บันทึกข้อมูลทีวีสดไม่สำเร็จ (พื้นที่เต็ม)');
    }
  }

  function loadLastMode() {
    try {
      const saved = window.localStorage.getItem(MODE_STORAGE_KEY);
      if (saved === 'tv' || saved === 'series') return saved;
    } catch {
      // Ignore storage error
    }
    return 'series';
  }

  function saveLastMode(mode) {
    try {
      window.localStorage.setItem(MODE_STORAGE_KEY, mode);
    } catch {
      // Ignore storage error
    }
  }

  // =========================================================================
  // Mode Switcher (Live TV <-> Series)
  // =========================================================================

  function setAppMode(mode, { persist = true, autoPlayCurrentTv = false } = {}) {
    const isTv = mode === 'tv';

    if (els.appShell) els.appShell.dataset.activeMode = isTv ? 'tv' : 'series';
    if (els.tvView) {
      els.tvView.hidden = !isTv;
      els.tvView.classList.toggle('is-active', isTv);
    }
    if (els.seriesView) {
      els.seriesView.hidden = isTv;
      els.seriesView.classList.toggle('is-active', !isTv);
    }

    if (els.modeTvBtn) {
      els.modeTvBtn.classList.toggle('is-active', isTv);
      els.modeTvBtn.setAttribute('aria-selected', String(isTv));
    }
    if (els.modeSeriesBtn) {
      els.modeSeriesBtn.classList.toggle('is-active', !isTv);
      els.modeSeriesBtn.setAttribute('aria-selected', String(!isTv));
    }

    if (isTv) {
      // Pause Series playback and persist its resume timestamp
      const seriesVideo = document.getElementById('seriesVideo');
      if (window.SeriesApp?.saveProgress) {
        window.SeriesApp.saveProgress();
      }
      if (window.SeriesApp?.pause) {
        window.SeriesApp.pause();
      } else if (seriesVideo) {
        seriesVideo.pause();
      }

      if (autoPlayCurrentTv && !els.tvVideo.currentSrc && state.activeChannelId) {
        playChannel(state.activeChannelId, { autoplay: false });
      }
    } else {
      // Pause Live TV playback when returning to Series
      els.tvVideo.pause();
    }

    if (persist) saveLastMode(isTv ? 'tv' : 'series');
  }

  function bindModeRail() {
    if (!els.modeRail || els.modeRail.dataset.modeBound === 'true') return;
    els.modeRail.dataset.modeBound = 'true';

    els.modeRail.querySelectorAll('.mode-btn[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.mode === 'tv' ? 'tv' : 'series';
        setAppMode(mode, { persist: true, autoPlayCurrentTv: mode === 'tv' });
      });
    });
  }

  // =========================================================================
  // M3U Parser for Live TV
  // =========================================================================

  function parseExtinfAttributes(extinfLine) {
    const attrs = {};
    const regex = /([a-zA-Z0-9_-]+)\s*=\s*"([^"]*)"/g;
    let match;
    while ((match = regex.exec(extinfLine)) !== null) {
      attrs[match[1].toLowerCase()] = match[2].trim();
    }
    const commaIdx = extinfLine.lastIndexOf(',');
    const displayName = commaIdx >= 0 ? extinfLine.slice(commaIdx + 1).trim() : '';
    return { attrs, displayName };
  }

  function parseM3uChannels(text, fallbackGroup = 'ทั่วไป') {
    const lines = String(text || '').split(/\r?\n/);
    const channels = [];
    let currentMeta = null;

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;

      if (line.startsWith('#EXTINF')) {
        currentMeta = parseExtinfAttributes(line);
      } else if (line.startsWith('#')) {
        continue;
      } else if (isSafeUrl(line)) {
        const group = currentMeta?.attrs['group-title']?.trim() || fallbackGroup;
        const logo = currentMeta?.attrs['tvg-logo']?.trim() || '';
        const name = currentMeta?.displayName || `ช่องทีวี ${channels.length + 1}`;
        channels.push({
          id: makeId('tv'),
          name,
          group,
          logo: isSafeUrl(logo) ? logo : '',
          url: line,
        });
        currentMeta = null;
      }
    }

    return channels;
  }

  function appendChannels(newChannels) {
    const existingUrls = new Set(state.channels.map((ch) => ch.url.trim()));
    let added = 0;
    let skipped = 0;

    for (const ch of newChannels) {
      const cleanUrl = ch.url.trim();
      if (existingUrls.has(cleanUrl)) {
        skipped++;
        continue;
      }
      state.channels.push(ch);
      existingUrls.add(cleanUrl);
      added++;
    }

    return { added, skipped };
  }

  // =========================================================================
  // Filtering & Favorites
  // =========================================================================

  function isFavorite(channel) {
    if (!channel) return false;
    return state.favorites.includes(channel.id);
  }

  function toggleFavorite(channelId) {
    const idx = state.favorites.indexOf(channelId);
    if (idx >= 0) {
      state.favorites.splice(idx, 1);
      showToast('นำออกจากช่องโปรดแล้ว');
    } else {
      state.favorites.push(channelId);
      showToast('บันทึกเป็นช่องโปรดแล้ว ★');
    }
    saveState();
    renderGroupTabs();
    renderChannelList();
  }

  function getDistinctGroups() {
    const groups = new Set();
    for (const ch of state.channels) {
      groups.add(ch.group || 'ทั่วไป');
    }
    return Array.from(groups);
  }

  function getFilteredChannels() {
    const q = state.searchQuery.trim().toLowerCase();
    return state.channels.filter((ch) => {
      if (state.selectedGroup === 'favorites' && !isFavorite(ch)) return false;
      if (
        state.selectedGroup !== 'all' &&
        state.selectedGroup !== 'favorites' &&
        (ch.group || 'ทั่วไป') !== state.selectedGroup
      ) {
        return false;
      }
      if (!q) return true;
      return (
        ch.name.toLowerCase().includes(q) ||
        (ch.group && ch.group.toLowerCase().includes(q))
      );
    });
  }

  function getActiveChannel() {
    return state.channels.find((ch) => ch.id === state.activeChannelId) || null;
  }

  // =========================================================================
  // Logo Rendering (3D Jewel Logo Tile + Automatic Monogram Fallback)
  // =========================================================================

  function applyJewelLogo(imgEl, monogramEl, name, logoUrl) {
    const initials = buildMonogram(name);
    const palette = monogramPalette(name);
    const tileFrame = imgEl?.closest('.jewel-logo-frame');
    if (tileFrame) {
      tileFrame.style.setProperty('--tile-glow', palette.glow);
    }

    if (monogramEl) {
      monogramEl.textContent = initials;
      if (state.logoBg === 'light') {
        monogramEl.style.backgroundImage = 'linear-gradient(135deg, #0f172a, #1d4ed8)';
      } else {
        monogramEl.style.backgroundImage = palette.gradient;
      }
      monogramEl.style.webkitBackgroundClip = 'text';
      monogramEl.style.backgroundClip = 'text';
      monogramEl.style.color = 'transparent';
    }

    if (logoUrl && isSafeUrl(logoUrl)) {
      imgEl.hidden = false;
      if (monogramEl) monogramEl.hidden = true;
      imgEl.alt = `โลโก้ ${name}`;
      imgEl.src = logoUrl;
      imgEl.onerror = () => {
        imgEl.hidden = true;
        imgEl.removeAttribute('src');
        if (monogramEl) monogramEl.hidden = false;
      };
    } else {
      imgEl.hidden = true;
      imgEl.removeAttribute('src');
      if (monogramEl) monogramEl.hidden = false;
    }
  }

  function applyLogoBgMode(mode) {
    const valid = LOGO_BG_MODES.includes(mode) ? mode : 'glass';
    state.logoBg = valid;

    // Apply on pedestal AND tvView so all Jewel Logo Tiles stay synchronized
    els.tvLogoPedestal.dataset.logoBg = valid;
    els.tvView.dataset.logoBg = valid;

    els.tvLogoBgSwitcher.querySelectorAll('[data-logo-bg-option]').forEach((btn) => {
      const active = btn.dataset.logoBgOption === valid;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    // Re-tint pedestal + directory monograms to match background contrast
    const active = getActiveChannel();
    if (active) {
      applyJewelLogo(els.tvChannelLogo, els.tvChannelMonogram, active.name, active.logo);
    }
    els.tvChannelList?.querySelectorAll('.tv-channel-card').forEach((card) => {
      const ch = state.channels.find((c) => c.id === card.dataset.channelId);
      if (!ch) return;
      const img = card.querySelector('.jewel-logo-img');
      const mono = card.querySelector('.jewel-logo-fallback');
      if (img && mono && !ch.logo) {
        applyJewelLogo(img, mono, ch.name, ch.logo);
      }
    });

    saveState();
  }

  // =========================================================================
  // UI Rendering
  // =========================================================================

  function renderAll() {
    renderGroupTabs();
    renderChannelList();
    updatePedestal(getActiveChannel());
    applyLogoBgMode(state.logoBg);
    syncPlayerControls();
  }

  function renderGroupTabs() {
    const groups = getDistinctGroups();
    if (
      state.selectedGroup !== 'all' &&
      state.selectedGroup !== 'favorites' &&
      !groups.includes(state.selectedGroup)
    ) {
      state.selectedGroup = 'all';
    }

    els.tvGroupTabs.innerHTML = '';
    const frag = document.createDocumentFragment();

    const makeTab = (value, label) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'group-tab';
      btn.setAttribute('role', 'tab');
      btn.dataset.group = value;
      btn.textContent = label;
      const isActive = state.selectedGroup === value;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-selected', String(isActive));
      btn.addEventListener('click', () => {
        state.selectedGroup = value;
        renderGroupTabs();
        renderChannelList();
      });
      return btn;
    };

    frag.appendChild(makeTab('all', 'ทั้งหมด'));
    frag.appendChild(makeTab('favorites', `★ โปรด (${state.favorites.length})`));
    for (const g of groups) {
      frag.appendChild(makeTab(g, g));
    }

    els.tvGroupTabs.appendChild(frag);
  }

  function renderChannelList() {
    const filtered = getFilteredChannels();
    els.tvChannelCount.textContent = `${state.channels.length} ช่อง`;
    els.tvChannelList.innerHTML = '';

    if (!filtered.length) {
      const empty = els.tvChannelEmpty
        ? els.tvChannelEmpty.cloneNode(true)
        : document.createElement('div');
      empty.hidden = false;
      empty.className = 'empty-state';
      empty.innerHTML = '';
      const p = document.createElement('p');
      const small = document.createElement('small');
      if (state.selectedGroup === 'favorites') {
        p.textContent = 'ยังไม่มีช่องโปรด';
        small.textContent = 'กดปุ่ม ★ บนรายการช่องเพื่อบันทึกเป็นช่องโปรด';
      } else if (state.channels.length > 0) {
        p.textContent = 'ไม่พบช่องทีวีที่ตรงกับตัวกรอง';
        small.textContent = 'ลองเปลี่ยนหมวดหมู่หรือคำค้นหา';
      } else {
        p.textContent = 'ยังไม่มีรายการช่องทีวีสด';
        small.textContent = 'กด "+ นำเข้า M3U ทีวีสด" หรือ "🌐" เพื่อเพิ่มช่อง';
      }
      empty.append(p, small);
      els.tvChannelList.appendChild(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    for (const ch of filtered) {
      frag.appendChild(buildChannelCard(ch));
    }
    els.tvChannelList.appendChild(frag);
  }

  function buildChannelCard(channel) {
    const card = document.createElement('div');
    card.className = 'tv-channel-card';
    card.setAttribute('role', 'listitem');
    card.tabIndex = 0;
    card.dataset.channelId = channel.id;

    if (channel.id === state.activeChannelId) {
      card.classList.add('is-active');
      card.setAttribute('aria-current', 'true');
    }

    // 3D Jewel Logo Tile
    const jewel = document.createElement('span');
    jewel.className = 'jewel-logo-frame jewel-logo-3d tv-card-jewel';

    const img = document.createElement('img');
    img.className = 'jewel-logo-img';
    img.loading = 'lazy';

    const mono = document.createElement('span');
    mono.className = 'jewel-logo-fallback';
    mono.setAttribute('aria-hidden', 'true');

    jewel.append(img, mono);
    applyJewelLogo(img, mono, channel.name, channel.logo);

    const body = document.createElement('span');
    body.className = 'tv-card-body';

    const nameEl = document.createElement('strong');
    nameEl.className = 'tv-card-name';
    nameEl.textContent = channel.name;

    const groupEl = document.createElement('span');
    groupEl.className = 'tv-card-group';
    groupEl.textContent = channel.group || 'ทั่วไป';

    body.append(nameEl, groupEl);

    // Favorite toggle button (★)
    const favBtn = document.createElement('button');
    favBtn.type = 'button';
    const starred = isFavorite(channel);
    favBtn.className = 'icon-btn';
    favBtn.textContent = starred ? '★' : '☆';
    favBtn.title = starred ? 'นำออกจากช่องโปรด' : 'บันทึกเป็นช่องโปรด';
    favBtn.setAttribute('aria-label', `${favBtn.title} ${channel.name}`);
    favBtn.setAttribute('aria-pressed', String(starred));
    favBtn.style.cssText = starred
      ? 'width:32px;min-height:32px;border-radius:10px;color:#fbbf24;background:rgba(251,191,36,0.18);border-color:rgba(251,191,36,0.62);box-shadow:0 0 12px rgba(251,191,36,0.28);'
      : 'width:32px;min-height:32px;border-radius:10px;color:rgba(226,232,240,0.6);';

    favBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleFavorite(channel.id);
    });

    card.append(jewel, body, favBtn);
    card.addEventListener('click', () => playChannel(channel.id, { autoplay: true }));
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        playChannel(channel.id, { autoplay: true });
      }
    });

    return card;
  }

  function updatePedestal(channel) {
    if (!channel) {
      els.tvCurrentChannel.textContent = 'เลือกช่องทีวีสด';
      els.tvCurrentGroup.textContent = 'ยังไม่ได้เลือกหมวดหมู่';
      els.tvPedestalName.textContent = 'พร้อมรับชม Live TV';
      els.tvPedestalMeta.textContent = 'นำเข้าไฟล์ M3U เพื่อแสดงช่องและโลโก้';
      applyJewelLogo(els.tvChannelLogo, els.tvChannelMonogram, 'TV', '');
      return;
    }

    els.tvCurrentChannel.textContent = channel.name;
    els.tvCurrentGroup.textContent = channel.group || 'ทั่วไป';
    els.tvPedestalName.textContent = channel.name;
    els.tvPedestalMeta.textContent = `${channel.group || 'ทั่วไป'} · ถ่ายทอดสด Live Stream`;
    applyJewelLogo(els.tvChannelLogo, els.tvChannelMonogram, channel.name, channel.logo);
  }

  // Inject prev / next channel buttons into #tvFloatingControls cleanly
  function ensureChannelStepButtons() {
    if (!els.tvFloatingControls || prevChannelBtn) return;

    prevChannelBtn = document.createElement('button');
    prevChannelBtn.type = 'button';
    prevChannelBtn.id = 'tvPrevChannelBtn';
    prevChannelBtn.className = 'ctrl-btn';
    prevChannelBtn.title = 'ช่องก่อนหน้า';
    prevChannelBtn.setAttribute('aria-label', 'ช่องก่อนหน้า');
    prevChannelBtn.textContent = '⏮ ก่อนหน้า';

    nextChannelBtn = document.createElement('button');
    nextChannelBtn.type = 'button';
    nextChannelBtn.id = 'tvNextChannelBtn';
    nextChannelBtn.className = 'ctrl-btn';
    nextChannelBtn.title = 'ช่องถัดไป';
    nextChannelBtn.setAttribute('aria-label', 'ช่องถัดไป');
    nextChannelBtn.textContent = 'ถัดไป ⏭';

    prevChannelBtn.addEventListener('click', () => stepChannel(-1));
    nextChannelBtn.addEventListener('click', () => stepChannel(1));

    // Place prev before Play and next after Play
    if (els.tvPlayPauseBtn && els.tvPlayPauseBtn.parentNode === els.tvFloatingControls) {
      els.tvFloatingControls.insertBefore(prevChannelBtn, els.tvPlayPauseBtn);
      els.tvFloatingControls.insertBefore(nextChannelBtn, els.tvPlayPauseBtn.nextSibling);
    } else {
      els.tvFloatingControls.prepend(prevChannelBtn, nextChannelBtn);
    }
  }

  function syncPlayerControls() {
    const mode = ASPECT_MODES[state.aspectIndex] || ASPECT_MODES[0];
    els.tvPlayerFrame.dataset.aspect = mode.value;
    els.tvAspectBtn.textContent = mode.label;

    els.tvVideo.volume = state.volume;
    els.tvVideo.muted = state.muted;
    els.tvVolumeSlider.value = String(state.muted ? 0 : state.volume);
    els.tvMuteBtn.setAttribute('aria-pressed', String(state.muted));
    els.tvMuteBtn.textContent = state.muted || state.volume === 0 ? '🔇 ปิดเสียง' : '🔊 เสียง';
    els.tvPlayPauseBtn.textContent = els.tvVideo.paused ? '▶ เล่น' : '⏸ พัก';
  }

  // =========================================================================
  // Live TV HLS.js Playback Engine
  // =========================================================================

  function destroyHls() {
    if (hlsInstance) {
      hlsInstance.destroy();
      hlsInstance = null;
    }
  }

  function setLoading(isLoading) {
    els.tvLoading.hidden = !isLoading;
  }

  function setError(message) {
    if (!message) {
      els.tvErrorBanner.hidden = true;
      els.tvErrorBanner.textContent = '';
    } else {
      els.tvErrorBanner.textContent = message;
      els.tvErrorBanner.hidden = false;
    }
  }

  function playChannel(channelId, { autoplay = true } = {}) {
    const channel = state.channels.find((ch) => ch.id === channelId);
    if (!channel) return;

    state.activeChannelId = channel.id;
    updatePedestal(channel);
    renderChannelList();
    saveState();

    // Ensure monogram tint matches current logo background
    if (state.logoBg === 'light') {
      applyLogoBgMode('light');
    }

    destroyHls();
    setError('');
    setLoading(true);

    const video = els.tvVideo;
    video.pause();
    video.removeAttribute('src');
    video.load();

    if (!isSafeUrl(channel.url)) {
      setLoading(false);
      setError('ลิงก์สตรีมช่องนี้ไม่ถูกต้อง');
      return;
    }

    const isM3u8 = /\.m3u8(\?|$)/i.test(channel.url) || channel.url.includes('.m3u8');

    const tryPlay = () => {
      if (autoplay) {
        video.play().catch(() => {
          syncPlayerControls();
        });
      }
      syncPlayerControls();
    };

    if (isM3u8 && window.Hls && window.Hls.isSupported()) {
      hlsInstance = new window.Hls({
        enableWorker: true,
        lowLatencyMode: true,
      });

      hlsInstance.attachMedia(video);
      hlsInstance.on(window.Hls.Events.MEDIA_ATTACHED, () => {
        hlsInstance.loadSource(channel.url);
      });

      hlsInstance.on(window.Hls.Events.MANIFEST_PARSED, () => {
        setLoading(false);
        tryPlay();
      });

      hlsInstance.on(window.Hls.Events.ERROR, (_, data) => {
        if (!data?.fatal) return;
        if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR) {
          setError('สัญญาณขัดข้อง กำลังเชื่อมต่อใหม่...');
          hlsInstance.startLoad();
        } else if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR) {
          hlsInstance.recoverMediaError();
        } else {
          setLoading(false);
          setError('ไม่สามารถเล่นช่องนี้ได้ (อาจออฟไลน์หรือติด CORS)');
          destroyHls();
        }
      });
    } else if (isM3u8 && video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = channel.url;
      video.addEventListener(
        'loadedmetadata',
        () => {
          setLoading(false);
          tryPlay();
        },
        { once: true }
      );
    } else {
      video.src = channel.url;
      video.addEventListener(
        'loadedmetadata',
        () => {
          setLoading(false);
          tryPlay();
        },
        { once: true }
      );
    }
  }

  function stepChannel(delta) {
    const list = getFilteredChannels();
    const pool = list.length ? list : state.channels;
    if (!pool.length) return;

    const currentIdx = pool.findIndex((ch) => ch.id === state.activeChannelId);
    const nextIdx =
      currentIdx < 0 ? 0 : (currentIdx + delta + pool.length) % pool.length;
    const nextChannel = pool[nextIdx];
    playChannel(nextChannel.id, { autoplay: true });

    window.requestAnimationFrame(() => {
      const card = els.tvChannelList.querySelector(`[data-channel-id="${nextChannel.id}"]`);
      if (card) card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  }

  function cycleAspectRatio() {
    state.aspectIndex = (state.aspectIndex + 1) % ASPECT_MODES.length;
    syncPlayerControls();
    saveState();
    showToast(`อัตราส่วนภาพ: ${ASPECT_MODES[state.aspectIndex].label}`);
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      els.tvPlayerFrame.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  // =========================================================================
  // Import & Clear Handlers
  // =========================================================================

  async function handleImportFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;

    let totalAdded = 0;
    let totalSkipped = 0;

    for (const file of files) {
      const text = await file.text();
      const parsed = parseM3uChannels(text, 'ทั่วไป');
      const { added, skipped } = appendChannels(parsed);
      totalAdded += added;
      totalSkipped += skipped;
    }

    if (totalAdded === 0 && totalSkipped === 0) {
      showToast('ไม่พบลิงก์ช่องทีวีในไฟล์ M3U นี้');
      return;
    }

    if (!state.activeChannelId && state.channels.length > 0) {
      state.activeChannelId = state.channels[0].id;
    }

    saveState();
    renderAll();

    const skipNote = totalSkipped > 0 ? ` (ข้ามซ้ำ ${totalSkipped})` : '';
    showToast(`เพิ่มช่องทีวีสด ${totalAdded} ช่อง${skipNote}`);
  }

  async function handleImportUrl() {
    const url = els.tvUrlInput.value.trim();
    if (!isSafeUrl(url)) {
      showToast('กรุณากรอก URL ที่ขึ้นต้นด้วย http:// หรือ https://');
      return;
    }

    els.tvUrlLoadBtn.disabled = true;
    els.tvUrlLoadBtn.textContent = 'กำลังโหลด...';

    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const parsed = parseM3uChannels(text, 'ออนไลน์');
      const { added, skipped } = appendChannels(parsed);

      if (added === 0 && skipped === 0) {
        showToast('ไม่พบช่องทีวีใน URL นี้');
      } else {
        if (!state.activeChannelId && state.channels.length > 0) {
          state.activeChannelId = state.channels[0].id;
        }
        saveState();
        renderAll();
        els.tvUrlInput.value = '';
        els.tvUrlBar.hidden = true;
        els.tvUrlBtn.setAttribute('aria-expanded', 'false');
        const skipNote = skipped > 0 ? ` (ข้ามซ้ำ ${skipped})` : '';
        showToast(`นำเข้า ${added} ช่อง${skipNote}`);
      }
    } catch {
      showToast('โหลด URL ไม่สำเร็จ (อาจติด CORS หรือลิงก์ใช้งานไม่ได้)');
    } finally {
      els.tvUrlLoadBtn.disabled = false;
      els.tvUrlLoadBtn.textContent = 'โหลด';
    }
  }

  async function handleClearChannels() {
    if (!state.channels.length) {
      showToast('ไม่มีช่องทีวีสดให้ล้าง');
      return;
    }

    const confirmed = await confirmAction({
      title: 'ล้างรายการช่องทีวีสด',
      message: `ต้องการลบรายการช่องทีวีสดทั้งหมด ${state.channels.length} ช่องหรือไม่? (คลังซีรีส์จะไม่ได้รับผลกระทบ)`,
      confirmLabel: 'ล้างทั้งหมด',
    });

    if (!confirmed) return;

    destroyHls();
    els.tvVideo.pause();
    els.tvVideo.removeAttribute('src');
    els.tvVideo.load();
    setLoading(false);
    setError('');

    state.channels = [];
    state.favorites = [];
    state.activeChannelId = null;
    state.selectedGroup = 'all';

    saveState();
    renderAll();
    syncPlayerControls();
    showToast('ล้างรายการช่องทีวีสดแล้ว');
  }

  function updateClock() {
    const now = new Date();
    const formatted = now.toLocaleTimeString('th-TH', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    if (els.tvClock) els.tvClock.textContent = formatted;
  }

  // =========================================================================
  // Event Binding
  // =========================================================================

  function bindEvents() {
    // M3U import
    els.tvM3uInput.addEventListener('change', async (e) => {
      await handleImportFiles(e.target.files);
      e.target.value = '';
    });

    // URL loader toggle & submit
    els.tvUrlBtn.addEventListener('click', () => {
      const willOpen = els.tvUrlBar.hidden;
      els.tvUrlBar.hidden = !willOpen;
      els.tvUrlBtn.setAttribute('aria-expanded', String(willOpen));
      if (willOpen) els.tvUrlInput.focus();
    });
    els.tvUrlCancelBtn.addEventListener('click', () => {
      els.tvUrlBar.hidden = true;
      els.tvUrlBtn.setAttribute('aria-expanded', 'false');
    });
    els.tvUrlLoadBtn.addEventListener('click', handleImportUrl);
    els.tvUrlInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleImportUrl();
      }
    });

    // Clear channels
    els.tvClearBtn.addEventListener('click', handleClearChannels);

    // Search
    els.tvSearchInput.addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      els.tvSearchClearBtn.hidden = !state.searchQuery;
      renderChannelList();
    });
    els.tvSearchClearBtn.addEventListener('click', () => {
      state.searchQuery = '';
      els.tvSearchInput.value = '';
      els.tvSearchClearBtn.hidden = true;
      renderChannelList();
      els.tvSearchInput.focus();
    });

    // Logo background switcher (dark / light / glass)
    els.tvLogoBgSwitcher.querySelectorAll('[data-logo-bg-option]').forEach((btn) => {
      btn.addEventListener('click', () => {
        applyLogoBgMode(btn.dataset.logoBgOption);
      });
    });

    // Video controls
    els.tvPlayPauseBtn.addEventListener('click', () => {
      if (!els.tvVideo.currentSrc && state.activeChannelId) {
        playChannel(state.activeChannelId, { autoplay: true });
        return;
      }
      if (els.tvVideo.paused) {
        els.tvVideo.play().catch(() => {});
      } else {
        els.tvVideo.pause();
      }
    });

    els.tvMuteBtn.addEventListener('click', () => {
      state.muted = !state.muted;
      syncPlayerControls();
      saveState();
    });

    els.tvVolumeSlider.addEventListener('input', (e) => {
      const val = parseFloat(e.target.value);
      state.volume = Number.isFinite(val) ? val : 1;
      state.muted = state.volume === 0;
      syncPlayerControls();
      saveState();
    });

    els.tvAspectBtn.addEventListener('click', cycleAspectRatio);
    els.tvFullscreenBtn.addEventListener('click', toggleFullscreen);

    // Video element lifecycle
    els.tvVideo.addEventListener('play', syncPlayerControls);
    els.tvVideo.addEventListener('pause', syncPlayerControls);
    els.tvVideo.addEventListener('waiting', () => setLoading(true));
    els.tvVideo.addEventListener('playing', () => setLoading(false));
    els.tvVideo.addEventListener('error', () => {
      if (els.tvVideo.currentSrc) {
        setLoading(false);
        setError('เกิดข้อผิดพลาดในการโหลดสัญญาณสด ลองเปลี่ยนช่องอื่น');
      }
    });

    // Quick channel step via ArrowUp / ArrowDown when Live TV is visible
    document.addEventListener('keydown', (e) => {
      if (els.tvView.hidden) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'PageUp') {
        e.preventDefault();
        stepChannel(-1);
      } else if (e.key === 'PageDown') {
        e.preventDefault();
        stepChannel(1);
      }
    });
  }

  // =========================================================================
  // Initialize
  // =========================================================================

  function init() {
    loadState();
    bindModeRail();
    ensureChannelStepButtons();
    bindEvents();
    updateClock();
    window.setInterval(updateClock, 1000);

    renderAll();

    // Restore last active mode (tv or series)
    const lastMode = loadLastMode();
    setAppMode(lastMode, { persist: false, autoPlayCurrentTv: false });

    // Preload active channel manifest silently if returning to Live TV
    if (lastMode === 'tv' && state.activeChannelId) {
      playChannel(state.activeChannelId, { autoplay: false });
    }

    window.TvApp = {
      setMode: (mode) => setAppMode(mode, { persist: true, autoPlayCurrentTv: mode === 'tv' }),
      pause: () => els.tvVideo.pause(),
      nextChannel: () => stepChannel(1),
      prevChannel: () => stepChannel(-1),
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
