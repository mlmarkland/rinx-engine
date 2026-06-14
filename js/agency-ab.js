(function (global) {
  const STORAGE_KEY = 'rinxAgencyCohort';
  const ANEDOT_MONTHLY_47 =
    'https://secure.anedot.com/rinx/donate-1?amount=47&recurring=true&frequency=monthly';

  const FIND_CTA_VARIANTS = ['find_traitors', 'identify_enemy', 'name_target'];

  /** FIND CTA A/B — crisis-era naming: expose/name/identify (1850s–2020s populist movements) */
  const FIND_CTA_LABELS = {
    find_traitors: 'FIND THE TRAITORS',       /* L3 collective — down-weight for operators */
    identify_enemy: 'IDENTIFY THE ENEMY',   /* L3 agency — mid weight */
    name_target: 'NAME YOUR TARGET',        /* L2 precision — operator default bias */
  };

  /** 2026 calibration weights — revisit before 2028 primary season (see militancy spec) */
  const FIND_CTA_WEIGHTS = {
    default: [34, 33, 33],
    operator: [15, 25, 60],
  };

  const FINISH_VARIANTS = ['sector_brief', 'shooter_card', 'ie_receipt'];

  /** PR-1A-2b — operator bias toward share-forward Shooter Card */
  const FINISH_WEIGHTS = {
    default: [34, 33, 33],
    operator: [30, 50, 20],
  };

  const DEFAULT = {
    hero: ['agency', 'legit'],
    layout: ['standard', 'find_first'],
    finish: FINISH_VARIANTS,
    plunger: ['on', 'off'],
    findCta: ['find_traitors', 'identify_enemy', 'name_target'],
    sort: ['modal', 'refined'],
    legacySkin: ['inherit', 'gravitas'],
  };

  function hashString(s) {
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return h;
  }

  function pick(key, options, seed) {
    const arr = options && options.length ? options : DEFAULT[key];
    const idx = Math.abs(hashString(`${seed}:${key}`)) % arr.length;
    return arr[idx];
  }

  function pickWeighted(variants, weights, seed, key) {
    const total = weights.reduce((sum, w) => sum + w, 0);
    const roll = Math.abs(hashString(`${seed}:${key}:weighted`)) % total;
    let acc = 0;
    for (let i = 0; i < variants.length; i++) {
      acc += weights[i];
      if (roll < acc) return variants[i];
    }
    return variants[variants.length - 1];
  }

  function pickFinishVariant(role, seed) {
    const weights = role === 'operator' ? FINISH_WEIGHTS.operator : FINISH_WEIGHTS.default;
    return pickWeighted(FINISH_VARIANTS, weights, seed || 'finish-fallback', 'finish');
  }

  function pickFindCta(role, seed) {
    const weights = role === 'operator' ? FIND_CTA_WEIGHTS.operator : FIND_CTA_WEIGHTS.default;
    return pickWeighted(FIND_CTA_VARIANTS, weights, seed || 'find-fallback', 'findCta');
  }

  function applyFindCtaVariant(role, cohort) {
    if (!cohort?.seed) return cohort?.findCta || 'name_target';
    const variant = pickFindCta(role, cohort.seed);
    cohort.findCta = variant;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cohort));
    } catch (_) {}
    const b = document.body;
    if (b) b.dataset.agencyFindCta = variant;
    return variant;
  }

  function applyFinishVariant(role, cohort) {
    if (!cohort?.seed) return cohort?.finish || 'sector_brief';
    const variant = pickFinishVariant(role, cohort.seed);
    cohort.finish = variant;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cohort));
    } catch (_) {}
    const b = document.body;
    if (b) b.dataset.agencyFinish = variant;
    return variant;
  }

  function getFinishRole() {
    return global.RinxAgencyGates?.getRole?.() || document.body?.dataset?.rinxRole || null;
  }

  function trackFinish(event, detail) {
    track(event, { role: getFinishRole(), ...detail });
    if (event === 'finish_share' && getFinishRole() === 'operator') {
      track('operator_finish_share', detail);
    }
  }

  function detectPlatform() {
    const w = global.innerWidth || 1024;
    const ua = global.navigator?.userAgent || '';
    return w < 768 || /iPhone|Android|Mobile/i.test(ua) ? 'mobile' : 'desktop';
  }

  function getOrAssignCohort() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        const seed = saved.seed || 'cohort-migrate';
        if (!saved.sort) saved.sort = pick('sort', null, seed);
        if (!saved.legacySkin) saved.legacySkin = pick('legacySkin', null, seed);
        return saved;
      }
    } catch (_) {}
    const seed = `${Date.now()}-${Math.random()}`;
    const cohort = {
      seed,
      platform: detectPlatform(),
      hero: pick('hero', null, seed),
      layout: pick('layout', null, seed),
      finish: pickFinishVariant(null, seed),
      plunger: pick('plunger', null, seed),
      findCta: pickFindCta(null, seed),
      sort: pick('sort', null, seed),
      legacySkin: pick('legacySkin', null, seed),
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cohort));
    } catch (_) {}
    return cohort;
  }

  function applyCohortToBody(cohort) {
    const b = document.body;
    if (!b) return;
    b.dataset.agencyPlatform = cohort.platform;
    b.dataset.agencyHero = cohort.hero;
    b.dataset.agencyLayout = cohort.layout;
    b.dataset.agencyFinish = cohort.finish;
    b.dataset.agencyPlunger = cohort.plunger;
    b.dataset.agencyFindCta = cohort.findCta;
    b.dataset.agencySort = cohort.sort;
    b.dataset.agencyLegacySkin = cohort.legacySkin;
  }

  function bindHeroFindBtn(cohort) {
    const findBtn = document.getElementById('hero-find-btn');
    if (!findBtn) return;
    const key = cohort.findCta || 'find_traitors';
    findBtn.textContent = FIND_CTA_LABELS[key] || FIND_CTA_LABELS.find_traitors;
    if (findBtn.dataset.findScrollBound) return;
    findBtn.dataset.findScrollBound = '1';
    findBtn.addEventListener('click', function (e) {
      e.preventDefault();
      let roleNow = global.RinxAgencyGates?.getRole?.() || document.body?.dataset?.rinxRole;
      if (roleNow === 'legacy') {
        const ok = global.confirm(
          "Switch to the operator console? You'll see strike tools and accountability research workflows."
        );
        if (!ok) return;
        global.RinxAgencySort?.setRole?.('operator', 'hero_find_upgrade', { cohort });
        global.RinxSupporterSession?.syncRole?.('operator', 'hero_find_upgrade');
        global.RinxAgencyAb?.applyHeroCopy?.(cohort);
      } else if (roleNow === 'unset' || !roleNow) {
        global.RinxAgencySort?.setRole?.('operator', 'hero_find_upgrade', { cohort });
        global.RinxSupporterSession?.syncRole?.('operator', 'hero_find_upgrade');
        global.RinxAgencyAb?.applyHeroCopy?.(cohort);
      }
      const findCta = document.body?.dataset?.agencyFindCta || cohort.findCta || 'find_traitors';
      if (global.RinxAgencyFindFx?.play) {
        global.RinxAgencyFindFx.play({ label: findBtn.textContent, findCta });
      } else {
        track('hero_find_cta', { label: findBtn.textContent });
        const target = document.getElementById('most-wanted') || document.getElementById('most-wanted-enhanced');
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  }

  function applyHeroCopy(cohort) {
    const role = global.RinxAgencyGates?.getRole?.() || document.body?.dataset?.rinxRole;
    if (role === 'legacy') {
      global.RinxAgencyCopy?.applyCopy?.('legacy');
      const agency = document.getElementById('hero-agency');
      const legit = document.getElementById('hero-legit');
      if (agency) agency.classList.add('hidden');
      if (legit) legit.classList.remove('hidden');
      bindHeroFindBtn(cohort);
      return;
    }

    const agency = document.getElementById('hero-agency');
    const legit = document.getElementById('hero-legit');
    if (!agency || !legit) return;

    let showLegit = false;
    if (role === 'operator') {
      showLegit = cohort.hero === 'legit' && cohort.platform === 'desktop';
    } else if (cohort.sort === 'refined') {
      showLegit = true;
    } else {
      showLegit = cohort.hero === 'legit' && cohort.platform === 'desktop';
    }
    agency.classList.toggle('hidden', showLegit);
    legit.classList.toggle('hidden', !showLegit);

    const donateBtn = document.getElementById('hero-donate-btn');
    if (donateBtn) {
      donateBtn.href = ANEDOT_MONTHLY_47;
      donateBtn.textContent = showLegit ? 'SUPPORT THE FIGHT' : 'SUPPORT OUR VICTORY';
    }

    bindHeroFindBtn(cohort);
  }

  function track(event, detail) {
    global.rinxAgencyEvents = global.rinxAgencyEvents || [];
    global.rinxAgencyEvents.push({ event, detail, t: Date.now() });
    document.dispatchEvent(new CustomEvent('rinxAgency', { detail: { event, ...detail } }));
  }

  function scrollToMostWanted(cohort) {
    if (cohort?.layout !== 'find_first' || cohort?.platform !== 'mobile') return;
    const el = document.getElementById('most-wanted') || document.getElementById('most-wanted-enhanced');
    if (!el) return;
    requestAnimationFrame(() => {
      el.scrollIntoView({ behavior: 'auto', block: 'start' });
    });
  }

  global.RinxAgencyAb = {
    ANEDOT_MONTHLY_47,
    FIND_CTA_LABELS,
    FIND_CTA_VARIANTS,
    FIND_CTA_WEIGHTS,
    FINISH_VARIANTS,
    FINISH_WEIGHTS,
    getOrAssignCohort,
    applyCohortToBody,
    applyFindCtaVariant,
    applyFinishVariant,
    applyHeroCopy,
    detectPlatform,
    pickFindCta,
    pickFinishVariant,
    pickWeighted,
    track,
    trackFinish,
    scrollToMostWanted,
  };
})(window);