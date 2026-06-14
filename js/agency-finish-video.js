(function (global) {
  const STORAGE_KEY = 'rinxFinishVideoSession';
  const PIPELINE_VERSION = 'stub-v0';

  function buildVideoPayload(job, payload) {
    const base =
      payload ||
      global.RinxAgencyFinish?.buildFinishPayload?.(job, global.getStrikeListCandidates?.() || [], {}) ||
      {};
    return {
      pipelineVersion: PIPELINE_VERSION,
      status: 'generating',
      enqueuedAt: new Date().toISOString(),
      jobId: job?.jobId || base.jobId || null,
      variant: base.variant || null,
      cdId: base.cdId || '—',
      districts: base.districts || [],
      voterCount: Number(base.voterCount) || 0,
      segmentCount: Number(base.segmentCount) || 0,
      hot: Number(base.hot) || 0,
      warm: Number(base.warm) || 0,
      cold: Number(base.cold) || 0,
      targets: (base.targets || []).map((t) => ({
        name: t.name,
        state: t.state,
        district: t.district,
      })),
      preset: base.preset || 'balanced',
      provider: null,
    };
  }

  function saveSession(session) {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    } catch (_) {}
  }

  function loadSession() {
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function buildPromptTemplate(session) {
    const t = session || loadSession();
    if (!t) return '';
    const names =
      (t.targets || [])
        .map((x) => x.name)
        .filter(Boolean)
        .join(', ') || 'strike-list targets';
    return [
      'RINX PAC independent expenditure recap (FEC C00950824).',
      `District focus: ${t.cdId}. Districts: ${(t.districts || []).join(', ') || t.cdId}.`,
      `Voters in range (API): ${t.voterCount}. Outreach segments (API): ${t.segmentCount}.`,
      `Hit mix (API): HOT ${t.hot}, WARM ${t.warm}, COLD ${t.cold}.`,
      `Primary targets (API): ${names}.`,
      `Preset: ${t.preset || 'balanced'}.`,
      'Do not invent counts. Use only the numbers above.',
      'Tone: operator fire-for-effect briefing, 30–45s, no candidate coordination.',
    ].join('\n');
  }

  function enqueueFinishVideo(job, payload) {
    if (global.RinxAgencyGates?.isLegacy?.()) return null;
    const session = buildVideoPayload(job, payload);
    saveSession(session);
    global.RinxAgencyAb?.track?.('finish_video_enqueue', {
      jobId: session.jobId,
      variant: session.variant,
      pipelineVersion: PIPELINE_VERSION,
    });
    if (global.showToast) {
      global.showToast('Generating Fire For Effect recap…', { duration: 2800 });
    }
    return session;
  }

  function renderStrip(session) {
    const s = session || loadSession();
    if (!s) return '';
    return `
      <section class="agency-finish-video" aria-label="Fire for effect video recap" data-pipeline="${PIPELINE_VERSION}">
        <p class="agency-finish-video__status">
          <span class="agency-finish-video__pulse" aria-hidden="true"></span>
          Generating Fire For Effect recap…
        </p>
        <p class="agency-finish-video__hint">Video pipeline stub · provider not wired</p>
        <button type="button" class="btn-outline agency-finish-video__btn" disabled title="Available when principal selects video provider">
          WATCH RECAP
        </button>
      </section>`;
  }

  global.RinxAgencyFinishVideo = {
    STORAGE_KEY,
    PIPELINE_VERSION,
    enqueueFinishVideo,
    buildPromptTemplate,
    loadSession,
    renderStrip,
  };
})(window);