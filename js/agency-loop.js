(function (global) {
  let beat = 'idle';

  function nextBeat(event) {
    const table = {
      idle: { find_tap: 'find' },
      find: { fix_arm: 'fix' },
      fix: { finish_ready: 'finish' },
      finish: { stack_view: 'stack' },
    };
    beat = table[beat]?.[event] || beat;
    return beat;
  }

  function pulseMapBell() {
    if (global.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return;
    const map = document.getElementById('battle-map');
    if (!map) return;
    map.classList.add('agency-bell-flash');
    setTimeout(() => map.classList.remove('agency-bell-flash'), 480);
  }

  function onHeroFind(detail) {
    nextBeat('find_tap');
    global.RinxAgencyAb?.track('hero_find_cta', detail || {});
    pulseFixMap();
    pulseMapBell();
  }

  function onFindTap(candidateName) {
    nextBeat('find_tap');
    global.RinxAgencyAb?.track('find_tap', { candidateName });
    global.showToast?.('TARGET ACQUIRED', { duration: 2200 });
    pulseFixMap();
    global.updateBattleSeatRiskDisplay?.(1);
    pulseMapBell();
  }

  function pulseFixMap() {
    global.districtMap?.setFixMapMode?.(true);
    global.syncBattleMap?.();
  }

  function onFixArm() {
    nextBeat('fix_arm');
    global.RinxAgencyAb?.track('fix_arm', {});
  }

  function onFinishReady(job) {
    if (global.RinxAgencyGates?.isLegacy?.()) return;
    nextBeat('finish_ready');
    const variant = document.body?.dataset?.agencyFinish || null;
    const role = global.RinxAgencyGates?.getRole?.() || null;
    global.RinxAgencyAb?.track('finish_ready', { jobId: job?.jobId, variant, role });
    global.RinxAgencyFinish?.show?.(job);
    global.RinxAgencyEffectMap?.promptAfterFinish?.();
  }

  global.RinxAgencyLoop = { onHeroFind, onFindTap, onFixArm, onFinishReady, getBeat: () => beat };
})(window);