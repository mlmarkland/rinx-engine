(function (global) {
  const PROMPT_KEY = 'rinxStackPromptSeen';

  function isOperator() {
    return !global.RinxAgencyGates?.isLegacy?.();
  }

  function stackBannerText(state) {
    if (!state) return '';
    if (state.hasSignal && state.elementCount > 0) {
      const cd = state.primaryCd ? ` — ${state.primaryCd}` : '';
      return `CONVERGING FIRE · ${state.elementCount} ELEMENTS ON TARGET${cd}`;
    }
    return 'BE FIRST ON THIS SECTOR — parallel fix fills when operators commit outreach';
  }

  function updateStackBanner(state) {
    const el = document.getElementById('agency-stack-banner');
    if (!el) return;
    const s = state || global.districtMap?.getConvergingFireState?.();
    if (!s) return;
    el.textContent = stackBannerText(s);
    el.classList.toggle('agency-stack-banner--live', !!s.hasSignal);
    el.classList.toggle('hidden', !isOperator());
  }

  function updateMapChrome(mode) {
    const title = document.getElementById('map-section-title');
    const sub = document.getElementById('map-section-sub');
    const fixBtn = document.getElementById('map-mode-fix');
    const effectBtn = document.getElementById('map-mode-effect');
    const isFix = mode !== 'effect';

    if (title) title.textContent = isFix ? 'FIX MAP' : 'EFFECT MAP';
    if (sub) {
      sub.textContent = isFix
        ? 'Permission to Fire — your strike-list districts only.'
        : 'Fire for effect — converging sector view with crowd overlay and simulator heat.';
    }
    if (fixBtn) fixBtn.setAttribute('aria-pressed', isFix ? 'true' : 'false');
    if (effectBtn) effectBtn.setAttribute('aria-pressed', isFix ? 'false' : 'true');

    const simSection = document.getElementById('impact-simulator');
    if (simSection) {
      simSection.classList.toggle('agency-sim-effect-only', !isFix);
      simSection.classList.toggle('agency-sim-dimmed', isFix);
    }
  }

  function setMapMode(mode) {
    if (!isOperator()) return;
    if (mode === 'effect') {
      global.districtMap?.setEffectMapMode?.(true);
      global.RinxAgencyAb?.track?.('effect_map_on', {});
      global.RinxAgencyLoop?.getBeat?.() === 'finish' &&
        global.RinxAgencyAb?.track?.('stack_view', { source: 'toggle' });
    } else {
      global.districtMap?.setFixMapMode?.(true);
      global.RinxAgencyAb?.track?.('fix_map_on', {});
    }
    updateMapChrome(mode);
    updateStackBanner();
    if (mode === 'effect') global.updateImpactSimulator?.();
    else if (global.districtMap?.isReady?.()) global.districtMap.setSimulatorDefeats(0);
  }

  function promptAfterFinish() {
    if (!isOperator()) return;
    try {
      if (localStorage.getItem(PROMPT_KEY) === '1') return;
      localStorage.setItem(PROMPT_KEY, '1');
    } catch (_) {}

    global.showToast?.('CONVERGING FIRE — view EFFECT MAP for sector stack.', { duration: 4200 });
    global.RinxAgencyAb?.track?.('stack_prompt_finish', {});

    const battle = document.getElementById('battle-map');
    if (battle) {
      setTimeout(() => {
        battle.scrollIntoView({ behavior: 'smooth', block: 'start' });
        setMapMode('effect');
      }, 900);
    }
  }

  function bindToggle() {
    const fixBtn = document.getElementById('map-mode-fix');
    const effectBtn = document.getElementById('map-mode-effect');
    fixBtn?.addEventListener('click', () => setMapMode('fix'));
    effectBtn?.addEventListener('click', () => setMapMode('effect'));
  }

  function init() {
    if (!document.getElementById('battle-map')) return;
    bindToggle();
    updateMapChrome(global.districtMap?.isEffectMapMode?.() ? 'effect' : 'fix');
    updateStackBanner(global.districtMap?.getConvergingFireState?.());

    document.addEventListener('rinxMapModeChange', (e) => {
      updateMapChrome(e.detail?.mode === 'effect' ? 'effect' : 'fix');
    });
    document.addEventListener('rinxMapStackUpdate', (e) => updateStackBanner(e.detail));
  }

  global.RinxAgencyEffectMap = {
    stackBannerText,
    setMapMode,
    promptAfterFinish,
    updateStackBanner,
    init,
  };

  document.addEventListener('DOMContentLoaded', init);
})(window);