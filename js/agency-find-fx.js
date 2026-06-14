(function (global) {
  /** Baseline loop before attention calibration */
  const LEGACY_MS = 1850;
  const FLOOR_MS = 1500;
  const ATTENTION_KEY = 'rinxFindAttentionLoops';
  /** First 3 novel experiments: 50–66%+ over legacy (up to 3.75s attention budget) */
  const NOVEL_LOOPS_MS = [3750, 3250, 3000];
  const SCROLL_RATIO = 0.58;
  const SCROLL_RATIO_TRAINED = 0.52;

  let playing = false;
  let root = null;
  let timerIds = [];

  const LOCK_COPY = {
    find_traitors: 'TRAITORS MARKED',
    identify_enemy: 'ENEMY IDENTIFIED',
    name_target: 'TARGET ACQUIRED',
  };

  /** Crisis-era movement codes — FIND nomenclature reference grid */
  const MOVEMENT_TARGETS = [
    { id: 'MV-1850', label: 'EXPOSE', spd: 268 },
    { id: 'MV-1920', label: 'RADICAL', spd: 923 },
    { id: 'MV-1930', label: 'POPULIST', spd: 184 },
    { id: 'MV-1960', label: 'AGENCY', spd: 645 },
    { id: 'MV-2010', label: 'PRIMARY', spd: 917 },
    { id: 'MV-2020', label: 'STRIKE', spd: 836 },
  ];

  function reducedMotion() {
    return !!global.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  }

  function getAttentionLoopCount() {
    try {
      const n = parseInt(localStorage.getItem(ATTENTION_KEY) || '0', 10);
      return Number.isFinite(n) && n >= 0 ? n : 0;
    } catch (_) {
      return 0;
    }
  }

  function recordAttentionLoop() {
    try {
      localStorage.setItem(ATTENTION_KEY, String(getAttentionLoopCount() + 1));
    } catch (_) {}
  }

  function getAttentionTiming(visitIndex) {
    const visit = Number.isFinite(visitIndex) && visitIndex >= 0 ? visitIndex : 0;
    if (visit < NOVEL_LOOPS_MS.length) {
      const durationMs = NOVEL_LOOPS_MS[visit];
      return {
        durationMs,
        scrollAtMs: Math.round(durationMs * SCROLL_RATIO),
        visitIndex: visit,
        phase: 'novel',
        scale: durationMs / LEGACY_MS,
      };
    }
    const extra = visit - NOVEL_LOOPS_MS.length;
    const durationMs = Math.max(FLOOR_MS, Math.round(2750 - extra * 160));
    return {
      durationMs,
      scrollAtMs: Math.round(durationMs * SCROLL_RATIO_TRAINED),
      visitIndex: visit,
      phase: 'trained',
      scale: durationMs / LEGACY_MS,
    };
  }

  function resolvePlayTiming() {
    const timing = getAttentionTiming(getAttentionLoopCount());
    if (!reducedMotion()) return timing;
    const durationMs = timing.phase === 'novel' ? 920 : 560;
    return {
      ...timing,
      durationMs,
      scrollAtMs: timing.phase === 'novel' ? 480 : 140,
      scale: durationMs / LEGACY_MS,
    };
  }

  function applyTimingVars(timing) {
    if (!root) return;
    const scale = timing.scale || 1;
    const scaleStr = String(scale);
    root.style.setProperty('--find-fx-scale', scaleStr);
    root.style.setProperty('--find-fx-duration', `${timing.durationMs}ms`);
    root.dataset.findFxPhase = timing.phase;
    root.dataset.findFxVisit = String(timing.visitIndex);
    document.documentElement.style.setProperty('--find-fx-scale', scaleStr);
  }

  function clearTimers() {
    timerIds.forEach((id) => clearTimeout(id));
    timerIds = [];
  }

  function schedule(fn, ms) {
    timerIds.push(setTimeout(fn, ms));
  }

  function targetRowsHtml() {
    return MOVEMENT_TARGETS.map(
      (t) =>
        `<li class="agency-find-fx__target-row"><span>${t.id}</span><span>${t.label}</span><span>${t.spd}</span></li>`
    ).join('');
  }

  function barHeights() {
    return [42, 68, 35, 82, 55, 74, 48, 91, 38, 63];
  }

  function ensureRoot() {
    if (root) return root;
    root = document.createElement('div');
    root.id = 'agency-find-fx';
    root.className = 'agency-find-fx';
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = [
      '<div class="agency-find-fx__flash"></div>',
      '<div class="agency-find-fx__vignette"></div>',
      '<div class="agency-find-fx__class-bar agency-find-fx__class-bar--top">INDEPENDENT EXPENDITURE · FEC C00950824</div>',
      '<div class="agency-find-fx__class-bar agency-find-fx__class-bar--bottom">FIND · FIX · FINISH</div>',
      '<div class="agency-find-fx__situation">',
      '  <div class="agency-find-fx__situation-code">SITUATION RINX-FIND</div>',
      '  <div class="agency-find-fx__situation-sub">Primary opponent identification · permission to aim</div>',
      '</div>',
      '<aside class="agency-find-fx__sidebar">',
      '  <div class="agency-find-fx__processing">',
      '    <div class="agency-find-fx__processing-ring" aria-hidden="true"></div>',
      '    <span class="agency-find-fx__processing-label">PROCESSING…</span>',
      '  </div>',
      '  <div class="agency-find-fx__panel agency-find-fx__panel--targets">',
      '    <div class="agency-find-fx__panel-title">Movement spd</div>',
      `    <ul class="agency-find-fx__target-list">${targetRowsHtml()}</ul>`,
      '  </div>',
      '  <div class="agency-find-fx__panel agency-find-fx__panel--bars">',
      '    <div class="agency-find-fx__panel-title">Activity diagnostics</div>',
      '    <div class="agency-find-fx__bars">',
      barHeights()
        .map((h) => `<span class="agency-find-fx__bar" style="--h:${h}%"></span>`)
        .join(''),
      '    </div>',
      '  </div>',
      '</aside>',
      '<div class="agency-find-fx__radar-wrap">',
      '  <div class="agency-find-fx__radar">',
      '    <div class="agency-find-fx__radar-rings" aria-hidden="true"></div>',
      '    <div class="agency-find-fx__radar-ticks" aria-hidden="true"></div>',
      '    <div class="agency-find-fx__radar-sweep" aria-hidden="true"></div>',
      '    <div class="agency-find-fx__radar-grid" aria-hidden="true"></div>',
      '    <span class="agency-find-fx__pip agency-find-fx__pip--1"></span>',
      '    <span class="agency-find-fx__pip agency-find-fx__pip--2"></span>',
      '    <span class="agency-find-fx__pip agency-find-fx__pip--3"></span>',
      '    <div class="agency-find-fx__reticle">',
      '      <div class="agency-find-fx__ring"></div>',
      '      <span class="agency-find-fx__crosshair agency-find-fx__crosshair--h"></span>',
      '      <span class="agency-find-fx__crosshair agency-find-fx__crosshair--v"></span>',
      '    </div>',
      '  </div>',
      '  <div class="agency-find-fx__radar-frame" aria-hidden="true">',
      '    <span class="agency-find-fx__corner agency-find-fx__corner--tl"></span>',
      '    <span class="agency-find-fx__corner agency-find-fx__corner--tr"></span>',
      '    <span class="agency-find-fx__corner agency-find-fx__corner--bl"></span>',
      '    <span class="agency-find-fx__corner agency-find-fx__corner--br"></span>',
      '  </div>',
      '</div>',
      '<div class="agency-find-fx__hud">',
      '  <span class="agency-find-fx__status">SCANNING SECTOR</span>',
      '  <span class="agency-find-fx__lock">TARGETS LOCKED</span>',
      '</div>',
    ].join('');
    document.body.appendChild(root);
    return root;
  }

  function lockText(opts) {
    const key = opts?.findCta || document.body?.dataset?.agencyFindCta;
    return LOCK_COPY[key] || 'TARGETS LOCKED';
  }

  function scrollToMostWanted() {
    const el = document.getElementById('most-wanted') || document.getElementById('most-wanted-enhanced');
    if (!el) return;
    el.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
    el.classList.remove('agency-find-landed');
    void el.offsetWidth;
    el.classList.add('agency-find-landed');
    const landMs = Math.round(1200 * (parseFloat(root?.style.getPropertyValue('--find-fx-scale')) || 1));
    schedule(() => el.classList.remove('agency-find-landed'), landMs);
  }

  function cleanup() {
    root?.classList.remove('agency-find-fx--active');
    document.documentElement.classList.remove('agency-find-shake');
    document.documentElement.style.removeProperty('--find-fx-scale');
    playing = false;
  }

  function play(opts) {
    if (global.RinxAgencyGates?.isLegacy?.()) return Promise.resolve();
    if (playing) return Promise.resolve();
    playing = true;
    clearTimers();

    const label = opts?.label || 'FIND';
    const lock = lockText(opts);
    global.RinxAgencyLoop?.onHeroFind?.({ label, findCta: opts?.findCta });

    ensureRoot();
    const timing = resolvePlayTiming();
    applyTimingVars(timing);
    recordAttentionLoop();

    const lockEl = root.querySelector('.agency-find-fx__lock');
    const statusEl = root.querySelector('.agency-find-fx__status');
    if (lockEl) lockEl.textContent = lock;
    if (statusEl) {
      statusEl.textContent = reducedMotion()
        ? 'TARGET LOCK'
        : timing.phase === 'novel'
          ? 'SCANNING SECTOR'
          : 'TARGET LOCK';
    }

    root.classList.remove('agency-find-fx--active');
    void root.offsetWidth;
    root.classList.add('agency-find-fx--active');

    if (!reducedMotion()) {
      document.documentElement.classList.add('agency-find-shake');
      schedule(
        () => document.documentElement.classList.remove('agency-find-shake'),
        Math.round(420 * timing.scale)
      );
    }

    global.RinxAgencyAb?.track?.('find_attention_loop', {
      durationMs: timing.durationMs,
      visitIndex: timing.visitIndex,
      phase: timing.phase,
    });

    global.showToast?.(lock, { duration: Math.max(2600, timing.durationMs + 600) });

    schedule(scrollToMostWanted, timing.scrollAtMs);
    schedule(cleanup, timing.durationMs);

    return new Promise((resolve) => schedule(resolve, timing.durationMs));
  }

  global.RinxAgencyFindFx = {
    play,
    LOCK_COPY,
    MOVEMENT_TARGETS,
    LEGACY_MS,
    FLOOR_MS,
    NOVEL_LOOPS_MS,
    getAttentionTiming,
    getAttentionLoopCount,
  };
})(window);