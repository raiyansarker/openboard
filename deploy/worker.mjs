// Keep session and CSRF cookies on the page origin, including OAuth callbacks.
// Only the fixed API origin receives requests. Never follow provider redirects.
export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (/^\/(api|storage|oauth|mcp|\.well-known|up)(\/|$)/.test(url.pathname)) {
      const target = new URL(env.API_ORIGIN)
      target.pathname = url.pathname
      target.search = url.search
      const upstream = new Request(target, request)
      upstream.headers.delete('host')
      return fetch(upstream, { redirect: 'manual' })
    }
    return env.ASSETS.fetch(request)
  },
}
