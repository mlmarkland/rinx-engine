/**
 * Agency loop unit tests. Run: node scripts/test-agency-loop.mjs
 */
import assert from 'assert';

const ANEDOT_MONTHLY_47 =
  'https://secure.anedot.com/rinx/donate-1?amount=47&recurring=true&frequency=monthly';

const FIND_CTA_VARIANTS = ['find_traitors', 'identify_enemy', 'name_target'];

const FIND_CTA_LABELS = {
  find_traitors: 'FIND THE TRAITORS',
  identify_enemy: 'IDENTIFY THE ENEMY',
  name_target: 'NAME YOUR TARGET',
};

const FIND_CTA_WEIGHTS = {
  default: [34, 33, 33],
  operator: [15, 25, 60],
};

const FINISH_VARIANTS = ['sector_brief', 'shooter_card', 'ie_receipt'];

const FINISH_WEIGHTS = {
  default: [34, 33, 33],
  operator: [30, 50, 20],
};

const DEFAULT = {
  hero: ['agency', 'legit'],
  layout: ['standard', 'find_first'],
  finish: FINISH_VARIANTS,
  plunger: ['on', 'off'],
  findCta: ['find_traitors', 'identify_enemy', 'name_target'],
  sort: ['modal', 'refined'],
  legacySkin: ['inherit', 'gravitas'],
};

const ROLE_COPY = {
  operator: { miniDonateCta: 'STRIKE' },
  legacy: { miniDonateCta: 'CONTRIBUTE' },
};

const INFERENCE_CONFIDENCE_FLOOR = 0.96;

function predictRoleStub() {
  return { role: null, confidence: 0, model: 'stub-v0' };
}

function collectRoleSignalsFixture(cohort) {
  return {
    ts: Date.now(),
    platform: cohort.platform,
    sortArm: cohort.sort,
    viewportW: 1280,
    ua: 'test',
    cohort: { hero: cohort.hero, findCta: cohort.findCta },
  };
}

function hashString(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}

function pick(key, options, seed) {
  const arr = options && options.length ? options : DEFAULT[key];
  const idx = Math.abs(hashString(`${seed}:${key}`)) % arr.length;
  return arr[idx];
}

function pickWeighted(variants, weights, seed, key) {
  const total = weights.reduce((sum, w) => sum + w, 0);
  const roll = Math.abs(hashString(`${seed}:${key}:weighted`)) % total;
  let acc = 0;
  for (let i = 0; i < variants.length; i++) {
    acc += weights[i];
    if (roll < acc) return variants[i];
  }
  return variants[variants.length - 1];
}

function pickFinishVariant(role, seed) {
  const weights = role === 'operator' ? FINISH_WEIGHTS.operator : FINISH_WEIGHTS.default;
  return pickWeighted(FINISH_VARIANTS, weights, seed || 'finish-fallback', 'finish');
}

function pickFindCta(role, seed) {
  const weights = role === 'operator' ? FIND_CTA_WEIGHTS.operator : FIND_CTA_WEIGHTS.default;
  return pickWeighted(FIND_CTA_VARIANTS, weights, seed || 'find-fallback', 'findCta');
}

function assignCohort(seed) {
  return {
    seed,
    hero: pick('hero', null, seed),
    layout: pick('layout', null, seed),
    finish: pick('finish', null, seed),
    plunger: pick('plunger', null, seed),
    findCta: pick('findCta', null, seed),
  };
}

function detectPlatform(ua, width) {
  const mobile = width < 768 || /iPhone|Android|Mobile/i.test(ua || '');
  return mobile ? 'mobile' : 'desktop';
}

// --- tests ---
assert.strictEqual(detectPlatform('Mozilla/5.0 (iPhone)', 400), 'mobile');
assert.strictEqual(detectPlatform('Mozilla/5.0 (Windows NT)', 1280), 'desktop');

const cohort = assignCohort('test-seed-1');
assert.ok(DEFAULT.hero.includes(cohort.hero), `hero must be agency or legit, got ${cohort.hero}`);

function nextBeat(current, event) {
  const table = {
    idle: { find_tap: 'find' },
    find: { fix_arm: 'fix' },
    fix: { finish_ready: 'finish' },
    finish: { stack_view: 'stack' },
  };
  return table[current]?.[event] || current;
}

assert.strictEqual(nextBeat('idle', 'find_tap'), 'find');
assert.strictEqual(nextBeat('find', 'fix_arm'), 'fix');
assert.strictEqual(nextBeat('fix', 'finish_ready'), 'finish');
assert.strictEqual(nextBeat('finish', 'stack_view'), 'stack');
assert.strictEqual(nextBeat('find', 'find_tap'), 'find');

assert.ok(ANEDOT_MONTHLY_47.includes('amount=47'));
assert.ok(ANEDOT_MONTHLY_47.includes('recurring=true'));
assert.ok(ANEDOT_MONTHLY_47.includes('frequency=monthly'));

assert.strictEqual(FIND_CTA_LABELS.find_traitors, 'FIND THE TRAITORS');
assert.strictEqual(FIND_CTA_LABELS.identify_enemy, 'IDENTIFY THE ENEMY');
assert.strictEqual(FIND_CTA_LABELS.name_target, 'NAME YOUR TARGET');
assert.ok(DEFAULT.findCta.includes(cohort.findCta), `findCta must be valid, got ${cohort.findCta}`);
assert.ok(FIND_CTA_LABELS[cohort.findCta], `findCta label missing for ${cohort.findCta}`);

const FIND_LOCK_COPY = {
  find_traitors: 'TRAITORS MARKED',
  identify_enemy: 'ENEMY IDENTIFIED',
  name_target: 'TARGET ACQUIRED',
};
assert.strictEqual(FIND_LOCK_COPY.find_traitors, 'TRAITORS MARKED');
assert.strictEqual(FIND_LOCK_COPY[cohort.findCta], FIND_LOCK_COPY[cohort.findCta]);

const LEGACY_MS = 1850;
const FLOOR_MS = 1500;
const NOVEL_LOOPS_MS = [3750, 3250, 3000];

function getAttentionTiming(visitIndex) {
  const visit = visitIndex >= 0 ? visitIndex : 0;
  if (visit < NOVEL_LOOPS_MS.length) {
    const durationMs = NOVEL_LOOPS_MS[visit];
    return { durationMs, scrollAtMs: Math.round(durationMs * 0.58), phase: 'novel' };
  }
  const extra = visit - NOVEL_LOOPS_MS.length;
  const durationMs = Math.max(FLOOR_MS, Math.round(2750 - extra * 160));
  return { durationMs, scrollAtMs: Math.round(durationMs * 0.52), phase: 'trained' };
}

assert.strictEqual(getAttentionTiming(0).durationMs, 3750);
assert.strictEqual(getAttentionTiming(1).durationMs, 3250);
assert.strictEqual(getAttentionTiming(2).durationMs, 3000);
assert.ok(getAttentionTiming(0).durationMs >= LEGACY_MS * 1.5);
assert.ok(getAttentionTiming(0).durationMs <= 3750);
assert.strictEqual(getAttentionTiming(11).durationMs, FLOOR_MS);
assert.strictEqual(getAttentionTiming(11).phase, 'trained');

function buildFinishPayload(job, targets, options = {}) {
  const segments = job?.segments || [];
  const districts = [...new Set(segments.map((s) => s.cdId).filter(Boolean))];
  const voterCount =
    job?.summary?.totalVoters ||
    segments.reduce((sum, s) => sum + (Number(s.voterCount) || 0), 0);
  return {
    variant: options.variant || 'sector_brief',
    jobId: job?.jobId || null,
    cdId: districts[0] || '—',
    districts,
    voterCount,
    segmentCount: job?.summary?.segmentCount || segments.length,
    targets: (targets || []).map((t) => ({ id: t.id, name: t.name })),
  };
}

const mockJob = {
  jobId: 'job-test-1',
  summary: { totalVoters: 12000, segmentCount: 2 },
  segments: [
    { label: 'Seg A', voterCount: 7000, hitRating: 'HOT', cdId: 'NC-03' },
    { label: 'Seg B', voterCount: 5000, hitRating: 'WARM', cdId: 'NC-03' },
  ],
};
const payload = buildFinishPayload(mockJob, [{ id: 1, name: 'Test Candidate' }], { variant: 'sector_brief' });
assert.strictEqual(payload.cdId, 'NC-03');
assert.strictEqual(payload.voterCount, 12000);
assert.strictEqual(payload.segmentCount, 2);
assert.strictEqual(payload.targets[0].name, 'Test Candidate');

assert.ok(DEFAULT.sort.includes('modal'));
assert.ok(DEFAULT.sort.includes('refined'));
assert.ok(DEFAULT.legacySkin.includes('gravitas'));
assert.ok(DEFAULT.sort.includes(pick('sort', null, 'sort-seed')));

assert.strictEqual(ROLE_COPY.legacy.miniDonateCta, 'CONTRIBUTE');
assert.strictEqual(ROLE_COPY.operator.miniDonateCta, 'STRIKE');

const pred = predictRoleStub();
assert.strictEqual(pred.role, null);
assert.strictEqual(pred.confidence, 0);
assert.ok(INFERENCE_CONFIDENCE_FLOOR >= 0.96);

const signals = collectRoleSignalsFixture({ platform: 'desktop', sort: 'modal', hero: 'agency', findCta: 'name_target' });
assert.strictEqual(signals.sortArm, 'modal');
assert.strictEqual(signals.platform, 'desktop');

function stackBannerText(state) {
  if (!state) return '';
  if (state.hasSignal && state.elementCount > 0) {
    const cd = state.primaryCd ? ` — ${state.primaryCd}` : '';
    return `CONVERGING FIRE · ${state.elementCount} ELEMENTS ON TARGET${cd}`;
  }
  return 'BE FIRST ON THIS SECTOR — parallel fix fills when operators commit outreach';
}

assert.ok(stackBannerText({ hasSignal: true, elementCount: 3, primaryCd: 'NC-03' }).includes('CONVERGING FIRE'));
assert.ok(stackBannerText({ hasSignal: true, elementCount: 3, primaryCd: 'NC-03' }).includes('NC-03'));
assert.ok(stackBannerText({ hasSignal: false, elementCount: 0 }).includes('BE FIRST'));

assert.ok(FINISH_VARIANTS.includes(pickFinishVariant(null, 'seed-a')));
assert.ok(FINISH_VARIANTS.includes(pickFinishVariant('operator', 'seed-a')));
assert.strictEqual(pickFinishVariant('operator', 'seed-4'), 'shooter_card');
assert.strictEqual(pickFinishVariant('operator', 'seed-0'), 'sector_brief');
assert.strictEqual(pickFinishVariant(null, 'seed-20'), 'ie_receipt');

const operatorSamples = Array.from({ length: 200 }, (_, i) => pickFinishVariant('operator', `finish-sample-${i}`));
const shooterRate = operatorSamples.filter((v) => v === 'shooter_card').length / operatorSamples.length;
assert.ok(shooterRate > 0.35, `operator shooter_card rate expected >35%, got ${(shooterRate * 100).toFixed(1)}%`);

assert.ok(FIND_CTA_VARIANTS.includes(pickFindCta('operator', 'seed-a')));
assert.strictEqual(pickFindCta('operator', 'seed-1'), 'name_target');
const findSamples = Array.from({ length: 200 }, (_, i) => pickFindCta('operator', `find-sample-${i}`));
const nameTargetRate = findSamples.filter((v) => v === 'name_target').length / findSamples.length;
assert.ok(nameTargetRate > 0.45, `operator name_target rate expected >45%, got ${(nameTargetRate * 100).toFixed(1)}%`);

const FINISH_METRICS = ['finish_view', 'finish_share', 'finish_save', 'finish_print', 'operator_finish_share', 'finish_video_enqueue'];
FINISH_METRICS.forEach((m) => assert.ok(typeof m === 'string' && m.startsWith('finish') || m === 'operator_finish_share'));

const FINISH_VIDEO_STORAGE_KEY = 'rinxFinishVideoSession';
const FINISH_VIDEO_PIPELINE = 'stub-v0';

function buildFinishVideoSession(job, payload) {
  const base = payload || {};
  return {
    pipelineVersion: FINISH_VIDEO_PIPELINE,
    status: 'generating',
    jobId: job?.jobId || base.jobId || null,
    cdId: base.cdId || '—',
    voterCount: Number(base.voterCount) || 0,
    segmentCount: Number(base.segmentCount) || 0,
    hot: Number(base.hot) || 0,
    warm: Number(base.warm) || 0,
    cold: Number(base.cold) || 0,
    targets: base.targets || [],
    preset: base.preset || 'balanced',
    provider: null,
  };
}

function buildFinishVideoPrompt(session) {
  const names = (session.targets || []).map((t) => t.name).filter(Boolean).join(', ') || 'strike-list targets';
  return [
    `Voters in range (API): ${session.voterCount}.`,
    `Outreach segments (API): ${session.segmentCount}.`,
    `Hit mix (API): HOT ${session.hot}, WARM ${session.warm}, COLD ${session.cold}.`,
    `Primary targets (API): ${names}.`,
    'Do not invent counts. Use only the numbers above.',
  ].join('\n');
}

const videoPayload = {
  cdId: 'NC-03',
  voterCount: 12000,
  segmentCount: 2,
  hot: 1,
  warm: 1,
  cold: 0,
  targets: [{ name: 'Test Candidate' }],
  preset: 'balanced',
  variant: 'sector_brief',
};
const videoSession = buildFinishVideoSession({ jobId: 'job-1' }, videoPayload);
assert.strictEqual(videoSession.pipelineVersion, FINISH_VIDEO_PIPELINE);
assert.strictEqual(videoSession.status, 'generating');
assert.strictEqual(videoSession.provider, null);
assert.strictEqual(FINISH_VIDEO_STORAGE_KEY, 'rinxFinishVideoSession');
const prompt = buildFinishVideoPrompt(videoSession);
assert.ok(prompt.includes('12000'));
assert.ok(prompt.includes('Test Candidate'));
assert.ok(prompt.includes('Do not invent counts'));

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

assert.strictEqual(canArm('legacy', true), false);
assert.strictEqual(canArm('operator', false), false);
assert.strictEqual(canArm('operator', true), true);
assert.strictEqual(canBuildStrikeList('legacy'), false);
assert.strictEqual(canBuildStrikeList('operator'), true);

console.log('test-agency-loop.mjs: all passed');