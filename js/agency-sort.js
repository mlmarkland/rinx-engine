(function (global) {
  const ROLE_KEY = 'rinxRole';
  const ROLE_SOURCE_KEY = 'rinxRoleSource';
  const SIGNAL_LOG_KEY = 'rinxRoleSignalLog';
  const SORT_SEEN_KEY = 'rinxSortSeen';
  const INFERENCE_CONFIDENCE_FLOOR = 0.96;
  const SIGNAL_LOG_MAX = 64;

  function getStoredRole() {
    const st = global.RinxSupporterSession?.getState?.();
    if (st?.role === 'operator' || st?.role === 'legacy') return st.role;
    try {
      const r = localStorage.getItem(ROLE_KEY);
      return r === 'operator' || r === 'legacy' ? r : null;
    } catch (_) {
      return null;
    }
  }

  function collectRoleSignals(cohort) {
    const nav = global.navigator || {};
    const url = new URL(global.location?.href || 'https://www.rinx.win/');
    return {
      ts: Date.now(),
      platform: cohort?.platform || null,
      sortArm: cohort?.sort || null,
      legacySkin: cohort?.legacySkin || null,
      viewportW: global.innerWidth || 0,
      viewportH: global.innerHeight || 0,
      ua: nav.userAgent || '',
      referrer: document.referrer || '',
      lang: nav.language || '',
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone || '',
      touch: 'ontouchstart' in global,
      reducedMotion: !!global.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches,
      utmSource: url.searchParams.get('utm_source'),
      utmMedium: url.searchParams.get('utm_medium'),
      utmCampaign: url.searchParams.get('utm_campaign'),
      cohort: cohort
        ? {
            hero: cohort.hero,
            layout: cohort.layout,
            finish: cohort.finish,
            plunger: cohort.plunger,
            findCta: cohort.findCta,
          }
        : null,
    };
  }

  /** Stub — replace with model/API when dataset supports 96%+ inference */
  function predictRole(signals) {
    void signals;
    return { role: null, confidence: 0, model: 'stub-v0' };
  }

  function appendSignalLog(entry) {
    try {
      const log = JSON.parse(localStorage.getItem(SIGNAL_LOG_KEY) || '[]');
      log.push(entry);
      while (log.length > SIGNAL_LOG_MAX) log.shift();
      localStorage.setItem(SIGNAL_LOG_KEY, JSON.stringify(log));
    } catch (_) {}
  }

  function setRole(role, source, meta) {
    if (role !== 'operator' && role !== 'legacy') return;
    try {
      localStorage.setItem(ROLE_KEY, role);
      localStorage.setItem(ROLE_SOURCE_KEY, source || 'manual');
    } catch (_) {}

    const signals = meta?.signals || collectRoleSignals(meta?.cohort);
    const prediction = meta?.prediction || null;
    appendSignalLog({
      role,
      source,
      signals,
      prediction,
      ts: Date.now(),
    });

    const cohort = meta?.cohort || global.RinxAgencyAb?.getOrAssignCohort?.();
    if (role === 'operator' && cohort) {
      global.RinxAgencyAb?.applyFindCtaVariant?.(role, cohort);
      global.RinxAgencyAb?.applyFinishVariant?.(role, cohort);
    }

    global.RinxAgencyGates?.applyGates?.(role);
    global.RinxAgencyCopy?.applyCopy?.(role);
    global.RinxAgencyAb?.applyHeroCopy?.(cohort);
    global.RinxAgencyAb?.track?.('role_set', { role, source, prediction });

    global.RinxSupporterSession?.syncRole?.(role, source);

    document.dispatchEvent(new CustomEvent('rinxRoleSet', { detail: { role, source, signals, prediction } }));
  }

  function maybeAutoAssignRole(cohort) {
    const existing = getStoredRole();
    if (existing) return existing;

    const signals = collectRoleSignals(cohort);
    const prediction = predictRole(signals);

    if (
      prediction.role &&
      (prediction.role === 'operator' || prediction.role === 'legacy') &&
      prediction.confidence >= INFERENCE_CONFIDENCE_FLOOR
    ) {
      setRole(prediction.role, 'inference_auto', { cohort, signals, prediction });
      global.RinxAgencyAb?.track?.('role_inference_auto', { role: prediction.role, confidence: prediction.confidence });
      return prediction.role;
    }

    appendSignalLog({ role: null, source: 'pre_sort', signals, prediction, ts: Date.now() });
    return null;
  }

  function showSortModal() {
    const root = document.getElementById('agency-sort-modal');
    if (!root) return;
    root.classList.remove('hidden');
    document.body.classList.add('agency-sort-modal-open');
  }

  function hideSortModal() {
    const root = document.getElementById('agency-sort-modal');
    if (root) root.classList.add('hidden');
    document.body.classList.remove('agency-sort-modal-open');
    try {
      localStorage.setItem(SORT_SEEN_KEY, '1');
    } catch (_) {}
  }

  function bindSortModal(cohort) {
    const choose = document.getElementById('agency-sort-choose');
    const def = document.getElementById('agency-sort-default');
    const backdrop = document.getElementById('agency-sort-modal');

    const onChoose = () => {
      hideSortModal();
      setRole('operator', 'sort_modal_choose', { cohort });
      global.RinxAgencyAb?.applyHeroCopy?.(cohort);
      global.RinxAgencyAb?.track?.('sort_modal_choose', {});
    };
    const onDefault = () => {
      hideSortModal();
      setRole('legacy', 'sort_modal_default', { cohort });
      global.RinxAgencyAb?.applyHeroCopy?.(cohort);
      global.RinxAgencyAb?.track?.('sort_modal_default', {});
    };

    choose?.addEventListener('click', onChoose);
    def?.addEventListener('click', onDefault);
    backdrop?.addEventListener('click', (e) => {
      if (e.target === backdrop) onDefault();
    });
    document.addEventListener('keydown', function esc(e) {
      if (e.key !== 'Escape' || backdrop?.classList.contains('hidden')) return;
      onDefault();
      document.removeEventListener('keydown', esc);
    });
  }

  function bindRefinedRails(cohort) {
    const legacyActions = [
      '#hero-donate-btn',
      '#mini-donate-btn',
      '[data-legacy-rail-action="donate"]',
    ];
    const operatorActions = [
      '#hero-find-btn',
      '#most-wanted',
      '[data-operator-rail-action="find"]',
    ];

    const promoteLegacy = (source) => {
      if (getStoredRole()) return;
      setRole('legacy', source, { cohort });
      global.RinxAgencyAb?.track?.('sort_refined_legacy_rail', { source });
    };
    const promoteOperator = (source) => {
      if (getStoredRole()) return;
      setRole('operator', source, { cohort });
      global.RinxAgencyAb?.track?.('sort_refined_operator_rail', { source });
    };

    legacyActions.forEach((sel) => {
      document.querySelector(sel)?.addEventListener(
        'click',
        () => promoteLegacy('sort_refined_action'),
        { capture: true }
      );
    });

    document.getElementById('hero-find-btn')?.addEventListener(
      'click',
      () => promoteOperator('sort_refined_action'),
      { capture: true }
    );

    document.getElementById('agency-operate-link')?.addEventListener('click', (e) => {
      e.preventDefault();
      setRole('operator', 'operate_link', { cohort });
      global.RinxSupporterSession?.syncRole?.('operator', 'operate_link');
      global.RinxAgencyAb?.track?.('role_upgrade_operate_link', {});
      const target = document.getElementById('most-wanted');
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    document.getElementById('most-wanted')?.addEventListener(
      'click',
      (e) => {
        if (e.target.closest('[onclick*="addToStrikeList"], .strike-btn, [data-strike]')) {
          promoteOperator('sort_refined_strike_add');
        }
      },
      { capture: true }
    );
  }

  function initSort(cohort) {
    if (!cohort) return getStoredRole();

    const body = document.body;
    if (body) {
      body.dataset.agencySort = cohort.sort || 'modal';
      if (cohort.legacySkin === 'gravitas') body.classList.add('agency-legacy-skin-gravitas');
    }

    let role = maybeAutoAssignRole(cohort);
    if (role) {
      if (role === 'operator') {
        global.RinxAgencyAb?.applyFindCtaVariant?.(role, cohort);
        global.RinxAgencyAb?.applyFinishVariant?.(role, cohort);
      }
      global.RinxAgencyGates?.applyGates?.(role);
      global.RinxAgencyCopy?.applyCopy?.(role);
      return role;
    }

    role = getStoredRole();
    if (role) {
      if (role === 'operator') {
        global.RinxAgencyAb?.applyFindCtaVariant?.(role, cohort);
        global.RinxAgencyAb?.applyFinishVariant?.(role, cohort);
      }
      global.RinxAgencyGates?.applyGates?.(role);
      global.RinxAgencyCopy?.applyCopy?.(role);
      if (cohort.sort === 'refined') bindRefinedRails(cohort);
      return role;
    }

    bindSortModal(cohort);
    showSortModal();
    global.RinxAgencyGates?.applyGates?.('unset');
    global.RinxAgencyAb?.track?.('sort_modal_view', { sortArm: cohort.sort || 'modal' });
    return null;
  }

  function boot() {
    const cohort = global.RinxAgencyAb?.getOrAssignCohort?.();
    if (!cohort) return;

    global.RinxAgencyAb.applyCohortToBody(cohort);
    const role = initSort(cohort);

    global.RinxAgencyAb.applyHeroCopy(cohort);
    if (role === 'operator') global.RinxAgencyAb.scrollToMostWanted(cohort);

    const sortArm = cohort.sort || 'modal';
    const plungerOn = cohort.plunger === 'on';
    if (sortArm !== 'modal' && plungerOn && role !== 'legacy') {
      global.RinxAgencyPlunger?.init?.(cohort);
    }

    if ((role === 'operator' || !role) && global.districtMap?.isReady?.()) {
      global.districtMap.setFixMapMode(role !== 'legacy');
    }
  }

  global.RinxAgencySort = {
    ROLE_KEY,
    INFERENCE_CONFIDENCE_FLOOR,
    collectRoleSignals,
    predictRole,
    getStoredRole,
    setRole,
    maybeAutoAssignRole,
    initSort,
    boot,
  };
})(window);

document.addEventListener('DOMContentLoaded', () => {
  const boot = () => window.RinxAgencySort?.boot?.();
  const ready = window.RinxSupporterSession?.ensureSession?.();
  if (ready?.then) ready.then(boot);
  else boot();
});