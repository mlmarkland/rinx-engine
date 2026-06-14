/**
 * Cloudflare Pages worker — SPA assets + /api/* proxy to api.rinx.win.
 * Edge auth: Cloudflare Access on ops.rinx.win (PR-22b).
 * Secrets: RINX_STAFF_API_KEY (required), API_BASE (optional).
 */
export default {
  async fetch(request, env) {
    const url = new URL(request.url)

    if (url.pathname === '/api/me') {
      const email = request.headers.get('Cf-Access-Authenticated-User-Email')
      return Response.json({ email: email || null })
    }

    if (url.pathname.startsWith('/api/')) {
      const apiBase = (env.API_BASE || 'https://api.rinx.win').replace(/\/$/, '')
      const apiPath = url.pathname.replace(/^\/api/, '') || '/'
      const target = `${apiBase}${apiPath}${url.search}`

      const key = env.RINX_STAFF_API_KEY
      if (!key) {
        return Response.json({ error: 'RINX_STAFF_API_KEY not configured on Pages' }, { status: 503 })
      }

      const headers = new Headers(request.headers)
      headers.delete('host')
      headers.set('X-RINX-STAFF-KEY', key)

      const email = request.headers.get('Cf-Access-Authenticated-User-Email')
      const init = { method: request.method, headers }

      if (request.method !== 'GET' && request.method !== 'HEAD') {
        let body = await request.text()
        if (email && body) {
          try {
            const parsed = JSON.parse(body)
            if (parsed && typeof parsed === 'object' && !parsed.requestedBy) {
              parsed.requestedBy = email
              body = JSON.stringify(parsed)
            }
          } catch {
            /* pass through */
          }
        }
        init.body = body
      }

      const res = await fetch(target, init)
      const out = new Headers(res.headers)
      out.set('Access-Control-Allow-Origin', url.origin)
      return new Response(res.body, { status: res.status, headers: out })
    }

    return env.ASSETS.fetch(request)
  },
}