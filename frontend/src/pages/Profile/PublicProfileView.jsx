import { Suspense, lazy, useCallback, useEffect, useState } from 'react'
import { Avatar } from '../../components/Avatar'
import { ButtonSpinner, ErrorState } from '../../components/Feedback/Feedback'
import {
  ChartsSkeleton,
  DelayedFallback,
  PublicProfileSkeleton,
  useDelayedLoading,
} from '../../components/Skeleton/Skeleton'
import { getSnapshot, setSnapshot } from '../../services/cache'
import {
  acceptFriendRequest,
  fetchPublicProfile,
  rejectFriendRequest,
  removeFriend,
  sendFriendRequest,
} from '../../services/profile'
import './ProfilePage.css'

const SubmissionDonutChart = lazy(() =>
  import('../../components/Analytics/AnalyticsCharts').then((m) => ({
    default: m.SubmissionDonutChart,
  }))
)
const ProductivityTrendChart = lazy(() =>
  import('../../components/Analytics/AnalyticsCharts').then((m) => ({
    default: m.ProductivityTrendChart,
  }))
)

export function PublicProfileView({ userId, onBack, onOpenWorkspace }) {
  const snapKey = `profile:public:${userId}`
  const initialSnap = getSnapshot(snapKey)
  const [profile, setProfile] = useState(() => initialSnap || null)
  const [range, setRange] = useState('weekly')
  const [loading, setLoading] = useState(() => !initialSnap)
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState({ type: '', message: '' })
  const showSkeleton = useDelayedLoading(loading)

  const reloadProfile = useCallback(
    async (nextRange, { force = false, showSkeleton: showSkel = false } = {}) => {
      if (showSkel) setLoading(true)
      setLoadError('')
      try {
        const data = await fetchPublicProfile(userId, nextRange, { force })
        setProfile(data)
        setSnapshot(snapKey, data)
      } catch (error) {
        const msg = error.message || 'Could not load profile.'
        setLoadError(msg)
        throw error
      } finally {
        if (showSkel) setLoading(false)
      }
    },
    [userId, snapKey]
  )

  useEffect(() => {
    let active = true
    fetchPublicProfile(userId, range)
      .then((data) => {
        if (active) {
          setProfile(data)
          setSnapshot(snapKey, data)
          setLoadError('')
        }
      })
      .catch((error) => {
        if (active) {
          const msg = error.message || 'Could not load profile.'
          setLoadError(msg)
          setFeedback({ type: 'error', message: msg })
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [userId, range, snapKey])

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        reloadProfile(range, { force: true }).catch(() => {})
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => document.removeEventListener('visibilitychange', onVisibilityChange)
  }, [range, reloadProfile])

  const runFriendAction = async (actionFn, successMsg) => {
    setBusy(true)
    setFeedback({ type: '', message: '' })
    try {
      await actionFn()
      await reloadProfile(range, { force: true })
      setFeedback({ type: 'success', message: successMsg })
    } catch (error) {
      setFeedback({ type: 'error', message: error.message })
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return showSkeleton ? <PublicProfileSkeleton /> : null
  }

  if (!profile) {
    return (
      <div className="profile-page">
        <button type="button" className="tf-btn tf-btn--secondary tf-btn--sm" onClick={onBack}>
          ← Back
        </button>
        <div className="tf-card">
          <ErrorState
            title="Profile unavailable"
            message={loadError || feedback.message || 'This user could not be found.'}
            onRetry={() => reloadProfile(range, { force: true, showSkeleton: true }).catch(() => {})}
          />
        </div>
      </div>
    )
  }

  const vis = profile.visible_sections || {}
  const displayName =
    vis.basic_info && profile.full_name ? profile.full_name : `@${profile.username}`
  const hasAnyKpi =
    vis.teams_joined || vis.total_submissions || vis.completed_work || vis.pending_review
  const hasAnyChart = vis.submission_breakdown || vis.productivity_trends
  const hasAnyWorkSection = hasAnyKpi || hasAnyChart || vis.work_by_team

  return (
    <div className="profile-page">
      <div className="tf-page-head">
        <div className="public-head-left">
          <button type="button" className="tf-btn tf-btn--secondary tf-btn--sm" onClick={onBack}>
            ← Back
          </button>
          <div>
            <h1 className="tf-page-title">{displayName}</h1>
            <p className="tf-page-subtitle">@{profile.username}</p>
          </div>
        </div>
      </div>

      {feedback.message && (
        <div className={`tf-alert tf-alert--${feedback.type}`} role="status">
          {feedback.message}
        </div>
      )}

      {/* Profile Header & Friendship Actions */}
      <section className="tf-card public-profile-header">
        <div className="public-profile-identity">
          <Avatar
            src={vis.basic_info ? profile.avatar_url : null}
            name={displayName}
            size={72}
          />
          <div>
            <h2 className="public-profile-name">{displayName}</h2>
            <p className="public-profile-handle">
              @{profile.username}
              {vis.basic_info && profile.job_title ? ` · ${profile.job_title}` : ''}
            </p>
            {vis.bio ? (
              <p className="public-profile-bio">
                {profile.bio || 'No bio added yet.'}
              </p>
            ) : (
              <p className="public-profile-private-note">Bio is private.</p>
            )}
          </div>
        </div>

        {profile.relationship !== 'self' && (
          <div className="public-profile-actions">
            {profile.relationship === 'none' && (
              <button
                type="button"
                className="tf-btn tf-btn--primary tf-btn--sm"
                disabled={busy}
                onClick={() =>
                  runFriendAction(
                    () => sendFriendRequest(profile.id),
                    'Friend request sent.'
                  )
                }
              >
                {busy && <ButtonSpinner />}
                <span>Add Friend</span>
              </button>
            )}
            {profile.relationship === 'request_sent' && (
              <span className="tf-badge tf-badge--pending">Friend Request Sent</span>
            )}
            {profile.relationship === 'request_received' && (
              <>
                <button
                  type="button"
                  className="tf-btn tf-btn--primary tf-btn--sm"
                  disabled={busy}
                  onClick={() =>
                    runFriendAction(
                      () => acceptFriendRequest(profile.pending_request_id),
                      'Friend request accepted!'
                    )
                  }
                >
                  Accept Request
                </button>
                <button
                  type="button"
                  className="tf-btn tf-btn--secondary tf-btn--sm"
                  disabled={busy}
                  onClick={() =>
                    runFriendAction(
                      () => rejectFriendRequest(profile.pending_request_id),
                      'Friend request declined.'
                    )
                  }
                >
                  Reject Request
                </button>
              </>
            )}
            {profile.relationship === 'friend' && (
              <button
                type="button"
                className="tf-btn tf-btn--danger tf-btn--sm"
                disabled={busy}
                onClick={() => {
                  if (!window.confirm(`Remove ${displayName} from your friends?`)) return
                  runFriendAction(
                    () => removeFriend(profile.id),
                    'Removed from friends.'
                  )
                }}
              >
                Remove Friend
              </button>
            )}
            {profile.shares_team && profile.shared_team_id && (
              <button
                type="button"
                className="tf-btn tf-btn--secondary tf-btn--sm"
                onClick={() => onOpenWorkspace?.(profile.shared_team_id)}
              >
                Message ({profile.shared_team_name})
              </button>
            )}
          </div>
        )}
      </section>

      {/* Permitted Analytics Sections Only */}
      {hasAnyKpi && (
        <div className="analytics-kpi-grid">
          {vis.teams_joined && profile.total_teams_joined !== null && (
            <article className="tf-card kpi-card">
              <div className="kpi-top">
                <span className="kpi-icon kpi-icon--orange">T</span>
                <span className="kpi-label">Teams Joined</span>
              </div>
              <strong className="kpi-value">{profile.total_teams_joined}</strong>
              <span className="kpi-foot">{profile.owned_teams} owned</span>
            </article>
          )}
          {vis.total_submissions && profile.total_submissions !== null && (
            <article className="tf-card kpi-card">
              <div className="kpi-top">
                <span className="kpi-icon kpi-icon--blue">W</span>
                <span className="kpi-label">Total Submissions</span>
              </div>
              <strong className="kpi-value">{profile.total_submissions}</strong>
              <span className="kpi-foot">
                {profile.total_messages_sent} team messages sent
              </span>
            </article>
          )}
          {vis.completed_work && profile.completed_submissions !== null && (
            <article className="tf-card kpi-card">
              <div className="kpi-top">
                <span className="kpi-icon kpi-icon--green">✓</span>
                <span className="kpi-label">Completed Work</span>
              </div>
              <strong className="kpi-value">{profile.completed_submissions}</strong>
              <span className="kpi-foot">{profile.completion_rate}% completion rate</span>
            </article>
          )}
          {vis.pending_review && profile.pending_submissions !== null && (
            <article className="tf-card kpi-card">
              <div className="kpi-top">
                <span className="kpi-icon kpi-icon--amber">⏳</span>
                <span className="kpi-label">Pending Review</span>
              </div>
              <strong className="kpi-value">{profile.pending_submissions}</strong>
              <span className="kpi-foot">{profile.reviewed_submissions} reviewed</span>
            </article>
          )}
        </div>
      )}

      {hasAnyChart && (
        <Suspense fallback={<DelayedFallback><ChartsSkeleton /></DelayedFallback>}>
          <div className="analytics-charts-grid">
            {vis.submission_breakdown && profile.submission_breakdown && (
              <article className="tf-card">
                <div className="tf-card-head">
                  <div>
                    <h2 className="tf-card-title">Submission Breakdown</h2>
                    <p className="tf-card-desc">Work distribution across submission statuses.</p>
                  </div>
                </div>
                <SubmissionDonutChart
                  completed={profile.submission_breakdown.completed}
                  reviewed={profile.submission_breakdown.reviewed}
                  pending={profile.submission_breakdown.pending}
                  total={profile.submission_breakdown.total}
                />
              </article>
            )}
            {vis.productivity_trends && profile.activity_series && (
              <article className="tf-card">
                <div className="tf-card-head">
                  <div>
                    <h2 className="tf-card-title">Productivity Trend</h2>
                    <p className="tf-card-desc">Submissions and team messages over time.</p>
                  </div>
                  <div className="workspace-filter-pills" role="group" aria-label="Analytics range">
                    <button
                      type="button"
                      className={`filter-pill ${range === 'weekly' ? 'filter-pill--active' : ''}`}
                      onClick={() => setRange('weekly')}
                    >
                      Weekly
                    </button>
                    <button
                      type="button"
                      className={`filter-pill ${range === 'monthly' ? 'filter-pill--active' : ''}`}
                      onClick={() => setRange('monthly')}
                    >
                      Monthly
                    </button>
                  </div>
                </div>
                <ProductivityTrendChart series={profile.activity_series} />
              </article>
            )}
          </div>
        </Suspense>
      )}

      {vis.work_by_team && profile.submissions_by_team && profile.submissions_by_team.length > 0 && (
        <article className="tf-card">
          <div className="tf-card-head">
            <div>
              <h2 className="tf-card-title">Work by Team</h2>
              <p className="tf-card-desc">Submission progress across joined teams.</p>
            </div>
          </div>
          <div className="team-breakdown-grid">
            {profile.submissions_by_team.map((item) => {
              const pct = item.total > 0 ? Math.round((item.completed / item.total) * 100) : 0
              return (
                <div key={item.team_id} className="team-breakdown-item">
                  <div className="team-breakdown-head">
                    <strong>{item.team_name}</strong>
                    <span>
                      {item.completed}/{item.total} completed
                    </span>
                  </div>
                  <div className="analytics-bar-track">
                    <div
                      className="analytics-bar-fill"
                      style={{ width: `${pct}%`, backgroundColor: '#F97316' }}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        </article>
      )}

      {!hasAnyWorkSection && (
        <section className="tf-card">
          <div className="tf-empty">
            <strong>Work analysis is restricted</strong>
            This user has limited visibility on their work statistics.
          </div>
        </section>
      )}
    </div>
  )
}
