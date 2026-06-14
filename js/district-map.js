/**
 * RINX PAC — Dynamic Congressional District Battle Map
 * Live PVI + targeting from /api/map-state; seat-risk, simulator, strike list overlays.
 */
(function () {
  const COLORS = {
    rStrong: '#9f0f24', rLean: '#c8102e', rToss: '#d9586d',
    dToss: '#4d71ab', dLean: '#003487', dStrong: '#002255',
    risk: '#22c55e', secured: '#22c55e', target: '#fbbf24',
    border: '#2f2f2f', borderRisk: '#22c55e', borderSecured: '#22c55e', borderTarget: '#fbbf24',
    segmentIncumbent: '#c8102e', segmentChallenger: '#c2410c'
  };

  const CONTINENTAL = new Set([
    'AL','AZ','AR','CA','CO','CT','DE','FL','GA','ID','IL','IN','IA','KS','KY','LA','ME','MD',
    'MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA',
    'RI','SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY'
  ]);

  const STATE_VIEW = {
    SC: { center: [33.8, -80.5], zoom: 7 }, IN: { center: [39.8, -86.1], zoom: 7 },
    CA: { center: [37.2, -119.5], zoom: 5 }, FL: { center: [28.5, -82.5], zoom: 6 },
    TX: { center: [31.5, -99.5], zoom: 5 }, NY: { center: [42.9, -75.5], zoom: 6 },
    PA: { center: [40.9, -77.8], zoom: 7 }, default: { center: [39.5, -98.35], zoom: 4 }
  };

  const POLL_MS = 60000;
  const LIVE_SOURCES = ['/api/v1/public/map-state', '/api/map-state'];

  let map = null;
  let layer = null;
  let layerByCd = new Map();
  let districtIndex = new Map();
  let districtMeta = new Map();
  let atRisk = new Set();
  let secured = new Set();
  let rinoTargets = new Set();
  let targetMeta = new Map();
  let simDefeats = 0;
  let ready = false;
  let liveVersion = null;
  let pollTimer = null;
  let competitiveOnly = false;
  let forecastOverlay = false;
  let forecastRatings = new Map();
  let segmentOverlayEnabled = false;
  let segmentByDistrict = new Map();
  let clusterMeta = { mergedJobIds: [], districts: [] };
  let fixMapMode = true;
  let lastSyncLabel = '—';
  let initPromise = null;
  let initGeneration = 0;
  const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function teardownMap() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (map) {
      try {
        map.remove();
      } catch (_) {}
      map = null;
    }
    layer = null;
    layerByCd.clear();
    districtIndex.clear();
    ready = false;
  }

  function announceMap(msg) {
    const el = document.getElementById('map-aria-live');
    if (!el) return;
    el.textContent = '';
    requestAnimationFrame(() => { el.textContent = msg; });
  }

  function pviLabel(pvi) {
    return pvi > 0 ? `R+${pvi}` : pvi < 0 ? `D+${Math.abs(pvi)}` : 'EVEN';
  }

  function districtStatus(cdId) {
    if (!fixMapMode && secured.has(cdId)) return 'secured';
    if (rinoTargets.has(cdId)) return 'target';
    if (atRisk.has(cdId)) return 'risk';
    return 'base';
  }

  function isFixMapDimmed(cdId) {
    return (
      fixMapMode &&
      rinoTargets.size > 0 &&
      !rinoTargets.has(cdId) &&
      districtStatus(cdId) === 'base'
    );
  }

  function segmentOverlayActive(cdId) {
    return !fixMapMode && segmentOverlayEnabled && segmentByDistrict.has(cdId);
  }

  function updateSegmentLegend() {
    const show = !fixMapMode && segmentOverlayEnabled && segmentByDistrict.size > 0;
    const legend = document.getElementById('map-segments-legend');
    if (legend) legend.classList.toggle('hidden', !show);
    const countEl = document.getElementById('map-segment-district-count');
    if (countEl) countEl.textContent = segmentByDistrict.size;
  }

  function updateFixMapToolUI() {
    const hide = fixMapMode;
    ['map-segments-btn', 'map-forecast-btn'].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.classList.toggle('hidden', hide);
      if (hide) el.setAttribute('aria-pressed', 'false');
    });
    if (fixMapMode) {
      forecastOverlay = false;
      segmentOverlayEnabled = false;
      updateSegmentLegend();
    }
  }

  function pviFill(pvi, status) {
    if (status === 'secured') return COLORS.rStrong;
    if (status === 'target') return COLORS.target;
    if (pvi >= 15) return COLORS.rStrong;
    if (pvi >= 5) return COLORS.rLean;
    if (pvi > 0) return COLORS.rToss;
    if (pvi === 0) return '#6b7280';
    if (pvi >= -5) return COLORS.dToss;
    if (pvi >= -15) return COLORS.dLean;
    return COLORS.dStrong;
  }

  const FORECAST_COLORS = {
    'safe-r': '#7f1d1d', 'likely-r': '#9f0f24', 'lean-r': '#c8102e',
    'toss-up': '#6b7280', 'lean-d': '#4d71ab', 'likely-d': '#003487', 'safe-d': '#002255'
  };

  function styleFor(cdId) {
    const meta = districtIndex.get(cdId);
    const pvi = meta?.pvi ?? 0;
    if (isFixMapDimmed(cdId)) {
      return { fillColor: '#141414', fillOpacity: 0.22, color: '#2a2a2a', weight: 0.35, opacity: 0.45 };
    }
    if (competitiveOnly && Math.abs(pvi) > 5 && districtStatus(cdId) === 'base') {
      return { fillColor: '#1a1a1a', fillOpacity: 0.35, color: '#333', weight: 0.4, opacity: 0.5 };
    }
    const status = districtStatus(cdId);
    const isSegment = segmentOverlayActive(cdId);
    let fill = pviFill(pvi, status);
    if (forecastOverlay && status === 'base' && forecastRatings.has(cdId)) {
      fill = FORECAST_COLORS[forecastRatings.get(cdId).rating] || fill;
    }
    const segMeta = isSegment ? segmentByDistrict.get(cdId) : null;
    const segmentBorder = segMeta?.campaignFaction === 'challenger'
      ? COLORS.segmentChallenger
      : COLORS.segmentIncumbent;
    let border = status === 'risk' ? COLORS.borderRisk
      : status === 'secured' ? COLORS.borderSecured
      : status === 'target' ? COLORS.borderTarget
      : isSegment ? segmentBorder : COLORS.border;
    let weight = status === 'base' ? 0.6 : 2.4;
    if (isSegment && status === 'base') weight = 2.2;
    let fillOpacity = status === 'target' ? 0.85 : status === 'risk' ? 0.72 : 0.72;
    if (isSegment && status === 'base') fillOpacity = 0.55;
    return {
      fillColor: fill,
      fillOpacity,
      color: border,
      weight,
      opacity: 0.95,
      className: isSegment
        ? `cd-segment-armed cd-segment-${segMeta?.campaignFaction === 'challenger' ? 'challenger' : 'incumbent'}`
        : ''
    };
  }

  function popupHtml(cdId) {
    const meta = districtIndex.get(cdId);
    const pvi = meta?.pvi ?? 0;
    const label = pviLabel(pvi);
    const extra = districtMeta.get(cdId);
    const partyTag = extra?.party === 'R' ? ' (R hold)' : extra?.party === 'D' ? ' (D hold)' : '';
    const incumbent = extra?.incumbent ? `<br><strong>Incumbent:</strong> ${extra.incumbent}` : '';
    const overrideNote = meta?.override
      ? `<br><span class="pvi-override-tip" title="${(meta.note || 'Admin override').replace(/"/g, '&quot;')}">⚡ Live PVI override${meta.note ? `: ${meta.note}` : ''}</span>`
      : '';
    const srcNote = meta?.source === 'cook-wikipedia-2024' ? '' : ' <span style="opacity:0.6">(est.)</span>';
    const forecast = forecastRatings.get(cdId);
    const forecastLine = forecast
      ? `<br><strong>2026 forecast:</strong> ${forecast.rating.replace(/-/g, ' ')}`
      : '';

    let status = 'Baseline PVI';
    if (secured.has(cdId)) status = 'Secured by Impact Simulator';
    else if (rinoTargets.has(cdId)) status = 'Strike List target district';
    else if (atRisk.has(cdId)) status = 'Seat at risk (RINO shield)';

    const names = targetMeta.get(cdId)?.names || [];
    const namesLine = names.length
      ? `<br><strong>RINO targets:</strong> ${names.join(', ')}`
      : '';

    const seg = segmentByDistrict.get(cdId);
    const hitBadge = (rating) => {
      if (!rating) return '—';
      const cls = rating === 'HOT' ? 'hit-hot' : rating === 'WARM' ? 'hit-warm' : 'hit-cold';
      return `<span class="hit-badge ${cls}">${rating}</span>`;
    };
    const segmentLine = seg
      ? `<br>—<br><strong>Strike segments:</strong> ${seg.segmentCount || 1} · Top: ${seg.topSegmentLabel} (${(seg.voterCount || 0).toLocaleString()} in range) · Hit: ${hitBadge(seg.hitRating)}`
      : '';

    return `<strong>${cdId}</strong>${partyTag}${incumbent}<br>Cook PVI: ${label}${overrideNote}${srcNote}${forecastLine}<br>${status}${namesLine}${segmentLine}`;
  }

  function setStatusUI() {
    const el = document.getElementById('map-live-status');
    if (!el) return;
    const cook = [...districtIndex.values()].filter((d) => d.source === 'cook-wikipedia-2024').length;
    el.textContent = `Live · ${lastSyncLabel} · Cook PVI: ${cook}/${districtIndex.size} districts`;
    el.classList.toggle('map-live-pulse', !!liveVersion);
  }

  function applyStyles() {
    if (!layer) return;
    layer.eachLayer((l) => {
      const cdId = l.feature?.properties?.cd_id;
      if (!cdId) return;
      l.setStyle(styleFor(cdId));
      l.setPopupContent(popupHtml(cdId));
    });
    updateLegendCounts();
  }

  function updateLegendCounts() {
    const set = (id, n) => { const el = document.getElementById(id); if (el) el.textContent = n; };
    set('map-risk-count', atRisk.size);
    set('map-secured-count', secured.size);
    set('map-target-count', rinoTargets.size);
    let r = 0, d = 0, toss = 0;
    districtIndex.forEach((m) => {
      if (m.pvi >= 0) r++; else d++;
      if (Math.abs(m.pvi) <= 5) toss++;
    });
    set('map-r-seats', r);
    set('map-d-seats', d);
    set('map-tossup-count', toss);
    announceMap(`Map updated: ${atRisk.size} at risk, ${secured.size} secured, ${rinoTargets.size} strike targets`);
  }

  function applyPviBundle(pviData) {
    const districts = pviData?.districts || {};
    for (const [cdId, d] of Object.entries(districts)) {
      if (typeof d.pvi !== 'number') continue;
      const prev = districtIndex.get(cdId) || {};
      districtIndex.set(cdId, {
        ...prev, cd_id: cdId, state: d.state || prev.state,
        district: d.district ?? prev.district, pvi: d.pvi,
        label: d.label || pviLabel(d.pvi),
        source: d.source || prev.source,
        override: !!d.override, note: d.note || ''
      });
      const l = layerByCd.get(cdId);
      if (l?.feature?.properties) l.feature.properties.pvi = d.pvi;
    }
  }

  function applyMetaBundle(metaData) {
    districtMeta = new Map();
    for (const [cdId, d] of Object.entries(metaData?.districts || {})) {
      districtMeta.set(cdId, d);
    }
  }

  function applyLiveBundle(bundle) {
    if (!bundle) return false;
    if (bundle.version && bundle.version === liveVersion) return false;
    liveVersion = bundle.version || null;
    if (bundle.pvi) applyPviBundle(bundle.pvi);
    if (bundle.districtMeta) applyMetaBundle(bundle.districtMeta);
    if (bundle.clusterOverlay) {
      clusterMeta = {
        mergedJobIds: bundle.clusterOverlay.mergedJobIds || [],
        districts: bundle.clusterOverlay.districts || [],
      };
      if (bundle.clusterOverlay.byDistrict) {
        segmentByDistrict = new Map(Object.entries(bundle.clusterOverlay.byDistrict));
        segmentOverlayEnabled = !fixMapMode && segmentByDistrict.size > 0;
        updateSegmentLegend();
      }
      document.dispatchEvent(
        new CustomEvent('rinxMapStackUpdate', { detail: getConvergingFireState() })
      );
    }
    if (bundle.stamps?.overrides || bundle.stamps?.pvi) {
      lastSyncLabel = new Date(bundle.updated || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    applyStyles();
    setStatusUI();
    return true;
  }

  async function readJsonIfOk(res) {
    if (!res?.ok) return null;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('json')) return null;
    return res.json();
  }

  async function fetchLiveBundle() {
    for (const url of LIVE_SOURCES) {
      try {
        const res = await fetch(url, { cache: 'no-store' });
        const data = await readJsonIfOk(res);
        if (data) return data;
      } catch { /* next */ }
    }
    const [pvi, overrides, meta] = await Promise.all([
      fetch('/api/pvi', { cache: 'no-store' }).then(readJsonIfOk).catch(() => null),
      fetch('/api/pvi/overrides', { cache: 'no-store' }).then(readJsonIfOk).catch(() => null),
      fetch('data/district-meta.json', { cache: 'default' }).then(readJsonIfOk).catch(() => null)
    ]);
    if (pvi) {
      for (const [cdId, o] of Object.entries(overrides?.overrides || {})) {
        if (typeof o.pvi === 'number' && pvi.districts[cdId]) {
          pvi.districts[cdId] = { ...pvi.districts[cdId], pvi: o.pvi, override: true, note: o.note };
        }
      }
      return { pvi, districtMeta: meta, updated: new Date().toISOString(), version: null };
    }
    return null;
  }

  function startLiveSync() {
    if (pollTimer) return;
    pollTimer = setInterval(async () => {
      if (!ready) return;
      const bundle = await fetchLiveBundle();
      applyLiveBundle(bundle);
    }, POLL_MS);
  }

  function vulnerableInState(state, count) {
    return [...districtIndex.values()]
      .filter((d) => d.state === state && d.pvi > 0)
      .sort((a, b) => a.pvi - b.pvi)
      .slice(0, count)
      .map((d) => d.cd_id);
  }

  function recomputeRisk(activeCardIds, battleData) {
    const stateSeats = new Map();
    activeCardIds.forEach((id) => {
      const card = battleData.find((b) => b.id === id);
      if (!card) return;
      const state = card.state || card.states?.[0];
      if (!state) return;
      stateSeats.set(state, (stateSeats.get(state) || 0) + card.seats);
    });
    const next = new Set();
    stateSeats.forEach((count, state) => vulnerableInState(state, count).forEach((cd) => next.add(cd)));
    atRisk = next;
    recomputeSecured();
  }

  function recomputeSecured() {
    const sorted = [...atRisk]
      .map((id) => ({ id, pvi: districtIndex.get(id)?.pvi ?? 99 }))
      .sort((a, b) => a.pvi - b.pvi);
    secured = new Set(sorted.slice(0, simDefeats).map((x) => x.id));
  }

  function zoomToState(state) {
    if (!map || !state) return;
    const cfg = STATE_VIEW[state] || STATE_VIEW.default;
    const cds = [...atRisk, ...rinoTargets].filter((id) => id.startsWith(state + '-'));
    if (cds.length && layer) {
      const bounds = L.latLngBounds([]);
      cds.forEach((cdId) => {
        const l = layerByCd.get(cdId);
        if (l) bounds.extend(l.getBounds());
      });
      if (bounds.isValid()) { map.fitBounds(bounds, { padding: [24, 24], maxZoom: 8 }); return; }
    }
    map.setView(cfg.center, cfg.zoom, { animate: !REDUCED_MOTION });
  }

  function showLoading(msg) {
    const el = document.getElementById('cd-map');
    if (el) {
      el.innerHTML = `<div class="cd-map-loading"><div class="cd-map-skeleton" aria-hidden="true"></div><p>${msg}</p></div>`;
    }
  }

  function setSyncStatus(msg, isError) {
    const el = document.getElementById('map-live-status');
    if (el) {
      el.textContent = msg;
      el.classList.toggle('map-live-error', !!isError);
    }
  }

  function geoAssetUrl() {
    const v = window.RINX_ASSET_V || '';
    return v ? `/data/cd118.geojson?v=${v}` : '/data/cd118.geojson';
  }

  async function fetchGeoText() {
    const prefetched = window.rinxGetPrefetchedGeoText?.();
    if (prefetched) {
      window.rinxClearPrefetchedGeoText?.();
      return prefetched;
    }
    const res = await fetch(geoAssetUrl(), { cache: 'default' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.text();
  }

  function parseGeoInWorker(text) {
    return new Promise((resolve, reject) => {
      const v = window.RINX_ASSET_V || '';
      const worker = new Worker(`/js/geo-parse-worker.js?v=${v}`);
      worker.onmessage = (event) => {
        worker.terminate();
        const data = event.data;
        if (data?.ok) resolve(data.geo);
        else reject(new Error(data?.error || 'GeoJSON parse failed'));
      };
      worker.onerror = (err) => {
        worker.terminate();
        reject(err);
      };
      worker.postMessage(text);
    });
  }

  async function loadGeoJson() {
    const text = await fetchGeoText();
    if (typeof Worker !== 'undefined') {
      try {
        return await parseGeoInWorker(text);
      } catch (err) {
        console.warn('[RINX] Worker GeoJSON parse failed; using main thread', err);
      }
    }
    return JSON.parse(text);
  }

  function indexDistricts(features) {
    features.forEach((f) => {
      const cdId = f.properties?.cd_id;
      if (!cdId) return;
      districtIndex.set(cdId, {
        cd_id: cdId,
        state: f.properties.state,
        district: f.properties.district,
        pvi: f.properties.pvi ?? 0
      });
    });
  }

  function bindDistrictLayer(feature, leafletLayer) {
    const cdId = feature.properties.cd_id;
    layerByCd.set(cdId, leafletLayer);
    leafletLayer.bindPopup(popupHtml(cdId));
    leafletLayer.on('mouseover', () => leafletLayer.setStyle({ weight: 2.8, fillOpacity: 0.92 }));
    leafletLayer.on('mouseout', () => leafletLayer.setStyle(styleFor(cdId)));
  }

  function addDistrictChunks(features, generation) {
    const CHUNK = 45;
    let idx = 0;
    const total = features.length;

    return new Promise((resolve) => {
      const step = () => {
        if (generation !== initGeneration || !map || !layer) {
          resolve();
          return;
        }

        const slice = features.slice(idx, idx + CHUNK);
        idx += slice.length;

        const chunkLayer = L.geoJSON(
          { type: 'FeatureCollection', features: slice },
          {
            style: (f) => styleFor(f.properties.cd_id),
            onEachFeature: bindDistrictLayer
          }
        );
        chunkLayer.eachLayer((l) => layer.addLayer(l));

        const progress = `Syncing district layer… ${Math.min(idx, total)}/${total}`;
        setSyncStatus(progress);
        announceMap(progress);

        if (idx < total) requestAnimationFrame(step);
        else resolve();
      };
      requestAnimationFrame(step);
    });
  }

  async function runInit() {
    const container = document.getElementById('cd-map');
    if (!container || typeof L === 'undefined') return false;

    const generation = ++initGeneration;
    teardownMap();

    showLoading('Pulling CD118 GIS…');
    setSyncStatus('Pulling CD118 GIS…');

    try {
      const [geo, live, forecastRes] = await Promise.all([
        loadGeoJson(),
        fetchLiveBundle(),
        fetch('data/forecast-ratings.json', { cache: 'default' }).then((r) => r.ok ? r.json() : null).catch(() => null)
      ]);

      if (generation !== initGeneration) return false;

      if (forecastRes?.districts) {
        forecastRatings = new Map(Object.entries(forecastRes.districts));
      }

      const continental = geo.features.filter((f) => CONTINENTAL.has(f.properties?.state));
      indexDistricts(continental);

      container.innerHTML = '';
      map = L.map('cd-map', {
        scrollWheelZoom: false,
        zoomControl: true,
        attributionControl: true,
        preferCanvas: true
      }).setView(STATE_VIEW.default.center, STATE_VIEW.default.zoom);

      L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
        attribution: '&copy; OpenStreetMap &copy; CARTO', subdomains: 'abcd', maxZoom: 12
      }).addTo(map);

      layer = L.featureGroup().addTo(map);
      await addDistrictChunks(continental, generation);

      if (generation !== initGeneration || !map || !layer) return false;

      applyLiveBundle(live);
      const bounds = layer.getBounds?.();
      if (bounds?.isValid?.()) map.fitBounds(bounds, { padding: [12, 12] });

      ready = true;
      setStatusUI();
      startLiveSync();
      document.dispatchEvent(
        new CustomEvent('rinxMapStackUpdate', { detail: getConvergingFireState() })
      );
      return true;
    } catch (err) {
      if (generation === initGeneration) {
        console.error('[RINX] District map load failed:', err);
        setSyncStatus('Map data unavailable', true);
        showLoading('Map data unavailable. <a href="https://www.270towin.com/2026-house-election/consensus-2026-house-forecast" target="_blank" rel="noopener noreferrer" class="nav-link">View 270toWin forecast</a>');
      }
      return false;
    }
  }

  async function init() {
    if (ready) return true;
    if (initPromise) return initPromise;
    initPromise = runInit().finally(() => {
      initPromise = null;
    });
    return initPromise;
  }

  function getConvergingFireState() {
    const elementCount =
      clusterMeta.mergedJobIds?.length ||
      segmentByDistrict.size ||
      clusterMeta.districts?.length ||
      0;
    const overlap = [...rinoTargets].filter((cdId) => segmentByDistrict.has(cdId));
    const primaryCd =
      overlap[0] ||
      [...rinoTargets][0] ||
      clusterMeta.districts?.[0] ||
      null;
    return {
      elementCount,
      overlapCount: overlap.length,
      primaryCd,
      hasSignal: elementCount > 0,
      mode: fixMapMode ? 'fix' : 'effect',
    };
  }

  window.districtMap = {
    init,
    isReady: () => ready,
    getLiveVersion: () => liveVersion,
    async syncNow() {
      const bundle = await fetchLiveBundle();
      applyLiveBundle(bundle);
      return bundle;
    },
    async reloadPvi() { return window.districtMap.syncNow(); },
    setActiveBattleCards(activeCardIds, battleData, zoomState) {
      recomputeRisk(activeCardIds, battleData);
      applyStyles();
      if (zoomState) zoomToState(zoomState);
    },
    setSimulatorDefeats(count) {
      simDefeats = Math.max(0, parseInt(count, 10) || 0);
      recomputeSecured();
      applyStyles();
    },
    setRinoTargets(candidateIds, targeting) {
      const next = new Set();
      const meta = new Map();
      const byDistrict = targeting?.byDistrict || {};
      const byCandidate = targeting?.byCandidateId || {};
      (candidateIds || []).forEach((id) => {
        const t = byCandidate[String(id)];
        (t?.targetDistricts || []).forEach((cdId) => {
          next.add(cdId);
          const prev = meta.get(cdId) || { names: [], candidateIds: [] };
          const entry = byDistrict[cdId];
          if (entry?.names?.length) entry.names.forEach((n) => { if (!prev.names.includes(n)) prev.names.push(n); });
          else if (t?.name && !prev.names.includes(t.name)) prev.names.push(t.name);
          if (!prev.candidateIds.includes(id)) prev.candidateIds.push(id);
          meta.set(cdId, prev);
        });
      });
      rinoTargets = next;
      targetMeta = meta;
      applyStyles();
      document.dispatchEvent(
        new CustomEvent('rinxMapStackUpdate', { detail: getConvergingFireState() })
      );
    },
    setCompetitiveOnly(on) {
      competitiveOnly = !!on;
      applyStyles();
    },
    setForecastOverlay(on) {
      forecastOverlay = !!on;
      applyStyles();
      announceMap(forecastOverlay ? '270toWin-style forecast overlay enabled' : 'Forecast overlay hidden');
    },
    setSegmentOverlay({ enabled, byDistrict }) {
      segmentByDistrict = new Map();
      if (byDistrict) {
        for (const [cdId, meta] of Object.entries(byDistrict)) {
          segmentByDistrict.set(cdId, meta);
        }
      }
      segmentOverlayEnabled = fixMapMode ? false : !!enabled;
      updateSegmentLegend();
      applyStyles();
      if (fixMapMode) {
        announceMap('FIX MAP — strike-list borders only. Segment overlay deferred until EFFECT MAP.');
      } else {
        announceMap(segmentOverlayEnabled
          ? `Segment overlay on — ${segmentByDistrict.size} districts from your arm run.`
          : 'Segment overlay off.');
      }
    },
    setFixMapMode(enabled) {
      fixMapMode = !!enabled;
      if (fixMapMode) {
        segmentOverlayEnabled = false;
        forecastOverlay = false;
      } else if (segmentByDistrict.size > 0) {
        segmentOverlayEnabled = true;
      }
      updateFixMapToolUI();
      updateSegmentLegend();
      applyStyles();
      announceMap(fixMapMode
        ? 'FIX MAP — your strike-list districts only.'
        : 'EFFECT MAP — crowd and segment overlays available.');
      document.dispatchEvent(
        new CustomEvent('rinxMapModeChange', { detail: { mode: fixMapMode ? 'fix' : 'effect' } })
      );
      document.dispatchEvent(
        new CustomEvent('rinxMapStackUpdate', { detail: getConvergingFireState() })
      );
    },
    setEffectMapMode(enabled) {
      window.districtMap.setFixMapMode(!enabled);
      if (enabled && segmentByDistrict.size > 0) {
        segmentOverlayEnabled = true;
        updateSegmentLegend();
        applyStyles();
      }
    },
    isFixMapMode: () => fixMapMode,
    isEffectMapMode: () => !fixMapMode,
    isSegmentOverlayOn: () => segmentOverlayEnabled && !fixMapMode,
    getConvergingFireState,
    zoomToState,
    refresh: applyStyles
  };
})();