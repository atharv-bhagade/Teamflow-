import { apiRequest } from './api'
import { cachedGet, clearAllCache, dedupInFlight, invalidateCache } from './cache'

export async function deleteMyAccount() {
  await apiRequest('/api/users/me', {
    method: 'DELETE',
  })
  clearAllCache()
}

export async function updateMyProfile({ fullName, username, bio, jobTitle }) {
  const res = await apiRequest('/api/users/me', {
    method: 'PATCH',
    body: {
      full_name: fullName,
      username,
      bio,
      job_title: jobTitle,
    },
  })
  invalidateCache('profile:public:')
  return res
}

export async function uploadMyAvatar(file) {
  const formData = new FormData()
  formData.append('file', file)
  const res = await apiRequest('/api/users/me/avatar', {
    method: 'POST',
    body: formData,
  })
  invalidateCache('profile:public:')
  return res
}

export function searchUsers(query) {
  const qs = query ? `?q=${encodeURIComponent(query)}` : ''
  return apiRequest(`/api/users/search${qs}`)
}

export function fetchFriends() {
  return dedupInFlight('profile:friends', () => apiRequest('/api/friends'))
}

export function fetchFriendRequests() {
  return dedupInFlight('profile:friend-requests', () =>
    apiRequest('/api/friends/requests')
  )
}

export async function sendFriendRequest(receiverId) {
  const res = await apiRequest('/api/friends/requests', {
    method: 'POST',
    body: { receiver_id: receiverId },
  })
  invalidateCache(`profile:public:${receiverId}:`)
  return res
}

export async function acceptFriendRequest(requestId) {
  const res = await apiRequest(`/api/friends/requests/${requestId}/accept`, {
    method: 'POST',
  })
  invalidateCache('analytics:', 'profile:public:')
  return res
}

export async function rejectFriendRequest(requestId) {
  const res = await apiRequest(`/api/friends/requests/${requestId}/reject`, {
    method: 'POST',
  })
  invalidateCache('profile:public:')
  return res
}

export async function removeFriend(friendUserId) {
  const res = await apiRequest(`/api/friends/${friendUserId}`, {
    method: 'DELETE',
  })
  invalidateCache('analytics:', `profile:public:${friendUserId}:`)
  return res
}

export function fetchPersonalAnalytics(range = 'weekly', { force = false } = {}) {
  return cachedGet(
    `analytics:me:${range}`,
    () => apiRequest(`/api/analytics/me?range=${encodeURIComponent(range)}`),
    { ttlMs: 30000, force }
  )
}

export async function updateMyVisibility(settings) {
  const res = await apiRequest('/api/users/me/visibility', {
    method: 'PATCH',
    body: settings,
  })
  invalidateCache('profile:public:')
  return res
}

export function fetchPublicProfile(userId, range = 'weekly', { force = false } = {}) {
  return cachedGet(
    `profile:public:${userId}:${range}`,
    () => apiRequest(`/api/users/${userId}/profile?range=${encodeURIComponent(range)}`),
    { ttlMs: 30000, force }
  )
}

export function updateMyAppearance(settings) {
  return apiRequest('/api/users/me/appearance', {
    method: 'PATCH',
    body: settings,
  })
}

export function uploadBackgroundImage(file) {
  const formData = new FormData()
  formData.append('file', file)
  return apiRequest('/api/users/me/appearance/background', {
    method: 'POST',
    body: formData,
  })
}

// Always fetches fresh data (in-flight dedup only, no TTL cache)
export function fetchNotifications() {
  return dedupInFlight('notifications:list', () => apiRequest('/api/notifications'))
}

export function markNotificationsRead(notificationIds = null) {
  return apiRequest('/api/notifications/read', {
    method: 'POST',
    body: notificationIds ? { notification_ids: notificationIds } : undefined,
  })
}

export function fetchNotificationSettings() {
  return apiRequest('/api/users/me/notifications/settings')
}

export function updateMyNotificationSettings(settings) {
  return apiRequest('/api/users/me/notifications/settings', {
    method: 'PATCH',
    body: settings,
  })
}
