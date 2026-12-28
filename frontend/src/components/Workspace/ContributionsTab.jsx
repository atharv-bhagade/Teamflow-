import { useCallback, useEffect, useState } from 'react'
import { Avatar } from '../Avatar'
import { ButtonSpinner, ErrorState } from '../Feedback/Feedback'
import { ContributionsTabSkeleton, useDelayedLoading } from '../Skeleton/Skeleton'
import { getSnapshot, setSnapshot } from '../../services/cache'
import { updateTeam } from '../../services/teams'
import { fetchTeamContributions } from '../../services/workspace'

const ACTION_LABELS = {
  task_completed: 'Task Completed',
  task_partial_progress: 'Partial Progress (Transfer)',
  work_submitted: 'Work Submitted',
  work_completed: 'Work Completed',
  blog_published: 'Blog Published',
}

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

export function ContributionsTab({ teamDetail, onFeedback, onTeamUpdated }) {
  const teamId = teamDetail.id
  const isOwner = teamDetail.my_role === 'owner'

  const snapKey = `contrib:${teamId}`
  const initialSnap = getSnapshot(snapKey)
  const [data, setData] = useState(() => initialSnap || null)
  const [selectedUserId, setSelectedUserId] = useState(null)
  const [loading, setLoading] = useState(() => !initialSnap)
  const [loadError, setLoadError] = useState('')
  const [toggling, setToggling] = useState(false)
  const showSkeleton = useDelayedLoading(loading)

  const loadContributions = useCallback(
    async (userIdFilter = null, { showSkeleton: showSkel = false } = {}) => {
      if (showSkel) setLoading(true)
      setLoadError('')
      try {
        const res = await fetchTeamContributions(teamId, { userId: userIdFilter })
        setData(res)
        if (!userIdFilter) setSnapshot(snapKey, res)
      } catch (error) {
        const msg = error.message || 'Could not load contributions.'
        setLoadError(msg)
        throw error
      } finally {
        if (showSkel) setLoading(false)
      }
    },
    [teamId, snapKey]
  )

  useEffect(() => {
    let active = true
    fetchTeamContributions(teamId, { userId: selectedUserId })
      .then((res) => {
        if (active) {
          setData(res)
          if (!selectedUserId) setSnapshot(snapKey, res)
          setLoadError('')
        }
      })
      .catch((error) => {
        if (active) {
          const msg = error.message || 'Could not load contributions.'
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
  }, [teamId, selectedUserId, snapKey, onFeedback])

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        loadContributions(selectedUserId).catch(() => {})
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => document.removeEventListener('visibilitychange', onVisibilityChange)
  }, [selectedUserId, loadContributions])

  const handleTogglePublic = async () => {
    if (!isOwner || toggling || !data) return
    setToggling(true)
    try {
      const next = !data.contributions_public
      await updateTeam(teamId, { contributions_public: next })
      onFeedback(
        'success',
        next
          ? 'Team contribution records are now public to all team members.'
          : 'Team contribution records are now private (Owner + own records only).'
      )
      await Promise.all([loadContributions(selectedUserId), onTeamUpdated?.()])
    } catch (error) {
      onFeedback('error', error.message)
    } finally {
      setToggling(false)
    }
  }

  if (loading) {
    return showSkeleton ? <ContributionsTabSkeleton /> : null
  }

  if (loadError && !data) {
    return (
      <div className="tf-card">
        <ErrorState
          title="Could not load contribution records"
          message={loadError}
          onRetry={() => loadContributions(selectedUserId, { showSkeleton: true }).catch(() => {})}
        />
      </div>
    )
  }

  if (!data) {
    return showSkeleton ? <ContributionsTabSkeleton /> : null
  }

  return (
    <div className="workspace-subtab-stack tf-anim-enter">
      <section className="tf-card">
        <div className="tf-card-head tasks-head-wrap">
          <div>
            <h2 className="tf-card-title">Member Contribution Tracking</h2>
            <p className="tf-card-desc">
              Immutable, project-scoped activity ledger preserving task completions, transfer progress, work submissions, and blog posts.
            </p>
          </div>
          <div className="tasks-head-actions">
            <span
              className={`tf-badge ${
                data.contributions_public ? 'tf-badge--completed' : 'tf-badge--member'
              }`}
            >
              {data.contributions_public
                ? 'Public to Team'
                : isOwner
                  ? 'Private (Owner sees all)'
                  : 'Private (Your records only)'}
            </span>
            {isOwner && (
              <button
                type="button"
                className="tf-btn tf-btn--secondary tf-btn--sm"
                disabled={toggling}
                onClick={handleTogglePublic}
              >
                {toggling && <ButtonSpinner />}
                <span>{data.contributions_public ? 'Make Private' : 'Make Public'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Summary Cards */}
        <div className="contrib-summaries-grid">
          {data.summaries.map((item) => {
            const isSelected = selectedUserId === item.user.id
            return (
              <button
                key={item.user.id}
                type="button"
                className={`contrib-summary-card ${
                  isSelected ? 'contrib-summary-card--active' : ''
                }`}
                onClick={() => {
                  if (!data.viewing_all) return
                  setSelectedUserId(isSelected ? null : item.user.id)
                }}
                disabled={!data.viewing_all}
              >
                <div className="contrib-summary-head">
                  <Avatar
                    src={item.user.avatar_url}
                    name={item.user.full_name}
                    size={36}
                  />
                  <div>
                    <strong>{item.user.full_name}</strong>
                    <span>@{item.user.username}</span>
                  </div>
                  <span className="contrib-points-pill">{item.total_points} pts</span>
                </div>
                <div className="contrib-stats-row">
                  <span>{item.tasks_completed} tasks</span>
                  <span>{item.partial_transfers} transfers</span>
                  <span>{item.work_submitted + item.work_completed} work</span>
                  <span>{item.blogs_published} blogs</span>
                </div>
              </button>
            )
          })}
        </div>

        {selectedUserId && (
          <div style={{ marginTop: 12 }}>
            <button
              type="button"
              className="pin-action-btn pin-action-btn--active"
              onClick={() => setSelectedUserId(null)}
            >
              Clear Member Filter
            </button>
          </div>
        )}
      </section>

      <section className="tf-card">
        <div className="tf-card-head">
          <div>
            <h2 className="tf-card-title">
              Contribution Ledger ({data.records.length})
            </h2>
            <p className="tf-card-desc">
              History stays permanently attributed to the contributor even if tasks are transferred or deleted.
            </p>
          </div>
        </div>

        {data.records.length === 0 ? (
          <div className="tf-empty">
            <strong>No contributions recorded yet</strong>
            Complete tasks, submit work, or publish blog posts in this team to build the contribution log.
          </div>
        ) : (
          <ul className="contrib-ledger-list">
            {data.records.map((rec) => (
              <li key={rec.id} className="contrib-ledger-row tf-anim-enter">
                <Avatar src={rec.user.avatar_url} name={rec.user.full_name} size={34} />
                <div className="contrib-ledger-body">
                  <div className="contrib-ledger-top">
                    <strong>{rec.user.full_name}</strong>
                    <span className="tf-badge tf-badge--reviewed">
                      {ACTION_LABELS[rec.action_type] || rec.action_type}
                    </span>
                    <span className="contrib-points-chip">+{rec.points} pts</span>
                  </div>
                  <p className="contrib-ledger-summary">{rec.summary}</p>
                  {rec.approved_by && rec.approved_by.id !== rec.user.id && (
                    <span className="contrib-approver-meta">
                      Approved / marked by {rec.approved_by.full_name}
                    </span>
                  )}
                </div>
                <time className="activity-time">{formatDateTime(rec.created_at)}</time>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
