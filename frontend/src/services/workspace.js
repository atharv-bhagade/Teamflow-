import { apiRequest } from './api'
import { dedupInFlight, invalidateCache } from './cache'

// All workspace reads (submissions, chat, activity, tasks, transfers, contributions, blog)
// use in-flight deduplication ONLY — never TTL-cached — so live collaboration data is always fresh.

export function fetchTeamSubmissions(teamId, { mineOnly = false } = {}) {
  const qs = mineOnly ? '?mine_only=true' : ''
  return dedupInFlight(`workspace:submissions:${teamId}:${mineOnly}`, () =>
    apiRequest(`/api/teams/${teamId}/submissions${qs}`)
  )
}

export async function submitTeamWork(teamId, { title, description, attachment, attachments }) {
  const formData = new FormData()
  formData.append('title', title)
  formData.append('description', description)
  const fileList = Array.isArray(attachments)
    ? attachments
    : attachment
      ? [attachment]
      : []
  for (const f of fileList) {
    if (f) formData.append('attachments', f)
  }
  const res = await apiRequest(`/api/teams/${teamId}/submissions`, {
    method: 'POST',
    body: formData,
  })
  invalidateCache('analytics:')
  return res
}

export function addSubmissionAttachments(teamId, submissionId, files) {
  const formData = new FormData()
  for (const f of files) {
    if (f) formData.append('attachments', f)
  }
  return apiRequest(`/api/teams/${teamId}/submissions/${submissionId}/attachments`, {
    method: 'POST',
    body: formData,
  })
}

export function deleteSubmissionAttachment(teamId, submissionId, attachmentId) {
  return apiRequest(
    `/api/teams/${teamId}/submissions/${submissionId}/attachments/${attachmentId}`,
    { method: 'DELETE' }
  )
}

export async function deleteTeamSubmission(teamId, submissionId) {
  const res = await apiRequest(`/api/teams/${teamId}/submissions/${submissionId}`, {
    method: 'DELETE',
  })
  invalidateCache('analytics:')
  return res
}

export async function updateSubmissionStatus(teamId, submissionId, { status, reviewerNote }) {
  const res = await apiRequest(`/api/teams/${teamId}/submissions/${submissionId}`, {
    method: 'PATCH',
    body: {
      status,
      reviewer_note: reviewerNote ?? null,
    },
  })
  invalidateCache('analytics:')
  return res
}

export function fetchTeamMessages(teamId) {
  return dedupInFlight(`workspace:messages:${teamId}`, () =>
    apiRequest(`/api/teams/${teamId}/messages`)
  )
}

export async function sendTeamMessage(teamId, content) {
  const res = await apiRequest(`/api/teams/${teamId}/messages`, {
    method: 'POST',
    body: { content },
  })
  invalidateCache('analytics:')
  return res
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
  return dedupInFlight(`workspace:activity:${teamId}`, () =>
    apiRequest(`/api/teams/${teamId}/activity`)
  )
}

// Tasks (always fresh; in-flight deduplication only)
export function fetchTeamTasks(teamId, { taskType = '', status = '', mineOnly = false } = {}) {
  const params = new URLSearchParams()
  if (taskType) params.set('task_type', taskType)
  if (status) params.set('status', status)
  if (mineOnly) params.set('mine_only', 'true')
  const qs = params.toString() ? `?${params.toString()}` : ''
  return dedupInFlight(`workspace:tasks:${teamId}:${qs}`, () =>
    apiRequest(`/api/teams/${teamId}/tasks${qs}`)
  )
}

export function createTeamTask(teamId, payload) {
  return apiRequest(`/api/teams/${teamId}/tasks`, {
    method: 'POST',
    body: payload,
  })
}

export function updateTeamTask(teamId, taskId, payload) {
  return apiRequest(`/api/teams/${teamId}/tasks/${taskId}`, {
    method: 'PATCH',
    body: payload,
  })
}

export function claimFreeTask(teamId, taskId) {
  return apiRequest(`/api/teams/${teamId}/tasks/${taskId}/claim`, {
    method: 'POST',
  })
}

export function deleteTeamTask(teamId, taskId) {
  return apiRequest(`/api/teams/${teamId}/tasks/${taskId}`, {
    method: 'DELETE',
  })
}

// Task Transfers (always fresh; in-flight deduplication only)
export function requestTaskTransfer(teamId, taskId, payload) {
  return apiRequest(`/api/teams/${teamId}/tasks/${taskId}/transfer-requests`, {
    method: 'POST',
    body: payload,
  })
}

export function fetchTaskTransfers(teamId, { status = '' } = {}) {
  const qs = status ? `?status=${encodeURIComponent(status)}` : ''
  return dedupInFlight(`workspace:transfers:${teamId}:${qs}`, () =>
    apiRequest(`/api/teams/${teamId}/task-transfers${qs}`)
  )
}

export function approveTaskTransfer(teamId, requestId) {
  return apiRequest(`/api/teams/${teamId}/task-transfers/${requestId}/approve`, {
    method: 'POST',
  })
}

export function rejectTaskTransfer(teamId, requestId) {
  return apiRequest(`/api/teams/${teamId}/task-transfers/${requestId}/reject`, {
    method: 'POST',
  })
}

// Contributions
export function fetchTeamContributions(teamId, { userId = null } = {}) {
  const qs = userId ? `?user_id=${encodeURIComponent(userId)}` : ''
  return dedupInFlight(`workspace:contributions:${teamId}:${qs}`, () =>
    apiRequest(`/api/teams/${teamId}/contributions${qs}`)
  )
}

// Team Blog
export function fetchTeamBlog(teamId) {
  return dedupInFlight(`workspace:blog:${teamId}`, () =>
    apiRequest(`/api/teams/${teamId}/blog`)
  )
}

export function createTeamBlogPost(teamId, payload) {
  return apiRequest(`/api/teams/${teamId}/blog`, {
    method: 'POST',
    body: payload,
  })
}

export function updateTeamBlogPost(teamId, postId, payload) {
  return apiRequest(`/api/teams/${teamId}/blog/${postId}`, {
    method: 'PATCH',
    body: payload,
  })
}

export function deleteTeamBlogPost(teamId, postId) {
  return apiRequest(`/api/teams/${teamId}/blog/${postId}`, {
    method: 'DELETE',
  })
}
