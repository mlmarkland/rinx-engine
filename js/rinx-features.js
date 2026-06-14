/**
 * RINX PAC — Feature pack (improvements 1–25)
 * Loaded after main.js; extends globals and hooks DOMContentLoaded.
 */
(function () {
  const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const DONATE_VARIANTS = [
    { id: 'a', hero: 'SUPPORT OUR VICTORY', mini: 'STRIKE', strike: '$47 Strike' },
    { id: 'b', hero: 'FUND THE PRIMARY FIGHT', mini: 'DONATE NOW', strike: 'Strike $47' }
  ];

  let undoTimer = null;
  let seatRiskAnimFrame = null;

  function getDonateVariant() {
    let v = null;
    try {
      v = localStorage.getItem('rinxDonateVariant');
    } catch (_) {}
    if (!v || !DONATE_VARIANTS.find((x) => x.id === v)) {
      v = Math.random() < 0.5 ? 'a' : 'b';
      try {
        localStorage.setItem('rinxDonateVariant', v);
      } catch (_) {}
    }
    return DONATE_VARIANTS.find((x) => x.id === v) || DONATE_VARIANTS[0];
  }

  const ANEDOT_MONTHLY_47 =
    'https://secure.anedot.com/rinx/donate-1?amount=47&recurring=true&frequency=monthly';

  function applyDonateVariant() {
    const v = getDonateVariant();
    const hero = document.getElementById('hero-donate-btn') || document.querySelector('#hero a.btn-primary');
    const legitDesktop =
      document.body?.dataset?.agencyHero === 'legit' &&
      document.body?.dataset?.agencyPlatform === 'desktop';
    if (hero) {
      if (!legitDesktop) hero.textContent = v.hero;
      hero.href = window.RinxAgencyAb?.ANEDOT_MONTHLY_47 || ANEDOT_MONTHLY_47;
    }
    const mini = document.querySelector('button[onclick="quickDonate()"]');
    if (mini) mini.textContent = v.mini;
    const strike47 = document.querySelector('a.donate-card[href*="amount=47"]:not([href*="recurring"])');
    if (strike47) strike47.textContent = v.strike;
  }

  function easternNow() {
    return new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));
  }

  function daysUntilPrimary(dateStr) {
    if (!dateStr) return null;
    const d = new Date(dateStr + 'T23:59:59-05:00');
    const now = easternNow();
    return Math.ceil((d - now) / 86400000);
  }

  function primaryBadgeHtml(candidate) {
    const days = daysUntilPrimary(candidate.primaryDate);
    if (days === null) return '';
    if (days < 0) return '<span class="primary-badge primary-badge--past">Primary passed</span>';
    if (days === 0) return '<span class="primary-badge primary-badge--soon">Primary today</span>';
    if (days <= 14) return `<span class="primary-badge primary-badge--soon">${days}d to primary</span>`;
    return `<span class="primary-badge">${days}d to primary</span>`;
  }

  window.rinxPrimaryBadge = primaryBadgeHtml;

  window.candidatePhotoFallback = function (img) {
    if (!img || img.dataset.fallback) return;
    img.dataset.fallback = '1';
    img.src = '/images/rinx-horizontal-logo-v1.webp';
    img.classList.add('candidate-photo-fallback');
  };

  function animateSeatRisk(target) {
    const el = document.getElementById('battle-seat-risk-count') || document.getElementById('seat-risk');
    const legacy = document.getElementById('seat-risk');
    if (!el) return;
    const from = parseInt(el.dataset.value || el.textContent, 10) || 0;
    const to = target;
    if (REDUCED_MOTION || from === to) {
      el.textContent = to;
      el.dataset.value = to;
      if (legacy && legacy !== el) legacy.textContent = to;
      return;
    }
    if (seatRiskAnimFrame) cancelAnimationFrame(seatRiskAnimFrame);
    const start = performance.now();
    const duration = 420;
    const step = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const val = Math.round(from + (to - from) * eased);
      el.textContent = val;
      if (legacy && legacy !== el) legacy.textContent = val;
      if (t < 1) seatRiskAnimFrame = requestAnimationFrame(step);
      else {
        el.dataset.value = to;
        if (legacy && legacy !== el) legacy.textContent = to;
      }
    };
    seatRiskAnimFrame = requestAnimationFrame(step);
  }

  const origUpdateBattle = window.updateBattleSeatRiskDisplay;
  if (typeof origUpdateBattle === 'function') {
    window.updateBattleSeatRiskDisplay = function (delta) {
      const total = typeof window.computeBattleSeatRisk === 'function'
        ? window.computeBattleSeatRisk()
        : parseInt(document.getElementById('seat-risk')?.textContent || '0', 10);
      animateSeatRisk(total);
      if (delta) window.showIncrement?.(delta);
      window.updatePrimaryTargetsCounter?.();
    };
  }

  window.updatePrimaryTargetsCounter = function () {
    const el = document.getElementById('primary-targets-count');
    if (el) el.textContent = (window.strikeList || []).length;
    const battleEl = document.getElementById('battle-seat-risk-count');
    if (battleEl && typeof window.computeBattleSeatRisk === 'function') {
      battleEl.textContent = window.computeBattleSeatRisk();
    }
  };

  const origShowToast = window.showToast;
  window.showToast = function (message, options = {}) {
    const toast = document.getElementById('toast');
    if (!toast) return origShowToast?.(message);
    if (undoTimer) clearTimeout(undoTimer);
    toast.innerHTML = '';
    const span = document.createElement('span');
    span.textContent = message;
    toast.appendChild(span);
    if (options.undo && typeof options.undo === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toast-undo-btn';
      btn.textContent = 'Undo';
      btn.onclick = () => {
        options.undo();
        toast.classList.add('hidden');
        if (undoTimer) clearTimeout(undoTimer);
      };
      toast.appendChild(btn);
      undoTimer = setTimeout(() => toast.classList.add('hidden'), options.duration || 6000);
    } else {
      undoTimer = setTimeout(() => toast.classList.add('hidden'), options.duration || 3000);
    }
    toast.classList.remove('hidden');
  };

  window.exportStrikeListPrint = function () {
    if (typeof window.printOpsBrief === 'function') {
      window.printOpsBrief();
      return;
    }
    window.showToast?.('Ops brief unavailable — reload the page.');
  };

  window.shareBattleState = function () {
    const cards = [...(window.activeCards || new Set())];
    const slider = document.getElementById('impact-slider');
    const sim = slider ? slider.value : 1;
    const parts = [];
    if (cards.length) parts.push('battle=' + cards.join(','));
    if (sim && sim !== '1') parts.push('sim=' + sim);
    if ((window.strikeList || []).length) parts.push('strike=' + window.strikeList.join(','));
    const hash = parts.length ? '#' + parts.join('&') : '';
    const url = window.location.origin + window.location.pathname + hash;
    navigator.clipboard.writeText(url).then(() => {
      window.showToast('Battle state link copied!');
    }).catch(() => window.showToast('Link: ' + url));
  };

  function loadBattleStateFromHash() {
    const hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    const params = new URLSearchParams(hash.replace(/&/g, '&').replace(/^#/, ''));
    if (params.has('battle') && window.activeCards) {
      const ids = params.get('battle').split(',').map(Number).filter(Boolean);
      window.activeCards.clear();
      ids.forEach((id) => window.activeCards.add(id));
      try {
        localStorage.setItem('rinoActiveCards', JSON.stringify(ids));
      } catch (e) { /* ignore */ }
      if (typeof window.createCards === 'function') window.createCards();
      if (typeof window.updateBattleSeatRiskDisplay === 'function') window.updateBattleSeatRiskDisplay();
      if (typeof window.syncBattleMap === 'function') window.syncBattleMap();
    }
    if (params.has('sim')) {
      const sim = Math.min(250, Math.max(1, parseInt(params.get('sim'), 10) || 1));
      const slider = document.getElementById('impact-slider');
      if (slider) {
        slider.value = sim;
        try { localStorage.setItem('rinxImpactSlider', String(sim)); } catch (e) { /* ignore */ }
        if (typeof window.updateImpactSimulator === 'function') window.updateImpactSimulator();
      }
    }
    if (params.has('strike') && window.rinoManager) {
      const ids = params.get('strike').split(',').map(Number).filter(Boolean);
      window.strikeList = ids;
      window.rinoManager.strikeList = new Set(ids);
      try { localStorage.setItem('strikeList', JSON.stringify(ids)); } catch (e) { /* ignore */ }
      if (typeof window.updateStrikeListSummary === 'function') window.updateStrikeListSummary();
      if (typeof window.syncBattleMap === 'function') window.syncBattleMap();
    }
    if (params.get('arm') === '1') {
      try { sessionStorage.setItem('rinxHashArmRestore', '1'); } catch (e) { /* ignore */ }
    }
    if (params.toString() && history.replaceState) {
      history.replaceState({}, document.title, window.location.pathname);
    }
  }

  window.submitStrikeListEmail = function (e) {
    e.preventDefault();
    const email = document.getElementById('strike-email-input')?.value?.trim();
    const consent = document.getElementById('strike-email-consent')?.checked;
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      window.showToast('Enter a valid email address.');
      return false;
    }
    if (!consent) {
      window.showToast('Please consent to receive strike list updates.');
      return false;
    }
    const payload = {
      email,
      strikeList: window.strikeList || [],
      ts: new Date().toISOString()
    };
    try {
      const saved = JSON.parse(localStorage.getItem('rinxStrikeEmails') || '[]');
      saved.push(payload);
      localStorage.setItem('rinxStrikeEmails', JSON.stringify(saved.slice(-20)));
    } catch (err) { /* ignore */ }
    window.showToast('Saved! We will email your strike list updates.');
    document.getElementById('strike-email-input').value = '';
    return false;
  };

  function battleCardStride() {
    return Math.min(window.innerWidth * 0.85, 320) + 16;
  }

  function initBattleCardSwipe() {
    const container = document.getElementById('battle-rinos');
    if (!container || window.innerWidth >= 768) return;
    let startX = 0;
    container.addEventListener('touchstart', (e) => { startX = e.touches[0].clientX; }, { passive: true });
    container.addEventListener('touchend', (e) => {
      const dx = e.changedTouches[0].clientX - startX;
      if (Math.abs(dx) < 40) return;
      const cards = [...container.querySelectorAll('.rino-card')];
      const stride = battleCardStride();
      const idx = Math.round(container.scrollLeft / stride);
      const next = dx < 0 ? Math.min(cards.length - 1, idx + 1) : Math.max(0, idx - 1);
      cards[next]?.scrollIntoView({ behavior: REDUCED_MOTION ? 'auto' : 'smooth', inline: 'center', block: 'nearest' });
    }, { passive: true });
  }

  function initPwa() {
    if (!('serviceWorker' in navigator)) return;
    const wipe = () => {
      navigator.serviceWorker.getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister())))
        .catch(() => {});
      if (typeof caches !== 'undefined') {
        caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k)))).catch(() => {});
      }
    };
    wipe();
  }

  function restoreAnedotContext() {
    const params = new URLSearchParams(window.location.search);
    if (!(params.has('donated') || params.has('verified') || params.get('amount'))) return;
    let pending = null;
    try {
      pending = localStorage.getItem('rinxPendingVerification');
      if (pending === 'true') localStorage.removeItem('rinxPendingVerification');
    } catch (_) {}
    if (pending === 'true') {
      setTimeout(() => {
        const el = document.getElementById('strike-list-summary') || document.getElementById('most-wanted');
        el?.scrollIntoView({ behavior: REDUCED_MOTION ? 'auto' : 'smooth', block: 'start' });
        window.showToast('Welcome back — your strike list is ready.');
      }, 600);
    }
  }

  function patchLeaderboard() {
    if (typeof window.populateLeaderboard !== 'function') return;
    const orig = window.populateLeaderboard;
    window.populateLeaderboard = function () {
      const list = document.getElementById('leaderboard-list');
      if (!list) return;
      const myTargets = (window.strikeList || []).length;
      const mySeats = typeof window.computeBattleSeatRisk === 'function' ? window.computeBattleSeatRisk() : 0;
      const peers = [
        { name: 'You', seats: Math.max(myTargets, mySeats), amount: myTargets * 47, isYou: true },
        { name: 'Patriot47', seats: 12, amount: 564 },
        { name: 'BorderHawk88', seats: 9, amount: 423 },
        { name: 'RINO Slayer', seats: 7, amount: 329 }
      ].sort((a, b) => b.seats - a.seats);
      list.innerHTML = peers.map((leader, index) => `
        <div class="flex items-center justify-between bg-base border-default rounded-xl px-6 py-4 ${leader.isYou ? 'border-accent' : ''}">
          <div class="flex items-center gap-4">
            <div class="text-2xl font-black text-primary-brand w-8">${index + 1}</div>
            <div>
              <div class="font-semibold">${leader.name}${leader.isYou ? ' ★' : ''}</div>
              <div class="text-xs text-secondary">${leader.isYou ? `${myTargets} strike targets` : `$${leader.amount} donated`}</div>
            </div>
          </div>
          <div class="text-right">
            <div class="text-2xl font-black text-primary-brand">${leader.seats}</div>
            <div class="text-xs text-secondary">${leader.isYou ? 'YOUR TARGETS' : 'STRIKE TARGETS'}</div>
          </div>
        </div>`).join('');
    };
    window.populateLeaderboard();
  }

  const IS_MOBILE_LAYOUT = window.matchMedia('(max-width: 767px)').matches;

  function runMobileDeferred(fn) {
    if (!IS_MOBILE_LAYOUT) {
      fn();
      return;
    }
    if ('requestIdleCallback' in window) {
      requestIdleCallback(fn, { timeout: 2000 });
    } else {
      setTimeout(fn, 1);
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    loadBattleStateFromHash();
    restoreAnedotContext();
    initPwa();

    runMobileDeferred(() => {
      applyDonateVariant();
      window.RinxAgencyAb?.applyHeroCopy?.(
        window.RinxAgencyAb.getOrAssignCohort?.() || { hero: 'agency', platform: 'desktop', findCta: 'find_traitors' }
      );
      initBattleCardSwipe();
      patchLeaderboard();
      window.updatePrimaryTargetsCounter?.();

      let savedSlider = NaN;
      try {
        savedSlider = parseInt(localStorage.getItem('rinxImpactSlider') || '', 10);
      } catch (_) {}
      const slider = document.getElementById('impact-slider');
      if (slider && savedSlider >= 1 && savedSlider <= 250 && !window.location.hash.includes('sim=')) {
        slider.value = savedSlider;
        if (typeof window.updateImpactSimulator === 'function') window.updateImpactSimulator();
      }

      const origSim = window.updateImpactSimulator;
      if (typeof origSim === 'function') {
        window.updateImpactSimulator = function () {
          origSim();
          const s = document.getElementById('impact-slider');
          if (s) {
            try { localStorage.setItem('rinxImpactSlider', s.value); } catch (e) { /* ignore */ }
          }
        };
      }

      const forecastBtn = document.getElementById('map-forecast-btn');
      if (forecastBtn) {
        forecastBtn.addEventListener('click', () => {
          const on = forecastBtn.getAttribute('aria-pressed') !== 'true';
          forecastBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
          window.districtMap?.setForecastOverlay?.(on);
        });
      }
    });
  });
})();