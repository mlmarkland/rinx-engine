/**
 * PR-4/7: Strike Segments UI — arm strike list → map → unified ops export (PR-7)
 */
(function () {
  const STORAGE_KEY = 'rinxLastTargetingRun';
  const GEO_STORAGE_KEY = 'rinxArmGeography';
  const PRESETS = ['balanced', 'hardline', 'turnout'];

  let currentJob = null;
  let useTop25 = false;
  let armGeoMeta = null;
  let pollTimer = null;
  let districtRotateTimer = null;

  function $(id) { return document.getElementById(id); }

  function canArm() {
    if (window.RinxSupporterSession?.canArmNow) {
      return window.RinxSupporterSession.canArmNow();
    }
    const st = window.RinxSupporterSession?.getState?.();
    if (st) return st.role === 'operator' && st.verified === true;
    return false;
  }

  function activeStrikeIds() {
    const raw = useTop25 && window.candidates?.length
      ? window.candidates.map((c) => c.id)
      : [...(window.strikeList || [])];
    return [...new Set(raw)];
  }

  function resolveDistricts(ids) {
    const targeting = window.districtTargeting || { byCandidateId: {} };
    const districts = new Set();
    ids.forEach((id) => {
      const t = targeting.byCandidateId?.[String(id)];
      (t?.targetDistricts || []).forEach((cd) => districts.add(cd));
    });
    return [...districts].sort();
  }

  function cdNumFromId(cdId) {
    const match = /^[A-Z]{2}-(\d{2})$/.exec(cdId || '');
    return match ? match[1] : cdId;
  }

  function countiesForDistricts(districts, meta) {
    const map = meta?.countiesByCd || {};
    if (!districts.length || !Object.keys(map).length) return [];
    const out = new Set();
    districts.forEach((cdId) => {
      (map[cdNumFromId(cdId)] || []).forEach((county) => out.add(county));
    });
    return [...out].sort();
  }

  function loadStoredArmGeography() {
    try {
      const raw = localStorage.getItem(GEO_STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function saveArmGeography(geo) {
    if (!geo || (!geo.counties?.length && !geo.precincts?.length)) {
      localStorage.removeItem(GEO_STORAGE_KEY);
      return;
    }
    localStorage.setItem(GEO_STORAGE_KEY, JSON.stringify(geo));
  }

  function parsePrecinctPaste(raw, counties) {
    const lines = String(raw || '')
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const out = [];
    for (const line of lines) {
      if (line.includes('|') || line.includes(':')) {
        const sep = line.includes('|') ? '|' : ':';
        const [county, precinct] = line.split(sep).map((s) => s.trim());
        if (county && precinct) out.push({ county: county.toUpperCase(), precinct });
      } else if (counties.length === 1) {
        out.push({ county: counties[0].toUpperCase(), precinct: line });
      }
    }
    return out;
  }

  function pruneArmGeography(geo, districts, meta) {
    if (!geo) return null;
    const allowed = new Set(countiesForDistricts(districts, meta));
    const counties = (geo.counties || [])
      .map((c) => String(c).trim().toUpperCase())
      .filter((c) => allowed.has(c));
    const precincts = (geo.precincts || []).filter((p) => {
      const county = String(p.county || '').trim().toUpperCase();
      return county && allowed.has(county);
    });
    if (!counties.length && !precincts.length) return null;
    return { state: 'NC', counties, precincts };
  }

  function validateGeoCoversAllDistricts(districts, geo, meta) {
    if (!geo || !meta?.countiesByCd) return null;
    const touched = new Set([
      ...(geo.counties || []),
      ...(geo.precincts || []).map((p) => p.county),
    ]);
    for (const cdId of districts) {
      const allowed = new Set(meta.countiesByCd[cdNumFromId(cdId)] || []);
      if (![...touched].some((county) => allowed.has(county))) {
        return `Geo must incl ≥1 county per district (missing ${cdId}).`;
      }
    }
    return null;
  }

  function formatApiError(body, fallback) {
    if (!body) return fallback || 'Request failed';
    if (typeof body.detail === 'string') return body.detail;
    if (Array.isArray(body.detail)) {
      return body.detail.map((item) => item.msg || item.message || String(item)).join('; ');
    }
    return body.error || fallback || 'Request failed';
  }

  function isValidationArmError(message, status) {
    if (status === 400 || status === 422) return true;
    return /County|Geography|Geo must incl|districts required|Invalid cdId|strike-list|not in strike|missing coverage/i.test(message || '');
  }

  function isRateLimitArmError(status) {
    return status === 429;
  }

  function rateLimitRetryDelayMs(res, attempt, delayMs) {
    const retryAfter = Number.parseInt(res.headers.get('Retry-After') || '', 10);
    if (Number.isFinite(retryAfter) && retryAfter > 0) return retryAfter * 1000;
    return delayMs * (attempt + 1);
  }

  function readArmGeographyFromPanel(districts) {
    const countiesEl = $('targeting-geo-counties');
    const precinctEl = $('targeting-geo-precincts');
    if (!countiesEl) return null;
    const counties = Array.from(countiesEl.selectedOptions).map((o) => o.value);
    const precincts = parsePrecinctPaste(precinctEl?.value || '', counties);
    if (!counties.length && !precincts.length) return null;
    return { state: 'NC', counties, precincts };
  }

  function titleCasePlace(name) {
    return String(name || '')
      .split(/\s+/)
      .map((word) => (word ? word.charAt(0) + word.slice(1).toLowerCase() : ''))
      .join(' ');
  }

  function formatHitRatingNote(seg) {
    if (seg?.hitRatingMode === 'relative') {
      return '<div class="text-xs text-muted mt-1">Hit ratings are district-relative for this run — compare segments within the same district.</div>';
    }
    return '';
  }

  function jobUsesAdaptiveFloor(job) {
    if (!job?.byDistrict) return false;
    return Object.values(job.byDistrict).some((row) => row?.adaptiveFloor != null);
  }

  function formatAdaptiveDensityNote(job) {
    if (!jobUsesAdaptiveFloor(job)) return '';
    return '<div class="text-xs text-muted mt-1">Voter pool optimized for district density — sparse districts automatically include more areas.</div>';
  }

  function formatJobScopeNote(job) {
    const geo = job?.geography;
    if (!geo?.counties?.length && !geo?.precincts?.length) return '';
    const parts = [];
    if (geo.counties?.length) {
      parts.push(`${geo.counties.length} ${geo.counties.length === 1 ? 'county' : 'counties'}`);
    }
    if (geo.precincts?.length) {
      parts.push(`${geo.precincts.length} ${geo.precincts.length === 1 ? 'precinct' : 'precincts'}`);
    }
    return `<div class="text-xs text-muted mt-2">Run scoped to ${parts.join(' · ')} within strike-list districts.</div>`;
  }

  function formatSegmentGeographyHtml(geo) {
    if (!geo?.counties?.length && !geo?.topPrecincts?.length) return '';
    const countyLine = (geo.counties || [])
      .map((c) => `${titleCasePlace(c.county)} (${Math.round((c.voterShare || 0) * 100)}%)`)
      .join(', ');
    const precinctLine = (geo.topPrecincts || [])
      .slice(0, 3)
      .map((p) => {
        const label = p.precinctDesc && p.precinctDesc !== p.precinct ? p.precinctDesc : p.precinct;
        return `${titleCasePlace(p.county)} · ${label} (${(p.voterCount || 0).toLocaleString()} voters)`;
      })
      .join(' · ');
    let html = '';
    if (countyLine) {
      html += `<div class="text-sm text-secondary mt-3"><span class="font-semibold text-primary">Counties:</span> ${countyLine}</div>`;
    }
    if (precinctLine) {
      html += `<div class="text-xs text-muted mt-1"><span class="font-semibold">Top areas:</span> ${precinctLine}</div>`;
    }
    return html;
  }

  function formatSegmentGeographyCsv(geo) {
    const counties = (geo?.counties || []).map((c) => c.county).join('; ');
    const precincts = (geo?.topPrecincts || [])
      .slice(0, 3)
      .map((p) => `${p.county}|${p.precinct}`)
      .join('; ');
    return { counties, precincts };
  }

  async function loadArmGeoMeta() {
    const base = targetingApiBase();
    const urls = [];
    if (base) urls.push(`${base}/v1/public/arm/meta`);
    urls.push('/data/nc-counties-by-cd.json');
    for (const url of urls) {
      try {
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) continue;
        const data = await res.json();
        if (data.ok !== false && data.countiesByCd) {
          armGeoMeta = data;
          return armGeoMeta;
        }
      } catch {
        /* try next source */
      }
    }
    return null;
  }

  function renderGeoPanel() {
    const cdsEl = $('targeting-geo-cds');
    const countiesEl = $('targeting-geo-counties');
    const hintEl = $('targeting-geo-hint');
    const precinctEl = $('targeting-geo-precincts');
    if (!cdsEl || !countiesEl) return;

    const ids = activeStrikeIds();
    const districts = resolveDistricts(ids);
    const options = countiesForDistricts(districts, armGeoMeta);

    cdsEl.innerHTML = districts.length
      ? districts.map((cd) => `<span class="inline-flex items-center px-2 py-1 rounded-lg bg-base border border-default text-xs font-semibold text-secondary">${cd}</span>`).join('')
      : '<span class="text-xs text-muted">Add targets to see districts</span>';

    const stored = pruneArmGeography(loadStoredArmGeography(), districts, armGeoMeta);
    saveArmGeography(stored);

    const selected = new Set(stored?.counties || []);
    countiesEl.innerHTML = options.map((c) => {
      const sel = selected.has(c) ? ' selected' : '';
      return `<option value="${c}"${sel}>${c}</option>`;
    }).join('');

    if (precinctEl) {
      precinctEl.value = stored?.precincts?.length
        ? stored.precincts.map((p) => `${p.county}|${p.precinct}`).join('\n')
        : '';
    }

    if (hintEl) {
      if (!districts.length) {
        hintEl.textContent = 'Counties appear after you add strike-list targets.';
      } else if (!options.length) {
        hintEl.textContent = armGeoMeta
          ? 'No county list for these districts.'
          : 'Loading county list…';
      } else if (selected.size) {
        hintEl.textContent = `Scoping to ${selected.size} ${selected.size === 1 ? 'county' : 'counties'} within ${districts.join(', ')}.`;
      } else {
        hintEl.textContent = `${options.length} counties in ${districts.join(', ')} · Ctrl+click to select multiple.`;
      }
    }
  }

  function syncArmGeographyFromPanel() {
    const districts = resolveDistricts(activeStrikeIds());
    const geo = readArmGeographyFromPanel(districts);
    const pruned = pruneArmGeography(geo, districts, armGeoMeta);
    saveArmGeography(pruned);
    renderGeoPanel();
  }

  function isLocalPreview() {
    const host = location.hostname;
    const port = location.port;
    return host === 'localhost' || host === '127.0.0.1' || port === '3001' || port === '3002';
  }

  function targetingApiBase() {
    const fromWindow = (window.RINX_TARGETING_API_URL || '').trim().replace(/\/$/, '');
    const fromMeta = document.querySelector('meta[name="rinx-targeting-api"]')?.getAttribute('content')?.trim().replace(/\/$/, '');
    if (fromWindow) return fromWindow;
    if (isLocalPreview()) return fromMeta || '';
    const host = location.hostname;
    if (host === 'www.rinx.win' || host === 'rinx.win') return '/api';
    return fromMeta || '/api';
  }

  function isMobileClient() {
    return window.matchMedia('(max-width: 767px)').matches
      || /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || '');
  }

  async function fetchWithRetry(url, options = {}, { retries = 4, delayMs = 1200 } = {}) {
    let lastErr;
    let lastRes;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      try {
        const res = await fetch(url, { ...options, cache: 'no-store' });
        if (res.status === 429 && attempt < retries) {
          lastRes = res;
          await new Promise((resolve) => setTimeout(resolve, rateLimitRetryDelayMs(res, attempt, delayMs)));
          continue;
        }
        return res;
      } catch (err) {
        lastErr = err;
        if (attempt < retries) {
          await new Promise((resolve) => setTimeout(resolve, delayMs * (attempt + 1)));
        }
      }
    }
    if (lastRes) return lastRes;
    throw lastErr || new Error('Network request failed');
  }

  function buildLinkedByDistrict(ids) {
    const targeting = window.districtTargeting || { byCandidateId: {} };
    const linkedByDistrict = {};
    ids.forEach((id) => {
      const t = targeting.byCandidateId?.[String(id)];
      if (!t) return;
      (t.targetDistricts || []).forEach((cdId) => {
        if (!linkedByDistrict[cdId]) linkedByDistrict[cdId] = [];
        if (linkedByDistrict[cdId].some((entry) => entry.id === t.id)) return;
        linkedByDistrict[cdId].push({
          id: t.id,
          name: t.name,
          upset: t.upset ?? 0.75,
          state: t.state
        });
      });
    });
    return linkedByDistrict;
  }

  function buildArmPayload(ids, preset) {
    const districts = resolveDistricts(ids);
    const liveBase = targetingApiBase();
    const sessionId = window.RinxSupporterSession?.getState?.()?.sessionId;
    const payload = {
      strikeList: ids,
      preset,
      districts,
      linkedByDistrict: buildLinkedByDistrict(ids),
      ...(sessionId ? { supporterSessionId: sessionId } : {}),
      options: {
        kPerDistrict: 4,
        minPrimaryPropensity: liveBase && !isLocalPreview() ? null : 0.35,
        featureSource: liveBase && !isLocalPreview() ? 'aurora' : 'demo'
      }
    };
    const geo = pruneArmGeography(readArmGeographyFromPanel(districts), districts, armGeoMeta);
    if (geo) {
      const coverageErr = validateGeoCoversAllDistricts(districts, geo, armGeoMeta);
      if (coverageErr) throw new Error(coverageErr);
      payload.geography = geo;
    }
    return payload;
  }

  function normalizeArmJob(created) {
    if (!created) return created;
    if (created.result && (created.result.segments || created.result.summary)) {
      return {
        ...created.result,
        jobId: created.jobId || created.result.jobId,
        status: created.status || created.result.status || 'complete'
      };
    }
    return created;
  }

  function isArmJobReady(job) {
    return !!(
      job
      && job.status === 'complete'
      && Array.isArray(job.segments)
      && job.segments.length > 0
      && job.summary
      && (job.summary.totalVoters || 0) > 0
    );
  }

  function clearStaleArmCache() {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem('rinxLastTargetingJob');
    currentJob = null;
  }

  function setTargetingModeBadge(live) {
    $('targeting-live-badge')?.classList.toggle('hidden', !live);
    $('targeting-demo-badge')?.classList.toggle('hidden', live);
  }

  async function probeLiveApi() {
    const base = targetingApiBase();
    if (!base || isLocalPreview()) return false;
    try {
      const res = await fetch(`${base}/v1/health`, { cache: 'no-store' });
      if (!res.ok) return false;
      const data = await res.json();
      return data.ok === true && data.featureSource === 'aurora';
    } catch {
      return false;
    }
  }

  function syncInputPanel() {
    const ids = activeStrikeIds();
    const districts = resolveDistricts(ids);
    const summary = $('targeting-input-summary');
    const empty = $('targeting-empty');
    const panel = $('targeting-run-panel');
    const armBtn = $('targeting-arm-btn');

    if (summary) {
      summary.textContent = ids.length
        ? `${ids.length} targets · ${districts.length} districts`
        : '';
      summary.classList.toggle('hidden', !ids.length);
    }
    if (empty) empty.classList.toggle('hidden', ids.length > 0);
    if (panel) panel.classList.remove('hidden');

    if (armBtn) {
      const allowed = canArm() && ids.length > 0;
      armBtn.disabled = !allowed || armBtn.dataset.state === 'running';
      $('targeting-arm-hint').textContent = !canArm()
        ? 'Verify with a contribution to arm live segments.'
        : !ids.length
          ? 'Add targets from Most Wanted or enable Top 25 above.'
          : currentJob
            ? `${currentJob.summary?.segmentCount || 0} segments · ${(currentJob.summary?.totalVoters || 0).toLocaleString()} voters in range`
            : 'Segments voters in range for your districts.';
    }
    renderGeoPanel();
    syncOpsExportPanel();
  }

  function setArmState(state) {
    const btn = $('targeting-arm-btn');
    const progress = $('targeting-arm-progress');
    const status = $('targeting-arm-status');
    if (!btn) return;
    btn.dataset.state = state;
    if (state === 'running') {
      btn.textContent = 'ARMING…';
      btn.disabled = true;
      progress?.classList.remove('hidden');
    } else {
      progress?.classList.add('hidden');
      btn.textContent = currentJob ? 'RE-ARM' : 'ARM STRIKE';
      btn.disabled = !canArm() || !activeStrikeIds().length;
    }
    if (status) status.classList.toggle('hidden', state !== 'running');
  }

  function rotateDistrictLabel(districts) {
    const el = $('targeting-arm-status');
    if (!el || !districts.length) return;
    let i = 0;
    clearInterval(districtRotateTimer);
    el.textContent = `Loading ${districts[i]}…`;
    districtRotateTimer = setInterval(() => {
      i = (i + 1) % districts.length;
      el.textContent = `Loading ${districts[i]}…`;
    }, 450);
  }

  function hitClass(rating) {
    if (rating === 'HOT') return 'hit-hot';
    if (rating === 'WARM') return 'hit-warm';
    return 'hit-cold';
  }

  function getArmRunSimulatorBoost() {
    const n = currentJob?.summary?.segmentCount;
    if (!n || !currentJob?.segments?.length) return null;
    const efficiencyPct = Math.min(15, Math.max(1, Math.round(n * 0.75)));
    return { segmentCount: n, efficiencyPct };
  }

  function refreshSimulatorFootnote() {
    window.updateImpactSimulator?.();
  }

  function renderResults(job) {
    const wrap = $('targeting-results');
    const table = $('targeting-results-table');
    const explain = $('targeting-explain');
    const actions = $('targeting-results-actions');
    if (!wrap || !table) return;

    const segments = job.segments || [];
    if (!segments.length) {
      wrap.classList.add('hidden');
      document.getElementById('targeting-ops-download')?.classList.add('hidden');
      window.RinxAgencyFinish?.hide?.();
      return;
    }

    wrap.classList.remove('hidden');
    table.innerHTML = segments.map((s, idx) => `
      <tr class="targeting-row cursor-pointer hover:bg-elevated" data-idx="${idx}">
        <td class="py-3 px-3 font-semibold text-sm">${s.label}</td>
        <td class="py-3 px-3 text-sm tabular-nums">${(s.voterCount || 0).toLocaleString()}</td>
        <td class="py-3 px-3"><span class="hit-badge ${hitClass(s.hitRating)}">${s.hitRating || '—'}</span></td>
        <td class="py-3 px-3 text-sm text-secondary">${s.cdId}</td>
      </tr>`).join('');

    table.querySelectorAll('.targeting-row').forEach((row) => {
      row.addEventListener('click', () => {
        const seg = segments[parseInt(row.dataset.idx, 10)];
        showExplain(seg);
      });
    });

    if (segments[0]) showExplain(segments[0]);
    if (actions) actions.classList.remove('hidden');
    document.getElementById('targeting-ops-download')?.classList.remove('hidden');
    syncOpsExportPanel();

    const inline = $('targeting-inline-summary');
    if (inline) {
      inline.textContent = `${job.strikeList?.length || activeStrikeIds().length} targets → ${segments.length} segments → ${(job.summary?.totalVoters || 0).toLocaleString()} voters in range`;
      inline.classList.remove('hidden');
    }

    const isDemoJob = !job.jobId || job.jobId === 'demo_local';
    if (!isLocalPreview()) setTargetingModeBadge(!isDemoJob);
  }

  function showExplain(seg) {
    const el = $('targeting-explain');
    if (!el || !seg) return;
    const linked = (seg.linkedCandidates || []).map((c) => c.name).join(', ');
    const bullets = (seg.explain || []).map((x) => `<li>${x}</li>`).join('');
    const geoBlock = formatSegmentGeographyHtml(seg.geography);
    const hitNote = formatHitRatingNote(seg);
    const densityNote = formatAdaptiveDensityNote(currentJob);
    const scopeNote = formatJobScopeNote(currentJob);
    el.innerHTML = `
      <div class="font-bold text-primary-brand">${seg.label} — ${seg.cdId}</div>
      <div class="text-sm text-secondary mt-1">${(seg.voterCount || 0).toLocaleString()} voters in range · Hit: <span class="${hitClass(seg.hitRating)}">${seg.hitRating}</span></div>
      ${hitNote}
      ${densityNote}
      ${scopeNote}
      ${linked ? `<div class="text-xs text-muted mt-2">Linked: ${linked}</div>` : ''}
      ${geoBlock}
      <ul class="mt-3 space-y-1 text-sm text-secondary list-disc pl-5">${bullets}</ul>`;
    el.classList.remove('hidden');
  }

  function applyMapOverlay(job, enable) {
    if (!window.districtMap?.setSegmentOverlay) return;
    const byDistrict = {};
    (job.segments || []).forEach((s) => {
      const prev = byDistrict[s.cdId];
      if (!prev || s.priorityScore > prev.priorityScore) {
        byDistrict[s.cdId] = {
          topSegmentLabel: s.label,
          voterCount: s.voterCount,
          hitRating: s.hitRating,
          priorityScore: s.priorityScore,
          segmentCount: (prev?.segmentCount || 0) + 1,
          campaignFaction: (s.linkedCandidates || []).length ? 'incumbent' : 'challenger'
        };
      } else {
        byDistrict[s.cdId].segmentCount = (byDistrict[s.cdId].segmentCount || 1) + 1;
      }
    });
    Object.keys(byDistrict).forEach((cd) => {
      const count = (job.segments || []).filter((x) => x.cdId === cd).length;
      byDistrict[cd].segmentCount = count;
    });
    window.districtMap.setSegmentOverlay({ enabled: enable, byDistrict });
    const legend = $('map-segments-legend');
    if (legend) legend.classList.toggle('hidden', !enable);
    const countEl = $('map-segment-district-count');
    if (countEl) countEl.textContent = Object.keys(byDistrict).length;
  }

  async function parseApiJson(res) {
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('json')) {
      const text = await res.text();
      throw new Error((text || res.statusText || 'Invalid API response').slice(0, 160));
    }
    return res.json();
  }

  async function fetchJob(jobId, { tolerateMissing = false } = {}) {
    if (isLocalPreview()) {
      const res = await fetchWithRetry(`/api/targeting/run/${jobId}`);
      if (!res.ok) {
        if (tolerateMissing && res.status === 404) return { jobId, status: 'running' };
        throw new Error('Job not found');
      }
      return parseApiJson(res);
    }
    const base = targetingApiBase();
    let res;
    try {
      res = await fetchWithRetry(`${base}/v1/cluster/run/${jobId}`);
    } catch (err) {
      if (tolerateMissing) return { jobId, status: 'running' };
      throw err;
    }
    if (!res.ok) {
      if (tolerateMissing && res.status === 404) return { jobId, status: 'running' };
      const detail = await res.text().catch(() => '');
      throw new Error(detail ? detail.slice(0, 160) : `API error ${res.status}`);
    }
    return normalizeArmJob(await parseApiJson(res));
  }

  async function pollArmJob(jobId, { intervalMs = 2000, maxMs = null } = {}) {
    const pollMaxMs = maxMs || (isMobileClient() ? 180000 : 120000);
    const start = Date.now();
    while (Date.now() - start < pollMaxMs) {
      const job = await fetchJob(jobId, { tolerateMissing: true });
      if (job.status === 'failed') {
        throw new Error(job.error || 'ARM run failed');
      }
      if (job.status === 'complete') {
        if (isArmJobReady(job)) return job;
        const districts = (job.districts || []).join(', ') || 'selected districts';
        throw new Error(
          `No NC voter segments for ${districts}. Live Aurora data covers NC congressional districts only.`
        );
      }
      const status = $('targeting-arm-status');
      if (status) {
        status.textContent = `Clustering NC voters… (${Math.round((Date.now() - start) / 1000)}s)`;
      }
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
    throw new Error('ARM timed out — Aurora query took too long. Try again.');
  }

  async function postArmRun(ids, preset) {
    const payload = buildArmPayload(ids, preset);

    if (isLocalPreview()) {
      try {
        const res = await fetch('/api/targeting/run', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ strikeList: ids, preset })
        });
        const created = await res.json();
        if (res.ok) return { source: 'bridge', job: created };
      } catch {
        /* try live API if configured */
      }
    }

    const base = targetingApiBase();
    if (!base) throw new Error('No targeting API configured');

    const res = await fetchWithRetry(`${base}/v1/cluster/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }, { retries: isMobileClient() ? 5 : 3 });
    const created = await parseApiJson(res);
    if (!res.ok) {
      const msg = formatApiError(created, res.statusText || 'Arm run failed');
      const err = new Error(msg);
      err.httpStatus = res.status;
      throw err;
    }
    const job = normalizeArmJob(created);
    if (job.status === 'running' && job.jobId) {
      return { source: 'live', job: await pollArmJob(job.jobId) };
    }
    if (job.jobId && (!job.segments || !job.summary)) {
      return { source: 'live', job: await pollArmJob(job.jobId) };
    }
    return { source: 'live', job };
  }

  async function armStrike() {
    const ids = activeStrikeIds();
    if (!ids.length) {
      window.showToast?.('Add targets from Most Wanted first.');
      return;
    }
    if (!canArm()) {
      window.showToast?.('Verify with a contribution to arm live segments.');
      return;
    }

    const preset = $('targeting-preset')?.value || 'balanced';
    const districts = resolveDistricts(ids);
    if (!districts.length) {
      window.showToast?.('No districts resolved for your strike list.');
      return;
    }

    const panelGeo = pruneArmGeography(readArmGeographyFromPanel(districts), districts, armGeoMeta);
    const coverageErr = panelGeo ? validateGeoCoversAllDistricts(districts, panelGeo, armGeoMeta) : null;
    if (coverageErr) {
      window.showToast?.(coverageErr, { duration: 8000 });
      return;
    }

    setArmState('running');
    rotateDistrictLabel(districts);
    window.RinxAgencyLoop?.onFixArm?.();
    window.RinxAgencyFinish?.hide?.();

    try {
      const { source, job } = await postArmRun(ids, preset);
      const panelGeoForJob = pruneArmGeography(readArmGeographyFromPanel(districts), districts, armGeoMeta);
      const resolved = {
        ...job,
        strikeList: ids,
        preset,
        geography: job.geography || panelGeoForJob || undefined,
      };

      currentJob = resolved;
      if (resolved.jobId) localStorage.setItem(STORAGE_KEY, resolved.jobId);
      localStorage.setItem('rinxLastTargetingJob', JSON.stringify(resolved));

      renderResults(resolved);
      syncOpsExportPanel();
      setArmState('idle');
      clearInterval(districtRotateTimer);
      setTargetingModeBadge(source === 'live');

      const voters = resolved.summary?.totalVoters?.toLocaleString?.() || resolved.summary?.totalVoters || '';
      window.showToast?.(
        source === 'live'
          ? `Live NC strike: ${resolved.summary?.segmentCount || 0} segments (${voters} voters).`
          : `Strike armed: ${resolved.summary?.segmentCount || 0} segments ready.`
      );
      if (resolved.segments?.length) {
        window.RinxAgencyLoop?.onFinishReady?.(resolved);
      }
      syncInputPanel();
      refreshSimulatorFootnote();
    } catch (err) {
      clearInterval(districtRotateTimer);
      setArmState('idle');
      syncInputPanel();
      const msg = err?.message || 'ARM run failed';
      if (isRateLimitArmError(err?.httpStatus)) {
        window.showToast?.('Too many ARM requests — please wait a minute and try again.', { duration: 8000 });
        return;
      }
      if (isValidationArmError(msg, err?.httpStatus)) {
        window.showToast?.(msg.slice(0, 220), { duration: 8000 });
        return;
      }
      runDemoFallback(ids, preset, msg);
    }
  }

  function runDemoFallback(ids, preset, reason) {
    const districts = resolveDistricts(ids);
    const segments = districts.flatMap((cdId, di) => {
      const linked = [];
      ids.forEach((id) => {
        const t = window.districtTargeting?.byCandidateId?.[String(id)];
        if ((t?.targetDistricts || []).includes(cdId)) linked.push({ id, name: t.name, upset: t.upset });
      });
      const upset = linked.length ? Math.max(...linked.map((c) => c.upset || 0.7)) : 0.75;
      return [1, 2, 3].map((n, i) => ({
        id: `${cdId.toLowerCase().replace('-', '_')}_demo${n}`,
        label: ['BORDER HAWKS', 'TURNOUT UPLIFT', 'SPENDING HAWKS'][i],
        cdId,
        voterCount: 8000 + di * 1200 + i * 900,
        hitRating: i === 0 ? 'HOT' : i === 1 ? 'WARM' : 'COLD',
        priorityScore: 0.72 - i * 0.06,
        linkedCandidates: linked,
        explain: [
          'Demo segment — start targeting API for live arm runs',
          `District ${cdId}`,
          linked.length ? `Linked: ${linked.map((c) => c.name).join(', ')}` : ''
        ].filter(Boolean)
      }));
    });
    const totalVoters = segments.reduce((s, x) => s + x.voterCount, 0);
    currentJob = {
      jobId: 'demo_local',
      status: 'complete',
      strikeList: ids,
      preset,
      districts,
      summary: { totalVoters, districtCount: districts.length, segmentCount: segments.length },
      segments
    };
    localStorage.removeItem(STORAGE_KEY);
    renderResults(currentJob);
    if (currentJob.segments?.length) {
      window.RinxAgencyLoop?.onFinishReady?.(currentJob);
    }
    setTargetingModeBadge(false);
    const detail = reason ? String(reason).slice(0, 180) : 'unknown error';
    const isNcOnly = /NC voter segments|NC congressional/i.test(detail);
    window.showToast?.(
      isNcOnly
        ? detail
        : `Live API error (${detail}). Showing demo segments.`,
      { duration: 8000 }
    );
    console.warn('[RINX] Arm demo fallback:', reason);
    syncInputPanel();
    syncOpsExportPanel();
    refreshSimulatorFootnote();
  }

  function showOnMap() {
    if (!currentJob) {
      window.showToast?.('Arm your strike first.');
      return;
    }
    applyMapOverlay(currentJob, true);
    const btn = $('map-segments-btn');
    if (btn) btn.setAttribute('aria-pressed', 'true');
    $('battle-map')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    window.showToast?.('Segment overlay on — your districts highlighted.');
  }

  function csvCell(value) {
    const s = value == null ? '' : String(value);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function getExportTargets() {
    if (typeof window.getStrikeListCandidates === 'function') {
      return window.getStrikeListCandidates();
    }
    const ids = [...(window.strikeList || [])];
    return ids
      .map((id) => window.candidates?.find((c) => c.id === id))
      .filter(Boolean);
  }

  function segmentLinkedNames(segment) {
    return (segment.linkedCandidates || [])
      .map((c) => c.name)
      .filter(Boolean)
      .join('; ');
  }

  function buildOpsPackageCsv() {
    const targets = getExportTargets();
    const segments = currentJob?.segments || [];
    const districts = resolveDistricts(targets.map((c) => c.id));
    const date = new Date().toISOString().slice(0, 10);
    const lines = [
      `# RINX OPS PACKAGE`,
      `# Generated: ${date}`,
      `# Strike list: ${targets.length} targets · ${districts.length} districts`,
    ];
    if (currentJob?.jobId) lines.push(`# JobId: ${currentJob.jobId}`);
    if (currentJob?.preset) lines.push(`# Preset: ${currentJob.preset}`);
    if (segments.length) {
      lines.push(
        `# Segments: ${currentJob.summary?.segmentCount || segments.length} · ${(currentJob.summary?.totalVoters || 0).toLocaleString()} voters in range`
      );
    } else {
      lines.push('# Segments: ARM STRIKE to include outreach segment data');
    }
    lines.push('', '[STRIKE TARGETS]');
    if (!targets.length) {
      lines.push('# Strike list is empty — add targets from Most Wanted first.');
    } else {
      const targetHeaders = ['Rank', 'Name', 'State', 'Chamber', 'VoteScore', 'Upset', 'WinProb', 'Cash', 'Reason'];
      lines.push(targetHeaders.map(csvCell).join(','));
      targets.forEach((c, i) => {
        lines.push([
          i + 1,
          c.name || '',
          c.state || '',
          c.chamber || '',
          c.voteScore || 0,
          Math.round((c.upset || 0) * 100),
          c.primaryWinProb || 40,
          c.totalDonorCash || 0,
          c.reason || '',
        ].map(csvCell).join(','));
      });
    }
    lines.push('', '[STRIKE SEGMENTS]');
    if (!segments.length) {
      lines.push('# No arm run yet. Use ARM STRIKE in Strike Segments, then re-download.');
    } else {
      const segHeaders = [
        'Segment', 'District', 'VotersInRange', 'Hit', 'HitMode', 'Score', 'Channel', 'LinkedTargets',
        'Counties', 'TopPrecincts',
      ];
      lines.push(segHeaders.map(csvCell).join(','));
      segments.forEach((s) => {
        const geoCsv = formatSegmentGeographyCsv(s.geography);
        lines.push([
          s.label,
          s.cdId,
          s.voterCount,
          s.hitRating,
          s.hitRatingMode || 'absolute',
          s.priorityScore,
          s.recommendedChannel || '',
          segmentLinkedNames(s),
          geoCsv.counties,
          geoCsv.precincts,
        ].map(csvCell).join(','));
      });
    }
    return { csv: lines.join('\n'), date, targets, segments };
  }

  function syncOpsExportPanel() {
    const summary = $('ops-export-summary');
    const targets = getExportTargets();
    const segments = currentJob?.segments || [];
    const hasTargets = targets.length > 0;
    if (summary) {
      if (!hasTargets) {
        summary.textContent = 'Add targets to your strike list to build an ops package.';
      } else if (segments.length) {
        summary.textContent = `${targets.length} targets · ${segments.length} segments · ${(currentJob.summary?.totalVoters || 0).toLocaleString()} voters in range — ready to download.`;
      } else {
        summary.textContent = `${targets.length} targets ready. ARM STRIKE to add outreach segments to this export.`;
      }
    }
    const exportBtns = [
      $('ops-export-download-btn'),
      $('targeting-export-btn'),
    ];
    exportBtns.forEach((btn) => {
      if (!btn) return;
      btn.disabled = !hasTargets;
      btn.classList.toggle('opacity-50', !hasTargets);
      btn.classList.toggle('cursor-not-allowed', !hasTargets);
    });
    const printBtns = [$('ops-export-print-btn'), $('targeting-print-btn')];
    printBtns.forEach((btn) => {
      if (!btn) return;
      btn.disabled = !hasTargets;
      btn.classList.toggle('opacity-50', !hasTargets);
      btn.classList.toggle('cursor-not-allowed', !hasTargets);
    });
  }

  function exportOpsPackage() {
    if (!canArm()) {
      window.showToast?.('Verify with a contribution to export live ops package.');
      return;
    }
    const { csv, date, targets } = buildOpsPackageCsv();
    if (!targets.length) {
      window.showToast?.('Strike list is empty — add targets first.');
      return;
    }
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rinx_ops_package_${date}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    const segNote = currentJob?.segments?.length
      ? 'Targets + segments downloaded.'
      : 'Targets downloaded — ARM STRIKE to add segments.';
    window.showToast?.(segNote);
  }

  function printOpsBrief() {
    const targets = getExportTargets();
    if (!targets.length) {
      window.showToast?.('Strike list is empty — add targets first.');
      return;
    }
    const segments = currentJob?.segments || [];
    const w = window.open('', '_blank', 'width=820,height=960');
    if (!w) {
      window.showToast?.('Allow pop-ups to print ops brief.');
      return;
    }
    const targetRows = targets.map((c, i) => `
      <tr>
        <td>${i + 1}</td>
        <td><strong>${c.name}</strong><br><small>${c.title || ''} · ${c.state || ''}</small></td>
        <td>${Math.round((c.upset || 0) * 100)}%</td>
        <td>${c.primaryWinProb || 40}%</td>
        <td>${c.reason || ''}</td>
      </tr>`).join('');
    const adaptiveNote = jobUsesAdaptiveFloor(currentJob)
      ? '<p class="note">Voter pools optimized for district density (adaptive floor applied per district).</p>'
      : '';
    const scopeNote = currentJob?.geography?.counties?.length || currentJob?.geography?.precincts?.length
      ? '<p class="note">Geography scoped within strike-list districts for this run.</p>'
      : '';
    const segmentBlock = segments.length
      ? `<h2>Outreach segments</h2>
      <p>${segments.length} segments · ${(currentJob.summary?.totalVoters || 0).toLocaleString()} voters in range</p>
      <table><thead><tr><th>Segment</th><th>District</th><th>Voters</th><th>Hit</th><th>Hit mode</th><th>Counties</th><th>Top areas</th><th>Channel</th></tr></thead>
      <tbody>${segments.map((s) => {
        const geoCsv = formatSegmentGeographyCsv(s.geography);
        return `
        <tr><td>${s.label}</td><td>${s.cdId}</td><td>${(s.voterCount || 0).toLocaleString()}</td>
        <td>${s.hitRating || '—'}</td><td>${s.hitRatingMode || 'absolute'}</td>
        <td>${geoCsv.counties || '—'}</td><td>${geoCsv.precincts || '—'}</td>
        <td>${s.recommendedChannel || '—'}</td></tr>`;
      }).join('')}</tbody></table>
      ${adaptiveNote}${scopeNote}`
      : '<p class="note">No arm run yet. ARM STRIKE in Strike Segments to add outreach segment data to this brief.</p>';
    const logoBase = `${window.location.origin}/images/rinx-horizontal-logo-v1`;
    const generated = new Date().toLocaleDateString();
    w.document.write(`<!DOCTYPE html><html><head><title>RINX Ops Brief</title>
      <style>body{font-family:system-ui,sans-serif;padding:2rem;color:#111}
      @page{margin:0.75in;@bottom-center{content:"Paid for by RINX PAC · Not authorized by any candidate or candidate's committee.";font-size:9px;color:#666}}
      .ops-brief-header{margin-bottom:1.5rem;border-bottom:2px solid #c8102e;padding-bottom:1rem}
      .ops-brief-header img{max-width:220px;height:auto;display:block}
      .ops-brief-meta{margin:.75rem 0 0;font-size:13px;color:#444}
      h2{color:#c8102e;font-size:1.1rem;margin-top:2rem}
      table{width:100%;border-collapse:collapse;margin-top:.75rem}
      th,td{border:1px solid #ccc;padding:.5rem;text-align:left;font-size:12px}
      th{background:#f5f5f5}.note{color:#555;font-size:13px}
      .print-footer{display:none}
      @media print{button{display:none}.print-footer{display:block;position:fixed;bottom:0;left:0;right:0;text-align:center;font-size:9px;color:#666;padding:.5rem}
      .ops-brief-header img{max-width:200px}}
      @media (max-width:480px){.ops-brief-header img{max-width:160px}}</style></head><body>
      <header class="ops-brief-header">
        <picture>
          <source srcset="${logoBase}.webp" type="image/webp">
          <img id="ops-brief-logo" src="${logoBase}.jpg" alt="RINX PAC">
        </picture>
        <p class="ops-brief-meta">Ops Brief · ${targets.length} primary targets · Generated ${generated}</p>
      </header>
      <h2>Primary targets</h2>
      <table><thead><tr><th>#</th><th>Target</th><th>Upset</th><th>Win Prob</th><th>Reason</th></tr></thead>
      <tbody>${targetRows}</tbody></table>
      ${segmentBlock}
      <p class="print-footer">Paid for by RINX PAC. Not authorized by any candidate or candidate's committee.</p>
      <p style="font-size:10px;margin-top:2rem">Paid for by RINX PAC. Not authorized by any candidate or candidate's committee.</p>
      <button onclick="window.print()">Print / Save PDF</button></body></html>`);
    w.document.close();
    const logo = w.document.getElementById('ops-brief-logo');
    const triggerPrint = () => {
      setTimeout(() => {
        try {
          w.focus();
          w.print();
        } catch (_) { /* ignore */ }
      }, 100);
    };
    if (logo && !logo.complete) {
      logo.onload = triggerPrint;
      logo.onerror = triggerPrint;
      setTimeout(triggerPrint, 2500);
    } else {
      triggerPrint();
    }
  }

  function exportSegments() {
    exportOpsPackage();
  }

  function printBrief() {
    printOpsBrief();
  }

  function clearArmRun() {
    if (!confirm('Clear segment overlay? Your strike list stays.')) return;
    currentJob = null;
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem('rinxLastTargetingJob');
    localStorage.removeItem(GEO_STORAGE_KEY);
    const precinctEl = $('targeting-geo-precincts');
    if (precinctEl) precinctEl.value = '';
    $('targeting-results')?.classList.add('hidden');
    $('targeting-inline-summary')?.classList.add('hidden');
    $('targeting-explain')?.classList.add('hidden');
    $('targeting-results-actions')?.classList.add('hidden');
    setTargetingModeBadge(false);
    applyMapOverlay({ segments: [] }, false);
    const btn = $('map-segments-btn');
    if (btn) btn.setAttribute('aria-pressed', 'false');
    setArmState('idle');
    renderGeoPanel();
    syncInputPanel();
    window.showToast?.('Arm run cleared. Strike list unchanged.');
    refreshSimulatorFootnote();
  }

  async function restoreLastJob() {
    setArmState('idle');

    try {
      const cached = localStorage.getItem('rinxLastTargetingJob');
      if (cached) {
        const job = JSON.parse(cached);
        if (isArmJobReady(job)) {
          currentJob = job;
          renderResults(currentJob);
          syncInputPanel();
          refreshSimulatorFootnote();
          return;
        }
      }
    } catch {
      /* fall through */
    }

    const jobId = localStorage.getItem(STORAGE_KEY);
    if (jobId) {
      try {
        const job = await fetchJob(jobId, { tolerateMissing: true });
        if (isArmJobReady(job)) {
          currentJob = job;
          localStorage.setItem('rinxLastTargetingJob', JSON.stringify(job));
          renderResults(currentJob);
        } else if (job.status === 'running') {
          localStorage.removeItem(STORAGE_KEY);
          const hint = $('targeting-arm-hint');
          if (hint) {
            hint.textContent = 'Previous ARM did not finish — tap ARM STRIKE to try again.';
          }
        } else {
          clearStaleArmCache();
        }
      } catch {
        clearStaleArmCache();
      }
    }

    syncInputPanel();
    refreshSimulatorFootnote();
  }

  function scrollToTargeting() {
    $('targeting-engine')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function initMapSegmentsBtn() {
    const btn = $('map-segments-btn');
    if (!btn) return;
    btn.addEventListener('click', () => {
      if (!currentJob) {
        btn.setAttribute('aria-pressed', 'false');
        scrollToTargeting();
        const msg = activeStrikeIds().length
          ? 'Scroll down — click ARM STRIKE in Strike Segments, then return here.'
          : 'Add targets to your strike list first, then ARM STRIKE in Strike Segments.';
        window.showToast?.(msg, { duration: 6000 });
        return;
      }
      const on = btn.getAttribute('aria-pressed') !== 'true';
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      applyMapOverlay(currentJob, on);
      window.showToast?.(on ? 'Segment overlay on — your districts highlighted.' : 'Segment overlay off.');
    });
  }

  function init() {
    if (!$('targeting-engine')) return;

    $('targeting-arm-btn')?.addEventListener('click', armStrike);
    $('targeting-show-map-btn')?.addEventListener('click', showOnMap);
    $('targeting-export-btn')?.addEventListener('click', exportSegments);
    $('targeting-print-btn')?.addEventListener('click', printBrief);
    $('targeting-clear-btn')?.addEventListener('click', clearArmRun);

    $('targeting-use-top25')?.addEventListener('change', (e) => {
      useTop25 = e.target.checked;
      syncInputPanel();
    });

    $('targeting-geo-counties')?.addEventListener('change', syncArmGeographyFromPanel);
    $('targeting-geo-precincts')?.addEventListener('input', syncArmGeographyFromPanel);
    $('targeting-geo-precincts')?.addEventListener('blur', syncArmGeographyFromPanel);

    document.addEventListener('strikeListUpdated', syncInputPanel);
    document.addEventListener('rinxSupporterState', syncInputPanel);
    window.refreshTargetingInput = syncInputPanel;

    initMapSegmentsBtn();
    loadArmGeoMeta().then(() => renderGeoPanel());
    restoreLastJob();
    probeLiveApi().then((live) => {
      const isDemoJob = !currentJob?.jobId || currentJob.jobId === 'demo_local';
      if (!isLocalPreview()) setTargetingModeBadge(live && !isDemoJob);
    });
    if (sessionStorage.getItem('rinxHashArmRestore') === '1') {
      sessionStorage.removeItem('rinxHashArmRestore');
      if (currentJob) {
        $('targeting-engine')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }

    const origPersist = window.rinoManager?._persistStrikeList?.bind(window.rinoManager);
    if (origPersist) {
      window.rinoManager._persistStrikeList = function () {
        origPersist();
        syncInputPanel();
      };
    }
  }

  window.showTargetingOnMap = showOnMap;
  window.exportOpsPackage = exportOpsPackage;
  window.printOpsBrief = printOpsBrief;
  window.exportStrikeSegments = exportOpsPackage;
  window.clearArmRun = clearArmRun;
  window.getArmRunSimulatorBoost = getArmRunSimulatorBoost;
  window.RINX_TARGETING_ENGINE_V = '20260614-1a-17';
  window.rinxArmPollReady = () => typeof pollArmJob === 'function';

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();