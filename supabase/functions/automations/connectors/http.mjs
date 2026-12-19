export async function postJson(url, options = {}) {
  const fetchImpl = options.fetchImpl || fetch
  const headers = {
    accept: 'application/json',
    'content-type': 'application/json; charset=utf-8',
    ...(options.headers || {}),
  }
  if (options.token) headers.authorization = `Bearer ${options.token}`
  const method = options.method || 'POST'
  const init = {
    method,
    redirect: 'manual',
    headers,
  }
  if (method !== 'GET' && method !== 'HEAD') {
    init.body = options.rawBody !== undefined ? options.rawBody : JSON.stringify(options.body ?? {})
  }
  let response
  try {
    response = await fetchImpl(url, init)
  } catch {
    return { ok: false, status: 0, message: 'network', payload: null }
  }
  if (response.status >= 300 && response.status < 400) {
    return { ok: false, status: response.status, message: 'redirect', payload: null }
  }
  const payload = await response.json().catch(() => null)
  return {
    ok: response.ok,
    status: response.status,
    message: response.ok ? '' : `http_${response.status}`,
    payload,
  }
}

export async function getJson(url, options = {}) {
  const fetchImpl = options.fetchImpl || fetch
  const headers = {
    accept: 'application/json',
    ...(options.headers || {}),
  }
  if (options.token) headers.authorization = `Bearer ${options.token}`
  let response
  try {
    response = await fetchImpl(url, { method: 'GET', redirect: 'manual', headers })
  } catch {
    return { ok: false, status: 0, message: 'network', payload: null }
  }
  if (response.status >= 300 && response.status < 400) {
    return { ok: false, status: response.status, message: 'redirect', payload: null }
  }
  const payload = await response.json().catch(() => null)
  return {
    ok: response.ok,
    status: response.status,
    message: response.ok ? '' : `http_${response.status}`,
    payload,
  }
}
