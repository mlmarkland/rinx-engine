/**
 * Cloudflare Pages Function — same-origin proxy for public targeting API.
 * Avoids mobile Safari cross-site fetch issues with api.rinx.win.
 */
const API_BASE = 'https://api.rinx.win';
const ALLOWED = /^\/v1\/(health|cluster\/run(?:\/[^/]+)?|public\/(?:map-state|arm\/meta|supporter\/(?:session|me|verify|principal-verify)))$/;
const MAP_STATE_PATH = '/v1/public/map-state';
const SUPPORTER_PREFIX = '/v1/public/supporter/';

export async function onRequest(context) {
  const { request } = context;
  const url = new URL(request.url);
  const apiPath = url.pathname.replace(/^\/api/, '') || '/';

  if (!ALLOWED.test(apiPath)) {
    return Response.json({ detail: 'Not found' }, { status: 404 });
  }

  const target = `${API_BASE}${apiPath}${url.search}`;
  const headers = new Headers();
  const ct = request.headers.get('Content-Type');
  if (ct) headers.set('Content-Type', ct);
  headers.set('Accept', 'application/json');

  const cookie = request.headers.get('Cookie');
  if (cookie) headers.set('Cookie', cookie);
  const principalKey = request.headers.get('X-Rinx-Principal-Patron-Key');
  if (principalKey) headers.set('X-Rinx-Principal-Patron-Key', principalKey);

  const init = { method: request.method, headers };
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    init.body = await request.text();
  }

  const res = await fetch(target, init);
  const out = new Headers(res.headers);
  out.set('Cache-Control', 'no-store');
  if (apiPath === MAP_STATE_PATH && res.ok) {
    out.set('Cache-Control', 'public, max-age=30');
  }
  if (apiPath.startsWith(SUPPORTER_PREFIX)) {
    const setCookie = res.headers.get('Set-Cookie');
    if (setCookie) out.set('Set-Cookie', setCookie);
  }
  return new Response(res.body, { status: res.status, headers: out });
}