import { apiRequest } from './api'

export function registerAccount({ fullName, username, email, password }) {
  return apiRequest('/api/auth/register', {
    method: 'POST',
    auth: false,
    body: {
      full_name: fullName.trim(),
      username: username.trim().toLowerCase(),
      email: email.trim().toLowerCase(),
      password,
    },
  })
}

export function loginAccount({ identifier, password }) {
  return apiRequest('/api/auth/login', {
    method: 'POST',
    auth: false,
    body: {
      identifier: identifier.trim(),
      password,
    },
  })
}

export function fetchCurrentUser() {
  return apiRequest('/api/auth/me')
}
