(function (global) {
  const VARIANTS = {
    sector_brief: { label: 'Sector Brief', ctaSave: 'SAVE BRIEF', ctaShare: 'SHARE BRIEF' },
    shooter_card: { label: 'Shooter Card', ctaSave: 'SAVE CARD', ctaShare: 'SHARE ON X' },
    ie_receipt: { label: 'IE Receipt', ctaSave: 'CONFIRM RECORD', ctaShare: 'SHARE RECORD' },
  };

  function pickVariant() {
    const role = global.RinxAgencyGates?.getRole?.() || document.body?.dataset?.rinxRole;
    const cohort = global.RinxAgencyAb?.getOrAssignCohort?.();
    if (role === 'operator' && cohort?.seed) {
      return global.RinxAgencyAb?.pickFinishVariant?.(role, cohort.seed) || document.body?.dataset?.agencyFinish || 'sector_brief';
    }
    return document.body?.dataset?.agencyFinish || 'sector_brief';
  }

  function trackFinish(event, detail) {
    if (global.RinxAgencyAb?.trackFinish) {
      global.RinxAgencyAb.trackFinish(event, detail);
      return;
    }
    global.RinxAgencyAb?.track?.(event, detail);
  }

  function buildFinishPayload(job, targets, options) {
    const segments = job?.segments || [];
    const districts = [...new Set(segments.map((s) => s.cdId).filter(Boolean))];
    const voterCount =
      job?.summary?.totalVoters ||
      segments.reduce((sum, s) => sum + (Number(s.voterCount) || 0), 0);
    const hot = segments.filter((s) => s.hitRating === 'HOT').length;
    const warm = segments.filter((s) => s.hitRating === 'WARM').length;
    const cold = segments.filter((s) => s.hitRating === 'COLD').length;
    return {
      variant: options?.variant || pickVariant(),
      jobId: job?.jobId || null,
      cdId: districts[0] || '—',
      districts,
      voterCount,
      segmentCount: job?.summary?.segmentCount || segments.length,
      hot,
      warm,
      cold,
      segments: segments.slice(0, 16),
      targets: (targets || []).slice(0, 10).map((t) => ({
        id: t.id,
        name: t.name,
        state: t.state,
        district: t.district,
      })),
      preset: job?.preset || 'balanced',
      generatedAt: new Date().toISOString(),
    };
  }

  function rangefinderBars(payload) {
    const total = Math.max(payload.hot + payload.warm + payload.cold, 1);
    const rows = [
      { key: 'HOT', n: payload.hot, cls: 'agency-finish__bar--hot' },
      { key: 'WARM', n: payload.warm, cls: 'agency-finish__bar--warm' },
      { key: 'COLD', n: payload.cold, cls: 'agency-finish__bar--cold' },
    ];
    return rows
      .map(
        (r) => `
      <div class="agency-finish__rangefinder-row">
        <span class="agency-finish__rangefinder-label">${r.key}</span>
        <div class="agency-finish__rangefinder-track"><span class="agency-finish__rangefinder-fill ${r.cls}" style="width:${Math.round((r.n / total) * 100)}%"></span></div>
        <span class="agency-finish__rangefinder-val">${r.n}</span>
      </div>`
      )
      .join('');
  }

  function targetListHtml(payload) {
    if (!payload.targets.length) return '<p class="agency-finish__muted">No strike-list targets linked.</p>';
    return `<ul class="agency-finish__target-list">${payload.targets
      .map((t) => `<li>${t.name || 'Target'}${t.state ? ` · ${t.state}` : ''}</li>`)
      .join('')}</ul>`;
  }

  function intelRows(payload) {
    return payload.segments
      .slice(0, 8)
      .map(
        (s) => `
      <tr>
        <td>${s.label || 'Segment'}</td>
        <td class="tabular-nums">${(s.voterCount || 0).toLocaleString()}</td>
        <td>${s.hitRating || '—'}</td>
        <td>${s.cdId || '—'}</td>
      </tr>`
      )
      .join('');
  }

  function renderSectorBrief(payload) {
    const meta = VARIANTS.sector_brief;
    return `
      <article class="agency-finish__panel agency-finish__panel--brief" data-variant="sector_brief">
        <header class="agency-finish__head">
          <p class="agency-finish__eyebrow">FINISH · Fire for effect</p>
          <h3 class="agency-finish__title">FIRE FOR EFFECT — ${payload.cdId}</h3>
          <p class="agency-finish__sub">${payload.voterCount.toLocaleString()} voters in range · ${payload.segmentCount} outreach segments</p>
        </header>
        <div class="agency-finish__rangefinder">${rangefinderBars(payload)}</div>
        <section class="agency-finish__block">
          <h4 class="agency-finish__block-title">Primary targets</h4>
          ${targetListHtml(payload)}
        </section>
        <details class="agency-finish__intel" id="agency-finish-intel">
          <summary class="agency-finish__intel-toggle">Open intel packet</summary>
          <div class="agency-finish__intel-body">
            <table class="agency-finish__intel-table">
              <thead><tr><th>Segment</th><th>Voters</th><th>Hit</th><th>CD</th></tr></thead>
              <tbody>${intelRows(payload)}</tbody>
            </table>
            <p class="agency-finish__muted">Aggregated segments only · no individual voter records on rinx.win</p>
          </div>
        </details>
        <div class="agency-finish__actions">
          <button type="button" class="btn-primary agency-finish__btn" data-finish-action="share">${meta.ctaShare}</button>
          <button type="button" class="btn-outline agency-finish__btn" data-finish-action="save">${meta.ctaSave}</button>
          <button type="button" class="btn-outline agency-finish__btn" data-finish-action="intel">FIELD STRIP</button>
          <button type="button" class="btn-outline agency-finish__btn" data-finish-action="print">PRINT INTEL</button>
        </div>
      </article>`;
  }

  function renderShooterCard(payload) {
    const lead = payload.targets[0];
    const meta = VARIANTS.shooter_card;
    return `
      <article class="agency-finish__panel agency-finish__panel--card" data-variant="shooter_card">
        <header class="agency-finish__head">
          <p class="agency-finish__eyebrow">FINISH · Shooter card</p>
          <h3 class="agency-finish__title">${lead?.name || 'PRIMARY OPPONENT'}</h3>
          <p class="agency-finish__sub">${payload.cdId} · ${payload.voterCount.toLocaleString()} voters in range</p>
        </header>
        <div class="agency-finish__card-stat">
          <span class="agency-finish__card-num">${payload.segmentCount}</span>
          <span class="agency-finish__card-cap">outreach segments armed</span>
        </div>
        <div class="agency-finish__rangefinder">${rangefinderBars(payload)}</div>
        <details class="agency-finish__intel" id="agency-finish-intel">
          <summary class="agency-finish__intel-toggle">Open intel packet</summary>
          <div class="agency-finish__intel-body">${targetListHtml(payload)}${intelRows(payload) ? `<table class="agency-finish__intel-table"><tbody>${intelRows(payload)}</tbody></table>` : ''}</div>
        </details>
        <div class="agency-finish__actions">
          <button type="button" class="btn-primary agency-finish__btn" data-finish-action="share">${meta.ctaShare}</button>
          <button type="button" class="btn-outline agency-finish__btn" data-finish-action="save">${meta.ctaSave}</button>
        </div>
      </article>`;
  }

  function renderIeReceipt(payload) {
    const meta = VARIANTS.ie_receipt;
    const when = new Date(payload.generatedAt).toLocaleString('en-US', { timeZone: 'America/New_York' });
    return `
      <article class="agency-finish__panel agency-finish__panel--receipt" data-variant="ie_receipt">
        <header class="agency-finish__head">
          <p class="agency-finish__eyebrow">FINISH · Independent expenditure record</p>
          <h3 class="agency-finish__title">IE SESSION RECORD</h3>
          <p class="agency-finish__sub">FEC C00950824 · ${when} ET</p>
        </header>
        <dl class="agency-finish__receipt">
          <div><dt>District focus</dt><dd>${payload.districts.join(', ') || payload.cdId}</dd></div>
          <div><dt>Voters in range</dt><dd>${payload.voterCount.toLocaleString()}</dd></div>
          <div><dt>Segments</dt><dd>${payload.segmentCount}</dd></div>
          <div><dt>Preset</dt><dd>${payload.preset}</dd></div>
          ${payload.jobId ? `<div><dt>Run ID</dt><dd class="font-mono text-xs">${payload.jobId}</dd></div>` : ''}
        </dl>
        <div class="agency-finish__actions">
          <button type="button" class="btn-primary agency-finish__btn" data-finish-action="save">${meta.ctaSave}</button>
          <button type="button" class="btn-outline agency-finish__btn" data-finish-action="share">${meta.ctaShare}</button>
        </div>
      </article>`;
  }

  function render(payload) {
    if (payload.variant === 'shooter_card') return renderShooterCard(payload);
    if (payload.variant === 'ie_receipt') return renderIeReceipt(payload);
    return renderSectorBrief(payload);
  }

  function shareText(payload) {
    return [
      `RINX PAC — Fire for effect ${payload.cdId}`,
      `${payload.voterCount.toLocaleString()} voters in range · ${payload.segmentCount} segments`,
      'https://www.rinx.win/',
    ].join('\n');
  }

  function drawShooterCardCanvas(payload) {
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 675;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const lead = payload.targets[0];
    ctx.fillStyle = '#0a0f14';
    ctx.fillRect(0, 0, 1200, 675);

    ctx.fillStyle = '#c41e3a';
    ctx.fillRect(0, 0, 1200, 6);

    ctx.fillStyle = '#8b949e';
    ctx.font = '600 28px system-ui, sans-serif';
    ctx.fillText('RINX PAC · FINISH · SHOOTER CARD', 64, 72);

    ctx.fillStyle = '#f0f3f6';
    ctx.font = '900 72px system-ui, sans-serif';
    const title = (lead?.name || 'PRIMARY OPPONENT').slice(0, 42);
    ctx.fillText(title, 64, 168);

    ctx.fillStyle = '#8b949e';
    ctx.font = '500 32px system-ui, sans-serif';
    ctx.fillText(`${payload.cdId} · ${payload.voterCount.toLocaleString()} voters in range`, 64, 228);

    ctx.fillStyle = '#f0f3f6';
    ctx.font = '900 120px system-ui, sans-serif';
    ctx.fillText(String(payload.segmentCount), 64, 380);

    ctx.fillStyle = '#8b949e';
    ctx.font = '500 28px system-ui, sans-serif';
    ctx.fillText('outreach segments armed', 64, 430);

    ctx.fillStyle = '#3d4450';
    ctx.fillRect(64, 480, 1072, 4);
    const total = Math.max(payload.hot + payload.warm + payload.cold, 1);
    let x = 64;
    const bars = [
      { n: payload.hot, color: '#c41e3a' },
      { n: payload.warm, color: '#d4a017' },
      { n: payload.cold, color: '#4a6fa5' },
    ];
    bars.forEach((bar) => {
      const w = Math.round((bar.n / total) * 1072);
      if (w > 0) {
        ctx.fillStyle = bar.color;
        ctx.fillRect(x, 480, w, 4);
        x += w;
      }
    });

    ctx.fillStyle = '#6e7681';
    ctx.font = '500 24px system-ui, sans-serif';
    ctx.fillText('www.rinx.win', 64, 620);

    return canvas;
  }

  function shareFinish(payload, panelEl) {
    const text = shareText(payload);

    if (payload.variant === 'shooter_card') {
      const canvas = drawShooterCardCanvas(payload);
      if (canvas) {
        return new Promise((resolve) => {
          canvas.toBlob(async (blob) => {
            if (!blob) {
              resolve(false);
              return;
            }
            const file = new File([blob], 'rinx-shooter-card.png', { type: 'image/png' });
            try {
              if (global.navigator?.share && global.navigator.canShare?.({ files: [file] })) {
                await global.navigator.share({
                  title: 'RINX PAC — Shooter card',
                  text,
                  files: [file],
                });
                resolve(true);
                return;
              }
            } catch (_) {}
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'rinx-shooter-card.png';
            a.click();
            URL.revokeObjectURL(url);
            global.showToast?.('Shooter card saved — upload to share.');
            resolve(true);
          }, 'image/png');
        });
      }
    }

    if (global.navigator?.share) {
      return global.navigator
        .share({ title: 'RINX PAC — Fire for effect', text, url: 'https://www.rinx.win/' })
        .then(() => true)
        .catch(() => false);
    }
    if (global.navigator?.clipboard) {
      return global.navigator.clipboard
        .writeText(text)
        .then(() => {
          global.showToast?.('Brief copied — paste to share.');
          return true;
        })
        .catch(() => false);
    }
    return Promise.resolve(false);
  }

  function bindActions(root, payload) {
    root.querySelectorAll('[data-finish-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.finishAction;
        if (action === 'share') {
          const panel = root.querySelector('[data-variant]');
          shareFinish(payload, panel).then(() => {
            trackFinish('finish_share', { variant: payload.variant, jobId: payload.jobId });
          });
        } else if (action === 'save') {
          try {
            localStorage.setItem('rinxLastFinishPayload', JSON.stringify(payload));
          } catch (_) {}
          global.showToast?.('FINISH record saved on this device.');
          trackFinish('finish_save', { variant: payload.variant, jobId: payload.jobId });
        } else if (action === 'intel') {
          const intel = root.querySelector('.agency-finish__intel');
          if (intel) {
            intel.open = true;
            intel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }
          trackFinish('finish_intel_open', { variant: payload.variant, jobId: payload.jobId });
        } else if (action === 'print') {
          trackFinish('finish_print', { variant: payload.variant, jobId: payload.jobId });
          global.print();
        }
      });
    });
  }

  function getTargets(job) {
    const ids = job?.strikeList?.length
      ? job.strikeList
      : (global.strikeList || []);
    return ids
      .map((id) => global.candidates?.find((c) => c.id === id))
      .filter(Boolean);
  }

  function show(job) {
    if (global.RinxAgencyGates?.isLegacy?.()) return;
    const host = document.getElementById('agency-finish');
    if (!host || !job?.segments?.length) return;
    const payload = buildFinishPayload(job, getTargets(job), { variant: pickVariant() });
    host.innerHTML = render(payload);
    const videoSession = global.RinxAgencyFinishVideo?.enqueueFinishVideo?.(job, payload);
    if (videoSession && global.RinxAgencyFinishVideo?.renderStrip) {
      host.insertAdjacentHTML('beforeend', global.RinxAgencyFinishVideo.renderStrip(videoSession));
    }
    host.classList.remove('hidden');
    bindActions(host, payload);
    host.scrollIntoView({ behavior: 'smooth', block: 'start' });
    trackFinish('finish_view', { variant: payload.variant, jobId: payload.jobId });
    const toastByVariant = {
      sector_brief: 'FIRE FOR EFFECT — sector brief ready.',
      shooter_card: 'FIRE FOR EFFECT — shooter card ready.',
      ie_receipt: 'FIRE FOR EFFECT — IE record ready.',
    };
    global.showToast?.(toastByVariant[payload.variant] || toastByVariant.sector_brief, { duration: 3200 });
  }

  function hide() {
    const host = document.getElementById('agency-finish');
    if (!host) return;
    host.classList.add('hidden');
    host.innerHTML = '';
  }

  global.RinxAgencyFinish = {
    buildFinishPayload,
    drawShooterCardCanvas,
    shareFinish,
    show,
    hide,
    VARIANTS,
  };
})(window);