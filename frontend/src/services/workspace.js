import { apiRequest } from './api'

export function fetchTeamSubmissions(teamId, { mineOnly = false } = {}) {
  const qs = mineOnly ? '?mine_only=true' : ''
  return apiRequest(`/api/teams/${teamId}/submissions${qs}`)
}

export function submitTeamWork(teamId, { title, description, attachment }) {
  const formData = new FormData()
  formData.append('title', title)
  formData.append('description', description)
  if (attachment) {
    formData.append('attachment', attachment)
  }
  return apiRequest(`/api/teams/${teamId}/submissions`, {
    method: 'POST',
    body: formData,
  })
}

export function updateSubmissionStatus(teamId, submissionId, { status, reviewerNote }) {
  return apiRequest(`/api/teams/${teamId}/submissions/${submissionId}`, {
    method: 'PATCH',
    body: {
      status,
      reviewer_note: reviewerNote ?? null,
    },
  })
}

export function fetchTeamMessages(teamId) {
  return apiRequest(`/api/teams/${teamId}/messages`)
}

export function sendTeamMessage(teamId, content) {
  return apiRequest(`/api/teams/${teamId}/messages`, {
    method: 'POST',
    body: { content },
  })
}

export function togglePinMessage(teamId, messageId, isPinned) {
  return apiRequest(`/api/teams/${teamId}/messages/${messageId}/pin`, {
    method: 'PATCH',
    body: { is_pinned: isPinned },
  })
}

export function editTeamMessage(teamId, messageId, content) {
  return apiRequest(`/api/teams/${teamId}/messages/${messageId}`, {
    method: 'PATCH',
    body: { content },
  })
}

export function unsendTeamMessage(teamId, messageId) {
  return apiRequest(`/api/teams/${teamId}/messages/${messageId}/unsend`, {
    method: 'POST',
  })
}

export function deleteTeamMessage(teamId, messageId) {
  return apiRequest(`/api/teams/${teamId}/messages/${messageId}`, {
    method: 'DELETE',
  })
}

export function fetchTeamActivity(teamId) {
  return apiRequest(`/api/teams/${teamId}/activity`)
}
