import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import { Avatar } from '../../components/Avatar'
import { ButtonSpinner, ErrorState } from '../../components/Feedback/Feedback'
import {
  BlogTabSkeleton,
  ContributionsTabSkeleton,
  DelayedFallback,
  TasksTabSkeleton,
  WorkspaceBodySkeleton,
  WorkspacePageSkeleton,
  useDelayedLoading,
} from '../../components/Skeleton/Skeleton'
import { useAuth } from '../../context/AuthContext'
import { resolveAssetUrl } from '../../services/api'
import { getSnapshot, setSnapshot } from '../../services/cache'
import {
  deleteTeam,
  fetchMyTeams,
  fetchTeamDetail,
  leaveTeam,
  recoverTeamLeadership,
} from '../../services/teams'
import {
  addSubmissionAttachments,
  deleteSubmissionAttachment,
  deleteTeamMessage,
  editTeamMessage,
  fetchTeamActivity,
  fetchTeamMessages,
  fetchTeamSubmissions,
  sendTeamMessage,
  submitTeamWork,
  togglePinMessage,
  unsendTeamMessage,
  updateSubmissionStatus,
} from '../../services/workspace'
import './WorkspacePage.css'

const BlogTab = lazy(() =>
  import('../../components/Workspace/BlogTab').then((m) => ({ default: m.BlogTab }))
)
const ContributionsTab = lazy(() =>
  import('../../components/Workspace/ContributionsTab').then((m) => ({
    default: m.ContributionsTab,
  }))
)
const TasksTab = lazy(() =>
  import('../../components/Workspace/TasksTab').then((m) => ({ default: m.TasksTab }))
)

const EDIT_WINDOW_MS = 5 * 60 * 1000

function isWithinEditWindow(isoString, nowMs) {
  if (!isoString) return false
  const createdMs = new Date(isoString).getTime()
  if (Number.isNaN(createdMs)) return false
  return nowMs - createdMs <= EDIT_WINDOW_MS
}

function formatDateTime(isoString) {
  if (!isoString) return ''
  const date = new Date(isoString)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function WorkspacePage({
  selectedTeamId,
  onSelectTeamId,
  onGoToTeams,
  onViewProfile,
}) {
  const { user } = useAuth()
  const initialTeamsSnap = getSnapshot('workspace:teams')
  const initialActiveId = selectedTeamId || initialTeamsSnap?.[0]?.id || null
  const initialTeamSnap = initialActiveId
    ? getSnapshot(`workspace:team:${initialActiveId}`)
    : null

  const [teams, setTeams] = useState(() => initialTeamsSnap || [])
  const [teamDetail, setTeamDetail] = useState(() => initialTeamSnap?.detail || null)
  const [submissions, setSubmissions] = useState(() => initialTeamSnap?.subs || [])
  const [messages, setMessages] = useState(() => initialTeamSnap?.msgs || [])
  const [activity, setActivity] = useState(() => initialTeamSnap?.acts || [])

  const [loadingTeams, setLoadingTeams] = useState(() => !initialTeamsSnap)
  const [loadingWorkspace, setLoadingWorkspace] = useState(false)
  const [teamsError, setTeamsError] = useState('')
  const [workspaceError, setWorkspaceError] = useState('')
  const [refreshingChat, setRefreshingChat] = useState(false)
  const [recovering, setRecovering] = useState(false)
  const [teamActionBusy, setTeamActionBusy] = useState('')
  const [busySubId, setBusySubId] = useState(null)
  const [feedback, setFeedback] = useState({ type: '', message: '' })
  const [activeSubTab, setActiveSubTab] = useState('overview') // overview | tasks | contributions | blog

  const handleSubTabFeedback = useCallback((type, message) => {
    setFeedback({ type, message })
  }, [])

  // Work submission state
  const [workTitle, setWorkTitle] = useState('')
  const [workDesc, setWorkDesc] = useState('')
  const [workFiles, setWorkFiles] = useState([])
  const [submittingWork, setSubmittingWork] = useState(false)
  const [showMineOnly, setShowMineOnly] = useState(false)
  const fileInputRef = useRef(null)

  // Chat state
  const [messageText, setMessageText] = useState('')
  const [sendingMsg, setSendingMsg] = useState(false)
  const [busyMsgId, setBusyMsgId] = useState(null)
  const [openMenuMsgId, setOpenMenuMsgId] = useState(null)
  const [editingMsgId, setEditingMsgId] = useState(null)
  const [editingText, setEditingText] = useState('')
  const [nowTick, setNowTick] = useState(() => Date.now())
  const chatEndRef = useRef(null)
  const messageRefs = useRef({})

  const activeTeamId = selectedTeamId || teams[0]?.id || null
  const showTeamsSkeleton = useDelayedLoading(loadingTeams)
  const isWaitingForTeam =
    Boolean(activeTeamId) &&
    (loadingWorkspace || !teamDetail || teamDetail.id !== activeTeamId)
  const showBodySkeleton = useDelayedLoading(isWaitingForTeam)
  const showMineOnlyRef = useRef(showMineOnly)
  const selectedTeamIdRef = useRef(selectedTeamId)

  useEffect(() => {
    showMineOnlyRef.current = showMineOnly
  }, [showMineOnly])

  useEffect(() => {
    selectedTeamIdRef.current = selectedTeamId
  }, [selectedTeamId])

  const loadTeamsList = useCallback(
    async ({ force = false, showSkeleton = false } = {}) => {
      if (showSkeleton) setLoadingTeams(true)
      setTeamsError('')
      try {
        const list = await fetchMyTeams({ force })
        setTeams(list)
        setSnapshot('workspace:teams', list)
        if (!selectedTeamIdRef.current && list.length > 0) {
          onSelectTeamId(list[0].id)
        }
      } catch (error) {
        const msg = error.message || 'Could not load teams.'
        setTeamsError(msg)
        setFeedback({ type: 'error', message: msg })
      } finally {
        setLoadingTeams(false)
      }
    },
    [onSelectTeamId]
  )

  // Fetch team list once on mount (reuses shared cache; never re-fetches on team switch)
  useEffect(() => {
    let active = true
    fetchMyTeams()
      .then((list) => {
        if (!active) return
        setTeams(list)
        setSnapshot('workspace:teams', list)
        setTeamsError('')
        if (!selectedTeamIdRef.current && list.length > 0) {
          onSelectTeamId(list[0].id)
        }
      })
      .catch((error) => {
        if (active) {
          const msg = error.message || 'Could not load teams.'
          setTeamsError(msg)
        }
      })
      .finally(() => {
        if (active) setLoadingTeams(false)
      })
    return () => {
      active = false
    }
  }, [onSelectTeamId])

  const loadWorkspaceData = useCallback(async (teamId, { silent = false } = {}) => {
    if (!teamId) {
      setTeamDetail(null)
      return
    }
    if (!silent) {
      setLoadingWorkspace(true)
      setWorkspaceError('')
    }
    try {
      const [detail, subs, msgs, acts] = await Promise.all([
        fetchTeamDetail(teamId),
        fetchTeamSubmissions(teamId, { mineOnly: showMineOnlyRef.current }),
        fetchTeamMessages(teamId),
        fetchTeamActivity(teamId),
      ])
      setTeamDetail(detail)
      setSubmissions(subs)
      setMessages(msgs)
      setActivity(acts)
      setSnapshot(`workspace:team:${teamId}`, { detail, subs, msgs, acts })
      setWorkspaceError('')
    } catch (error) {
      if (!silent) {
        const msg = error.message || 'Could not load team workspace.'
        setWorkspaceError(msg)
        setFeedback({ type: 'error', message: msg })
      }
    } finally {
      if (!silent) setLoadingWorkspace(false)
    }
  }, [])

  // Load workspace data when switching teams
  useEffect(() => {
    if (!activeTeamId) return undefined
    let active = true
    Promise.all([
      fetchTeamDetail(activeTeamId),
      fetchTeamSubmissions(activeTeamId, { mineOnly: showMineOnlyRef.current }),
      fetchTeamMessages(activeTeamId),
      fetchTeamActivity(activeTeamId),
    ])
      .then(([detail, subs, msgs, acts]) => {
        if (!active) return
        setTeamDetail(detail)
        setSubmissions(subs)
        setMessages(msgs)
        setActivity(acts)
        setSnapshot(`workspace:team:${activeTeamId}`, { detail, subs, msgs, acts })
        setWorkspaceError('')
      })
      .catch((error) => {
        if (active) {
          const msg = error.message || 'Could not load team workspace.'
          setWorkspaceError(msg)
        }
      })
      .finally(() => {
        if (active) setLoadingWorkspace(false)
      })
    return () => {
      active = false
    }
  }, [activeTeamId])

  // Toggling "All Team / Mine" ONLY re-fetches submissions (never detail, chat, or activity)
  const initialFilterTeamRef = useRef(null)
  useEffect(() => {
    if (!activeTeamId) return undefined
    if (initialFilterTeamRef.current !== activeTeamId) {
      initialFilterTeamRef.current = activeTeamId
      return undefined
    }
    let active = true
    fetchTeamSubmissions(activeTeamId, { mineOnly: showMineOnly })
      .then((subs) => {
        if (active) setSubmissions(subs)
      })
      .catch((error) => {
        if (active) {
          setFeedback({
            type: 'error',
            message: error.message || 'Could not filter work submissions.',
          })
        }
      })
    return () => {
      active = false
    }
  }, [activeTeamId, showMineOnly])

  // Poll fresh overview data every 10s ONLY when on Overview sub-tab & tab is visible;
  // immediately refresh fresh data when a hidden tab becomes visible again.
  useEffect(() => {
    if (!activeTeamId) return undefined
    const timer = setInterval(() => {
      if (activeSubTab === 'overview' && document.visibilityState === 'visible') {
        loadWorkspaceData(activeTeamId, { silent: true })
      }
    }, 10000)

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        loadWorkspaceData(activeTeamId, { silent: true })
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange)

    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [activeTeamId, activeSubTab, loadWorkspaceData])

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [messages.length])

  // Refresh clock every 30s so the 5-minute Edit button expires cleanly
  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 30000)
    return () => clearInterval(id)
  }, [])

  // Close open message three-dot menu on outside click or Escape
  useEffect(() => {
    if (openMenuMsgId === null) return undefined
    const handleOutside = (event) => {
      if (!event.target.closest('.chat-menu-wrap')) {
        setOpenMenuMsgId(null)
      }
    }
    const handleKey = (event) => {
      if (event.key === 'Escape') setOpenMenuMsgId(null)
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleKey)
    }
  }, [openMenuMsgId])

  const handleSubmitWork = async (event) => {
    event.preventDefault()
    if (!activeTeamId) return
    if (workTitle.trim().length < 2 || workDesc.trim().length < 2) {
      setFeedback({
        type: 'error',
        message: 'Please provide both a work title and a description.',
      })
      return
    }
    setSubmittingWork(true)
    setFeedback({ type: '', message: '' })
    try {
      await submitTeamWork(activeTeamId, {
        title: workTitle.trim(),
        description: workDesc.trim(),
        attachments: workFiles,
      })
      setWorkTitle('')
      setWorkDesc('')
      setWorkFiles([])
      if (fileInputRef.current) fileInputRef.current.value = ''
      setFeedback({ type: 'success', message: 'Work submitted to your team workspace!' })
      await loadWorkspaceData(activeTeamId, { silent: true })
    } catch (error) {
      setFeedback({ type: 'error', message: error.message })
    } finally {
      setSubmittingWork(false)
    }
  }

  const handleAppendAttachments = async (submissionId, fileList) => {
    const files = Array.from(fileList || [])
    if (!activeTeamId || files.length === 0) return
    try {
      const updated = await addSubmissionAttachments(activeTeamId, submissionId, files)
      setSubmissions((prev) => prev.map((s) => (s.id === updated.id ? updated : s)))
      setFeedback({ type: 'success', message: `Added ${files.length} attachment(s).` })
    } catch (error) {
      setFeedback({ type: 'error', message: error.message })
    }
  }

  const handleRemoveAttachment = async (submissionId, attachmentId, fileName) => {
    if (!activeTeamId) return
    if (!window.confirm(`Remove attachment "${fileName}"?`)) return
    try {
      const updated = await deleteSubmissionAttachment(activeTeamId, submissionId, attachmentId)
      setSubmissions((prev) => prev.map((s) => (s.id === updated.id ? updated : s)))
      setFeedback({ type: 'success', message: `Removed attachment "${fileName}".` })
    } catch (error) {
      setFeedback({ type: 'error', message: error.message })
    }
  }

  const handleStatusChange = async (submissionId, nextStatus) => {
    if (!activeTeamId) return
    setBusySubId(submissionId)
    try {
      await updateSubmissionStatus(activeTeamId, submissionId, {
        status: nextStatus,
      })
      setFeedback({
        type: 'success',
        message: `Submission status updated to ${nextStatus}.`,
      })
      await loadWorkspaceData(activeTeamId, { silent: true })
    } catch (error) {
      setFeedback({ type: 'error', message: error.message })
    } finally {
      setBusySubId(null)
    }
  }

  const handleSendMessage = async (event) => {
    event.preventDefault()
    if (!activeTeamId || !messageText.trim()) return
    setSendingMsg(true)
    try {
      const created = await sendTeamMessage(activeTeamId, messageText.trim())
      setMessageText('')
      setMessages((prev) => [...prev, created])
    } catch (error) {
      setFeedback({ type: 'error', message: error.message })
    } finally {
      setSendingMsg(false)
    }
  }

  const handleTogglePinMessage = async (msg) => {
    if (!activeTeamId || busyMsgId === msg.id || msg.is_unsent) return
    setBusyMsgId(msg.id)
    try {
      const updated = await togglePinMessage(activeTeamId, msg.id, !msg.is_pinned)
      setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)))
    } catch (error) {
      setFeedback({ type: 'error', message: error.message })
    } finally {
      setBusyMsgId(null)
    }
  }

  const handleStartEdit = (msg) => {
    setEditingMsgId(msg.id)
    setEditingText(msg.content)
  }

  const handleSaveEdit = async (event, messageId) => {
    event.preventDefault()
    if (!activeTeamId || !editingText.trim()) return
    setBusyMsgId(messageId)
    try {
      const updated = await editTeamMessage(activeTeamId, messageId, editingText.trim())
      setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)))
      setEditingMsgId(null)
      setEditingText('')
    } catch (error) {
      setFeedback({ type: 'error', message: error.message })
    } finally {
      setBusyMsgId(null)
    }
  }

  const handleUnsendMessage = async (msg) => {
    if (!activeTeamId || busyMsgId === msg.id) return
    if (!window.confirm('Unsend this message for everyone in the team?')) return
    setBusyMsgId(msg.id)
    try {
      const updated = await unsendTeamMessage(activeTeamId, msg.id)
      setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)))
      if (editingMsgId === msg.id) {
        setEditingMsgId(null)
        setEditingText('')
      }
    } catch (error) {
      setFeedback({ type: 'error', message: error.message })
    } finally {
      setBusyMsgId(null)
    }
  }

  const handleDeleteMessage = async (msg) => {
    if (!activeTeamId || busyMsgId === msg.id) return
    if (!window.confirm('Permanently delete this message from the chat?')) return
    setBusyMsgId(msg.id)
    try {
      await deleteTeamMessage(activeTeamId, msg.id)
      setMessages((prev) => prev.filter((m) => m.id !== msg.id))
      if (editingMsgId === msg.id) {
        setEditingMsgId(null)
        setEditingText('')
      }
    } catch (error) {
      setFeedback({ type: 'error', message: error.message })
    } finally {
      setBusyMsgId(null)
    }
  }

  const scrollToMessage = (messageId) => {
    messageRefs.current[messageId]?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    })
  }

  const handleRecoverLeadership = async () => {
    if (!teamDetail) return
    const confirmed = window.confirm(
      `Execute authorized leadership recovery for "${teamDetail.name}" and become the new team leader?`
    )
    if (!confirmed) return
    setRecovering(true)
    try {
      await recoverTeamLeadership(teamDetail.id, user?.id)
      setFeedback({ type: 'success', message: 'Leadership recovered successfully.' })
      await loadWorkspaceData(teamDetail.id, { silent: true })
    } catch (error) {
      setFeedback({ type: 'error', message: error.message })
    } finally {
      setRecovering(false)
    }
  }

  const handleLeaveCurrentTeam = async () => {
    if (!teamDetail) return
    const confirmed = window.confirm(
      `Leave "${teamDetail.name}"? You will lose access to its workspace, chat, and tasks unless invited again.`
    )
    if (!confirmed) return
    setTeamActionBusy('leave')
    try {
      await leaveTeam(teamDetail.id)
      const remaining = teams.filter((t) => t.id !== teamDetail.id)
      setTeams(remaining)
      setSnapshot('workspace:teams', remaining)
      setTeamDetail(null)
      onSelectTeamId(remaining[0]?.id ?? null)
      setFeedback({ type: 'success', message: `You left "${teamDetail.name}".` })
    } catch (error) {
      setFeedback({ type: 'error', message: error.message })
    } finally {
      setTeamActionBusy('')
    }
  }

  const handleDeleteCurrentTeam = async () => {
    if (!teamDetail) return
    const confirmed = window.confirm(
      `Permanently delete "${teamDetail.name}" along with its messages, tasks, and work submissions?`
    )
    if (!confirmed) return
    setTeamActionBusy('delete')
    try {
      await deleteTeam(teamDetail.id)
      const remaining = teams.filter((t) => t.id !== teamDetail.id)
      setTeams(remaining)
      setSnapshot('workspace:teams', remaining)
      setTeamDetail(null)
      onSelectTeamId(remaining[0]?.id ?? null)
      setFeedback({ type: 'success', message: `Deleted "${teamDetail.name}".` })
    } catch (error) {
      setFeedback({ type: 'error', message: error.message })
    } finally {
      setTeamActionBusy('')
    }
  }

  const handleManualRefreshChat = async () => {
    if (!activeTeamId) return
    setRefreshingChat(true)
    try {
      await loadWorkspaceData(activeTeamId, { silent: true })
    } finally {
      setRefreshingChat(false)
    }
  }

  const pinnedMessages = messages.filter((m) => m.is_pinned && !m.is_unsent)

  if (loadingTeams) {
    return showTeamsSkeleton ? <WorkspacePageSkeleton /> : null
  }

  if (teamsError && teams.length === 0) {
    return (
      <div className="workspace-page">
        <div className="tf-page-head">
          <div>
            <h1 className="tf-page-title">Team Workspace</h1>
            <p className="tf-page-subtitle">
              Collaborate on work submissions, chat with teammates, and track team activity.
            </p>
          </div>
        </div>
        <div className="tf-card">
          <ErrorState
            title="Could not load workspace"
            message={teamsError}
            onRetry={() => loadTeamsList({ force: true, showSkeleton: true })}
          />
        </div>
      </div>
    )
  }

  if (teams.length === 0) {
    return (
      <div className="workspace-page">
        <div className="tf-page-head">
          <div>
            <h1 className="tf-page-title">Team Workspace</h1>
            <p className="tf-page-subtitle">
              Collaborate on work submissions, chat with teammates, and track team activity.
            </p>
          </div>
        </div>
        <div className="tf-card">
          <div className="tf-empty">
            <strong>You haven&apos;t joined any teams yet</strong>
            <p style={{ margin: '6px 0 16px' }}>
              Create a new team or join one with an invite code to open your workspace.
            </p>
            <button
              type="button"
              className="tf-btn tf-btn--primary"
              onClick={onGoToTeams}
            >
              Go to Teams
            </button>
          </div>
        </div>
      </div>
    )
  }

  const canReview =
    teamDetail?.my_role === 'owner' || teamDetail?.my_role === 'manager'

  return (
    <div className="workspace-page">
      <div className="tf-page-head">
        <div>
          <h1 className="tf-page-title">Team Workspace</h1>
          <p className="tf-page-subtitle">
            Submit completed work, chat with members, and follow real-time team activity.
          </p>
        </div>

        <div className="workspace-switcher">
          <label htmlFor="workspace-team-select" className="workspace-switcher-label">
            Active Team
          </label>
          <select
            id="workspace-team-select"
            className="tf-select workspace-team-select"
            value={activeTeamId || ''}
            onChange={(e) => onSelectTeamId(Number(e.target.value))}
          >
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.member_count})
              </option>
            ))}
          </select>
        </div>
      </div>

      {feedback.message && (
        <div className={`tf-alert tf-alert--${feedback.type}`} role="status">
          {feedback.message}
        </div>
      )}

      {workspaceError && (!teamDetail || teamDetail.id !== activeTeamId) ? (
        <div className="tf-card">
          <ErrorState
            title="Could not open team workspace"
            message={workspaceError}
            onRetry={() => loadWorkspaceData(activeTeamId)}
            retrying={loadingWorkspace}
          />
        </div>
      ) : isWaitingForTeam ? (
        showBodySkeleton ? <WorkspaceBodySkeleton /> : null
      ) : (
        <>
          {/* A. Team Information Banner */}
          <section className="tf-card workspace-info-card">
            <div className="workspace-info-top">
              <div>
                <div className="workspace-info-title-row">
                  <h2>{teamDetail.name}</h2>
                  <span className={`tf-badge tf-badge--${teamDetail.my_role}`}>
                    {teamDetail.my_role}
                  </span>
                </div>
                <p className="workspace-info-desc">
                  {teamDetail.description || 'No team description added yet.'}
                </p>
              </div>
              <div className="workspace-info-meta">
                <span>
                  Owner: <strong>{teamDetail.owner.full_name}</strong>
                </span>
                {teamDetail.backup_leader && (
                  <span>
                    Backup Leader: <strong>{teamDetail.backup_leader.full_name}</strong>
                  </span>
                )}
                <span>
                  Code: <code>{teamDetail.invite_code}</code>
                </span>
                <div style={{ marginTop: 6 }}>
                  {teamDetail.my_role === 'owner' ? (
                    <button
                      type="button"
                      className="tf-btn tf-btn--danger tf-btn--sm"
                      disabled={Boolean(teamActionBusy)}
                      onClick={handleDeleteCurrentTeam}
                    >
                      {teamActionBusy === 'delete' && <ButtonSpinner />}
                      <span>{teamActionBusy === 'delete' ? 'Deleting...' : 'Delete Team'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="tf-btn tf-btn--danger tf-btn--sm"
                      disabled={Boolean(teamActionBusy)}
                      onClick={handleLeaveCurrentTeam}
                    >
                      {teamActionBusy === 'leave' && <ButtonSpinner />}
                      <span>{teamActionBusy === 'leave' ? 'Leaving...' : 'Leave Team'}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {teamDetail.needs_leadership_recovery && (
              <div className="tf-recovery-banner">
                <div>
                  <strong>
                    Leader inactive for {teamDetail.inactivity_days}+ days — Recovery Required
                  </strong>
                  <span>
                    No backup leader was selected. An authorized manager (or senior member) must recover leadership.
                  </span>
                </div>
                {teamDetail.can_recover_leadership && (
                  <button
                    type="button"
                    className="tf-btn tf-btn--primary tf-btn--sm"
                    disabled={recovering}
                    onClick={handleRecoverLeadership}
                  >
                    {recovering && <ButtonSpinner />}
                    <span>{recovering ? 'Recovering...' : 'Recover Leadership'}</span>
                  </button>
                )}
              </div>
            )}

            <div className="workspace-members-strip">
              <span className="workspace-strip-label">
                Members ({teamDetail.member_count})
              </span>
              <div className="workspace-member-chips">
                {teamDetail.members.map((member) => (
                  <button
                    key={member.id}
                    type="button"
                    className="workspace-member-chip"
                    onClick={() => onViewProfile?.(member.user_id)}
                    style={{ cursor: 'pointer' }}
                    title={`View ${member.user.full_name}'s profile`}
                  >
                    <Avatar
                      src={member.user.avatar_url}
                      name={member.user.full_name}
                      size={26}
                    />
                    <span className="workspace-member-name">
                      {member.user.full_name}
                    </span>
                    <span className={`tf-badge tf-badge--${member.role}`}>
                      {member.role}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* 4 In-Page Workspace Sub-Tabs (Preserves 3-Tab Floating Bottom Nav) */}
          <nav className="workspace-subtabs" role="tablist" aria-label="Workspace sections">
            {[
              { id: 'overview', label: 'Overview & Work' },
              { id: 'tasks', label: 'Tasks' },
              { id: 'contributions', label: 'Contributions' },
              { id: 'blog', label: 'Team Blog' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeSubTab === tab.id}
                className={`workspace-subtab-btn ${
                  activeSubTab === tab.id ? 'workspace-subtab-btn--active' : ''
                }`}
                onClick={() => setActiveSubTab(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </nav>

          {activeSubTab === 'tasks' && (
            <Suspense fallback={<DelayedFallback><TasksTabSkeleton /></DelayedFallback>}>
              <TasksTab
                key={`tasks-${teamDetail.id}`}
                teamDetail={teamDetail}
                currentUser={user}
                onFeedback={handleSubTabFeedback}
              />
            </Suspense>
          )}

          {activeSubTab === 'contributions' && (
            <Suspense fallback={<DelayedFallback><ContributionsTabSkeleton /></DelayedFallback>}>
              <ContributionsTab
                key={`contrib-${teamDetail.id}`}
                teamDetail={teamDetail}
                onFeedback={handleSubTabFeedback}
                onTeamUpdated={() => loadWorkspaceData(activeTeamId, { silent: true })}
              />
            </Suspense>
          )}

          {activeSubTab === 'blog' && (
            <Suspense fallback={<DelayedFallback><BlogTabSkeleton /></DelayedFallback>}>
              <BlogTab
                key={`blog-${teamDetail.id}`}
                teamDetail={teamDetail}
                currentUser={user}
                onFeedback={handleSubTabFeedback}
                onTeamUpdated={() => loadWorkspaceData(activeTeamId, { silent: true })}
              />
            </Suspense>
          )}

          {activeSubTab === 'overview' && (
            <>
              {/* Main 2-column Workspace Grid: Work Submissions + Chat */}
              <div className="workspace-main-grid tf-anim-enter">
            {/* B. Work Submissions */}
            <section className="tf-card workspace-submissions-card">
              <div className="tf-card-head">
                <div>
                  <h2 className="tf-card-title">Work Submissions</h2>
                  <p className="tf-card-desc">
                    Share completed deliverables and track review status.
                  </p>
                </div>
                <div className="workspace-filter-pills" role="group" aria-label="Filter submissions">
                  <button
                    type="button"
                    className={`filter-pill ${!showMineOnly ? 'filter-pill--active' : ''}`}
                    onClick={() => setShowMineOnly(false)}
                  >
                    All Team
                  </button>
                  <button
                    type="button"
                    className={`filter-pill ${showMineOnly ? 'filter-pill--active' : ''}`}
                    onClick={() => setShowMineOnly(true)}
                  >
                    Mine
                  </button>
                </div>
              </div>

              <form className="submission-form" onSubmit={handleSubmitWork}>
                <input
                  type="text"
                  className="tf-input"
                  placeholder="Work title (e.g. Landing page wireframes)"
                  value={workTitle}
                  onChange={(e) => setWorkTitle(e.target.value)}
                  required
                />
                <textarea
                  className="tf-textarea"
                  placeholder="Describe what you completed, links, or notes for reviewers..."
                  value={workDesc}
                  onChange={(e) => setWorkDesc(e.target.value)}
                  required
                />
                <div className="submission-form-foot">
                  <label className="file-picker-label">
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      className="file-picker-input"
                      onChange={(e) => setWorkFiles(Array.from(e.target.files || []))}
                    />
                    <span className="tf-btn tf-btn--secondary tf-btn--sm">
                      {workFiles.length === 0
                        ? 'Attach Files (optional)'
                        : workFiles.length === 1
                          ? `Attached: ${workFiles[0].name}`
                          : `Attached: ${workFiles.length} files`}
                    </span>
                  </label>
                  <button
                    type="submit"
                    className="tf-btn tf-btn--primary"
                    disabled={submittingWork}
                  >
                    {submittingWork && <ButtonSpinner />}
                    <span>{submittingWork ? 'Submitting...' : 'Submit Work'}</span>
                  </button>
                </div>
              </form>

              <div className="submissions-list">
                {submissions.length === 0 ? (
                  <div className="tf-empty">
                    <strong>No work submissions yet</strong>
                    {showMineOnly
                      ? 'You have not submitted work to this team yet.'
                      : 'Submit the first deliverable above to get started.'}
                  </div>
                ) : (
                  submissions.map((sub) => (
                    <article key={sub.id} className="submission-item">
                      <div className="submission-item-head">
                        <div className="submission-author">
                          <Avatar
                            src={sub.author.avatar_url}
                            name={sub.author.full_name}
                            size={32}
                          />
                          <div>
                            <h4>{sub.title}</h4>
                            <span>
                              {sub.author.full_name} · {formatDateTime(sub.submitted_at)}
                            </span>
                          </div>
                        </div>
                        <span className={`tf-badge tf-badge--${sub.status}`}>
                          {sub.status}
                        </span>
                      </div>

                      <p className="submission-item-desc">{sub.description}</p>

                      {(() => {
                        const attList =
                          sub.attachments && sub.attachments.length > 0
                            ? sub.attachments
                            : sub.attachment_url
                              ? [
                                  {
                                    id: null,
                                    url: sub.attachment_url,
                                    file_name: sub.attachment_name || 'Download file',
                                  },
                                ]
                              : []
                        const isAuthor = sub.user_id === user?.id
                        const canDeleteAtt = isAuthor || canReview
                        return (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                            {attList.map((att, idx) => (
                              <span
                                key={att.id ?? `legacy-${idx}`}
                                style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                              >
                                <a
                                  href={resolveAssetUrl(att.url)}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="submission-attachment-link"
                                >
                                  Attachment: {att.file_name}
                                </a>
                                {att.id !== null && canDeleteAtt && (
                                  <button
                                    type="button"
                                    className="pin-action-btn chat-menu-item--danger"
                                    aria-label={`Remove ${att.file_name}`}
                                    onClick={() =>
                                      handleRemoveAttachment(sub.id, att.id, att.file_name)
                                    }
                                  >
                                    ×
                                  </button>
                                )}
                              </span>
                            ))}
                            {isAuthor && (
                              <label className="file-picker-label">
                                <input
                                  type="file"
                                  multiple
                                  className="file-picker-input"
                                  onChange={(e) => {
                                    handleAppendAttachments(sub.id, e.target.files)
                                    e.target.value = ''
                                  }}
                                />
                                <span className="pin-action-btn">+ Add File</span>
                              </label>
                            )}
                          </div>
                        )
                      })()}

                      {sub.reviewer_note && (
                        <p className="submission-review-note">
                          <strong>Review note:</strong> {sub.reviewer_note}
                        </p>
                      )}

                      {canReview && (
                        <div className="submission-review-controls">
                          <span>Update status:</span>
                          {['pending', 'reviewed', 'completed'].map((st) => (
                            <button
                              key={st}
                              type="button"
                              disabled={busySubId === sub.id}
                              className={`status-chip ${
                                sub.status === st ? 'status-chip--active' : ''
                              }`}
                              onClick={() => handleStatusChange(sub.id, st)}
                            >
                              {st}
                            </button>
                          ))}
                        </div>
                      )}
                    </article>
                  ))
                )}
              </div>
            </section>

            {/* C. Team Messaging (Chat) */}
            <section className="tf-card workspace-chat-card">
              <div className="tf-card-head">
                <div>
                  <h2 className="tf-card-title">Team Chat</h2>
                  <p className="tf-card-desc">
                    Private chronological messaging for team members only.
                  </p>
                </div>
                <button
                  type="button"
                  className="tf-btn tf-btn--secondary tf-btn--sm"
                  disabled={refreshingChat}
                  onClick={handleManualRefreshChat}
                >
                  {refreshingChat && <ButtonSpinner />}
                  <span>{refreshingChat ? 'Refreshing...' : 'Refresh'}</span>
                </button>
              </div>

              {pinnedMessages.length > 0 && (
                <div className="pinned-bar" aria-label="Pinned messages">
                  <div className="pinned-bar-head">
                    <span>Pinned ({pinnedMessages.length})</span>
                  </div>
                  <ul className="pinned-list">
                    {pinnedMessages.map((pm) => (
                      <li key={pm.id} className="pinned-item">
                        <button
                          type="button"
                          className="pinned-item-jump"
                          onClick={() => scrollToMessage(pm.id)}
                        >
                          <strong>{pm.sender.full_name}:</strong>{' '}
                          <span>{pm.content}</span>
                        </button>
                        <button
                          type="button"
                          className="pin-action-btn pin-action-btn--active"
                          disabled={busyMsgId === pm.id}
                          onClick={() => handleTogglePinMessage(pm)}
                          title="Unpin message"
                        >
                          Unpin
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="chat-messages" aria-live="polite">
                {messages.length === 0 ? (
                  <div className="tf-empty">
                    <strong>Start the conversation</strong>
                    Send the first message to your teammates below.
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isMine = msg.sender_id === user?.id
                    const canPin = !msg.is_unsent
                    const canEdit =
                      isMine && !msg.is_unsent && isWithinEditWindow(msg.created_at, nowTick)
                    const canUnsend = isMine && !msg.is_unsent
                    const canDelete = isMine || canReview
                    const hasAnyAction = canPin || canEdit || canUnsend || canDelete
                    const isEditing = editingMsgId === msg.id
                    const isMenuOpen = openMenuMsgId === msg.id

                    return (
                      <div
                        key={msg.id}
                        ref={(node) => {
                          if (node) messageRefs.current[msg.id] = node
                        }}
                        className={`chat-row ${isMine ? 'chat-row--mine' : ''}`}
                      >
                        {!isMine && (
                          <Avatar
                            src={msg.sender.avatar_url}
                            name={msg.sender.full_name}
                            size={32}
                          />
                        )}
                        <div
                          className={`chat-bubble ${isMine ? 'chat-bubble--mine' : ''} ${
                            msg.is_pinned ? 'chat-bubble--pinned' : ''
                          } ${msg.is_unsent ? 'chat-bubble--unsent' : ''}`}
                        >
                          <div className="chat-bubble-meta">
                            <strong>{isMine ? 'You' : msg.sender.full_name}</strong>
                            <div className="chat-bubble-meta-right">
                              <span>
                                {formatDateTime(msg.created_at)}
                                {msg.edited_at && !msg.is_unsent ? ' (edited)' : ''}
                              </span>
                              {msg.is_pinned && !msg.is_unsent && (
                                <span className="chat-pinned-tag">Pinned</span>
                              )}
                              {!isEditing && hasAnyAction && (
                                <div className="chat-menu-wrap">
                                  <button
                                    type="button"
                                    className="chat-more-btn"
                                    aria-label="Message options"
                                    aria-haspopup="menu"
                                    aria-expanded={isMenuOpen}
                                    disabled={busyMsgId === msg.id}
                                    onClick={() =>
                                      setOpenMenuMsgId(isMenuOpen ? null : msg.id)
                                    }
                                  >
                                    <svg
                                      width="14"
                                      height="14"
                                      viewBox="0 0 24 24"
                                      fill="currentColor"
                                      aria-hidden="true"
                                    >
                                      <circle cx="12" cy="5" r="2.2" />
                                      <circle cx="12" cy="12" r="2.2" />
                                      <circle cx="12" cy="19" r="2.2" />
                                    </svg>
                                  </button>

                                  {isMenuOpen && (
                                    <div className="chat-menu-dropdown" role="menu">
                                      {canPin && (
                                        <button
                                          type="button"
                                          role="menuitem"
                                          className="chat-menu-item"
                                          onClick={() => {
                                            setOpenMenuMsgId(null)
                                            handleTogglePinMessage(msg)
                                          }}
                                        >
                                          {msg.is_pinned ? 'Unpin' : 'Pin'}
                                        </button>
                                      )}
                                      {canEdit && (
                                        <button
                                          type="button"
                                          role="menuitem"
                                          className="chat-menu-item"
                                          onClick={() => {
                                            setOpenMenuMsgId(null)
                                            handleStartEdit(msg)
                                          }}
                                        >
                                          Edit
                                        </button>
                                      )}
                                      {canUnsend && (
                                        <button
                                          type="button"
                                          role="menuitem"
                                          className="chat-menu-item"
                                          onClick={() => {
                                            setOpenMenuMsgId(null)
                                            handleUnsendMessage(msg)
                                          }}
                                        >
                                          Unsend
                                        </button>
                                      )}
                                      {canDelete && (
                                        <button
                                          type="button"
                                          role="menuitem"
                                          className="chat-menu-item chat-menu-item--danger"
                                          onClick={() => {
                                            setOpenMenuMsgId(null)
                                            handleDeleteMessage(msg)
                                          }}
                                        >
                                          Delete
                                        </button>
                                      )}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>

                          {isEditing ? (
                            <form
                              className="chat-edit-form"
                              onSubmit={(e) => handleSaveEdit(e, msg.id)}
                            >
                              <input
                                type="text"
                                className="tf-input chat-edit-input"
                                value={editingText}
                                onChange={(e) => setEditingText(e.target.value)}
                                autoFocus
                              />
                              <div className="chat-edit-actions">
                                <button
                                  type="submit"
                                  className="pin-action-btn pin-action-btn--active"
                                  disabled={busyMsgId === msg.id || !editingText.trim()}
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  className="pin-action-btn"
                                  onClick={() => {
                                    setEditingMsgId(null)
                                    setEditingText('')
                                  }}
                                >
                                  Cancel
                                </button>
                              </div>
                            </form>
                          ) : msg.is_unsent ? (
                            <p className="chat-bubble-unsent">This message was unsent</p>
                          ) : (
                            <p className="chat-bubble-text">{msg.content}</p>
                          )}
                        </div>
                        {isMine && (
                          <Avatar
                            src={msg.sender.avatar_url}
                            name={msg.sender.full_name}
                            size={32}
                          />
                        )}
                      </div>
                    )
                  })
                )}
                <div ref={chatEndRef} />
              </div>

              <form className="chat-composer" onSubmit={handleSendMessage}>
                <input
                  type="text"
                  className="tf-input"
                  placeholder={`Message ${teamDetail.name}...`}
                  value={messageText}
                  onChange={(e) => setMessageText(e.target.value)}
                />
                <button
                  type="submit"
                  className="tf-btn tf-btn--primary"
                  disabled={sendingMsg || !messageText.trim()}
                >
                  {sendingMsg && <ButtonSpinner />}
                  <span>{sendingMsg ? 'Sending...' : 'Send'}</span>
                </button>
              </form>
            </section>
          </div>

          {/* D. Team Activity Feed */}
          <section className="tf-card">
            <div className="tf-card-head">
              <div>
                <h2 className="tf-card-title">Recent Team Activity</h2>
                <p className="tf-card-desc">
                  Latest work submissions and member updates in {teamDetail.name}.
                </p>
              </div>
            </div>

            {activity.length === 0 ? (
              <div className="tf-empty">
                <strong>No activity recorded yet</strong>
                Work submissions and team member joins will show up here automatically.
              </div>
            ) : (
              <ul className="activity-timeline">
                {activity.map((item) => (
                  <li key={item.id} className="activity-row">
                    <Avatar
                      src={item.actor.avatar_url}
                      name={item.actor.full_name}
                      size={34}
                    />
                    <div className="activity-body">
                      <div className="activity-top">
                        <strong>{item.actor.full_name}</strong>
                        <span className="activity-action">{item.title}</span>
                        {item.status && (
                          <span className={`tf-badge tf-badge--${item.status}`}>
                            {item.status}
                          </span>
                        )}
                      </div>
                      <p className="activity-detail">{item.detail}</p>
                    </div>
                    <time className="activity-time">
                      {formatDateTime(item.timestamp)}
                    </time>
                  </li>
                ))}
              </ul>
            )}
          </section>
            </>
          )}
        </>
      )}
    </div>
  )
}
