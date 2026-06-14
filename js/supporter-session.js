/**
 * PR-12b — Supporter session client (cookie → /api/v1/public/supporter/*).
 * Falls back to localStorage when API is unavailable (PR-12a not deployed).
 */
(function (global) {
  const API = '/api/v1/public/supporter';
  const ROLE_KEY = 'rinxRole';
  const ROLE_SOURCE_KEY = 'rinxRoleSource';
  const VERIFY_KEY = 'rinxDonorVerified';
  const STRIKE_KEY = 'strikeList';
  const COHORT_KEY = 'rinxAgencyCohort';
  const MIGRATION_KEY = 'rinxSessionMigrated';
  const PRINCIPAL_KEY_STORAGE = 'rinxPrincipalPatronKey';
  const PRINCIPAL_KEY_COOKIE = 'rinx_principal_patron_key';

  let state = {
    sessionId: null,
    role: 'unset',
    verified: false,
    strikeList: [],
    roleSource: null,
    source: 'pending',
  };

  let readyPromise = null;
  let apiAvailable = true;

  function isOperator(role) {
    return role === 'operator';
  }

  function isPatron(verified) {
    return verified === true;
  }

  function canArm(role, verified) {
    return isOperator(role) && isPatron(verified);
  }

  function canBuildStrikeList(role) {
    return isOperator(role);
  }

  function canArmNow() {
    return canArm(state.role, state.verified);
  }

  function canBuildStrikeListNow() {
    return canBuildStrikeList(state.role);
  }

  function readLocalStrikeList() {
    try {
      const raw = localStorage.getItem(STRIKE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function readLocalRole() {
    try {
      const r = localStorage.getItem(ROLE_KEY);
      return r === 'operator' || r === 'legacy' ? r : 'unset';
    } catch (_) {
      return 'unset';
    }
  }

  function loadLocalFallback() {
    let verified = false;
    let roleSource = null;
    try {
      verified = localStorage.getItem(VERIFY_KEY) === 'true';
      roleSource = localStorage.getItem(ROLE_SOURCE_KEY) || null;
    } catch (_) {}
    state = {
      sessionId: null,
      role: readLocalRole(),
      verified,
      strikeList: readLocalStrikeList(),
      roleSource,
      source: 'local_fallback',
    };
    return state;
  }

  function normalizePayload(data) {
    if (!data || typeof data !== 'object') return null;
    return {
      sessionId: data.sessionId || data.session_id || null,
      role: data.role === 'operator' || data.role === 'legacy' ? data.role : 'unset',
      verified: data.verified === true,
      strikeList: Array.isArray(data.strikeList) ? data.strikeList : [],
      roleSource: data.roleSource || data.role_source || null,
      verifiedAt: data.verifiedAt || data.verified_at || null,
      verifyAmountUsd: data.verifyAmountUsd ?? data.verify_amount_usd ?? null,
      cohortSeed: data.cohortSeed || data.cohort_seed || null,
      source: 'server',
    };
  }

  async function apiFetch(path, options = {}) {
    try {
      const res = await fetch(`${API}${path}`, {
        credentials: 'include',
        headers: {
          Accept: 'application/json',
          ...(options.body ? { 'Content-Type': 'application/json' } : {}),
          ...(options.headers || {}),
        },
        ...options,
      });
      if (res.status === 404) {
        apiAvailable = false;
        return null;
      }
      return res;
    } catch (_) {
      apiAvailable = false;
      return null;
    }
  }

  async function parseJson(res) {
    if (!res) return null;
    try {
      return await res.json();
    } catch (_) {
      return null;
    }
  }

  function applyStateToClient(patch) {
    try {
      state = { ...state, ...patch };
      const list = [...state.strikeList];
      global.strikeList = list;

      if (global.rinoManager) {
        global.rinoManager.strikeList = new Set(list);
        global.rinoManager.isPatron = state.verified;
        global.rinoManager.refreshGates?.();
      }

      if (state.role === 'operator' || state.role === 'legacy') {
        global.RinxAgencyGates?.applyGates?.(state.role);
      }

      global.dispatchEvent(new CustomEvent('rinxSupporterState', { detail: { ...state } }));
      global.RinxSupporterUi?.renderAll?.();
    } catch (_) {}
  }

  function migrationComplete() {
    try {
      return localStorage.getItem(MIGRATION_KEY) === '1';
    } catch (_) {
      return false;
    }
  }

  async function migrateFromLocalStorage(serverState) {
    if (!apiAvailable || migrationComplete()) return serverState;

    const localRole = readLocalRole();
    let localSource = null;
    let localVerified = false;
    try {
      localSource = localStorage.getItem(ROLE_SOURCE_KEY);
      localVerified = localStorage.getItem(VERIFY_KEY) === 'true';
    } catch (_) {}
    const localStrike = readLocalStrikeList();
    let cohortSeed = null;
    try {
      const raw = localStorage.getItem(COHORT_KEY);
      if (raw) {
        const c = JSON.parse(raw);
        cohortSeed = {
          hero: c.hero,
          layout: c.layout,
          finish: c.finish,
          plunger: c.plunger,
          findCta: c.findCta,
          sort: c.sort,
          legacySkin: c.legacySkin,
          platform: c.platform,
          seed: c.seed,
        };
      }
    } catch (_) {}

    const patch = {};
    if (serverState.role === 'unset' && localRole !== 'unset') {
      patch.role = localRole;
      if (localSource) patch.roleSource = localSource;
    }
    if (localRole === 'operator' && localStrike.length) {
      patch.strikeList = localStrike;
    }
    if (cohortSeed) patch.cohortSeed = cohortSeed;

    let next = serverState;
    if (Object.keys(patch).length) {
      const res = await apiFetch('/me', { method: 'PATCH', body: JSON.stringify(patch) });
      const body = await parseJson(res);
      if (res?.ok && body?.ok !== false) {
        next = normalizePayload(body) || { ...serverState, ...patch };
      }
    }

    if (localVerified && !next.verified) {
      const res = await apiFetch('/verify', {
        method: 'POST',
        body: JSON.stringify({
          amountUsd: 1,
          recurring: false,
          source: 'localStorage_migration',
        }),
      });
      const body = await parseJson(res);
      if (res?.ok && body?.ok !== false) {
        next = normalizePayload(body) || { ...next, verified: true };
      }
    }

    try {
      localStorage.setItem(MIGRATION_KEY, '1');
    } catch (_) {}
    return next;
  }

  async function fetchMe() {
    const res = await apiFetch('/me');
    if (!res) return null;
    if (res.status === 401) return null;
    const body = await parseJson(res);
    if (!res.ok) return null;
    return normalizePayload(body);
  }

  async function mintSession() {
    const res = await apiFetch('/session', { method: 'POST', body: '{}' });
    const body = await parseJson(res);
    if (!res?.ok) return null;
    return normalizePayload(body);
  }

  function writePrincipalPatronKey(key) {
    if (!key) return;
    try {
      localStorage.setItem(PRINCIPAL_KEY_STORAGE, key);
    } catch (_) {}
    try {
      const secure = global.location?.protocol === 'https:' ? '; secure' : '';
      global.document.cookie = `${PRINCIPAL_KEY_COOKIE}=${encodeURIComponent(key)}; path=/; max-age=31536000; samesite=lax${secure}`;
    } catch (_) {}
  }

  function capturePrincipalPatronKeyFromUrl() {
    try {
      const params = new URLSearchParams(global.location?.search || '');
      const key = params.get('patron_key') || params.get('principal_patron_key');
      if (!key) return;
      writePrincipalPatronKey(key);
      if (history.replaceState) {
        params.delete('patron_key');
        params.delete('principal_patron_key');
        const qs = params.toString();
        const path = global.location.pathname + (qs ? `?${qs}` : '') + (global.location.hash || '');
        history.replaceState({}, document.title, path);
      }
    } catch (_) {}
  }

  function readPrincipalPatronKey() {
    try {
      const fromLs = localStorage.getItem(PRINCIPAL_KEY_STORAGE);
      if (fromLs) return fromLs;
    } catch (_) {}
    try {
      const match = global.document.cookie.match(
        new RegExp(`(?:^|; )${PRINCIPAL_KEY_COOKIE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}=([^;]*)`)
      );
      if (match?.[1]) {
        const decoded = decodeURIComponent(match[1]);
        if (decoded) writePrincipalPatronKey(decoded);
        return decoded;
      }
    } catch (_) {}
    return '';
  }

  async function applyPrincipalPatronBootstrap() {
    const key = readPrincipalPatronKey();
    if (!key || !apiAvailable) return getState();
    if (state.verified && state.role === 'operator') return getState();

    const res = await apiFetch('/principal-verify', {
      method: 'POST',
      headers: { 'X-Rinx-Principal-Patron-Key': key },
      body: '{}',
    });
    const body = await parseJson(res);
    if (res?.ok && body?.ok !== false) {
      applyStateToClient(normalizePayload(body) || { verified: true, role: 'operator' });
    }
    return getState();
  }

  async function ensureSession() {
    if (readyPromise) return readyPromise;

    readyPromise = (async () => {
      capturePrincipalPatronKeyFromUrl();

      let next = null;
      try {
        next = await fetchMe();
        if (!next && apiAvailable) next = await mintSession();
      } catch (_) {
        next = null;
      }

      if (!next || !apiAvailable) {
        try {
          loadLocalFallback();
        } catch (_) {
          state = {
            sessionId: null,
            role: 'unset',
            verified: false,
            strikeList: [],
            roleSource: null,
            source: 'local_fallback',
          };
        }
        applyStateToClient({});
      } else {
        try {
          next = await migrateFromLocalStorage(next);
        } catch (_) {}
        applyStateToClient(next);
      }

      try {
        await applyPrincipalPatronBootstrap();
      } catch (_) {}
      return getState();
    })().catch(() => getState());

    return readyPromise;
  }

  function getState() {
    return { ...state };
  }

  async function syncRole(role, roleSource) {
    if (role !== 'operator' && role !== 'legacy') return getState();

    if (!apiAvailable || state.source === 'local_fallback') {
      try {
        localStorage.setItem(ROLE_KEY, role);
        if (roleSource) localStorage.setItem(ROLE_SOURCE_KEY, roleSource);
      } catch (_) {}
      applyStateToClient({ role, roleSource: roleSource || state.roleSource, source: 'local_fallback' });
      return getState();
    }

    const res = await apiFetch('/me', {
      method: 'PATCH',
      body: JSON.stringify({ role, roleSource }),
    });
    const body = await parseJson(res);
    if (res?.ok && body?.ok !== false) {
      applyStateToClient(normalizePayload(body) || { role, roleSource });
    } else {
      applyStateToClient({ role, roleSource });
    }
    return getState();
  }

  async function syncStrikeList(list) {
    const strikeList = Array.isArray(list) ? list : [];
    if (!canBuildStrikeList(state.role)) return getState();

    if (!apiAvailable || state.source === 'local_fallback') {
      try {
        localStorage.setItem(STRIKE_KEY, JSON.stringify(strikeList));
      } catch (_) {}
      applyStateToClient({ strikeList, source: 'local_fallback' });
      return getState();
    }

    const res = await apiFetch('/me', {
      method: 'PATCH',
      body: JSON.stringify({ strikeList }),
    });
    const body = await parseJson(res);
    if (res?.ok && body?.ok !== false) {
      applyStateToClient(normalizePayload(body) || { strikeList });
    } else {
      applyStateToClient({ strikeList });
    }
    return getState();
  }

  async function verifyFromReturn(params) {
    const p = params instanceof URLSearchParams ? params : new URLSearchParams(params || '');
    if (!p.has('donated') && !p.has('verified') && !p.get('amount')) return getState();

    const amount = Number.parseFloat(p.get('amount') || '1');
    if (!(amount >= 1)) {
      global.showToast?.('Contribution must be at least $1 to record patron status.');
      return getState();
    }

    if (!apiAvailable || state.source === 'local_fallback') {
      try {
        localStorage.setItem(VERIFY_KEY, 'true');
      } catch (_) {}
      applyStateToClient({ verified: true, source: 'local_fallback' });
      global.showToast?.('Thank you — patron status recorded.');
      return getState();
    }

    const res = await apiFetch('/verify', {
      method: 'POST',
      body: JSON.stringify({
        amountUsd: amount,
        recurring: p.get('recurring') === 'true',
        source: 'anedot_return',
      }),
    });
    const body = await parseJson(res);
    if (res?.ok && body?.ok !== false) {
      applyStateToClient(normalizePayload(body) || { verified: true });
      global.showToast?.('Thank you — patron status recorded.');
    } else if (res?.status === 400) {
      global.showToast?.('Could not verify — amount must be at least $1.');
    }
    return getState();
  }

  global.RinxSupporterSession = {
    ensureSession,
    getState,
    syncRole,
    syncStrikeList,
    verifyFromReturn,
    canArm,
    canArmNow,
    canBuildStrikeList,
    canBuildStrikeListNow,
    isPatron,
    isOperator,
  };
})(window);

document.addEventListener('DOMContentLoaded', () => {
  window.RinxSupporterSession?.ensureSession?.();
});