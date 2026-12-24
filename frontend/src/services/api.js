export const TOKEN_STORAGE_KEY = 'teamflow_access_token'

const LOCALHOST_URL_PATTERN = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?(\/|$)/i

function normalizeApiBase(rawValue) {
  const trimmed = (rawValue || '').trim().replace(/\/+$/, '')
  if (!trimmed) return ''
  return trimmed.endsWith('/api') ? trimmed.slice(0, -4) : trimmed
}

export const API_BASE_URL = normalizeApiBase(
  import.meta.env.VITE_API_BASE_URL || import.meta.env.VITE_API_URL || ''
)

function getValidatedApiBase() {
  if (import.meta.env.PROD) {
    if (!API_BASE_URL) {
      throw new ApiError(
        'Backend API URL is not configured. Set VITE_API_BASE_URL in Vercel and redeploy.',
        0
      )
    }
    if (LOCALHOST_URL_PATTERN.test(API_BASE_URL)) {
      throw new ApiError(
        'Invalid production configuration: VITE_API_BASE_URL cannot point to localhost.',
        0
      )
    }
  }
  return API_BASE_URL
}

export function getStoredToken() {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY) || ''
  } catch {
    return ''
  }
}

export function setStoredToken(token) {
  try {
    if (token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token)
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY)
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function resolveAssetUrl(path) {
  if (!path) return ''
  if (/^https?:\/\//i.test(path) || path.startsWith('data:')) {
    return path
  }
  return `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`
}

function extractErrorMessage(payload, fallback) {
  if (!payload) return fallback
  if (typeof payload === 'string') return payload
  if (typeof payload.detail === 'string') return payload.detail
  if (Array.isArray(payload.detail) && payload.detail.length > 0) {
    const first = payload.detail[0]
    if (typeof first === 'string') return first
    if (first && typeof first.msg === 'string') {
      const loc = Array.isArray(first.loc) ? first.loc[first.loc.length - 1] : ''
      return loc ? `${loc}: ${first.msg}` : first.msg
    }
  }
  return fallback
}

export class ApiError extends Error {
  constructor(message, status, data = null) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.data = data
  }
}

// Slow-server ("Waking up the server") detection for Render cold starts
const SLOW_REQUEST_MS = 3500
let activeTrackedRequests = 0
let serverWaking = false
let slowTimerId = null
let warmupSent = false

function emitSlowServer(nextState) {
  if (serverWaking === nextState) return
  serverWaking = nextState
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('teamflow:slow-server', { detail: { waking: nextState } })
    )
  }
}

export function isServerWaking() {
  return serverWaking
}

function beginSlowTracking() {
  activeTrackedRequests += 1
  if (activeTrackedRequests === 1 && !slowTimerId) {
    slowTimerId = setTimeout(() => {
      slowTimerId = null
      if (activeTrackedRequests > 0) {
        emitSlowServer(true)
      }
    }, SLOW_REQUEST_MS)
  }
}

function endSlowTracking() {
  activeTrackedRequests = Math.max(0, activeTrackedRequests - 1)
  if (activeTrackedRequests === 0) {
    if (slowTimerId) {
      clearTimeout(slowTimerId)
      slowTimerId = null
    }
    emitSlowServer(false)
  }
}

export function warmUpBackend() {
  if (warmupSent) return
  warmupSent = true
  try {
    const apiBase = getValidatedApiBase()
    fetch(`${apiBase}/api/health`, { method: 'GET', cache: 'no-store' }).catch(() => {})
  } catch {
    // Ignore when API base is unconfigured
  }
}

export async function apiRequest(path, options = {}) {
  const {
    method = 'GET',
    body,
    headers = {},
    auth = true,
    trackSlow = true,
  } = options

  const requestHeaders = { ...headers }
  const isFormData = body instanceof FormData

  if (!isFormData && body !== undefined && !requestHeaders['Content-Type']) {
    requestHeaders['Content-Type'] = 'application/json'
  }

  if (auth) {
    const token = getStoredToken()
    if (token) {
      requestHeaders.Authorization = `Bearer ${token}`
    }
  }

  const apiBase = getValidatedApiBase()
  const normalizedPath = path.startsWith('/') ? path : `/${path}`

  if (trackSlow) beginSlowTracking()
  let response
  try {
    response = await fetch(`${apiBase}${normalizedPath}`, {
      method,
      headers: requestHeaders,
      body:
        body === undefined
          ? undefined
          : isFormData
            ? body
            : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(
      import.meta.env.PROD
        ? 'Unable to reach the TeamFlow backend server. Please try again shortly.'
        : 'Unable to reach the TeamFlow server. Make sure the FastAPI backend is running on port 8000.',
      0
    )
  } finally {
    if (trackSlow) endSlowTracking()
  }

  const contentType = response.headers.get('content-type') || ''
  const data = contentType.includes('application/json')
    ? await response.json().catch(() => null)
    : await response.text().catch(() => '')

  if (!response.ok) {
    if (response.status === 401 && auth) {
      window.dispatchEvent(new CustomEvent('teamflow:unauthorized'))
    }
    if (response.status === 502 || response.status === 503 || response.status === 504) {
      throw new ApiError(
        import.meta.env.PROD
          ? 'The TeamFlow backend service is temporarily unavailable. Please try again in a moment.'
          : 'Cannot connect to the TeamFlow backend API on port 8000. Make sure FastAPI (uvicorn) is running.',
        response.status,
        data
      )
    }
    const message = extractErrorMessage(
      data,
      `Request failed (${response.status})`
    )
    throw new ApiError(message, response.status, data)
  }

  return data
}
