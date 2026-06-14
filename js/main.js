/**
 * RINX PAC - Main Application Script
 *
 * File: js/main.js
 *
 * Responsibilities:
 * - Theme management (dark-cool, dark-warm, light modes)
 * - Donor verification and Strike List functionality
 * - Dynamic rendering of the Most Wanted RINOs list (desktop table + mobile carousel)
 * - Battle Map / Seat Risk gamification
 * - Impact Simulator
 * - Filter modal and candidate detail modals
 * - CSV export and sharing features
 * - Endorsements page functionality (loading and rendering endorsements)
 *
 * This file works together with:
 * - styles.css (base styles)
 * - theme.css (semantic theme variables)
 *
 * Loaded on: index.html and endorsements.html
 */

let candidates = [];
let selectedRINOs = new Set();
let voteAddedSeats = 0;
let pendingBattleMapSync = null;
let currentSort = 'upset';
let strikeList = (() => {
  try {
    return JSON.parse(localStorage.getItem('strikeList')) || [];
  } catch (_) {
    return [];
  }
})();
const FILTER_STORAGE_KEY = 'rinxActiveFilters';
let activeFilters = {
  chambers: [],
  states: [],
  upsetMin: 0,
  upsetMax: 100,
  winProbMin: 0,
  winProbMax: 100,
  strikeListOnly: false
};

function persistFilters() {
  try {
    localStorage.setItem(FILTER_STORAGE_KEY, JSON.stringify(activeFilters));
  } catch (e) { /* ignore */ }
}

function loadPersistedFilters() {
  try {
    const raw = localStorage.getItem(FILTER_STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    activeFilters = {
      chambers: saved.chambers || [],
      states: saved.states || [],
      upsetMin: saved.upsetMin ?? 0,
      upsetMax: saved.upsetMax ?? 100,
      winProbMin: saved.winProbMin ?? 0,
      winProbMax: saved.winProbMax ?? 100,
      strikeListOnly: !!saved.strikeListOnly,
    };
    updateActiveFilterCount();
    updateActiveFilterChips();
  } catch (e) { /* ignore */ }
}
let currentQuickAmount = 47;
let currentCandidateId = null;
let districtTargeting = { byCandidateId: {}, byDistrict: {} };

window.strikeList = strikeList;
window.candidates = candidates;
window.districtTargeting = districtTargeting;

const rinoData = [
  { id: 1, candidateId: 5, name: 'Shane Massey', seats: 3, state: 'SC', districts: ['SC-01', 'SC-03', 'SC-07'], text: 'Shane Massey — sanctuary policies + $420k open-border PACs → 3 SC seats at risk', reason: 'Massey sanctuary policies' },
  { id: 2, candidateId: 6, name: 'Rodric Bray', seats: 4, state: 'IN', districts: ['IN-02', 'IN-05', 'IN-01'], text: 'Rodric Bray — $1.7T omnibus vote + establishment donors → 4 IN seats at risk', reason: 'Bray omnibus vote' },
  { id: 3, candidateId: 25, name: 'Mike Braun', seats: 2, state: 'IN', districts: ['IN-02', 'IN-05'], text: 'Mike Braun — redistricting protection + spending shields → 2 IN primaries lost', reason: 'Braun redistricting' },
  { id: 4, candidateId: 4, name: 'Larry Bucshon', seats: 5, state: 'IN', districts: ['IN-08'], text: 'Larry Bucshon — gun-control compromise + moderate PACs → 5-seat margins lost', reason: 'Bucshon gun-control' },
  { id: 5, candidateId: 15, name: 'Jim Lucas', seats: 3, state: 'IN', districts: ['IN-02', 'IN-05', 'IN-01'], text: 'Jim Lucas — redistricting shields for moderates → 3 additional RINO protections', reason: 'Lucas redistricting' }
];

let activeCards = new Set();
// === MOBILE MENU (TEST) ===
// Mobile menu toggle - production version with error handling
function toggleMobileMenu() {
  try {
    const menu = document.getElementById('mobile-menu');
    const btn = document.getElementById('mobile-menu-btn');

    if (!menu) {
      console.error('Mobile menu element (#mobile-menu) not found');
      return;
    }

    const isHidden = menu.classList.contains('hidden');

    if (isHidden) {
      menu.classList.remove('hidden');
      if (btn) btn.setAttribute('aria-expanded', 'true');
    } else {
      menu.classList.add('hidden');
      if (btn) btn.setAttribute('aria-expanded', 'false');
    }
  } catch (err) {
    console.error('toggleMobileMenu failed:', err);
  }
}

// Optional: close menu when clicking a mobile nav link (better UX)
function initMobileMenuAutoClose() {
  const mobileMenu = document.getElementById('mobile-menu');
  if (!mobileMenu) return;

  mobileMenu.addEventListener('click', (e) => {
    if (e.target.tagName === 'A') {
      mobileMenu.classList.add('hidden');
      const btn = document.getElementById('mobile-menu-btn');
      if (btn) btn.setAttribute('aria-expanded', 'false');
    }
  });
}

// Initialize on DOM ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initMobileMenuAutoClose);
} else {
  initMobileMenuAutoClose();
}

// === HERO VIDEO (deferred — after first paint) ===
function initHeroBackgroundVideo() {
  const video = document.getElementById('hero-bg-video');
  if (!video || video.dataset.mounted === '1') return;

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    video.removeAttribute('autoplay');
    return;
  }

  const src = video.dataset.src;
  if (!src) return;

  video.dataset.mounted = '1';
  const source = document.createElement('source');
  source.src = src;
  source.type = 'video/mp4';
  video.appendChild(source);
  video.load();

  const applyPlaybackRate = () => {
    try {
      video.playbackRate = 2.0;
    } catch (err) {
      console.warn('Could not set video playbackRate:', err);
    }
  };

  applyPlaybackRate();

  const playPromise = video.play();
  if (playPromise !== undefined) {
    playPromise.catch((err) => {
      console.warn('Hero video autoplay blocked:', err);
    });
  }

  video.addEventListener('error', () => {
    console.error('Hero video failed to load');
    video.style.display = 'none';
  });

  video.addEventListener('canplaythrough', applyPlaybackRate);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      video.pause();
    } else if (video.paused && video.dataset.mounted === '1') {
      video.play().catch(() => {});
    }
  });
}

function scheduleDeferredHeroVideo() {
  const video = document.getElementById('hero-bg-video');
  if (!video) return;

  const run = () => initHeroBackgroundVideo();
  if ('requestIdleCallback' in window) {
    requestIdleCallback(run, { timeout: 3000 });
  } else {
    window.addEventListener('load', run, { once: true });
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', scheduleDeferredHeroVideo);
} else {
  scheduleDeferredHeroVideo();
}

// === THEME SYSTEM (Aligned with theme.css) ===
const THEME_MODES = ['dark-cool', 'dark-warm', 'light'];
const THEME_ICONS = { 'dark-cool': '🌙', 'dark-warm': '🌙🔥', 'light': '☀️' };
let currentThemeIndex = 0;

function initTheme() {
  const body = document.body;
  let saved = null;
  try {
    saved = localStorage.getItem('rinxTheme');
  } catch (_) {}

  if (saved && THEME_MODES.includes(saved)) {
    body.setAttribute('data-theme', saved);
    currentThemeIndex = THEME_MODES.indexOf(saved);
  } else {
    body.setAttribute('data-theme', 'dark-cool');
    currentThemeIndex = 0;
    try {
      localStorage.setItem('rinxTheme', 'dark-cool');
    } catch (_) {}
  }
  updateThemeIcon();
}

function cycleTheme() {
  currentThemeIndex = (currentThemeIndex + 1) % THEME_MODES.length;
  const newTheme = THEME_MODES[currentThemeIndex];
  document.body.setAttribute('data-theme', newTheme);
  localStorage.setItem('rinxTheme', newTheme);
  updateThemeIcon();
}

function updateThemeIcon() {
  const btn = document.getElementById('theme-toggle');
  if (btn) btn.innerHTML = THEME_ICONS[document.body.getAttribute('data-theme')] || '🌙';
}
// === END THEME SYSTEM ===

function formatCompactAmount(amount) {
  if (amount >= 10000000) return '$' + (amount / 1000000).toFixed(0) + 'M';
  if (amount >= 1000000) return '$' + (amount / 1000000).toFixed(1) + 'M';
  return '$' + (amount / 1000).toFixed(0) + 'K';
}

function updateImpactSimulator() {
  const slider = document.getElementById('impact-slider');
  const valueEl = document.getElementById('slider-value');
  const raisedEl = document.getElementById('sim-raised');
  const challengersEl = document.getElementById('sim-challengers');
  const rinosEl = document.getElementById('sim-rinos');

  if (!slider || !valueEl || !raisedEl || !challengersEl || !rinosEl) return;

  const perDonor = parseInt(slider.value);
  valueEl.textContent = perDonor;

  const totalRaised = 100000 * perDonor;
  raisedEl.textContent = formatCompactAmount(totalRaised);

  const progress = (perDonor - 1) / 249;
  let yChallengers = Math.round(1 + progress * 39);
  yChallengers = Math.max(1, Math.min(40, yChallengers));
  challengersEl.textContent = yChallengers;

  let zRINOs = Math.round(yChallengers * 0.66);
  zRINOs = Math.max(1, Math.min(40, zRINOs));

  const boost = typeof window.getArmRunSimulatorBoost === 'function'
    ? window.getArmRunSimulatorBoost()
    : null;
  const footnote = document.getElementById('sim-segments-footnote');
  if (boost?.segmentCount) {
    const mult = 1 + boost.efficiencyPct / 100;
    yChallengers = Math.max(1, Math.min(40, Math.round(yChallengers * mult)));
    zRINOs = Math.max(1, Math.min(40, Math.round(zRINOs * mult)));
    if (footnote) {
      footnote.textContent = `Last arm run: ${boost.segmentCount} segments — outreach efficiency modeled +${boost.efficiencyPct}%`;
      footnote.classList.remove('hidden');
    }
  } else if (footnote) {
    footnote.classList.add('hidden');
    footnote.textContent = '';
  }

  challengersEl.textContent = yChallengers;
  rinosEl.textContent = zRINOs;

  if (window.districtMap?.isReady?.()) {
    if (window.districtMap.isEffectMapMode?.()) {
      window.districtMap.setSimulatorDefeats(zRINOs);
    } else {
      window.districtMap.setSimulatorDefeats(0);
    }
  } else if (document.getElementById('battle-map')) {
    scheduleBattleMapBoot();
  }
}

function resetImpactSimulator() {
  const slider = document.getElementById('impact-slider');
  if (slider) {
    slider.value = 1;
    try { localStorage.removeItem('rinxImpactSlider'); } catch (e) { /* ignore */ }
    updateImpactSimulator();
  }
}

function computeBattleSeatRisk() {
  let total = 0;
  activeCards.forEach((id) => {
    const item = rinoData.find((r) => r.id === id);
    if (item) total += item.seats;
  });
  return total;
}

function updateBattleSeatRiskDisplay(delta) {
  const total = computeBattleSeatRisk();
  const el = document.getElementById('battle-seat-risk-count') || document.getElementById('seat-risk');
  if (el) el.textContent = total;
  const legacy = document.getElementById('seat-risk');
  if (legacy && legacy !== el) legacy.textContent = total;
  if (delta) showIncrement(delta);
  if (typeof window.updatePrimaryTargetsCounter === 'function') window.updatePrimaryTargetsCounter();
}

function getSupporterState() {
  return window.RinxSupporterSession?.getState?.() || {
    role: (() => {
      try {
        const r = localStorage.getItem('rinxRole');
        return r === 'operator' || r === 'legacy' ? r : 'unset';
      } catch (_) {
        return 'unset';
      }
    })(),
    verified: (() => {
      try {
        return localStorage.getItem('rinxDonorVerified') === 'true';
      } catch (_) {
        return false;
      }
    })(),
    strikeList: strikeList,
  };
}

function canBuildStrikeList() {
  if (window.RinxSupporterSession?.canBuildStrikeListNow) {
    return window.RinxSupporterSession.canBuildStrikeListNow();
  }
  return getSupporterState().role === 'operator';
}

function canArmLive() {
  if (window.RinxSupporterSession?.canArmNow) {
    return window.RinxSupporterSession.canArmNow();
  }
  const st = getSupporterState();
  return st.role === 'operator' && st.verified === true;
}

class RinoStrikeManager {
  constructor() {
    const st = getSupporterState();
    this.strikeList = new Set(Array.isArray(st.strikeList) ? st.strikeList : strikeList);
    this.isPatron = st.verified === true;
    this.role = st.role || 'unset';
    this.initAnedotReturn();
    this.refreshGates();
  }

  get isDonorVerified() {
    return this.isPatron;
  }

  initAnedotReturn() {
    const params = new URLSearchParams(window.location.search);
    if (!params.has('donated') && !params.has('verified') && !params.get('amount')) return;
    const done = window.RinxSupporterSession?.verifyFromReturn?.(params);
    if (done?.then) {
      done.then(() => {
        if (history.replaceState) {
          history.replaceState({}, document.title, window.location.pathname);
        }
        this.refreshGates();
      });
    }
  }

  refreshGates() {
    const st = getSupporterState();
    this.isPatron = st.verified === true;
    this.role = st.role || 'unset';
    if (Array.isArray(st.strikeList)) {
      this.strikeList = new Set(st.strikeList);
      strikeList = [...st.strikeList];
      window.strikeList = strikeList;
    }
    this.updateDonorUI();
    updateStrikeListSummary();
    syncBattleMap();
    if (document.getElementById('most-wanted-enhanced')) renderList();
  }

  updateDonorUI() {
    const strikeBar = document.getElementById('strike-list-summary');
    if (strikeBar) {
      strikeBar.classList.toggle('hidden', !canBuildStrikeList() || this.strikeList.size === 0);
    }
  }

  _persistStrikeList() {
    strikeList = [...this.strikeList];
    window.strikeList = strikeList;
    window.RinxSupporterSession?.syncStrikeList?.(strikeList);
    updateStrikeListSummary();
    syncBattleMap();
    if (document.getElementById('most-wanted-enhanced')) renderList();
    document.dispatchEvent(new CustomEvent('strikeListUpdated', { detail: { strikeList } }));
  }

  addToStrikeList(id, candidateName = '') {
    if (!canBuildStrikeList()) {
      showToast('Operator console required to add targets to your strike list.');
      return false;
    }
    if (this.strikeList.has(id)) return false;
    this.strikeList.add(id);
    this._persistStrikeList();
    showToast(`Added to Strike List${candidateName ? `: ${candidateName}` : ''}`);
    if (typeof window.RinxAgencyLoop?.onFindTap === 'function') {
      window.RinxAgencyLoop.onFindTap(candidateName);
    }
    return true;
  }

  removeFromStrikeList(id, candidateName = '', options = {}) {
    if (!canBuildStrikeList()) {
      showToast('Operator console required to manage strike list.');
      return false;
    }
    if (!this.strikeList.has(id)) return false;
    const name = candidateName || candidates.find((c) => c.id === id)?.name || '';
    this.strikeList.delete(id);
    this._persistStrikeList();
    if (options.silent) {
      renderStrikeListModal();
      return true;
    }
    showToast(`Removed from Strike List${name ? `: ${name}` : ''}`, {
      undo: () => {
        this.strikeList.add(id);
        this._persistStrikeList();
        showToast(`Restored: ${name || 'target'}`);
        renderStrikeListModal();
      }
    });
    renderStrikeListModal();
    return true;
  }

  clearStrikeList(silent = false) {
    if (!canBuildStrikeList() || this.strikeList.size === 0) return false;
    this.strikeList.clear();
    this._persistStrikeList();
    if (!silent) showToast('Strike list cleared.');
    renderStrikeListModal();
    return true;
  }

  exportCSV(filteredData = null) {
    try {
      if (!canArmLive()) {
        showToast('Verify with a contribution to export live ops package.');
        return;
      }
      const data = filteredData || candidates || [];
      const headers = ['Rank','Name','State','Chamber','VoteScore','Upset','WinProb','Cash'];
      const rows = data.map((c, i) => [
        i + 1, c.name || '', c.state || '', c.chamber || '', c.voteScore || 0,
        Math.round((c.upset || 0) * 100), c.primaryWinProb || 40, c.totalDonorCash || 0
      ].join(','));
      const csv = [headers.join(','), ...rows].join('\n');
      const blob = new Blob([csv], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `rinx_strike_list_${new Date().toISOString().slice(0,10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      console.error('[RINX] CSV export failed:', e);
      showToast('Export error. Contact ops@rinx.win');
    }
  }
}

window.rinoManager = new RinoStrikeManager();

function initDonorSystem() {
  window.rinoManager.refreshGates();
  document.querySelectorAll('a[href*="anedot.com"]').forEach(link => {
    link.addEventListener('click', () => {
      localStorage.setItem('rinxPendingVerification', 'true');
    }, { once: true });
  });
}

// === GAMIFIED DONOR LEADERBOARD ===
function renderDonorLeaderboard() {
  const existing = document.getElementById('donor-leaderboard');
  if (existing) existing.remove();

  const container = document.createElement('div');
  container.id = 'donor-leaderboard';
  container.className = 'max-w-4xl mx-auto mt-12 bg-surface border-accent rounded-2xl p-8';

  container.innerHTML = `
    <div class="text-center mb-6">
      <h3 class="text-3xl font-black tracking-tighter">TOP STRIKERS</h3>
      <p class="text-sm text-secondary">Verified donors ranked by RINOs at risk</p>
    </div>
    <div class="space-y-3" id="leaderboard-list"></div>
    <p class="text-center text-xs text-muted mt-6">Swipe on mobile • Climb the board with every strike</p>
  `;

  const impactSection = document.getElementById('impact-simulator');
  if (impactSection) {
    impactSection.parentNode.insertBefore(container, impactSection.nextSibling);
  }

  populateLeaderboard();
  addLeaderboardSwipe();
}

function populateLeaderboard() {
  const list = document.getElementById('leaderboard-list');
  if (!list) return;

  const mockLeaders = [
    { name: "Patriot47", seats: 47, amount: 1250 },
    { name: "BorderHawk88", seats: 39, amount: 980 },
    { name: "RINO Slayer", seats: 31, amount: 750 },
    { name: "MAGA Donor", seats: 28, amount: 650 }
  ];

  list.innerHTML = mockLeaders.map((leader, index) => `
    <div class="flex items-center justify-between bg-base border-default rounded-xl px-6 py-4">
      <div class="flex items-center gap-4">
        <div class="text-2xl font-black text-primary-brand w-8">${index + 1}</div>
        <div>
          <div class="font-semibold">${leader.name}</div>
          <div class="text-xs text-secondary">$${leader.amount} donated</div>
        </div>
      </div>
      <div class="text-right">
        <div class="text-2xl font-black text-primary-brand">${leader.seats}</div>
        <div class="text-xs text-secondary">SEATS AT RISK</div>
      </div>
    </div>
  `).join('');
}

function addLeaderboardSwipe() {
  const leaderboard = document.getElementById('donor-leaderboard');
  if (!leaderboard) return;

  let startX = 0;
  leaderboard.addEventListener('touchstart', e => startX = e.touches[0].clientX);
  leaderboard.addEventListener('touchend', e => {
    const endX = e.changedTouches[0].clientX;
    if (startX - endX > 50) {
      showToast('More top strikers loading...');
    }
  });
}
// === END LEADERBOARD ===

function loadState() {
  try {
    const saved = localStorage.getItem('rinoActiveCards');
    if (saved) activeCards = new Set(JSON.parse(saved));
  } catch (e) { console.warn('Unable to load from localStorage'); }
}

function saveState() {
  try {
    localStorage.setItem('rinoActiveCards', JSON.stringify([...activeCards]));
  } catch (e) { console.warn('Unable to save to localStorage'); }
}

function battleCardTooltip(item) {
  const districts = item.districts?.length
    ? item.districts.join(', ')
    : (districtTargeting.byCandidateId?.[String(item.candidateId)]?.targetDistricts || []).join(', ');
  return districts
    ? `Highlights ${districts} on the battle map when active`
    : `Highlights vulnerable ${item.state} districts when active`;
}

function createCards() {
  const container = document.getElementById('battle-rinos');
  if (!container) return;
  container.innerHTML = '';
  rinoData.forEach(item => {
    const card = document.createElement('div');
    card.className = 'rino-card p-5 rounded-2xl border cursor-pointer bg-surface border-default focus:outline-none focus-visible:ring-2 focus-visible:ring-accent';
    card.setAttribute('tabindex', '0');
    card.setAttribute('role', 'button');
    card.setAttribute('aria-pressed', 'false');
    card.setAttribute('title', battleCardTooltip(item));
    card.dataset.id = item.id;
    card.dataset.seats = item.seats;
    const linked = candidates.find((c) => c.id === item.candidateId);
    const countdown = linked && typeof window.rinxPrimaryBadge === 'function'
      ? window.rinxPrimaryBadge(linked)
      : '';
    card.innerHTML = `
      <div class="flex items-start justify-between gap-2 mb-2">
        <span class="text-xs font-bold text-primary-brand uppercase tracking-wide">${item.name}</span>
        ${countdown}
      </div>
      <div class="text-sm leading-snug">${item.text}</div>`;
    card.addEventListener('click', () => toggleCard(card, item));
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleCard(card, item);
      }
    });
    container.appendChild(card);
    if (activeCards.has(item.id)) activateCard(card);
  });
}

function activateCard(card) {
  card.classList.add('rino-card--active');
  card.setAttribute('aria-pressed', 'true');
}

function deactivateCard(card) {
  card.classList.remove('rino-card--active');
  card.setAttribute('aria-pressed', 'false');
}

function scheduleBattleMapBoot() {
  window.rinxBootBattleMap?.().catch(() => {});
}

function flushPendingBattleMapSync() {
  if (!pendingBattleMapSync) return;
  const zoomState = pendingBattleMapSync.zoomState;
  pendingBattleMapSync = null;
  syncBattleMap(zoomState);
}

function syncBattleMap(zoomState) {
  if (!window.districtMap?.isReady?.()) {
    pendingBattleMapSync = {
      zoomState: zoomState !== undefined && zoomState !== null
        ? zoomState
        : (pendingBattleMapSync?.zoomState ?? null)
    };
    scheduleBattleMapBoot();
    return;
  }
  window.districtMap.setActiveBattleCards([...activeCards], rinoData, zoomState || null);
  const slider = document.getElementById('impact-slider');
  const rinosEl = document.getElementById('sim-rinos');
  const defeats = rinosEl ? parseInt(rinosEl.textContent, 10) : (slider ? Math.max(1, Math.round((1 + (parseInt(slider.value, 10) - 1) / 249) * 39) * 0.66) : 0);
  if (!Number.isNaN(defeats)) {
    window.districtMap.setSimulatorDefeats(
      window.districtMap.isEffectMapMode?.() ? defeats : 0
    );
  }
  window.districtMap.setRinoTargets(strikeList, districtTargeting);
}

function setMapBootStatus(msg, isError) {
  const el = document.getElementById('map-live-status');
  if (!el) return;
  el.textContent = msg;
  el.classList.toggle('map-live-error', !!isError);
}

async function loadDistrictTargeting() {
  const fallback = { byCandidateId: {}, byDistrict: {} };
  for (const path of ['/api/map-state', '/api/targeting', 'data/district-targeting.json']) {
    try {
      const res = await fetch(path, { cache: 'no-store' });
      if (!res.ok) continue;
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!ct.includes('json')) continue;
      const data = await res.json();
      if (data.targeting) {
        districtTargeting = {
          byCandidateId: data.targeting.byCandidateId || {},
          byDistrict: data.targeting.byDistrict || {}
        };
      } else {
        districtTargeting = {
          byCandidateId: data.byCandidateId || {},
          byDistrict: data.byDistrict || {}
        };
      }
      window.districtTargeting = districtTargeting;
      return districtTargeting;
    } catch {
      /* try next */
    }
  }
  districtTargeting = fallback;
  window.districtTargeting = districtTargeting;
  return districtTargeting;
}

function initMapControls() {
  const competitiveBtn = document.getElementById('map-competitive-btn');
  const syncBtn = document.getElementById('map-sync-btn');
  if (competitiveBtn) {
    competitiveBtn.addEventListener('click', () => {
      const on = competitiveBtn.getAttribute('aria-pressed') !== 'true';
      competitiveBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      if (window.districtMap) window.districtMap.setCompetitiveOnly(on);
    });
  }
  if (syncBtn) {
    syncBtn.addEventListener('click', async () => {
      syncBtn.disabled = true;
      try {
        await window.rinxBootBattleMap?.();
        if (window.districtMap) {
          await window.districtMap.syncNow();
          await loadDistrictTargeting();
          syncBattleMap();
        }
      } finally {
        syncBtn.disabled = false;
      }
    });
  }
}

window.rinxFinishBattleMapBoot = async function rinxFinishBattleMapBoot() {
  await loadDistrictTargeting();
  const ok = await window.districtMap.init();
  if (ok === false) throw new Error('district map init failed');
  const role = document.body?.dataset?.rinxRole;
  if (role === 'legacy') window.districtMap.setFixMapMode(false);
  else if (role === 'operator') window.districtMap.setFixMapMode(true);
  flushPendingBattleMapSync();
  if (!pendingBattleMapSync) syncBattleMap();
  try {
    await window.rinxEnsureTargetingEngine?.();
    window.refreshTargetingInput?.();
  } catch (err) {
    console.warn('[RINX] Targeting engine deferred (map still active):', err);
  }
  return ok;
};

window.rinxOnBattleMapBootFailed = function rinxOnBattleMapBootFailed(err) {
  console.error('[RINX] Map boot failed:', err);
  setMapBootStatus('Map failed to load — refresh or try again', true);
  const mapEl = document.getElementById('cd-map');
  if (mapEl && !mapEl.querySelector('.cd-map-loading')) {
    mapEl.innerHTML = '<div class="cd-map-loading"><p>Battle map could not start. <button type="button" class="map-tool-btn" onclick="location.reload()">Reload page</button></p></div>';
  }
};

function toggleCard(card, item) {
  const id = item.id;
  const isActive = activeCards.has(id);
  if (isActive) {
    activeCards.delete(id);
    deactivateCard(card);
    updateBattleSeatRiskDisplay(-item.seats);
  } else {
    activeCards.add(id);
    activateCard(card);
    updateBattleSeatRiskDisplay(item.seats);
  }
  saveState();
  syncBattleMap(isActive ? null : item.state);
}

function showIncrement(amount) {
  const incrementEl = document.getElementById('seat-increment');
  if (!incrementEl) return;
  incrementEl.textContent = amount > 0 ? `+${amount}` : amount;
  incrementEl.className = `text-sm ml-2 min-w-[2ch] transition-all ${amount > 0 ? 'text-green-400' : 'text-red-400'}`;
  setTimeout(() => {
    incrementEl.textContent = '';
    incrementEl.className = 'text-sm ml-2 min-w-[2ch] transition-all';
  }, 1200);
}

function updateTotal() {
  updateBattleSeatRiskDisplay();
}

function resetBattleCards(silent = false) {
  activeCards.clear();
  document.querySelectorAll('.rino-card').forEach((card) => deactivateCard(card));
  const incrementEl = document.getElementById('seat-increment');
  if (incrementEl) incrementEl.textContent = '';
  try { localStorage.removeItem('rinoActiveCards'); } catch (e) {}
  updateBattleSeatRiskDisplay();
  syncBattleMap();
  if (!silent) showToast('Battle card selections reset.');
}

function resetStrikeList() {
  if (strikeList.length === 0) {
    showToast('Strike list is already empty.');
    return;
  }
  if (!confirm('Clear your entire strike list?')) return;
  window.rinoManager.clearStrikeList();
}

function resetAllUserChoices() {
  if (!confirm('Reset battle cards, strike list, and impact simulator to defaults?')) return;
  resetBattleCards(true);
  if (strikeList.length) window.rinoManager.clearStrikeList(true);
  resetImpactSimulator();
  showToast('All interactive choices reset.');
}

function saveLastAmount(amount) {
  localStorage.setItem('lastQuickAmount', amount);
}

function loadLastAmount() {
  const saved = parseInt(localStorage.getItem('lastQuickAmount'));
  if (saved && [47,100,250,500].includes(saved)) {
    currentQuickAmount = saved;
    document.querySelectorAll('.quick-amount-btn').forEach(btn => {
      btn.classList.remove('active', 'border-accent');
      btn.classList.add('border-default');
      if (parseInt(btn.dataset.amount) === saved) {
        btn.classList.add('active', 'border-accent');
        btn.classList.remove('border-default');
      }
    });
  }
}

function selectQuickAmount(amount) {
  document.querySelectorAll('.quick-amount-btn').forEach(btn => {
    btn.classList.remove('active', 'border-accent');
    btn.classList.add('border-default');
    if (parseInt(btn.dataset.amount) === amount) {
      btn.classList.add('active', 'border-accent');
      btn.classList.remove('border-default');
    }
  });
  currentQuickAmount = amount;
  saveLastAmount(amount);
}

function quickDonate() {
  const isMonthly = document.getElementById('mini-monthly').checked;
  const amount = currentQuickAmount || 47;
  saveLastAmount(amount);
  let url;
  if (isMonthly) {
    url = `https://secure.anedot.com/rinx/donate-1?amount=${amount}&recurring=true&frequency=monthly`;
  } else {
    url = `https://secure.anedot.com/rinx/donate-1?amount=${amount}&donated=1`;
  }
  window.open(url, '_blank');
}

document.addEventListener('rinxSupporterState', () => {
  window.rinoManager?.refreshGates?.();
});

function openCandidateModal(candidate) {
  currentCandidateId = candidate.id;
  document.getElementById('modal-candidate-name').innerText = candidate.name;
  document.getElementById('modal-candidate-title').innerText = `${candidate.title} • ${candidate.state}`;
  document.getElementById('modal-vote-score').innerText = candidate.voteScore || 0;
  document.getElementById('modal-upset').innerText = Math.round((candidate.upset || 0) * 100);
  document.getElementById('modal-win-prob').innerText = (candidate.primaryWinProb || 40) + '%';
  document.getElementById('modal-cash').innerText = '$' + (candidate.totalDonorCash || 0).toLocaleString();
  document.getElementById('modal-reason').innerText = candidate.reason || 'Targeted for weak votes on immigration, spending, and borders';
  document.getElementById('modal-polling').innerText = candidate.polling || 'Latest polling: 41% – 37% (internal RINX tracking)';
  const previewEl = document.getElementById('modal-worst-vote-preview');
  if (previewEl) {
    previewEl.textContent = candidate.worstVotePreview || candidate.reason || 'See roll-call record for details.';
    previewEl.classList.toggle('hidden', !(candidate.worstVotePreview || candidate.reason));
  }
  const worstVoteLink = document.getElementById('modal-worst-vote');
  worstVoteLink.href = candidate.worstVoteLink || '#';
  const strikeBtn = document.getElementById('modal-strike-btn');
  const inList = strikeList.includes(candidate.id);
  const canStrike = canBuildStrikeList();
  strikeBtn.disabled = !canStrike;
  strikeBtn.className = inList
    ? 'flex-1 btn-outline px-6 py-3.5 rounded-xl text-sm font-bold'
    : 'flex-1 btn-primary px-6 py-3.5 rounded-xl text-sm font-bold';
  strikeBtn.innerText = !canStrike
    ? 'Operator console required'
    : inList ? '− Remove from Strike List' : '+ Add to Strike List';
  strikeBtn.onclick = () => {
    if (!canStrike) {
      showToast('Operator console required to add targets to your strike list.');
      return;
    }
    if (inList) {
      window.rinoManager.removeFromStrikeList(candidate.id, candidate.name);
      openCandidateModal(candidate);
    } else {
      addCurrentToStrikeList();
    }
  };
  document.getElementById('candidate-modal').classList.remove('hidden');
}

function closeCandidateModal() {
  document.getElementById('candidate-modal').classList.add('hidden');
  currentCandidateId = null;
}

function addCurrentToStrikeList() {
  if (currentCandidateId === null) return;
  const cand = candidates.find(c => c.id === currentCandidateId);
  if (window.rinoManager.addToStrikeList(currentCandidateId, cand ? cand.name : '')) {
    if (cand) openCandidateModal(cand);
    else closeCandidateModal();
  }
}

function strikeListButtonHtml(candidate, layout) {
  const inList = strikeList.includes(candidate.id);
  if (!canBuildStrikeList()) {
    return layout === 'mobile'
      ? `<div class="flex-1 text-xs px-3 py-2 bg-elevated rounded text-center text-secondary">Operator only</div>`
      : `<span class="text-xs text-secondary">—</span>`;
  }
  const cls = layout === 'mobile' ? 'flex-1 text-xs px-3 py-2 rounded' : 'px-3 py-1 text-xs rounded';
  if (inList) {
    return `<button onclick="window.rinoManager.removeFromStrikeList(${candidate.id}); event.stopImmediatePropagation();" class="${cls} btn-outline">Remove</button>`;
  }
  return `<button onclick="window.rinoManager.addToStrikeList(${candidate.id}); event.stopImmediatePropagation();" class="${cls} btn-xs-primary">+ Strike List</button>`;
}

function shareStrikeList() {
  if (strikeList.length === 0) {
    showToast("Strike List is empty");
    return;
  }
  const hash = '#strike=' + strikeList.join(',');
  const shareUrl = window.location.origin + window.location.pathname + hash;
  navigator.clipboard.writeText(shareUrl).then(() => {
    showToast('Strike List link copied! Paste anywhere.');
  }).catch(() => {
    showToast('Link: ' + shareUrl);
  });
}

function shareStrikeListTweet() {
  if (strikeList.length === 0) {
    showToast('Strike List is empty');
    return;
  }
  const hash = '#strike=' + strikeList.join(',');
  const shareUrl = window.location.origin + window.location.pathname + hash;
  const tweetText = encodeURIComponent(`My RINX Strike List (${strikeList.length} targets): ${shareUrl} - Eradicate RINOs.`);
  window.open(`https://x.com/intent/tweet?text=${tweetText}`, '_blank');
}

function loadStrikeFromHash() {
  const raw = window.location.hash.replace(/^#/, '');
  if (!raw) return;
  const params = new URLSearchParams(raw.includes('=') ? raw : `strike=${raw}`);
  if (!params.has('strike')) return;
  const ids = params.get('strike').split(',').map(Number).filter(Boolean);
  ids.forEach((id) => {
    if (!strikeList.includes(id)) strikeList.push(id);
  });
  localStorage.setItem('strikeList', JSON.stringify(strikeList));
  window.rinoManager.strikeList = new Set(strikeList);
  updateStrikeListSummary();
  if (ids.length && document.getElementById('battle-map')) {
    pendingBattleMapSync = { zoomState: null };
    scheduleBattleMapBoot();
  } else if (window.districtMap?.isReady?.()) {
    syncBattleMap();
  }
}

function sortCandidates(data, sortMode) {
  let sorted = [...data];
  if (sortMode === 'primaryDate') {
    sorted.sort((a, b) => {
      const da = a.primaryDate ? new Date(a.primaryDate).getTime() : Infinity;
      const db = b.primaryDate ? new Date(b.primaryDate).getTime() : Infinity;
      return da - db || (b.upset || 0) - (a.upset || 0);
    });
  } else if (sortMode === 'upset') {
    const maxVotes = Math.max(...sorted.map(c => c.votes || 0), 1);
    sorted.sort((a, b) => {
      const blendA = 0.5 * (a.upset || 0) + 0.5 * ((a.votes || 0) / maxVotes);
      const blendB = 0.5 * (b.upset || 0) + 0.5 * ((b.votes || 0) / maxVotes);
      return blendB - blendA;
    });
  } else if (sortMode === 'votes') {
    sorted.sort((a, b) => (b.votes || 0) - (a.votes || 0));
  } else if (sortMode === 'state') {
    sorted.sort((a, b) => a.state.localeCompare(b.state) || (b.votes || 0) - (a.votes || 0));
  } else if (sortMode === 'voteScore') {
    sorted.sort((a, b) => (b.voteScore || 0) - (a.voteScore || 0));
  }
  return sorted;
}

function filterCandidates(data) {
  return data.filter(candidate => {
    if (activeFilters.strikeListOnly && !strikeList.includes(candidate.id)) return false;
    if (activeFilters.chambers.length > 0 && !activeFilters.chambers.includes(candidate.chamber)) return false;
    if (activeFilters.states.length > 0 && !activeFilters.states.includes(candidate.state)) return false;
    const upsetValue = (candidate.upset || 0) * 100;
    if (upsetValue < activeFilters.upsetMin || upsetValue > activeFilters.upsetMax) return false;
    const winProb = candidate.primaryWinProb || 40;
    if (winProb < activeFilters.winProbMin || winProb > activeFilters.winProbMax) return false;
    return true;
  });
}

function renderDesktopTable(sortedCandidates) {
  const container = document.getElementById("most-wanted-enhanced");
  let html = `
    <div class="overflow-x-auto">
      <table class="w-full text-sm">
        <thead>
          <tr class="border-b border-default text-left">
            <th class="py-3 px-4">#</th>
            <th class="py-3 px-4">Candidate</th>
            <th class="py-3 px-4">Chamber</th>
            <th class="py-3 px-4 text-center">Vote Score</th>
            <th class="py-3 px-4 text-center">Upset</th>
            <th class="py-3 px-4 text-center">Win Prob</th>
            <th class="py-3 px-4 text-right">Cash On Hand</th>
            <th class="py-3 px-4 text-center">Actions</th>
          </tr>
        </thead>
        <tbody>
  `;
  sortedCandidates.forEach((candidate, index) => {
    const voteScore = candidate.voteScore || Math.round((candidate.upset || 0) * 50);
    const lastName = candidate.name.split(' ').pop().toLowerCase();
    const imgSrc = `/images/${lastName}-${candidate.state.toLowerCase()}.jpg`;
    html += `
      <tr class="border-b border-default hover:bg-surface cursor-pointer" onclick="openCandidateModal(candidates.find(c => c.id === ${candidate.id}))">
        <td class="py-4 px-4 font-black text-primary-brand">${(index + 1).toString().padStart(2, '00')}</td>
        <td class="py-4 px-4">
          <div class="flex items-center gap-3">
            <img src="${imgSrc}" alt="${candidate.name}" class="mw-candidate-photo w-10 h-10 object-cover rounded-xl" loading="lazy" onerror="candidatePhotoFallback(this)">
            <div>
              <div class="font-semibold flex flex-wrap items-center gap-2">${candidate.name}${typeof window.rinxPrimaryBadge === 'function' ? window.rinxPrimaryBadge(candidate) : ''}</div>
              <div class="text-xs text-secondary">${candidate.title} • ${candidate.state}</div>
            </div>
          </div>
        </td>
        <td class="py-4 px-4 text-secondary">${candidate.chamber}</td>
        <td class="py-4 px-4 text-center font-bold">${voteScore}</td>
        <td class="py-4 px-4 text-center">${Math.round((candidate.upset || 0) * 100)}</td>
        <td class="py-4 px-4 text-center">${candidate.primaryWinProb || 40}</td>
        <td class="py-4 px-4 text-right">$${(candidate.totalDonorCash || 0).toLocaleString()}</td>
        <td class="py-4 px-4">
          <div class="flex gap-2 justify-center">
            ${strikeListButtonHtml(candidate, 'desktop')}
            <a href="${candidate.worstVoteLink || '#'}" target="_blank" rel="noopener noreferrer" onclick="event.stopImmediatePropagation()" class="btn-xs-outline">Worst Vote</a>
          </div>
        </td>
      </tr>`;
  });
  html += `</tbody></table></div>`;
  container.innerHTML = html;
}

function renderMobileCarousel(sortedCandidates) {
  const container = document.getElementById("most-wanted-enhanced");
  let html = `<div class="flex gap-4 overflow-x-auto pb-4 snap-x snap-mandatory scrollbar-hide">`;
  sortedCandidates.forEach((candidate) => {
    const voteScore = candidate.voteScore || Math.round((candidate.upset || 0) * 50);
    const lastName = candidate.name.split(' ').pop().toLowerCase();
    const imgSrc = `/images/${lastName}-${candidate.state.toLowerCase()}.jpg`;
    html += `
      <div onclick="openCandidateModal(candidates.find(c => c.id === ${candidate.id}))" class="min-w-[280px] max-w-[280px] snap-start bg-surface border border-default rounded-2xl p-5 flex-shrink-0 cursor-pointer">
        <div class="flex items-center gap-4">
          <img src="${imgSrc}" alt="${candidate.name}" class="mw-candidate-photo w-16 h-16 object-cover rounded-xl" loading="lazy" onerror="candidatePhotoFallback(this)">
          <div>
            <div class="font-bold text-lg flex flex-wrap items-center gap-2">${candidate.name}${typeof window.rinxPrimaryBadge === 'function' ? window.rinxPrimaryBadge(candidate) : ''}</div>
            <div class="text-xs text-secondary">${candidate.title} • ${candidate.state}</div>
          </div>
        </div>
        <div class="mt-4 grid grid-cols-2 gap-3 text-sm">
          <div>
            <div class="text-secondary text-xs">Vote Score</div>
            <div class="font-bold text-xl">${voteScore}</div>
          </div>
          <div>
            <div class="text-secondary text-xs">Upset Score</div>
            <div class="font-bold text-xl">${Math.round((candidate.upset || 0) * 100)}</div>
          </div>
        </div>
        <div class="mt-4 flex gap-2">
          ${strikeListButtonHtml(candidate, 'mobile')}
          <a href="${candidate.worstVoteLink || '#'}" target="_blank" rel="noopener noreferrer" onclick="event.stopImmediatePropagation()" class="flex-1 btn-xs-outline text-center">Worst Vote</a>
        </div>
      </div>`;
  });
  html += `</div>`;
  container.innerHTML = html;
}

function renderMostWanted() {
  const container = document.getElementById("most-wanted-enhanced");
  if (!candidates || candidates.length === 0) {
    container.innerHTML = `<div class="text-center text-secondary py-8">No candidates available.</div>`;
    return;
  }

  const isMobile = window.innerWidth < 768;

  let data;

  if (isMobile) {
    const hasActiveFilters =
      activeFilters.strikeListOnly ||
      activeFilters.chambers.length > 0 ||
      activeFilters.states.length > 0 ||
      activeFilters.upsetMin > 0 ||
      activeFilters.upsetMax < 100 ||
      activeFilters.winProbMin > 0 ||
      activeFilters.winProbMax < 100;

    if (hasActiveFilters) {
      data = sortCandidates(candidates, currentSort);
      data = filterCandidates(data);
    } else {
      data = [...candidates];
    }
  } else {
    data = sortCandidates(candidates, currentSort);
    data = filterCandidates(data);
  }

  if (data.length === 0) {
    container.innerHTML = `
      <div class="text-center py-12">
        <div class="text-4xl mb-4">🔍</div>
        <div class="text-xl font-semibold">No results found</div>
        <div class="text-secondary mt-2">Try adjusting or clearing your filters</div>
      </div>
    `;
    updateActiveFilterChips();
    updateActiveFilterCount();
    updateStrikeListSummary();
    return;
  }

  if (isMobile) {
    renderMobileCarousel(data);
  } else {
    renderDesktopTable(data);
  }
  updateActiveFilterChips();
  updateActiveFilterCount();
  updateStrikeListSummary();
}

function renderList() {
  const sortSelect = document.getElementById('sort-select');
  if (sortSelect) {
    currentSort = sortSelect.value;
  }
  renderMostWanted();
}

function updateActiveFilterChips() {
  const chipsContainer = document.getElementById('active-filter-chips');
  if (!chipsContainer) return;
  chipsContainer.innerHTML = '';

  if (!activeFilters) return;

  const { chambers, states, upsetMin, upsetMax, winProbMin, winProbMax } = activeFilters;

  chambers.forEach(ch => addMainChip(chipsContainer, 'chamber', ch));
  states.forEach(st => addMainChip(chipsContainer, 'state', st));

  if (upsetMin > 0 || upsetMax < 100) {
    addMainChip(chipsContainer, 'upset', `${upsetMin}–${upsetMax}`);
  }
  if (winProbMin > 0 || winProbMax < 100) {
    addMainChip(chipsContainer, 'winprob', `${winProbMin}%–${winProbMax}%`);
  }
  if (activeFilters.strikeListOnly) {
    addMainChip(chipsContainer, 'strike', 'In my strike list');
  }
}

function addMainChip(container, type, value) {
  const chip = document.createElement('div');
  chip.className = 'inline-flex items-center gap-1 px-3 py-1 bg-elevated border-accent rounded-full text-xs';
  chip.innerHTML = `
    ${value}
    <span class="cursor-pointer text-primary-brand hover:text-primary ml-1" 
          onclick="removeMainFilterChip('${type}', '${value}', this)">×</span>
  `;
  container.appendChild(chip);
}

function removeMainFilterChip(type, value, element) {
  if (type === 'chamber') {
    activeFilters.chambers = activeFilters.chambers.filter(c => c !== value);
  } else if (type === 'state') {
    activeFilters.states = activeFilters.states.filter(s => s !== value);
  } else if (type === 'upset') {
    activeFilters.upsetMin = 0;
    activeFilters.upsetMax = 100;
  } else if (type === 'winprob') {
    activeFilters.winProbMin = 0;
    activeFilters.winProbMax = 100;
  } else if (type === 'strike') {
    activeFilters.strikeListOnly = false;
    const strikeOnly = document.getElementById('filter-strike-only');
    if (strikeOnly) strikeOnly.checked = false;
  }
  element.parentElement.remove();
  updateActiveFilterCount();
  persistFilters();
  renderList();
}

function updateStrikeListSummary() {
  const bar = document.getElementById('strike-list-summary');
  const countEl = document.getElementById('strike-list-count');
  if (bar && countEl) {
    countEl.textContent = strikeList.length;
    bar.classList.toggle('hidden', strikeList.length === 0);
  }
  if (typeof window.updatePrimaryTargetsCounter === 'function') {
    window.updatePrimaryTargetsCounter();
  }
  window.refreshTargetingInput?.();
}

function getStrikeListCandidates() {
  return strikeList
    .map((id) => candidates.find((c) => c.id === id))
    .filter(Boolean);
}

function renderStrikeListModal() {
  const listEl = document.getElementById('strike-list-modal-body');
  const armBtn = document.getElementById('strike-modal-arm-btn');
  if (!listEl) return;
  const items = getStrikeListCandidates();
  if (armBtn) armBtn.classList.toggle('hidden', !items.length);
  if (!items.length) {
    listEl.innerHTML = '<p class="text-sm text-secondary text-center py-6">Your strike list is empty. Add targets from the Most Wanted list.</p>';
    return;
  }
  listEl.innerHTML = items.map((c) => `
    <div class="flex items-center justify-between gap-3 py-3 border-b border-default last:border-0">
      <button type="button" class="text-left flex-1 hover:text-primary-brand" onclick="closeStrikeListModal(); openCandidateModal(candidates.find(x => x.id === ${c.id}))">
        <div class="font-semibold text-sm">${c.name}</div>
        <div class="text-xs text-secondary">${c.title} · ${c.state} · Upset ${Math.round((c.upset || 0) * 100)}</div>
      </button>
      <button type="button" class="btn-outline text-xs px-3 py-1.5 rounded-lg shrink-0" onclick="window.rinoManager.removeFromStrikeList(${c.id})">Remove</button>
    </div>
  `).join('');
}

function viewStrikeList() {
  const modal = document.getElementById('strike-list-modal');
  if (!modal) return;
  renderStrikeListModal();
  modal.classList.remove('hidden');
}

function closeStrikeListModal() {
  const modal = document.getElementById('strike-list-modal');
  if (modal) modal.classList.add('hidden');
}

function exportStrikeListFiltered() {
  if (typeof window.exportOpsPackage === 'function') {
    window.exportOpsPackage();
    return;
  }
  const list = getStrikeListCandidates();
  if (!list.length) {
    showToast('Strike List is empty — add targets first.');
    return;
  }
  window.rinoManager.exportCSV(list);
}

async function loadCandidates() {
  const container = document.getElementById("most-wanted-enhanced");
  container.innerHTML = `<div class="text-center py-8">Loading candidates...</div>`;

  const fullList = [
    { id:21, name:"Rodney Davis", title:"U.S. Representative", chamber:"U.S. House", state:"IL", votes:180, reason:"Omnibus supporter and bipartisan deals", upset:0.64, voteScore:0, worstVoteLink:"https://clerk.house.gov/Votes/2024117", photoUrl:"/images/davis-il.jpg", primaryWinProb:38, totalDonorCash:185000 },
    { id:22, name:"Tom Reed", title:"U.S. Representative", chamber:"U.S. House", state:"NY", votes:160, reason:"Bipartisan spending and donor ties", upset:0.63, voteScore:0, worstVoteLink:"https://clerk.house.gov/Votes/2023117", photoUrl:"/images/reed-ny.jpg", primaryWinProb:35, totalDonorCash:165000 },
    { id:23, name:"Peter King", title:"U.S. Representative", chamber:"U.S. House", state:"NY", votes:150, reason:"Establishment ties and compromises", upset:0.62, voteScore:0, worstVoteLink:"https://clerk.house.gov/Votes/2022117", photoUrl:"/images/king-ny.jpg", primaryWinProb:33, totalDonorCash:155000 },
    { id:24, name:"Jeff Fortenberry", title:"U.S. Representative", chamber:"U.S. House", state:"NE", votes:140, reason:"Spending votes and donor protection", upset:0.61, voteScore:0, worstVoteLink:"https://clerk.house.gov/Votes/2023117", photoUrl:"/images/fortenberry-ne.jpg", primaryWinProb:31, totalDonorCash:145000 },
    { id:3, name:"Ken Calvert", title:"U.S. Representative", chamber:"U.S. House", state:"CA", votes:195, reason:"Voted with Pelosi 5000+ times, border wall defunding, amnesty support", upset:0.82, voteScore:39, worstVoteLink:"https://clerk.house.gov/Votes/2024117", photoUrl:"/images/calvert-ca.jpg", primaryWinProb:81, totalDonorCash:920000 },
    { id:5, name:"Shane Massey", title:"State Senator", chamber:"State Senate", state:"SC", votes:790, reason:"Sanctuary policies + $420k open-border PACs", upset:0.85, voteScore:41, worstVoteLink:"https://www.scstatehouse.gov/votehistory.php?bill=1234", photoUrl:"/images/massey-sc.jpg", primaryWinProb:78, totalDonorCash:680000 },
    { id:1, name:"Susan Collins", title:"U.S. Senator", chamber:"U.S. Senate", state:"ME", votes:200, reason:"Gun-control support and repeated omnibus spending votes", upset:0.89, voteScore:46, worstVoteLink:"https://www.senate.gov/legislative/LIS/roll_call_votes/vote118-2.htm", photoUrl:"/images/collins-me.jpg", primaryWinProb:72, totalDonorCash:10250000 },
    { id:6, name:"Rodric Bray", title:"State Senator", chamber:"State Senate", state:"IN", votes:210, reason:"$1.7T omnibus vote + establishment donors", upset:0.83, voteScore:47, worstVoteLink:"https://iga.in.gov/legislative/2025/rollcalls/senate/123", photoUrl:"/images/bray-in.jpg", primaryWinProb:71, totalDonorCash:575000 },
    { id:25, name:"Mike Braun", title:"State Senator", chamber:"State Senate", state:"IN", votes:130, reason:"Redistricting and spending protection", upset:0.60, voteScore:48, worstVoteLink:"https://iga.in.gov/legislative/2025/rollcalls/senate/456", photoUrl:"/images/braun-in.jpg", primaryWinProb:69, totalDonorCash:195000 },
    { id:15, name:"Jim Lucas", title:"State Representative", chamber:"State House", state:"IN", votes:290, reason:"Redistricting protection for moderates", upset:0.69, voteScore:49, worstVoteLink:"https://iga.in.gov/legislative/2025/rollcalls/house/789", photoUrl:"/images/lucas-in.jpg", primaryWinProb:67, totalDonorCash:225000 },
    { id:2, name:"Maria Elvira Salazar", title:"U.S. Representative", chamber:"U.S. House", state:"FL", votes:400, reason:"Dignity Act Amnest + $5M globalist money", upset:0.87, voteScore:25, worstVoteLink:"https://clerk.house.gov/Votes/2024117", photoUrl:"/images/murkowski-ak.jpg", primaryWinProb:70, totalDonorCash:1450000 },
    { id:10, name:"David Schweikert", title:"U.S. Representative", chamber:"U.S. House", state:"AZ", votes:490, reason:"Spending deals and donor protection", upset:0.74, voteScore:51, worstVoteLink:"https://clerk.house.gov/Votes/2024117", photoUrl:"/images/schweikert-az.jpg", primaryWinProb:64, totalDonorCash:485000 },
    { id:16, name:"Mitch Carmichael", title:"State Senator", chamber:"State Senate", state:"WV", votes:270, reason:"Spending and establishment alignment", upset:0.68, voteScore:52, worstVoteLink:"https://www.wvlegislature.gov/Senate1/rollcalls.cfm", photoUrl:"/images/carmichael-wv.jpg", primaryWinProb:58, totalDonorCash:210000 },
    { id:4, name:"Larry Bucshon", title:"U.S. Representative", chamber:"U.S. House", state:"IN", votes:256, reason:"Gun-control compromise + $390k moderate PACs", upset:0.83, voteScore:53, worstVoteLink:"https://clerk.house.gov/Votes/2023117", photoUrl:"/images/bucshon-in.jpg", primaryWinProb:65, totalDonorCash:565000 },
    { id:17, name:"Mark Obenshain", title:"State Senator", chamber:"State Senate", state:"VA", votes:250, reason:"Moderate spending and budget deals", upset:0.67, voteScore:54, worstVoteLink:"https://virginiageneralassembly.gov/house/rollcalls/2025/", photoUrl:"/images/obenshain-va.jpg", primaryWinProb:49, totalDonorCash:185000 },
    { id:13, name:"Greg Pence", title:"U.S. Representative", chamber:"U.S. House", state:"IN", votes:350, reason:"Weak immigration votes + PAC support", upset:0.71, voteScore:55, worstVoteLink:"https://clerk.house.gov/Votes/2024117", photoUrl:"/images/pence-in.jpg", primaryWinProb:61, totalDonorCash:275000 },
    { id:8, name:"Mike Kelly", title:"U.S. Representative", chamber:"U.S. House", state:"PA", votes:300, reason:"Low conservative voting scores, bipartisan spending deals", upset:0.77, voteScore:56, worstVoteLink:"https://clerk.house.gov/Votes/2024117", photoUrl:"/images/kelly-pa.jpg", primaryWinProb:59, totalDonorCash:510000 },
    { id:11, name:"Mike Simpson", title:"U.S. Representative", chamber:"U.S. House", state:"ID", votes:305, reason:"Omnibus spending support", upset:0.73, voteScore:57, worstVoteLink:"https://clerk.house.gov/Votes/2024117", photoUrl:"/images/simpson-id.jpg", primaryWinProb:48, totalDonorCash:335000 },
    { id:18, name:"John Braun", title:"State Senator", chamber:"State Senate", state:"WA", votes:230, reason:"Bipartisan budget and spending record", upset:0.66, voteScore:58, worstVoteLink:"https://app.leg.wa.gov/rollcalls/2025/senate/", photoUrl:"/images/braun-wa.jpg", primaryWinProb:42, totalDonorCash:165000 },
    { id:9, name:"Ann Wagner", title:"U.S. Representative", chamber:"U.S. House", state:"MO", votes:545, reason:"Redistricting protection + establishment donors", upset:0.75, voteScore:59, worstVoteLink:"https://clerk.house.gov/Votes/2024117", photoUrl:"/images/wagner-mo.jpg", primaryWinProb:52, totalDonorCash:455000 },
    { id:12, name:"Chris Smith", title:"U.S. Representative", chamber:"U.S. House", state:"NJ", votes:380, reason:"Moderate immigration and spending record", upset:0.72, voteScore:60, worstVoteLink:"https://clerk.house.gov/Votes/2024117", photoUrl:"/images/smith-nj.jpg", primaryWinProb:45, totalDonorCash:295000 },
    { id:14, name:"Victoria Spartz", title:"U.S. Representative", chamber:"U.S. House", state:"IN", votes:310, reason:"Cultural and spending compromises", upset:0.70, voteScore:62, worstVoteLink:"https://clerk.house.gov/Votes/2024117", photoUrl:"/images/spartz-in.jpg", primaryWinProb:55, totalDonorCash:255000 },
    { id:28, name:"Brian Fitzpatrick", title:"U.S. Representative", chamber:"U.S. House", state:"PA", votes:480, reason:"Moderate voting record and bipartisan deals", upset:0.75, voteScore:55, worstVoteLink:"https://clerk.house.gov/Votes/2024117", photoUrl:"/images/fitzpatrick-pa.jpg", primaryWinProb:60, totalDonorCash:475000 },
    { id:27, name:"Shelley Moore Capito", title:"U.S. Senator", chamber:"U.S. Senate", state:"WV", votes:375, reason:"Bipartisan infrastructure and spending votes", upset:0.77, voteScore:57, worstVoteLink:"https://www.senate.gov/legislative/LIS/roll_call_votes/vote118-2.htm", photoUrl:"/images/capito-wv.jpg", primaryWinProb:63, totalDonorCash:1250000 }
  ];

  try {
    let data = null;
    for (const path of ['top25rinos.json', 'top25RINOs.json']) {
      const response = await fetch(path, { cache: 'no-store' });
      if (response.ok) {
        data = await response.json();
        break;
      }
    }
    if (!data) throw new Error('Candidate JSON not found');
    let loaded = (data.candidates || data)
      .filter(r => r.retiring !== true && r.retired !== true && r.defeated !== true)
      .map(c => ({
        ...c,
        voteScore: c.voteScore || Math.round((c.upset || 0.5) * 50),
        photoUrl: c.photoUrl || `/images/${c.name.split(' ').pop().toLowerCase()}-${c.state.toLowerCase()}.jpg`,
        primaryWinProb: c.primaryWinProb || 40,
        totalDonorCash: c.totalDonorCash || 0
      }));

    if (loaded.length < 20) {
      console.warn('[RINX] Loaded list too small – forcing full authoritative list');
      loaded = fullList;
    }
    candidates = loaded;
  } catch (e) {
    console.warn('[RINX] JSON fetch failed – using full authoritative list', e);
    candidates = fullList;
  }

  console.log('[RINX] Final candidates loaded for mobile/desktop:', candidates.length);
  window.candidates = candidates;
  window.refreshTargetingInput?.();
  renderList();
}

function showToast(message, options) {
  if (typeof window.showToast === 'function' && window.showToast !== showToast) {
    return window.showToast(message, options);
  }
  const toast = document.getElementById('toast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.remove('hidden');
  setTimeout(() => toast.classList.add('hidden'), options?.undo ? 6000 : 3000);
}

window.showToast = showToast;
window.computeBattleSeatRisk = computeBattleSeatRisk;
window.updateBattleSeatRiskDisplay = updateBattleSeatRiskDisplay;
window.populateLeaderboard = populateLeaderboard;
window.getStrikeListCandidates = getStrikeListCandidates;

function simulatePythonRun() {
  document.getElementById('targeting-engine')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  showToast('Use ARM STRIKE in Strike Segments to load outreach ranges.');
}

function exportStrikeList() {
  exportStrikeListFiltered();
}

function sharePage() {
  navigator.clipboard.writeText(window.location.href).then(() => showToast('Link copied!'));
}

function showFilterModal() {
  const modal = document.getElementById('filter-modal');
  if (!modal) return;
  modal.classList.remove('hidden');
  populateFilterStates();
  syncFilterUIFromActiveFilters();
  updateModalChips();
}

function closeFilterModal() {
  document.getElementById('filter-modal').classList.add('hidden');
}

function populateFilterStates() {
  const container = document.getElementById('filter-states');
  if (!container || !candidates || candidates.length === 0) return;
  const uniqueStates = [...new Set(candidates.map(c => c.state))].sort();
  container.innerHTML = '';
  uniqueStates.forEach(state => {
    const label = document.createElement('label');
    label.className = 'flex items-center gap-2';
    label.innerHTML = `
      <input type="checkbox" class="filter-state accent-primary-brand" value="${state}">
      <span>${state}</span>
    `;
    container.appendChild(label);
  });
}

function syncFilterUIFromActiveFilters() {
  document.querySelectorAll('.filter-chamber').forEach(cb => {
    cb.checked = activeFilters.chambers.includes(cb.value);
  });
  document.querySelectorAll('.filter-state').forEach(cb => {
    cb.checked = activeFilters.states.includes(cb.value);
  });
  const strikeOnly = document.getElementById('filter-strike-only');
  if (strikeOnly) strikeOnly.checked = !!activeFilters.strikeListOnly;
  const upsetMin = document.getElementById('upset-min');
  const upsetMax = document.getElementById('upset-max');
  const winMin = document.getElementById('winprob-min');
  const winMax = document.getElementById('winprob-max');
  if (upsetMin) upsetMin.value = activeFilters.upsetMin || 0;
  if (upsetMax) upsetMax.value = activeFilters.upsetMax || 100;
  if (winMin) winMin.value = activeFilters.winProbMin || 0;
  if (winMax) winMax.value = activeFilters.winProbMax || 100;
  updateRangeLabels();
}

function updateRangeLabels() {
  const upsetMin = document.getElementById('upset-min');
  const upsetMax = document.getElementById('upset-max');
  const winMin = document.getElementById('winprob-min');
  const winMax = document.getElementById('winprob-max');
  const upsetLabel = document.getElementById('upset-range-label');
  const winLabel = document.getElementById('winprob-range-label');
  if (upsetMin && upsetMax && upsetLabel) {
    upsetLabel.textContent = `${upsetMin.value} – ${upsetMax.value}`;
  }
  if (winMin && winMax && winLabel) {
    winLabel.textContent = `${winMin.value}% – ${winMax.value}%`;
  }
}

function addSliderListeners() {
  ['upset-min','upset-max','winprob-min','winprob-max'].forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      el.addEventListener('input', () => {
        updateRangeLabels();
        updateModalChips();
      });
    }
  });
}

function getCurrentFilterValues() {
  const chambers = Array.from(document.querySelectorAll('.filter-chamber:checked')).map(cb => cb.value);
  const states = Array.from(document.querySelectorAll('.filter-state:checked')).map(cb => cb.value);
  const upsetMin = parseInt(document.getElementById('upset-min')?.value || 0);
  const upsetMax = parseInt(document.getElementById('upset-max')?.value || 100);
  const winMin = parseInt(document.getElementById('winprob-min')?.value || 0);
  const winMax = parseInt(document.getElementById('winprob-max')?.value || 100);
  const strikeListOnly = !!document.getElementById('filter-strike-only')?.checked;
  return { chambers, states, upsetMin, upsetMax, winProbMin: winMin, winProbMax: winMax, strikeListOnly };
}

function updateModalChips() {
  const chipContainer = document.getElementById('modal-active-chips');
  if (!chipContainer) return;
  chipContainer.innerHTML = '';
  const vals = getCurrentFilterValues();
  vals.chambers.forEach(ch => addModalChip(chipContainer, 'chamber', ch));
  vals.states.forEach(st => addModalChip(chipContainer, 'state', st));
  if (vals.upsetMin > 0 || vals.upsetMax < 100) {
    addModalChip(chipContainer, 'upset', `${vals.upsetMin}-${vals.upsetMax}`);
  }
  if (vals.winProbMin > 0 || vals.winProbMax < 100) {
    addModalChip(chipContainer, 'winprob', `${vals.winProbMin}-${vals.winProbMax}`);
  }
}

function addModalChip(container, type, value) {
  const chip = document.createElement('div');
  chip.className = 'inline-flex items-center gap-1 px-3 py-1 bg-elevated border-accent rounded-full text-xs';
  chip.innerHTML = `${value} <span class="cursor-pointer text-primary-brand hover:text-primary ml-1" onclick="removeFilterChip('${type}','${value}', this)">×</span>`;
  container.appendChild(chip);
}

function removeFilterChip(type, value, element) {
  if (type === 'chamber') activeFilters.chambers = activeFilters.chambers.filter(c => c !== value);
  if (type === 'state') activeFilters.states = activeFilters.states.filter(s => s !== value);
  element.parentElement.remove();
  updateActiveFilterCount();
  renderList();
  document.querySelectorAll('.filter-chamber, .filter-state').forEach(cb => {
    if ((type === 'chamber' && cb.value === value) || (type === 'state' && cb.value === value)) cb.checked = false;
  });
}

function applyFilters() {
  const vals = getCurrentFilterValues();
  activeFilters.chambers = vals.chambers;
  activeFilters.states = vals.states;
  activeFilters.upsetMin = vals.upsetMin;
  activeFilters.upsetMax = vals.upsetMax;
  activeFilters.winProbMin = vals.winProbMin;
  activeFilters.winProbMax = vals.winProbMax;
  activeFilters.strikeListOnly = vals.strikeListOnly;
  updateActiveFilterCount();
  updateActiveFilterChips();
  persistFilters();
  closeFilterModal();
  renderList();
}

function clearFilters() {
  activeFilters = { chambers: [], states: [], upsetMin: 0, upsetMax: 100, winProbMin: 0, winProbMax: 100, strikeListOnly: false };
  const strikeOnly = document.getElementById('filter-strike-only');
  if (strikeOnly) strikeOnly.checked = false;
  document.querySelectorAll('.filter-chamber, .filter-state').forEach(cb => cb.checked = false);
  const upsetMin = document.getElementById('upset-min');
  const upsetMax = document.getElementById('upset-max');
  const winMin = document.getElementById('winprob-min');
  const winMax = document.getElementById('winprob-max');
  if (upsetMin) upsetMin.value = 0;
  if (upsetMax) upsetMax.value = 100;
  if (winMin) winMin.value = 0;
  if (winMax) winMax.value = 100;
  updateRangeLabels();
  const modalChips = document.getElementById('modal-active-chips');
  if (modalChips) modalChips.innerHTML = '';
  try { localStorage.removeItem(FILTER_STORAGE_KEY); } catch (e) { /* ignore */ }
  updateActiveFilterCount();
  updateActiveFilterChips();
  closeFilterModal();
  renderList();
}

function updateActiveFilterCount() {
  const countEl = document.getElementById('active-filter-count');
  if (!countEl) return;
  let count = activeFilters.chambers.length + activeFilters.states.length;
  if (activeFilters.strikeListOnly) count++;
  if (activeFilters.upsetMin > 0 || activeFilters.upsetMax < 100) count++;
  if (activeFilters.winProbMin > 0 || activeFilters.winProbMax < 100) count++;
  countEl.textContent = count;
  countEl.classList.toggle('hidden', count === 0);
}

// === ENDORSEMENTS PAGE FUNCTIONS ===
let endorsements = [];

async function loadEndorsements() {
  const grid = document.getElementById('endorsements-grid');
  const loading = document.getElementById('endorsements-loading');

  if (loading) loading.classList.remove('hidden');
  if (grid) grid.innerHTML = '';

  try {
    // Static hosts (Cloudflare Pages) often return 200 HTML for /api/* — must verify JSON before parsing.
    const sources = ['/endorsements.json', '/api/endorsements'];
    let list = null;

    for (const url of sources) {
      try {
        const response = await fetch(url, { cache: 'no-store' });
        if (!response.ok) continue;
        const contentType = (response.headers.get('content-type') || '').toLowerCase();
        if (!contentType.includes('json')) continue;
        const parsed = await response.json();
        const rows = Array.isArray(parsed) ? parsed : (parsed?.endorsements || []);
        if (rows.length > 0) {
          list = rows;
          break;
        }
      } catch {
        continue;
      }
    }

    if (!list) throw new Error('Endorsements not found');

    endorsements = list;
    renderEndorsements();

  } catch (error) {
    console.error('[RINX] Failed to load endorsements.json:', error);
    
    if (grid) {
      grid.innerHTML = `
        <div class="col-span-full text-center py-12">
          <div class="text-4xl mb-4">⚠️</div>
          <p class="text-lg font-semibold">Unable to load endorsements</p>
          <p class="text-secondary mt-2">Please try refreshing the page.</p>
        </div>
      `;
    }
  } finally {
    if (loading) loading.classList.add('hidden');
  }
}

function renderEndorsements() {
  const grid = document.getElementById('endorsements-grid');
  if (!grid) return;
  grid.innerHTML = '';

  endorsements.forEach((cand) => {
    const tags = (cand.tags || []).slice(0, 2).map((t) =>
      `<span class="text-[10px] uppercase tracking-wide px-2 py-0.5 rounded-full border border-accent text-primary-brand">${t}</span>`
    ).join('');
    const highlights = (cand.highlights || []).slice(0, 2).map((h) =>
      `<li class="text-xs text-secondary">• ${h}</li>`
    ).join('');

    const card = document.createElement('div');
    card.className = 'endorse-card bg-surface border border-accent rounded-2xl p-6 cursor-pointer mobile-tap flex flex-col h-full';
    card.innerHTML = `
      <div class="flex flex-wrap items-start justify-between gap-2">
        <div class="font-bold text-xl leading-tight">${cand.name}</div>
        <div class="flex flex-wrap gap-1">${tags}</div>
      </div>
      <div class="text-sm text-secondary mt-1">${cand.title} · ${cand.state}${cand.district ? ` · ${cand.district}` : ''}</div>
      <p class="mt-4 text-sm text-secondary line-clamp-3 flex-1">${cand.reason}</p>
      ${highlights ? `<ul class="mt-3 space-y-1">${highlights}</ul>` : ''}
      <button type="button" class="mt-6 w-full btn-primary py-3 rounded-xl text-sm font-semibold">View Details &amp; Donate</button>
    `;
    card.onclick = (e) => {
      if (e.target.tagName === 'BUTTON') openEndorseModal(cand);
      else openEndorseModal(cand);
    };
    grid.appendChild(card);
  });
}

let currentCand = null;

function openEndorseModal(cand) {
  currentCand = cand;
  document.getElementById('modal-name').innerText = cand.name;
  document.getElementById('modal-title').innerText = `${cand.title} · ${cand.state}${cand.district ? ` · ${cand.district}` : ''}`;
  document.getElementById('modal-reason').innerText = cand.reason;
  const highlightsEl = document.getElementById('modal-highlights');
  if (highlightsEl) {
    const items = cand.highlights || [];
    highlightsEl.innerHTML = items.length
      ? `<div class="text-xs text-secondary mb-2 font-semibold uppercase tracking-wide">Key record</div><ul class="space-y-2 text-sm">${items.map((h) => `<li class="flex gap-2"><span class="text-primary-brand">✓</span><span>${h}</span></li>`).join('')}</ul>`
      : '';
  }
  const tagsEl = document.getElementById('modal-tags');
  if (tagsEl) {
    tagsEl.innerHTML = (cand.tags || []).map((t) =>
      `<span class="text-xs px-2 py-1 rounded-lg bg-base border border-default">${t}</span>`
    ).join('');
  }
  document.getElementById('modal-donate').href = cand.donate || 'https://secure.anedot.com/rinx/donate-1';
  document.getElementById('endorse-modal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeModal() {
  document.getElementById('endorse-modal').classList.add('hidden');
  document.body.style.overflow = '';
  currentCand = null;
}

function openModal(cand) { openEndorseModal(cand); }
// === END ENDORSEMENTS PAGE FUNCTIONS ===

document.addEventListener("DOMContentLoaded", () => {
  initTheme();
  loadStrikeFromHash();
  loadLastAmount();

  const endorsementsGrid = document.getElementById('endorsements-grid');
  const isEndorsementsPage = !!endorsementsGrid && !document.getElementById('most-wanted-enhanced');

  if (isEndorsementsPage) {
    initDonorSystem();
    loadEndorsements();
  } else {
    // Load Most Wanted / Battle Map content (index.html)
    if (document.getElementById("most-wanted-enhanced")) {
      loadCandidates().then(() => {
        if (typeof createCards === 'function') createCards();
      });
    }

    const resetBtn = document.getElementById('reset-btn');
    if (resetBtn) resetBtn.addEventListener('click', resetBattleCards);
    const resetStrikeBtn = document.getElementById('reset-strike-btn');
    if (resetStrikeBtn) resetStrikeBtn.addEventListener('click', resetStrikeList);
    const resetAllBtn = document.getElementById('reset-all-user-btn');
    if (resetAllBtn) resetAllBtn.addEventListener('click', resetAllUserChoices);

    loadState();
    createCards();
    updateTotal();
    initMapControls();
    if (document.getElementById('map-live-status')) {
      setMapBootStatus('Battle map loads when you scroll here', false);
    }
    loadPersistedFilters();
    initDonorSystem();
    updateStrikeListSummary();
    renderDonorLeaderboard();

    if (endorsementsGrid) loadEndorsements();
  }

  const slider = document.getElementById('impact-slider');
  if (slider) {
    slider.value = 1;
    updateImpactSimulator();
    slider.addEventListener('input', updateImpactSimulator);
  }

  setTimeout(() => {
    addSliderListeners();
  }, 500);

  // Keyboard support for modals
  document.addEventListener('keydown', (e) => {
    const candidateModal = document.getElementById('candidate-modal');
    const endorseModal = document.getElementById('endorse-modal');
    const filterModal = document.getElementById('filter-modal');
    const strikeModal = document.getElementById('strike-list-modal');

    if (e.key === 'Escape') {
      if (candidateModal && !candidateModal.classList.contains('hidden')) {
        closeCandidateModal();
      } else if (strikeModal && !strikeModal.classList.contains('hidden')) {
        closeStrikeListModal();
      } else if (filterModal && !filterModal.classList.contains('hidden')) {
        closeFilterModal();
      } else if (endorseModal && !endorseModal.classList.contains('hidden')) {
        closeModal();
      }
    }
  });
});
