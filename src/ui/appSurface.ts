/** Hash path without query, e.g. `#app?demo=1` → `#app`. */
export function hashPath(hash = typeof window !== 'undefined' ? window.location.hash : '') {
  return String(hash || '').split('?')[0] || ''
}

/** True for `#app` and `#app?…` product surfaces. */
export function isAppHash(hash = typeof window !== 'undefined' ? window.location.hash : '') {
  return hashPath(hash) === '#app'
}

/** Landing iframe / shareable product demo (Circleback-style embed). */
export function isEmbedDemo(
  pathname = typeof window !== 'undefined' ? window.location.pathname : '/',
  search = typeof window !== 'undefined' ? window.location.search : '',
) {
  const path = String(pathname || '/').replace(/\/+$/, '') || '/'
  if (path === '/embed/demo') return true
  try {
    const embed = new URLSearchParams(search).get('embed')
    return embed === '1' || embed === 'demo'
  } catch {
    return false
  }
}

export function embedDemoSrc() {
  if (typeof window === 'undefined') return '/?embed=1#app'
  // Stay on `/` so Vite `base: './'` asset URLs resolve (not `/embed/...`).
  return `${window.location.origin}/?embed=1#app`
}
