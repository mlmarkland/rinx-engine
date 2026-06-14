(function (global) {
  const SEEN_KEY = 'rinxPlungerSeen';

  function shouldShow(cohort) {
    try {
      if (localStorage.getItem(SEEN_KEY) === '1') return false;
    } catch (_) {}
    if (cohort?.plunger === 'off') return false;
    return true;
  }

  function markSeen() {
    try {
      localStorage.setItem(SEEN_KEY, '1');
    } catch (_) {}
  }

  function focusFindGrid() {
    const el = document.getElementById('most-wanted') || document.getElementById('most-wanted-enhanced');
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function init(cohort) {
    const root = document.getElementById('agency-plunger');
    if (!root || !shouldShow(cohort)) return;

    root.classList.remove('hidden');
    document.getElementById('agency-plunger-cta')?.addEventListener('click', () => {
      markSeen();
      root.classList.add('hidden');
      global.RinxAgencyAb?.track('plunger_identify', {});
      if (global.RinxAgencyFindFx?.play) {
        global.RinxAgencyFindFx.play({
          label: 'IDENTIFY TARGET',
          findCta: cohort?.findCta || document.body?.dataset?.agencyFindCta,
        });
      } else {
        focusFindGrid();
      }
    });
    document.getElementById('agency-plunger-skip')?.addEventListener('click', () => {
      markSeen();
      root.classList.add('hidden');
      global.RinxAgencyAb?.track('plunger_skip', {});
    });
  }

  global.RinxAgencyPlunger = { init, shouldShow, markSeen };
})(window);