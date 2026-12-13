import { apiRequest } from './api'

export function fetchMyTeams() {
  return apiRequest('/api/teams')
}

export function fetchTeamDetail(teamId) {
  return apiRequest(`/api/teams/${teamId}`)
}

export function createTeam({ name, description }) {
  return apiRequest('/api/teams', {
    method: 'POST',
    body: { name, description },
  })
}

export function updateTeam(teamId, { name, description }) {
  return apiRequest(`/api/teams/${teamId}`, {
    method: 'PATCH',
    body: { name, description },
  })
}

export function deleteTeam(teamId) {
  return apiRequest(`/api/teams/${teamId}`, {
    method: 'DELETE',
  })
}

export function joinTeamByCode(inviteCode) {
  return apiRequest('/api/teams/join', {
    method: 'POST',
    body: { invite_code: inviteCode },
  })
}

export function sendTeamInvitation(teamId, identifier) {
  return apiRequest(`/api/teams/${teamId}/invitations`, {
    method: 'POST',
    body: { identifier },
  })
}

export function fetchTeamInvitations(teamId) {
  return apiRequest(`/api/teams/${teamId}/invitations`)
}

export function cancelTeamInvitation(invitationId) {
  return apiRequest(`/api/invitations/${invitationId}`, {
    method: 'DELETE',
  })
}

export function fetchPendingInvitations() {
  return apiRequest('/api/invitations/pending')
}

export function acceptInvitation(invitationId) {
  return apiRequest(`/api/invitations/${invitationId}/accept`, {
    method: 'POST',
  })
}

export function rejectInvitation(invitationId) {
  return apiRequest(`/api/invitations/${invitationId}/reject`, {
    method: 'POST',
  })
}

export function updateMemberRole(teamId, userId, role) {
  return apiRequest(`/api/teams/${teamId}/members/${userId}`, {
    method: 'PATCH',
    body: { role },
  })
}

export function removeTeamMember(teamId, userId) {
  return apiRequest(`/api/teams/${teamId}/members/${userId}`, {
    method: 'DELETE',
  })
}

export function transferTeamOwnership(teamId, newOwnerId) {
  return apiRequest(`/api/teams/${teamId}/transfer-ownership`, {
    method: 'POST',
    body: { new_owner_id: Number(newOwnerId) },
  })
}

export function fetchBackupRecommendations() {
  return apiRequest('/api/teams/backup-recommendations')
}

export function dismissBackupRecommendation(teamId) {
  return apiRequest(`/api/teams/${teamId}/backup-recommendation/dismiss`, {
    method: 'POST',
  })
}

export function updateTeamSuccession(teamId, payload) {
  return apiRequest(`/api/teams/${teamId}/succession`, {
    method: 'PATCH',
    body: payload,
  })
}

export function fetchLeadershipHistory(teamId) {
  return apiRequest(`/api/teams/${teamId}/leadership-history`)
}

export function recoverTeamLeadership(teamId, newOwnerId = null) {
  return apiRequest(`/api/teams/${teamId}/recover-leadership`, {
    method: 'POST',
    body: { new_owner_id: newOwnerId ? Number(newOwnerId) : null },
  })
}
