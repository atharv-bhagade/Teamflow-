import { useCallback, useEffect, useMemo, useState } from 'react'
import { Avatar } from '../Avatar'
import { ButtonSpinner, ErrorState } from '../Feedback/Feedback'
import { TasksTabSkeleton, useDelayedLoading } from '../Skeleton/Skeleton'
import { getSnapshot, setSnapshot } from '../../services/cache'
import {
  approveTaskTransfer,
  claimFreeTask,
  createTeamTask,
  deleteTeamTask,
  fetchTaskTransfers,
  fetchTeamTasks,
  rejectTaskTransfer,
  requestTaskTransfer,
  updateTeamTask,
} from '../../services/workspace'

function formatDateTime(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function toLocalDatetimeInput(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`
}

const STATUS_LABELS = {
  to_do: 'To Do',
  in_progress: 'In Progress',
  paused: 'Paused (Transfer)',
  review: 'Review',
  completed: 'Completed',
}

export function TasksTab({ teamDetail, currentUser, onFeedback }) {
  const teamId = teamDetail.id
  const isLeaderOrMgr =
    teamDetail.my_role === 'owner' || teamDetail.my_role === 'manager'
  const canCreateSelf = isLeaderOrMgr || Boolean(teamDetail.allow_member_self_tasks)

  const snapKey = `tasks:${teamId}`
  const initialSnap = getSnapshot(snapKey)
  const [tasks, setTasks] = useState(() => initialSnap?.tasks || [])
  const [transfers, setTransfers] = useState(() => initialSnap?.transfers || [])
  const [loading, setLoading] = useState(() => !initialSnap)
  const [loadError, setLoadError] = useState('')
  const showSkeleton = useDelayedLoading(loading)
  const [filterMode, setFilterMode] = useState('all') // all | self | assigned | free | mine
  const [busyId, setBusyId] = useState(null)
  const [recentlyCompletedId, setRecentlyCompletedId] = useState(null)

  // Create / Edit Task modal
  const [taskModalOpen, setTaskModalOpen] = useState(false)
  const [editingTask, setEditingTask] = useState(null)
  const [formType, setFormType] = useState('assigned')
  const [formTitle, setFormTitle] = useState('')
  const [formDesc, setFormDesc] = useState('')
  const [formPriority, setFormPriority] = useState('medium')
  const [formAssigneeId, setFormAssigneeId] = useState('')
  const [formDeadline, setFormDeadline] = useState('')
  const [savingTask, setSavingTask] = useState(false)

  // Request Transfer modal
  const [transferTask, setTransferTask] = useState(null)
  const [transferToId, setTransferToId] = useState('')
  const [transferReason, setTransferReason] = useState('')
  const [transferProgress, setTransferProgress] = useState('')
  const [submittingTransfer, setSubmittingTransfer] = useState(false)

  const loadData = useCallback(async ({ showSkeleton = false } = {}) => {
    if (showSkeleton) setLoading(true)
    setLoadError('')
    try {
      const [taskList, transferList] = await Promise.all([
        fetchTeamTasks(teamId),
        fetchTaskTransfers(teamId),
      ])
      setTasks(taskList)
      setTransfers(transferList)
      setSnapshot(snapKey, { tasks: taskList, transfers: transferList })
    } catch (error) {
      const msg = error.message || 'Could not load tasks.'
      setLoadError(msg)
      throw error
    } finally {
      if (showSkeleton) setLoading(false)
    }
  }, [teamId, snapKey])

  useEffect(() => {
    let active = true
    Promise.all([fetchTeamTasks(teamId), fetchTaskTransfers(teamId)])
      .then(([taskList, transferList]) => {
        if (!active) return
        setTasks(taskList)
        setTransfers(transferList)
        setSnapshot(snapKey, { tasks: taskList, transfers: transferList })
        setLoadError('')
      })
      .catch((error) => {
        if (active) {
          const msg = error.message || 'Could not load tasks.'
          setLoadError(msg)
          onFeedback('error', msg)
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [teamId, snapKey, onFeedback])

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        loadData().catch(() => {})
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => document.removeEventListener('visibilitychange', onVisibilityChange)
  }, [loadData])

  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (filterMode === 'mine') return t.assignee?.id === currentUser?.id
      if (filterMode === 'self') return t.task_type === 'self'
      if (filterMode === 'assigned') return t.task_type === 'assigned'
      if (filterMode === 'free') return t.task_type === 'free'
      return true
    })
  }, [tasks, filterMode, currentUser?.id])

  const pendingTransfers = useMemo(
    () => transfers.filter((r) => r.status === 'pending'),
    [transfers]
  )

  const openCreateModal = () => {
    setEditingTask(null)
    setFormType(isLeaderOrMgr ? 'assigned' : 'self')
    setFormTitle('')
    setFormDesc('')
    setFormPriority('medium')
    setFormAssigneeId(
      teamDetail.members[0]?.user_id ? String(teamDetail.members[0].user_id) : ''
    )
    setFormDeadline('')
    setTaskModalOpen(true)
  }

  const openEditModal = (task) => {
    setEditingTask(task)
    setFormType(task.task_type)
    setFormTitle(task.title)
    setFormDesc(task.description || '')
    setFormPriority(task.priority || 'medium')
    setFormAssigneeId(task.assignee?.id ? String(task.assignee.id) : '')
    setFormDeadline(toLocalDatetimeInput(task.deadline))
    setTaskModalOpen(true)
  }

  const handleSaveTask = async (event) => {
    event.preventDefault()
    if (formTitle.trim().length < 2) {
      onFeedback('error', 'Task title must be at least 2 characters.')
      return
    }
    setSavingTask(true)
    try {
      const deadlineIso = formDeadline ? new Date(formDeadline).toISOString() : null
      if (editingTask) {
        const payload = {
          title: formTitle.trim(),
          description: formDesc.trim(),
          priority: formPriority,
          deadline: deadlineIso,
        }
        if (isLeaderOrMgr && editingTask.status !== 'paused') {
          if (editingTask.task_type === 'assigned' && formAssigneeId) {
            payload.assignee_id = Number(formAssigneeId)
          } else if (editingTask.task_type === 'free') {
            payload.assignee_id = formAssigneeId ? Number(formAssigneeId) : null
          }
        }
        await updateTeamTask(teamId, editingTask.id, payload)
        onFeedback('success', 'Task updated.')
      } else {
        const payload = {
          task_type: formType,
          title: formTitle.trim(),
          description: formDesc.trim(),
          priority: formPriority,
          deadline: deadlineIso,
        }
        if (formType === 'assigned') {
          if (!formAssigneeId) {
            onFeedback('error', 'Select a team member for an assigned task.')
            setSavingTask(false)
            return
          }
          payload.assignee_id = Number(formAssigneeId)
        }
        await createTeamTask(teamId, payload)
        onFeedback('success', 'Task created!')
      }
      setTaskModalOpen(false)
      await loadData()
    } catch (error) {
      onFeedback('error', error.message)
    } finally {
      setSavingTask(false)
    }
  }

  const handleClaim = async (task) => {
    setBusyId(task.id)
    try {
      await claimFreeTask(teamId, task.id)
      onFeedback('success', `You claimed "${task.title}"!`)
      await loadData()
    } catch (error) {
      onFeedback('error', error.message)
      await loadData()
    } finally {
      setBusyId(null)
    }
  }

  const handleStatusChange = async (task, nextStatus) => {
    setBusyId(task.id)
    try {
      await updateTeamTask(teamId, task.id, { status: nextStatus })
      if (nextStatus === 'completed') {
        setRecentlyCompletedId(task.id)
        setTimeout(() => setRecentlyCompletedId(null), 900)
        onFeedback('success', `Task "${task.title}" completed and credited!`)
      } else if (nextStatus === 'review') {
        onFeedback('success', `Submitted "${task.title}" for Owner/Manager review.`)
      } else {
        onFeedback('success', `Moved "${task.title}" to ${STATUS_LABELS[nextStatus]}.`)
      }
      await loadData()
    } catch (error) {
      onFeedback('error', error.message)
    } finally {
      setBusyId(null)
    }
  }

  const handleDeleteTask = async (task) => {
    if (!window.confirm(`Delete task "${task.title}"? Past contributions remain preserved.`)) {
      return
    }
    setBusyId(task.id)
    try {
      await deleteTeamTask(teamId, task.id)
      onFeedback('success', `Deleted task "${task.title}".`)
      await loadData()
    } catch (error) {
      onFeedback('error', error.message)
    } finally {
      setBusyId(null)
    }
  }

  const openTransferModal = (task) => {
    const others = teamDetail.members.filter((m) => m.user_id !== currentUser?.id)
    setTransferTask(task)
    setTransferToId(others[0]?.user_id ? String(others[0].user_id) : '')
    setTransferReason('')
    setTransferProgress('')
  }

  const handleSubmitTransfer = async (event) => {
    event.preventDefault()
    if (!transferTask || !transferToId) return
    setSubmittingTransfer(true)
    try {
      await requestTaskTransfer(teamId, transferTask.id, {
        to_user_id: Number(transferToId),
        reason: transferReason.trim(),
        progress_summary: transferProgress.trim(),
      })
      setTransferTask(null)
      onFeedback(
        'success',
        'Transfer requested. Task is now paused pending Owner/Manager review.'
      )
      await loadData()
    } catch (error) {
      onFeedback('error', error.message)
    } finally {
      setSubmittingTransfer(false)
    }
  }

  const handleReviewTransfer = async (req, approve) => {
    setBusyId(`tr-${req.id}`)
    try {
      if (approve) {
        await approveTaskTransfer(teamId, req.id)
        onFeedback(
          'success',
          `Transfer approved! ${req.from_user.full_name}'s progress was preserved and ${req.to_user.full_name} took over.`
        )
      } else {
        await rejectTaskTransfer(teamId, req.id)
        onFeedback(
          'success',
          `Transfer rejected. "${req.task_title}" resumed for ${req.from_user.full_name}.`
        )
      }
      await loadData()
    } catch (error) {
      onFeedback('error', error.message)
    } finally {
      setBusyId(null)
    }
  }

  if (loading) {
    return showSkeleton ? <TasksTabSkeleton /> : null
  }

  if (loadError && tasks.length === 0 && transfers.length === 0) {
    return (
      <div className="tf-card">
        <ErrorState
          title="Could not load tasks"
          message={loadError}
          onRetry={() => loadData({ showSkeleton: true }).catch(() => {})}
        />
      </div>
    )
  }

  const otherMembers = teamDetail.members.filter((m) => m.user_id !== currentUser?.id)

  return (
    <div className="workspace-subtab-stack tf-anim-enter">
      {/* Pending Transfer Queue */}
      {pendingTransfers.length > 0 && (
        <section className="tf-card transfer-queue-card">
          <div className="tf-card-head">
            <div>
              <h2 className="tf-card-title">
                Pending Task Transfers ({pendingTransfers.length})
              </h2>
              <p className="tf-card-desc">
                Paused tasks awaiting Owner or Manager approval. Approved transfers preserve original member credit.
              </p>
            </div>
          </div>

          <div className="transfer-list">
            {pendingTransfers.map((req) => (
              <article key={req.id} className="transfer-card tf-anim-enter">
                <div className="transfer-card-info">
                  <div className="transfer-card-top">
                    <span className="tf-badge tf-badge--pending">Paused Transfer</span>
                    <strong>{req.task_title}</strong>
                  </div>
                  <p className="transfer-card-meta">
                    <strong>{req.from_user.full_name}</strong> →{' '}
                    <strong>{req.to_user.full_name}</strong> · {formatDateTime(req.created_at)}
                  </p>
                  {req.reason && (
                    <p className="transfer-card-note">
                      <strong>Reason:</strong> {req.reason}
                    </p>
                  )}
                  {req.progress_summary && (
                    <p className="transfer-card-note">
                      <strong>Completed so far:</strong> {req.progress_summary}
                    </p>
                  )}
                </div>

                {isLeaderOrMgr && (
                  <div className="transfer-card-actions">
                    <button
                      type="button"
                      className="tf-btn tf-btn--primary tf-btn--sm"
                      disabled={busyId === `tr-${req.id}`}
                      onClick={() => handleReviewTransfer(req, true)}
                    >
                      {busyId === `tr-${req.id}` && <ButtonSpinner />}
                      <span>Approve</span>
                    </button>
                    <button
                      type="button"
                      className="tf-btn tf-btn--secondary tf-btn--sm"
                      disabled={busyId === `tr-${req.id}`}
                      onClick={() => handleReviewTransfer(req, false)}
                    >
                      Reject
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Main Tasks Board */}
      <section className="tf-card">
        <div className="tf-card-head tasks-head-wrap">
          <div>
            <h2 className="tf-card-title">Team Tasks ({filteredTasks.length})</h2>
            <p className="tf-card-desc">
              Assigned tasks, open claimable Free tasks, and member Self-Created tasks in one workspace.
            </p>
          </div>

          <div className="tasks-head-actions">
            <div className="workspace-filter-pills" role="group" aria-label="Filter tasks">
              {[
                { id: 'all', label: 'All' },
                { id: 'assigned', label: 'Assigned' },
                { id: 'free', label: 'Free' },
                { id: 'self', label: 'Self' },
                { id: 'mine', label: 'Mine' },
              ].map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  className={`filter-pill ${filterMode === pill.id ? 'filter-pill--active' : ''}`}
                  onClick={() => setFilterMode(pill.id)}
                >
                  {pill.label}
                </button>
              ))}
            </div>

            {canCreateSelf && (
              <button
                type="button"
                className="tf-btn tf-btn--primary tf-btn--sm"
                onClick={openCreateModal}
              >
                + New Task
              </button>
            )}
          </div>
        </div>

        {filteredTasks.length === 0 ? (
          <div className="tf-empty">
            <strong>No tasks match this filter</strong>
            {canCreateSelf
              ? 'Create a task above to start tracking team deliverables.'
              : 'When a leader assigns or posts a free task, it will appear here.'}
          </div>
        ) : (
          <div className="tasks-grid">
            {filteredTasks.map((task) => {
              const isMine = task.assignee?.id === currentUser?.id
              const isUnclaimedFree =
                task.task_type === 'free' && !task.assignee && task.status !== 'completed'
              const isOwnUncompletedSelf =
                task.task_type === 'self' &&
                task.created_by?.id === currentUser?.id &&
                task.status !== 'completed'
              const canEdit = isLeaderOrMgr || isOwnUncompletedSelf
              const canDelete = isLeaderOrMgr || isOwnUncompletedSelf
              const canUpdateStatus =
                task.status !== 'paused' && (isLeaderOrMgr || isMine) && !isUnclaimedFree
              const canTransfer =
                isMine && task.status === 'in_progress' && otherMembers.length > 0

              return (
                <article
                  key={task.id}
                  className={`task-card tf-anim-enter ${
                    task.is_deadline_urgent_10m ? 'task-card--urgent-10m' : ''
                  } ${task.is_overdue ? 'task-card--overdue' : ''} ${
                    recentlyCompletedId === task.id ? 'tf-anim-complete' : ''
                  }`}
                >
                  {/* 10-Minute Urgent Danger-Sign Banner */}
                  {task.is_deadline_urgent_10m && (
                    <div
                      className="task-danger-banner tf-anim-danger-urgent"
                      role="alert"
                    >
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="currentColor"
                        aria-hidden="true"
                      >
                        <path d="M12 2L1 21h22L12 2zm1 15h-2v-2h2v2zm0-4h-2V9h2v4z" />
                      </svg>
                      <span>URGENT: Less than 10 minutes left before deadline!</span>
                    </div>
                  )}

                  <div className="task-card-top">
                    <div className="task-badges">
                      <span className={`tf-badge task-type-badge--${task.task_type}`}>
                        {task.task_type}
                      </span>
                      <span className={`tf-badge task-priority--${task.priority}`}>
                        {task.priority}
                      </span>
                      <span className={`tf-badge task-status--${task.status}`}>
                        {STATUS_LABELS[task.status] || task.status}
                      </span>
                      {task.is_overdue && (
                        <span className="tf-badge task-badge--overdue">Overdue</span>
                      )}
                    </div>

                    {(canEdit || canDelete) && (
                      <div className="task-icon-actions">
                        {canEdit && (
                          <button
                            type="button"
                            className="pin-action-btn"
                            disabled={busyId === task.id}
                            onClick={() => openEditModal(task)}
                          >
                            Edit
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            className="pin-action-btn chat-menu-item--danger"
                            disabled={busyId === task.id}
                            onClick={() => handleDeleteTask(task)}
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <h3 className="task-card-title">{task.title}</h3>
                  {task.description && (
                    <p className="task-card-desc">{task.description}</p>
                  )}

                  <div className="task-meta-row">
                    {task.assignee ? (
                      <span className="task-assignee-chip">
                        <Avatar
                          src={task.assignee.avatar_url}
                          name={task.assignee.full_name}
                          size={22}
                        />
                        <span>{task.assignee.full_name}</span>
                      </span>
                    ) : isUnclaimedFree ? (
                      <span className="task-unclaimed-tag">Unclaimed Free Task</span>
                    ) : (
                      <span className="task-assignee-chip" style={{ color: 'var(--tf-text-secondary)' }}>
                        Former Member
                      </span>
                    )}

                    {task.deadline && (
                      <span className="task-deadline-text">
                        Due: {formatDateTime(task.deadline)}
                      </span>
                    )}
                  </div>

                  {task.status === 'completed' && (
                    <p className="task-attribution-note">
                      Completed by <strong>{task.assignee?.full_name || 'Former Member'}</strong>
                      {task.completed_by && task.completed_by.id !== task.assignee?.id && (
                        <>
                          {' '}
                          · Approved/marked by <strong>{task.completed_by.full_name}</strong>
                        </>
                      )}
                    </p>
                  )}

                  {task.status === 'paused' && (
                    <p className="task-paused-note">
                      Task is paused while a transfer request awaits Owner/Manager review.
                    </p>
                  )}

                  {task.status === 'review' && !isLeaderOrMgr && (
                    <p className="task-paused-note" style={{ background: '#ede9fe', color: '#5b21b6' }}>
                      Submitted for review — awaiting Owner or Manager approval to mark completed.
                    </p>
                  )}

                  <div className="task-card-actions">
                    {isUnclaimedFree && (
                      <button
                        type="button"
                        className="tf-btn tf-btn--primary tf-btn--sm"
                        disabled={busyId === task.id}
                        onClick={() => handleClaim(task)}
                      >
                        {busyId === task.id && <ButtonSpinner />}
                        <span>{busyId === task.id ? 'Claiming...' : 'Claim Task'}</span>
                      </button>
                    )}

                    {canUpdateStatus && task.status === 'to_do' && (
                      <button
                        type="button"
                        className="tf-btn tf-btn--secondary tf-btn--sm"
                        disabled={busyId === task.id}
                        onClick={() => handleStatusChange(task, 'in_progress')}
                      >
                        Start Work
                      </button>
                    )}

                    {canUpdateStatus && task.status === 'in_progress' && (
                      <button
                        type="button"
                        className={`tf-btn ${isLeaderOrMgr ? 'tf-btn--secondary' : 'tf-btn--primary'} tf-btn--sm`}
                        disabled={busyId === task.id}
                        onClick={() => handleStatusChange(task, 'review')}
                      >
                        Submit for Review
                      </button>
                    )}

                    {canUpdateStatus && task.status === 'review' && (
                      <button
                        type="button"
                        className="tf-btn tf-btn--secondary tf-btn--sm"
                        disabled={busyId === task.id}
                        onClick={() => handleStatusChange(task, 'in_progress')}
                      >
                        Back to In Progress
                      </button>
                    )}

                    {isLeaderOrMgr && canUpdateStatus && task.status !== 'completed' && (
                      <button
                        type="button"
                        className="tf-btn tf-btn--primary tf-btn--sm"
                        disabled={busyId === task.id}
                        onClick={() => handleStatusChange(task, 'completed')}
                      >
                        ✓ Mark Completed
                      </button>
                    )}

                    {canTransfer && (
                      <button
                        type="button"
                        className="tf-btn tf-btn--secondary tf-btn--sm"
                        disabled={busyId === task.id}
                        onClick={() => openTransferModal(task)}
                      >
                        Request Transfer
                      </button>
                    )}
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </section>

      {/* Create / Edit Task Modal */}
      {taskModalOpen && (
        <div
          className="tf-modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setTaskModalOpen(false)
          }}
        >
          <div className="tf-modal-card tf-anim-pop" role="dialog" aria-modal="true">
            <div className="visibility-modal-head" style={{ marginBottom: 0 }}>
              <div>
                <h2 className="tf-card-title">
                  {editingTask ? 'Edit Task' : 'Create Task'}
                </h2>
                <p className="tf-card-desc">
                  {editingTask
                    ? 'Update task details or reschedule deadline.'
                    : isLeaderOrMgr
                      ? 'Create an Assigned, open Free, or Self-Created task.'
                      : 'Create a Self-Created task for work you plan to deliver.'}
                </p>
              </div>
              <button
                type="button"
                className="visibility-modal-close"
                aria-label="Close task modal"
                onClick={() => setTaskModalOpen(false)}
              >
                ×
              </button>
            </div>

            <form className="teams-form" onSubmit={handleSaveTask}>
              {!editingTask && isLeaderOrMgr && (
                <div className="teams-field">
                  <label htmlFor="task-type-select" className="form-label">
                    Task Category
                  </label>
                  <select
                    id="task-type-select"
                    className="tf-select"
                    value={formType}
                    onChange={(e) => setFormType(e.target.value)}
                  >
                    <option value="assigned">Assigned Task (specific member)</option>
                    <option value="free">Free Task (any member can claim)</option>
                    <option value="self">Self-Created Task (assigned to you)</option>
                  </select>
                </div>
              )}

              <div className="teams-field">
                <label htmlFor="task-title-input" className="form-label">
                  Title
                </label>
                <input
                  id="task-title-input"
                  type="text"
                  className="tf-input"
                  placeholder="e.g. Implement OAuth callback"
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  required
                />
              </div>

              <div className="teams-field">
                <label htmlFor="task-desc-input" className="form-label">
                  Description
                </label>
                <textarea
                  id="task-desc-input"
                  className="tf-textarea"
                  placeholder="Scope, acceptance criteria, or notes..."
                  value={formDesc}
                  onChange={(e) => setFormDesc(e.target.value)}
                />
              </div>

              <div className="task-modal-grid">
                <div className="teams-field">
                  <label htmlFor="task-priority-select" className="form-label">
                    Priority
                  </label>
                  <select
                    id="task-priority-select"
                    className="tf-select"
                    value={formPriority}
                    onChange={(e) => setFormPriority(e.target.value)}
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                  </select>
                </div>

                <div className="teams-field">
                  <label htmlFor="task-deadline-input" className="form-label">
                    Deadline (optional)
                  </label>
                  <input
                    id="task-deadline-input"
                    type="datetime-local"
                    className="tf-input"
                    value={formDeadline}
                    onChange={(e) => setFormDeadline(e.target.value)}
                  />
                </div>
              </div>

              {isLeaderOrMgr &&
                ((!editingTask && formType === 'assigned') ||
                  (editingTask && editingTask.task_type !== 'self' && editingTask.status !== 'paused')) && (
                  <div className="teams-field">
                    <label htmlFor="task-assignee-select" className="form-label">
                      Assignee
                    </label>
                    <select
                      id="task-assignee-select"
                      className="tf-select"
                      value={formAssigneeId}
                      onChange={(e) => setFormAssigneeId(e.target.value)}
                    >
                      {editingTask?.task_type === 'free' && (
                        <option value="">Unclaimed (Open Pool)</option>
                      )}
                      {teamDetail.members.map((m) => (
                        <option key={m.user_id} value={m.user_id}>
                          {m.user.full_name} (@{m.user.username})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

              <div className="tf-modal-actions">
                <button
                  type="button"
                  className="tf-btn tf-btn--secondary"
                  onClick={() => setTaskModalOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="tf-btn tf-btn--primary"
                  disabled={savingTask}
                >
                  {savingTask && <ButtonSpinner />}
                  <span>{savingTask ? 'Saving...' : editingTask ? 'Save Changes' : 'Create Task'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Request Task Transfer Modal */}
      {transferTask && (
        <div
          className="tf-modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setTransferTask(null)
          }}
        >
          <div className="tf-modal-card tf-anim-pop" role="dialog" aria-modal="true">
            <div className="visibility-modal-head" style={{ marginBottom: 0 }}>
              <div>
                <h2 className="tf-card-title">Request Task Transfer</h2>
                <p className="tf-card-desc">
                  Submitting pauses &ldquo;{transferTask.title}&rdquo; until Owner/Manager approves. Your completed work so far is permanently credited to you.
                </p>
              </div>
              <button
                type="button"
                className="visibility-modal-close"
                aria-label="Close transfer modal"
                onClick={() => setTransferTask(null)}
              >
                ×
              </button>
            </div>

            <form className="teams-form" onSubmit={handleSubmitTransfer}>
              <div className="teams-field">
                <label htmlFor="transfer-to-select" className="form-label">
                  Transfer To
                </label>
                <select
                  id="transfer-to-select"
                  className="tf-select"
                  value={transferToId}
                  onChange={(e) => setTransferToId(e.target.value)}
                  required
                >
                  {otherMembers.map((m) => (
                    <option key={m.user_id} value={m.user_id}>
                      {m.user.full_name} (@{m.user.username})
                    </option>
                  ))}
                </select>
              </div>

              <div className="teams-field">
                <label htmlFor="transfer-progress-input" className="form-label">
                  Progress Completed So Far
                </label>
                <textarea
                  id="transfer-progress-input"
                  className="tf-textarea"
                  placeholder="Summarize what you already finished so it is recorded in your contribution log..."
                  value={transferProgress}
                  onChange={(e) => setTransferProgress(e.target.value)}
                />
              </div>

              <div className="teams-field">
                <label htmlFor="transfer-reason-input" className="form-label">
                  Reason (optional)
                </label>
                <input
                  id="transfer-reason-input"
                  type="text"
                  className="tf-input"
                  placeholder="e.g. Shifting focus to release hotfix"
                  value={transferReason}
                  onChange={(e) => setTransferReason(e.target.value)}
                />
              </div>

              <div className="tf-modal-actions">
                <button
                  type="button"
                  className="tf-btn tf-btn--secondary"
                  onClick={() => setTransferTask(null)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="tf-btn tf-btn--primary"
                  disabled={submittingTransfer || !transferToId}
                >
                  {submittingTransfer && <ButtonSpinner />}
                  <span>{submittingTransfer ? 'Submitting...' : 'Pause & Request Transfer'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
