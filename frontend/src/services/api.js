export const TOKEN_STORAGE_KEY = 'teamflow_access_token'

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '')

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
  return `${API_BASE}${path.startsWith('/') ? path : `/${path}`}`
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

export async function apiRequest(path, options = {}) {
  const {
    method = 'GET',
    body,
    headers = {},
    auth = true,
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

  let response
  try {
    response = await fetch(`${API_BASE}${path}`, {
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
      'Unable to reach the TeamFlow server. Make sure the FastAPI backend is running on port 8000.',
      0
    )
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
        'Cannot connect to the TeamFlow backend API on port 8000. Make sure FastAPI (uvicorn) is running.',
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
