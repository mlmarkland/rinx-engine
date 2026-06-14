/**
 * PR-12b — Patron chip, mode chip, supporter settings drawer.
 */
(function (global) {
  const ANEDOT_DONATE = 'https://secure.anedot.com/rinx/donate-1';

  function $(id) {
    return document.getElementById(id);
  }

  function getState() {
    return global.RinxSupporterSession?.getState?.() || {
      role: 'unset',
      verified: false,
      strikeList: [],
    };
  }

  function renderPatronChip(st) {
    const el = $('supporter-patron-chip');
    if (!el) return;

    const role = st.role || 'unset';
    const verified = st.verified === true;

    if (verified) {
      el.innerHTML = '<span class="supporter-chip__label supporter-chip__label--verified">✓ Patron</span>';
      el.classList.add('supporter-chip--verified');
      return;
    }

    el.classList.remove('supporter-chip--verified');
    if (role === 'operator') {
      el.innerHTML = `<a href="${ANEDOT_DONATE}" target="_blank" rel="noopener noreferrer" class="supporter-chip__link">Become a patron</a>`;
    } else {
      el.innerHTML = `<a href="${ANEDOT_DONATE}" target="_blank" rel="noopener noreferrer" class="supporter-chip__link">Support the fight</a>`;
    }
  }

  function renderModeChip(st) {
    const el = $('supporter-mode-chip');
    if (!el) return;

    const role = st.role || 'unset';
    if (role === 'operator') {
      el.innerHTML = '<span class="supporter-chip__label">Operator console</span>';
      return;
    }

    el.innerHTML = [
      '<span class="supporter-chip__label">Patron view</span>',
      '<button type="button" class="supporter-chip__upgrade" id="supporter-mode-operate">Operate the console →</button>',
    ].join(' · ');

    $('supporter-mode-operate')?.addEventListener('click', (e) => {
      e.preventDefault();
      const cohort = global.RinxAgencyAb?.getOrAssignCohort?.();
      global.RinxAgencySort?.setRole?.('operator', 'operate_link', { cohort });
      global.RinxSupporterSession?.syncRole?.('operator', 'operate_link');
      const target = document.getElementById('most-wanted');
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, { once: true });
  }

  function renderDrawer(st) {
    const drawer = $('supporter-settings');
    if (!drawer) return;

    const role = st.role || 'unset';
    const verified = st.verified === true;
    const canArm = global.RinxSupporterSession?.canArmNow?.() === true;
    const strikeCount = (st.strikeList || global.strikeList || []).length;

    $('supporter-drawer-mode')?.replaceChildren();
    const modeEl = $('supporter-drawer-mode');
    if (modeEl) {
      modeEl.textContent = role === 'operator' ? 'Operator console' : 'Patron view';
    }

    const modeCta = $('supporter-drawer-mode-cta');
    if (modeCta) {
      if (role === 'operator') {
        modeCta.textContent = 'Switch to patron view';
        modeCta.classList.remove('hidden');
      } else if (role === 'legacy') {
        modeCta.textContent = 'Operate the console →';
        modeCta.classList.remove('hidden');
      } else {
        modeCta.classList.add('hidden');
      }
    }

    const patronEl = $('supporter-drawer-patron');
    if (patronEl) {
      patronEl.textContent = verified ? '✓ Patron — contribution recorded' : 'Not yet a patron';
    }

    const ammoEl = $('supporter-drawer-ammo');
    if (ammoEl) {
      if (role !== 'operator') {
        ammoEl.textContent = 'Preview only (patron view)';
      } else {
        ammoEl.textContent = canArm ? 'Live ammunition' : 'Preview ammunition';
      }
    }

    const strikeRow = $('supporter-drawer-strike-row');
    if (strikeRow) {
      strikeRow.classList.toggle('hidden', role !== 'operator');
      const countEl = $('supporter-drawer-strike-count');
      if (countEl) countEl.textContent = String(strikeCount);
    }

    const downgrade = $('supporter-drawer-downgrade');
    if (downgrade) {
      downgrade.classList.toggle('hidden', role !== 'operator');
    }
  }

  function renderAll() {
    const st = getState();
    renderPatronChip(st);
    renderModeChip(st);
    renderDrawer(st);
  }

  function openDrawer() {
    const drawer = $('supporter-settings');
    if (!drawer) return;
    renderAll();
    drawer.classList.remove('hidden');
    document.body.classList.add('supporter-drawer-open');
    $('supporter-settings-open')?.setAttribute('aria-expanded', 'true');
    $('supporter-settings-open-mobile')?.setAttribute('aria-expanded', 'true');
  }

  function closeDrawer() {
    const drawer = $('supporter-settings');
    if (!drawer) return;
    drawer.classList.add('hidden');
    document.body.classList.remove('supporter-drawer-open');
    $('supporter-settings-open')?.setAttribute('aria-expanded', 'false');
    $('supporter-settings-open-mobile')?.setAttribute('aria-expanded', 'false');
  }

  function bindDrawer() {
    $('supporter-settings-open')?.addEventListener('click', openDrawer);
    $('supporter-settings-open-mobile')?.addEventListener('click', openDrawer);
    $('supporter-settings-close')?.addEventListener('click', closeDrawer);
    $('supporter-settings-backdrop')?.addEventListener('click', closeDrawer);

    $('supporter-drawer-mode-cta')?.addEventListener('click', async () => {
      const st = getState();
      const cohort = global.RinxAgencyAb?.getOrAssignCohort?.();
      if (st.role === 'operator') {
        global.RinxAgencySort?.setRole?.('legacy', 'support_only_downgrade', { cohort });
        await global.RinxSupporterSession?.syncRole?.('legacy', 'support_only_downgrade');
        global.showToast?.('Switched to patron view.');
      } else if (st.role === 'legacy') {
        global.RinxAgencySort?.setRole?.('operator', 'operate_link', { cohort });
        await global.RinxSupporterSession?.syncRole?.('operator', 'operate_link');
        global.showToast?.('Operator console enabled.');
      }
      renderAll();
    });

    $('supporter-drawer-downgrade')?.addEventListener('click', async () => {
      const cohort = global.RinxAgencyAb?.getOrAssignCohort?.();
      global.RinxAgencySort?.setRole?.('legacy', 'support_only_downgrade', { cohort });
      await global.RinxSupporterSession?.syncRole?.('legacy', 'support_only_downgrade');
      global.showToast?.('Switched to patron view — strike tools hidden.');
      renderAll();
    });

    $('supporter-drawer-donate')?.addEventListener('click', () => {
      window.open(ANEDOT_DONATE, '_blank', 'noopener');
    });

    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (!$('supporter-settings')?.classList.contains('hidden')) closeDrawer();
    });
  }

  function init() {
    bindDrawer();
    renderAll();
    document.addEventListener('rinxSupporterState', renderAll);
    document.addEventListener('rinxRoleSet', renderAll);
    document.addEventListener('strikeListUpdated', renderAll);
  }

  global.RinxSupporterUi = { init, renderAll, openDrawer, closeDrawer };
})(window);

document.addEventListener('DOMContentLoaded', () => {
  window.RinxSupporterUi?.init?.();
  const ready = window.RinxSupporterSession?.ensureSession?.();
  if (ready?.then) ready.then(() => window.RinxSupporterUi?.renderAll?.());
});