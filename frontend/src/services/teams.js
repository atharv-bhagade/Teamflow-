import { apiRequest } from './api'
import { cachedGet, dedupInFlight, deleteSnapshot, invalidateCache } from './cache'

export function fetchMyTeams({ force = false } = {}) {
  return cachedGet('teams:list', () => apiRequest('/api/teams'), {
    ttlMs: 30000,
    force,
  })
}

export function fetchTeamDetail(teamId) {
  return dedupInFlight(`teams:detail:${teamId}`, () =>
    apiRequest(`/api/teams/${teamId}`)
  )
}

export async function createTeam({ name, description }) {
  const res = await apiRequest('/api/teams', {
    method: 'POST',
    body: { name, description },
  })
  invalidateCache('teams:', 'analytics:')
  return res
}

export async function updateTeam(teamId, payload) {
  const res = await apiRequest(`/api/teams/${teamId}`, {
    method: 'PATCH',
    body: payload,
  })
  invalidateCache('teams:')
  return res
}

export async function deleteTeam(teamId) {
  const res = await apiRequest(`/api/teams/${teamId}`, {
    method: 'DELETE',
  })
  invalidateCache('teams:', 'analytics:')
  deleteSnapshot('teams:', `workspace:${teamId}`, `tasks:${teamId}`, `contrib:${teamId}`, `blog:${teamId}`)
  return res
}

export async function leaveTeam(teamId) {
  const res = await apiRequest(`/api/teams/${teamId}/leave`, {
    method: 'POST',
  })
  invalidateCache('teams:', 'analytics:')
  deleteSnapshot('teams:', `workspace:${teamId}`, `tasks:${teamId}`, `contrib:${teamId}`, `blog:${teamId}`)
  return res
}

export async function joinTeamByCode(inviteCode) {
  const res = await apiRequest('/api/teams/join', {
    method: 'POST',
    body: { invite_code: inviteCode },
  })
  invalidateCache('teams:', 'analytics:')
  return res
}

export function sendTeamInvitation(teamId, identifier) {
  return apiRequest(`/api/teams/${teamId}/invitations`, {
    method: 'POST',
    body: { identifier },
  })
}

export function fetchTeamInvitations(teamId) {
  return dedupInFlight(`teams:invites:${teamId}`, () =>
    apiRequest(`/api/teams/${teamId}/invitations`)
  )
}

export function cancelTeamInvitation(invitationId) {
  return apiRequest(`/api/invitations/${invitationId}`, {
    method: 'DELETE',
  })
}

export function fetchPendingInvitations() {
  return dedupInFlight('invitations:pending', () =>
    apiRequest('/api/invitations/pending')
  )
}

export async function acceptInvitation(invitationId) {
  const res = await apiRequest(`/api/invitations/${invitationId}/accept`, {
    method: 'POST',
  })
  invalidateCache('teams:', 'analytics:')
  return res
}

export function rejectInvitation(invitationId) {
  return apiRequest(`/api/invitations/${invitationId}/reject`, {
    method: 'POST',
  })
}

export async function updateMemberRole(teamId, userId, role) {
  const res = await apiRequest(`/api/teams/${teamId}/members/${userId}`, {
    method: 'PATCH',
    body: { role },
  })
  invalidateCache('teams:')
  return res
}

export async function removeTeamMember(teamId, userId) {
  const res = await apiRequest(`/api/teams/${teamId}/members/${userId}`, {
    method: 'DELETE',
  })
  invalidateCache('teams:')
  return res
}

export async function transferTeamOwnership(teamId, newOwnerId) {
  const res = await apiRequest(`/api/teams/${teamId}/transfer-ownership`, {
    method: 'POST',
    body: { new_owner_id: Number(newOwnerId) },
  })
  invalidateCache('teams:', 'analytics:')
  return res
}

// Always fetches fresh data (in-flight dedup only, no TTL cache)
export function fetchBackupRecommendations() {
  return dedupInFlight('teams:backup-recommendations', () =>
    apiRequest('/api/teams/backup-recommendations')
  )
}

export function dismissBackupRecommendation(teamId) {
  return apiRequest(`/api/teams/${teamId}/backup-recommendation/dismiss`, {
    method: 'POST',
  })
}

export async function updateTeamSuccession(teamId, payload) {
  const res = await apiRequest(`/api/teams/${teamId}/succession`, {
    method: 'PATCH',
    body: payload,
  })
  invalidateCache('teams:')
  return res
}

export function fetchLeadershipHistory(teamId) {
  return dedupInFlight(`teams:history:${teamId}`, () =>
    apiRequest(`/api/teams/${teamId}/leadership-history`)
  )
}

export async function recoverTeamLeadership(teamId, newOwnerId = null) {
  const res = await apiRequest(`/api/teams/${teamId}/recover-leadership`, {
    method: 'POST',
    body: { new_owner_id: newOwnerId ? Number(newOwnerId) : null },
  })
  invalidateCache('teams:', 'analytics:')
  return res
}
