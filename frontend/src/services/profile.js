import { apiRequest } from './api'

export function updateMyProfile({ fullName, username, bio, jobTitle }) {
  return apiRequest('/api/users/me', {
    method: 'PATCH',
    body: {
      full_name: fullName,
      username,
      bio,
      job_title: jobTitle,
    },
  })
}

export function uploadMyAvatar(file) {
  const formData = new FormData()
  formData.append('file', file)
  return apiRequest('/api/users/me/avatar', {
    method: 'POST',
    body: formData,
  })
}

export function searchUsers(query) {
  const qs = query ? `?q=${encodeURIComponent(query)}` : ''
  return apiRequest(`/api/users/search${qs}`)
}

export function fetchFriends() {
  return apiRequest('/api/friends')
}

export function fetchFriendRequests() {
  return apiRequest('/api/friends/requests')
}

export function sendFriendRequest(receiverId) {
  return apiRequest('/api/friends/requests', {
    method: 'POST',
    body: { receiver_id: receiverId },
  })
}

export function acceptFriendRequest(requestId) {
  return apiRequest(`/api/friends/requests/${requestId}/accept`, {
    method: 'POST',
  })
}

export function rejectFriendRequest(requestId) {
  return apiRequest(`/api/friends/requests/${requestId}/reject`, {
    method: 'POST',
  })
}

export function removeFriend(friendUserId) {
  return apiRequest(`/api/friends/${friendUserId}`, {
    method: 'DELETE',
  })
}

export function fetchPersonalAnalytics(range = 'weekly') {
  return apiRequest(`/api/analytics/me?range=${encodeURIComponent(range)}`)
}

export function updateMyVisibility(settings) {
  return apiRequest('/api/users/me/visibility', {
    method: 'PATCH',
    body: settings,
  })
}

export function fetchPublicProfile(userId, range = 'weekly') {
  return apiRequest(`/api/users/${userId}/profile?range=${encodeURIComponent(range)}`)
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

export function fetchNotifications() {
  return apiRequest('/api/notifications')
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
