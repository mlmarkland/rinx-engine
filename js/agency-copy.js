(function (global) {
  const COPY = {
    operator: {
      miniDonateCta: 'STRIKE',
      heroDonate: 'SUPPORT OUR VICTORY',
      heroFind: null,
      targetingTitle: 'STRIKE SEGMENTS',
      navSegments: 'Strike Segments',
    },
    legacy: {
      miniDonateCta: 'CONTRIBUTE',
      heroDonate: 'SUPPORT THE FIGHT',
      heroFind: 'See accountability research',
      targetingTitle: 'Accountability segments',
      navSegments: 'Accountability',
    },
  };

  function applyCopy(role) {
    const pack = role === 'legacy' ? COPY.legacy : COPY.operator;
    const mini = document.getElementById('mini-donate-btn');
    if (mini) mini.textContent = pack.miniDonateCta;

    const heroDonate = document.getElementById('hero-donate-btn');
    if (heroDonate) heroDonate.textContent = pack.heroDonate;

    const heroFind = document.getElementById('hero-find-btn');
    if (heroFind) {
      if (role === 'legacy') {
        heroFind.textContent = pack.heroFind;
        heroFind.classList.add('agency-legacy-find-link');
      } else {
        heroFind.classList.remove('agency-legacy-find-link');
        const key = document.body?.dataset?.agencyFindCta || 'find_traitors';
        const labels = global.RinxAgencyAb?.FIND_CTA_LABELS || {};
        heroFind.textContent = labels[key] || labels.find_traitors || 'FIND THE TRAITORS';
      }
    }

    const targetingTitle = document.querySelector('#targeting-engine .targeting-section-title');
    if (targetingTitle) targetingTitle.textContent = pack.targetingTitle;

    document.querySelectorAll('[data-nav-segments]').forEach((el) => {
      el.textContent = pack.navSegments;
    });
  }

  global.RinxAgencyCopy = { COPY, applyCopy };
})(window);