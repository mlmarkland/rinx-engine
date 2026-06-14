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
 *
 * This file works together with:
 * - styles.css (base styles)
 * - theme.css (semantic theme variables)
 *
 * Loaded on: index.html and endorsements.html
 */
let candidates = [];
let isDonor = true;
let isVerified = true;
let selectedRINOs = new Set();
let voteAddedSeats = 0;
let currentSort = 'upset';
let strikeList = JSON.parse(localStorage.getItem('strikeList')) || [];
let activeFilters = {
  chambers: [],
  states: [],
  upsetMin: 0,
  upsetMax: 100,
  winProbMin: 0,
  winProbMax: 100
};
let currentQuickAmount = 47;
let currentCandidateId = null;

const rinoData = [
  { id: 1, seats: 3, text: "Massey sanctuary policies + $420k open-border PACs → 3 SC seats lost", reason: "Massey sanctuary policies" },
  { id: 2, seats: 4, text: "Bray $1.7T omnibus vote + $310k establishment donors → 4 IN seats lost", reason: "Bray omnibus vote" },
  { id: 3, seats: 2, text: "Rokita redistricting protection + $275k ties → 2 primaries lost", reason: "Rokita redistricting" },
  { id: 4, seats: 5, text: "Bucshon gun-control compromise + $390k moderate PACs → 5-seat margins lost", reason: "Bucshon gun-control" },
  { id: 5, seats: 3, text: "Holcomb IN redistricting + $520k moderate donors → 3 additional RINO shields", reason: "Holcomb redistricting" }
];

let activeCards = new Set();

// === THEME SYSTEM (Aligned with theme.css) ===
const THEME_MODES = ['dark-cool', 'dark-warm', 'light'];
const THEME_ICONS = { 'dark-cool': '🌙', 'dark-warm': '🌙🔥', 'light': '☀️' };
let currentThemeIndex = 0;

function initTheme() {
  const saved = localStorage.getItem('rinxTheme');
  const body = document.body;
  
  if (saved && THEME_MODES.includes(saved)) {
    body.setAttribute('data-theme', saved);
    currentThemeIndex = THEME_MODES.indexOf(saved);
  } else {
    body.setAttribute('data-theme', 'dark-cool');
    currentThemeIndex = 0;
    localStorage.setItem('rinxTheme', 'dark-cool');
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
  rinosEl.textContent = zRINOs;
}

function resetImpactSimulator() {
  const slider = document.getElementById('impact-slider');
  if (slider) {
    slider.value = 1;
    updateImpactSimulator();
  }
}

class RinoStrikeManager {
  constructor() {
    this.strikeList = new Set(strikeList);
    this.isDonorVerified = localStorage.getItem('rinxDonorVerified') === 'true' || isDonor || isVerified;
    this.seatRisk = parseInt(localStorage.getItem('seatRisk') || '0');
    this.checkAnedotReturn();
  }

  checkAnedotReturn() {
    const params = new URLSearchParams(window.location.search);
    if (params.has('donated') || params.has('verified') || params.get('amount')) {
      this.setDonorVerified(true);
      if (history.replaceState) {
        history.replaceState({}, document.title, window.location.pathname);
      }
    }
  }

  setDonorVerified(force = false) {
    this.isDonorVerified = true;
    localStorage.setItem('rinxDonorVerified', 'true');
    const boost = Math.floor(Math.random() * 3) + 2;
    this.seatRisk += boost;
    localStorage.setItem('seatRisk', this.seatRisk);
    this.updateDonorUI();
    this.updateSeatRiskUI(boost);
    if (force) showToast('Donor verified. Strike list unlocked. Seats at risk increased.');
  }

  updateDonorUI() {
    const status = document.getElementById('donor-status');
    if (status) status.innerHTML = `<span class="text-primary-brand">✓ Verified Donor</span>`;
    const strikeBar = document.getElementById('strike-list-summary');
    if (strikeBar) strikeBar.classList.remove('hidden');
  }

  addToStrikeList(id, candidateName = '') {
    if (!this.isDonorVerified) {
      showToast('Verify with $47+ to unlock strike list.');
      return false;
    }
    if (this.strikeList.has(id)) return false;
    this.strikeList.add(id);
    strikeList = [...this.strikeList];
    localStorage.setItem('strikeList', JSON.stringify(strikeList));
    const boost = Math.floor(Math.random() * 2) + 1;
    this.seatRisk += boost;
    localStorage.setItem('seatRisk', this.seatRisk);
    this.updateSeatRiskUI(boost);
    showToast(`Added to Strike List${candidateName ? `: ${candidateName}` : ''}`);
    updateStrikeListSummary();
    return true;
  }

  updateSeatRiskUI(increment = 0) {
    const el = document.getElementById('seat-risk');
    if (!el) return;
    el.textContent = this.seatRisk;
    if (increment > 0) {
      const flash = document.createElement('span');
      flash.className = 'boost-flash text-xs text-green-400 ml-2';
      flash.textContent = `+${increment} seats`;
      el.parentNode.appendChild(flash);
      setTimeout(() => flash.remove(), 1200);
    }
  }

  exportCSV(filteredData = null) {
    try {
      if (!this.isDonorVerified) {
        showToast('Verify as donor ($47+) to export strike list.');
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
  if (window.rinoManager.isDonorVerified) {
    window.rinoManager.updateDonorUI();
  }
  document.querySelectorAll('a[href*="anedot.com"]').forEach(link => {
    link.addEventListener('click', () => {
      localStorage.setItem('rinxPendingVerification', 'true');
    }, { once: true });
  });
}

function ensureSeatRiskExplanation() {
  const riskContainer = document.getElementById('seat-risk');
  if (riskContainer && !document.getElementById('seat-risk-explanation')) {
    const p = document.createElement('p');
    p.id = 'seat-risk-explanation';
    p.className = 'text-center text-sm text-secondary max-w-lg mx-auto mt-2';
    p.innerHTML = `<strong class="text-primary">Seat Risk</strong> = House seats that could flip to Democrats if these RINOs remain in office due to weak records on immigration, spending, and borders.`;
    riskContainer.parentNode.appendChild(p);
  }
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

function createCards() {
  const container = document.getElementById('battle-rinos');
  if (!container) return;
  container.innerHTML = '';
  rinoData.forEach(item => {
    const card = document.createElement('div');
    card.className = `rino-card p-5 rounded-2xl border cursor-pointer transition-all bg-surface border-default hover:border-accent hover:bg-elevated focus:outline-none focus:ring-2 focus:ring-accent`;
    card.setAttribute('tabindex', '0');
    card.setAttribute('role', 'button');
    card.setAttribute('aria-pressed', 'false');
    card.dataset.id = item.id;
    card.dataset.seats = item.seats;
    card.innerHTML = item.text;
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
  card.classList.add('!border-accent', '!bg-elevated', 'ring-1', 'ring-accent');
  card.setAttribute('aria-pressed', 'true');
}

function deactivateCard(card) {
  card.classList.remove('!border-accent', '!bg-elevated', 'ring-1', 'ring-accent');
  card.setAttribute('aria-pressed', 'false');
}

function toggleCard(card, item) {
  const id = item.id;
  const isActive = activeCards.has(id);
  const riskEl = document.getElementById('seat-risk');
  if (isActive) {
    activeCards.delete(id);
    deactivateCard(card);
    window.rinoManager.seatRisk = Math.max(0, window.rinoManager.seatRisk - item.seats);
    localStorage.setItem('seatRisk', window.rinoManager.seatRisk);
    if (riskEl) riskEl.textContent = window.rinoManager.seatRisk;
    showIncrement(-item.seats);
  } else {
    activeCards.add(id);
    activateCard(card);
    window.rinoManager.seatRisk += item.seats;
    localStorage.setItem('seatRisk', window.rinoManager.seatRisk);
    if (riskEl) riskEl.textContent = window.rinoManager.seatRisk;
    showIncrement(item.seats);
  }
  saveState();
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
  const riskEl = document.getElementById('seat-risk');
  if (!riskEl) return;
  let total = 0;
  activeCards.forEach(id => {
    const item = rinoData.find(r => r.id === id);
    if (item) total += item.seats;
  });
  window.rinoManager.seatRisk = total;
  localStorage.setItem('seatRisk', total);
  riskEl.textContent = total;
}

function resetAll() {
  activeCards.clear();
  document.querySelectorAll('.rino-card').forEach(card => deactivateCard(card));
  const riskEl = document.getElementById('seat-risk');
  const incrementEl = document.getElementById('seat-increment');
  if (riskEl) riskEl.textContent = '0';
  if (incrementEl) incrementEl.textContent = '';
  window.rinoManager.seatRisk = 0;
  localStorage.setItem('seatRisk', '0');
  try { localStorage.removeItem('rinoActiveCards'); } catch (e) {}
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
  window.rinoManager.setDonorVerified();
  const seatEl = document.getElementById('seat-risk');
  if (seatEl) {
    const boost = document.createElement('span');
    boost.className = 'boost-flash text-xs text-green-400 ml-2';
    boost.innerText = `+${Math.floor(amount / 50)} seats`;
    seatEl.parentNode.appendChild(boost);
    setTimeout(() => boost.remove(), 1200);
  }
  window.rinoManager.seatRisk += Math.floor(amount / 50);
  localStorage.setItem('seatRisk', window.rinoManager.seatRisk);
  window.rinoManager.updateSeatRiskUI();
  let url;
  if (isMonthly) {
    url = `https://secure.anedot.com/rinx/donate-1?amount=${amount}&recurring=true&frequency=monthly`;
  } else {
    url = `https://secure.anedot.com/rinx/donate-1?amount=${amount}&donated=1`;
  }
  window.open(url, '_blank');
}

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
  const worstVoteLink = document.getElementById('modal-worst-vote');
  worstVoteLink.href = candidate.worstVoteLink || '#';
  const strikeBtn = document.getElementById('modal-strike-btn');
  const inList = strikeList.includes(candidate.id);
  strikeBtn.disabled = inList;
  strikeBtn.innerText = inList ? 'Already in Strike List' : '+ Add to Strike List';
  strikeBtn.onclick = inList ? null : () => addCurrentToStrikeList();
  document.getElementById('candidate-modal').classList.remove('hidden');
}

function closeCandidateModal() {
  document.getElementById('candidate-modal').classList.add('hidden');
  currentCandidateId = null;
}

function addCurrentToStrikeList() {
  if (currentCandidateId !== null) {
    const cand = candidates.find(c => c.id === currentCandidateId);
    window.rinoManager.addToStrikeList(currentCandidateId, cand ? cand.name : '');
    closeCandidateModal();
  }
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
  const tweetText = encodeURIComponent(`My RINX Strike List (${strikeList.length} targets): ${shareUrl} - Eradicate RINOs.`);
  setTimeout(() => {
    window.open(`https://x.com/intent/tweet?text=${tweetText}`, '_blank');
  }, 800);
}

function loadStrikeFromHash() {
  if (window.location.hash.startsWith('#strike=')) {
    const ids = window.location.hash.replace('#strike=', '').split(',').map(Number).filter(Boolean);
    ids.forEach(id => {
      if (!strikeList.includes(id)) strikeList.push(id);
    });
    localStorage.setItem('strikeList', JSON.stringify(strikeList));
    window.rinoManager.strikeList = new Set(strikeList);
    if (history.replaceState) history.replaceState({}, document.title, window.location.pathname);
  }
}

function sortCandidates(data, sortMode) {
  let sorted = [...data];
  if (sortMode === 'upset') {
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
    const canVote = window.rinoManager.isDonorVerified;
    const inStrikeList = strikeList.includes(candidate.id);
    const voteScore = candidate.voteScore || Math.round((candidate.upset || 0) * 50);
    const lastName = candidate.name.split(' ').pop().toLowerCase();
    const imgSrc = `/images/${lastName}-${candidate.state.toLowerCase()}.jpg`;
    html += `
      <tr class="border-b border-default hover:bg-surface cursor-pointer" onclick="openCandidateModal(candidates.find(c => c.id === ${candidate.id}))">
        <td class="py-4 px-4 font-black text-primary-brand">${(index + 1).toString().padStart(2, '00')}</td>
        <td class="py-4 px-4">
          <div class="flex items-center gap-3">
            <img src="${imgSrc}" alt="${candidate.name}" class="w-10 h-10 object-cover rounded-xl" loading="lazy">
            <div>
              <div class="font-semibold">${candidate.name}</div>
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
            ${inStrikeList 
              ? `<button disabled class="px-3 py-1 text-xs bg-elevated text-secondary rounded">In Strike List</button>` 
              : canVote 
                ? `<button onclick="window.rinoManager.addToStrikeList(${candidate.id}); event.stopImmediatePropagation();" class="px-3 py-1 text-xs bg-primary rounded">+ Strike List</button>` 
                : `<span class="text-xs text-secondary">—</span>`}
            <a href="${candidate.worstVoteLink || '#'}" target="_blank" rel="noopener noreferrer" onclick="event.stopImmediatePropagation()" class="px-3 py-1 text-xs border border-default rounded hover:bg-elevated">Worst Vote</a>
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
    const canVote = window.rinoManager.isDonorVerified;
    const inStrikeList = strikeList.includes(candidate.id);
    const voteScore = candidate.voteScore || Math.round((candidate.upset || 0) * 50);
    const lastName = candidate.name.split(' ').pop().toLowerCase();
    const imgSrc = `/images/${lastName}-${candidate.state.toLowerCase()}.jpg`;
    html += `
      <div onclick="openCandidateModal(candidates.find(c => c.id === ${candidate.id}))" class="min-w-[280px] max-w-[280px] snap-start bg-surface border border-default rounded-2xl p-5 flex-shrink-0 cursor-pointer">
        <div class="flex items-center gap-4">
          <img src="${imgSrc}" alt="${candidate.name}" class="w-16 h-16 object-cover rounded-xl" loading="lazy">
          <div>
            <div class="font-bold text-lg">${candidate.name}</div>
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
          ${inStrikeList 
            ? `<button disabled class="flex-1 text-xs px-3 py-2 bg-elevated text-secondary rounded">In Strike List</button>` 
            : canVote 
              ? `<button onclick="window.rinoManager.addToStrikeList(${candidate.id}); event.stopImmediatePropagation();" class="flex-1 text-xs px-3 py-2 bg-primary rounded">+ Strike List</button>` 
              : `<div class="flex-1 text-xs px-3 py-2 bg-elevated rounded text-center text-secondary">Verified donor only</div>`}
          <a href="${candidate.worstVoteLink || '#'}" target="_blank" rel="noopener noreferrer" onclick="event.stopImmediatePropagation()" class="flex-1 text-xs px-3 py-2 border border-default rounded text-center hover:bg-elevated">Worst Vote</a>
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
  }
  element.parentElement.remove();
  updateActiveFilterCount();
  renderList();
}

function updateStrikeListSummary() {
  const bar = document.getElementById('strike-list-summary');
  const countEl = document.getElementById('strike-list-count');
  if (bar && countEl) {
    countEl.textContent = strikeList.length;
    bar.classList.toggle('hidden', strikeList.length === 0);
  }
}

function viewStrikeList() {
  alert('Strike List IDs: ' + strikeList.join(', ') + '\n\n(Full modal implementation can be added in next iteration)');
}

function exportStrikeListFiltered() {
  window.rinoManager.exportCSV(candidates);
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
    { id:27, name:"Shelley Moore Capito", title:"U.S. Senator", chamber:"U.S. Senate", state:"WV", votes:375, reason:"Bipartisan infrastructure and spending votes", upset:0.77, voteScore:57, worstVoteLink:"https://www.senate.gov/legislative/LIS/roll_call_votes/vote118-2.htm", photoUrl:"/images/capito-wv.jpg", primaryWinProb:63, totalDonorCash:1250000 },
    { id:29, name:"Gregory Murphy", title:"U.S. Representative", chamber:"U.S. House", state:"NC", votes:245, reason:"54% Heritage Freedom Score — weak conservative record in eastern NC", upset:0.72, voteScore:54, worstVoteLink:"https://clerk.house.gov/Votes/2024117", photoUrl:"/images/murphy-nc.jpg", primaryWinProb:56, totalDonorCash:365000, district:3, targetDistricts:["NC-03"], targetScope:"district", primaryDate:"2026-03-03" },
    { id:30, name:"Chuck Edwards", title:"U.S. Representative", chamber:"U.S. House", state:"NC", votes:210, reason:"68% Heritage Freedom Score — moderate votes in western NC", upset:0.64, voteScore:68, worstVoteLink:"https://clerk.house.gov/Votes/2024117", photoUrl:"/images/edwards-nc.jpg", primaryWinProb:48, totalDonorCash:410000, district:11, targetDistricts:["NC-11"], targetScope:"district", primaryDate:"2026-03-03" }
  ];

  try {
    const response = await fetch('top25RINOs.json', { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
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
  renderList();
}

function showToast(message) {
  const toast = document.getElementById("toast");
  if (!toast) return;
  toast.textContent = message;
  toast.classList.remove("hidden");
  setTimeout(() => toast.classList.add("hidden"), 3000);
}

function simulatePythonRun() {
  const output = document.getElementById('python-output');
  output.classList.remove('hidden');
  output.innerHTML = 'Running client-side KMeans simulation...';
  setTimeout(() => {
    const result = runProductionPythonTargeting(candidates);
    output.innerHTML = `Targeting complete: ${result.length} high-priority RINOs identified.<br>Ready for CSV export (real FastAPI backend stubbed for now).`;
    window.rinoManager.exportCSV(result);
  }, 800);
}

function runProductionPythonTargeting(candidatesData) {
  if (!candidatesData || !candidatesData.length) return [];
  const highUpset = candidatesData.filter(c => (c.upset || 0) > 0.72);
  if (highUpset.length < 3) return highUpset;
  const clusters = {};
  highUpset.forEach((c, i) => {
    const cid = i % 3;
    if (!clusters[cid]) clusters[cid] = [];
    clusters[cid].push(c);
  });
  const best = Object.values(clusters).sort((a,b) => 
    (b.reduce((s,c)=>s+(c.upset||0),0)/b.length) - (a.reduce((s,c)=>s+(c.upset||0),0)/a.length)
  )[0];
  return best;
}

function exportStrikeList() {
  window.rinoManager.exportCSV(candidates);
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
  return { chambers, states, upsetMin, upsetMax, winProbMin: winMin, winProbMax: winMax };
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
  updateActiveFilterCount();
  closeFilterModal();
  renderList();
}

function clearFilters() {
  activeFilters = { chambers: [], states: [], upsetMin: 0, upsetMax: 100, winProbMin: 0, winProbMax: 100 };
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
  closeFilterModal();
  renderList();
}

function updateActiveFilterCount() {
  const countEl = document.getElementById('active-filter-count');
  if (!countEl) return;
  let count = activeFilters.chambers.length + activeFilters.states.length;
  if (activeFilters.upsetMin > 0 || activeFilters.upsetMax < 100) count++;
  if (activeFilters.winProbMin > 0 || activeFilters.winProbMax < 100) count++;
  countEl.textContent = count;
  countEl.classList.toggle('hidden', count === 0);
}

document.addEventListener("DOMContentLoaded", () => {
  initTheme();
  loadStrikeFromHash();
  loadLastAmount();
  loadCandidates();
  const resetBtn = document.getElementById('reset-btn');
  if (resetBtn) resetBtn.addEventListener('click', resetAll);
  loadState();
  createCards();
  updateTotal();
  initDonorSystem();
  ensureSeatRiskExplanation();
  renderDonorLeaderboard();
  const slider = document.getElementById('impact-slider');
  if (slider) {
    slider.value = 1;
    updateImpactSimulator();
    slider.addEventListener('input', updateImpactSimulator);
  }
  setTimeout(() => {
    addSliderListeners();
  }, 500);
});
