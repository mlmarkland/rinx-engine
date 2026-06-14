(function (global) {
  function getRole() {
    return document.body?.dataset?.rinxRole || null;
  }

  function isOperator() {
    return getRole() === 'operator';
  }

  function isLegacy() {
    return getRole() === 'legacy';
  }

  function applyGates(role) {
    const b = document.body;
    if (!b) return;
    b.dataset.rinxRole = role || 'unset';
    b.classList.toggle('rinx-role-operator', role === 'operator');
    b.classList.toggle('rinx-role-legacy', role === 'legacy');
    b.classList.toggle('rinx-role-unset', !role || role === 'unset');

    document.querySelectorAll('.agency-operator-only').forEach((el) => {
      el.classList.toggle('hidden', role === 'legacy');
      el.setAttribute('aria-hidden', role === 'legacy' ? 'true' : 'false');
    });

    const upgrade = document.getElementById('agency-operate-link');
    if (upgrade) upgrade.classList.toggle('hidden', role === 'operator');

    const sortModal = document.getElementById('agency-sort-modal');
    if (sortModal && role && role !== 'unset') sortModal.classList.add('hidden');

    if (role === 'legacy') {
      global.RinxAgencyFinish?.hide?.();
      if (global.districtMap?.isReady?.()) global.districtMap.setFixMapMode(false);
    } else if (role === 'operator' && global.districtMap?.isReady?.()) {
      global.districtMap.setFixMapMode(true);
    }
  }

  document.addEventListener('rinxRoleSet', (event) => {
    const role = event.detail?.role;
    if (!global.districtMap?.isReady?.()) return;
    if (role === 'legacy') global.districtMap.setFixMapMode(false);
    else if (role === 'operator') global.districtMap.setFixMapMode(true);
  });

  global.RinxAgencyGates = { getRole, isOperator, isLegacy, applyGates };
})(window);