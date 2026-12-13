import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ProductivityTrendChart,
  SubmissionDonutChart,
} from '../../components/Analytics/AnalyticsCharts'
import { Avatar } from '../../components/Avatar'
import { useAuth } from '../../context/AuthContext'
import { resolveAssetUrl } from '../../services/api'
import {
  acceptFriendRequest,
  fetchFriendRequests,
  fetchFriends,
  fetchPersonalAnalytics,
  fetchPublicProfile,
  rejectFriendRequest,
  removeFriend,
  searchUsers,
  sendFriendRequest,
  updateMyAppearance,
  updateMyNotificationSettings,
  updateMyProfile,
  updateMyVisibility,
  uploadBackgroundImage,
  uploadMyAvatar,
} from '../../services/profile'
import './ProfilePage.css'

const DEFAULT_APPEARANCE = {
  bg_type: 'default',
  bg_color: '#f6f7f9',
  bg_image_url: null,
  card_opacity: 1.0,
  card_border_color: '',
}

const BG_COLOR_PRESETS = ['#f6f7f9', '#fff7ed', '#ecfdf5', '#eff6ff', '#1e293b', '#111827']
const BORDER_COLOR_PRESETS = ['', '#f97316', '#3b82f6', '#10b981', '#111827', '#ffffff']

const VISIBILITY_OPTIONS = [
  { value: 'everyone', label: 'Everyone' },
  { value: 'friends', label: 'Friends' },
  { value: 'team_members', label: 'Team Members' },
  { value: 'only_me', label: 'Only Me' },
]

const VISIBILITY_FIELDS = [
  { key: 'basic_info', label: 'Profile Photo & Basic Info' },
  { key: 'bio', label: 'Bio' },
  { key: 'teams_joined', label: 'Teams Joined' },
  { key: 'total_submissions', label: 'Total Submissions' },
  { key: 'completed_work', label: 'Completed Work' },
  { key: 'pending_review', label: 'Pending Review' },
  { key: 'submission_breakdown', label: 'Submission Breakdown' },
  { key: 'productivity_trends', label: 'Productivity Trends' },
  { key: 'work_by_team', label: 'Work by Team' },
]

const DEFAULT_VISIBILITY = Object.fromEntries(
  VISIBILITY_FIELDS.map((f) => [f.key, 'everyone'])
)

const NOTIFICATION_FIELDS = [
  {
    key: 'task_assigned',
    label: 'New Task Assignments',
    hint: 'Alerts when a task is assigned to you or when you claim a free task.',
  },
  {
    key: 'deadline_approaching',
    label: 'Approaching Deadlines',
    hint: 'Scheduled reminders at 2d, 24h, 5h, 1h, and urgent 10-minute danger alert.',
  },
  {
    key: 'task_overdue',
    label: 'Overdue Tasks',
    hint: 'Alerts when an uncompleted task passes its deadline.',
  },
  {
    key: 'task_transfer',
    label: 'Task Transfer Requests & Decisions',
    hint: 'Pending transfer approvals for leadership and outcome updates for members.',
  },
  {
    key: 'task_completed',
    label: 'Task Completion Updates',
    hint: 'Notifications when team tasks are marked completed.',
  },
  {
    key: 'new_blog_post',
    label: 'New Team Blog Posts',
    hint: 'Alerts whenever a teammate publishes a post in a team blog.',
  },
  {
    key: 'team_activity',
    label: 'Important Team Activity & Succession',
    hint: 'Invitations, submission reviews, ownership transfers, and leadership succession/recovery alerts.',
  },
]

const DEFAULT_NOTIF_PREFS = Object.fromEntries(
  NOTIFICATION_FIELDS.map((f) => [f.key, true])
)

export function ProfilePage({ onViewProfile }) {
  const { user, setUser } = useAuth()
  const [feedback, setFeedback] = useState({ type: '', message: '' })

  // Profile form state
  const [fullName, setFullName] = useState(user?.full_name || '')
  const [username, setUsername] = useState(user?.username || '')
  const [jobTitle, setJobTitle] = useState(user?.job_title || '')
  const [bio, setBio] = useState(user?.bio || '')
  const [visibility, setVisibility] = useState(() => ({
    ...DEFAULT_VISIBILITY,
    ...(user?.visibility_settings || {}),
  }))
  const [savingProfile, setSavingProfile] = useState(false)
  const [savingVisibility, setSavingVisibility] = useState(false)
  const [savingAppearance, setSavingAppearance] = useState(false)
  const [savingNotifPrefs, setSavingNotifPrefs] = useState(false)
  const [uploadingBg, setUploadingBg] = useState(false)
  const [settingsMenuOpen, setSettingsMenuOpen] = useState(false)
  const [visibilityModalOpen, setVisibilityModalOpen] = useState(false)
  const [appearanceModalOpen, setAppearanceModalOpen] = useState(false)
  const [notifModalOpen, setNotifModalOpen] = useState(false)
  const [notifPrefs, setNotifPrefs] = useState(() => ({
    ...DEFAULT_NOTIF_PREFS,
    ...(user?.notification_settings || {}),
  }))
  const [appearance, setAppearance] = useState(() => ({
    ...DEFAULT_APPEARANCE,
    ...(user?.appearance_settings || {}),
  }))
  const [uploadingAvatar, setUploadingAvatar] = useState(false)
  const avatarInputRef = useRef(null)
  const bgInputRef = useRef(null)
  const settingsMenuRef = useRef(null)

  // Friends state
  const [friends, setFriends] = useState([])
  const [incomingReqs, setIncomingReqs] = useState([])
  const [outgoingReqs, setOutgoingReqs] = useState([])
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState([])
  const [searching, setSearching] = useState(false)

  // Analytics state
  const [analyticsRange, setAnalyticsRange] = useState('weekly')
  const [analytics, setAnalytics] = useState(null)
  const [loading, setLoading] = useState(true)

  const loadFriendsData = useCallback(async () => {
    const [friendList, reqs] = await Promise.all([
      fetchFriends(),
      fetchFriendRequests(),
    ])
    setFriends(friendList)
    setIncomingReqs(reqs.incoming || [])
    setOutgoingReqs(reqs.outgoing || [])
  }, [])

  const loadAnalytics = useCallback(async (range) => {
    const data = await fetchPersonalAnalytics(range)
    setAnalytics(data)
  }, [])

  useEffect(() => {
    let active = true
    ;(async () => {
      try {
        await Promise.all([loadFriendsData(), loadAnalytics(analyticsRange)])
      } catch (error) {
        if (active) {
          setFeedback({
            type: 'error',
            message: error.message || 'Failed to load profile dashboard.',
          })
        }
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => {
      active = false
    }
  }, [loadFriendsData, loadAnalytics, analyticsRange])

  const handleSaveProfile = async (event) => {
    event.preventDefault()
    setSavingProfile(true)
    setFeedback({ type: '', message: '' })
    try {
      const updated = await updateMyProfile({
        fullName: fullName.trim(),
        username: username.trim().toLowerCase(),
        jobTitle: jobTitle.trim(),
        bio: bio.trim(),
      })
      setUser(updated)
      setFeedback({ type: 'success', message: 'Profile saved successfully.' })
    } catch (error) {
      setFeedback({ type: 'error', message: error.message })
    } finally {
      setSavingProfile(false)
    }
  }

  useEffect(() => {
    if (!settingsMenuOpen && !visibilityModalOpen && !appearanceModalOpen && !notifModalOpen) {
      return undefined
    }

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setSettingsMenuOpen(false)
        setVisibilityModalOpen(false)
        setAppearanceModalOpen(false)
        setNotifModalOpen(false)
      }
    }
    const handleClickOutside = (event) => {
      if (
        settingsMenuOpen &&
        settingsMenuRef.current &&
        !settingsMenuRef.current.contains(event.target)
      ) {
        setSettingsMenuOpen(false)
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    document.addEventListener('mousedown', handleClickOutside)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [settingsMenuOpen, visibilityModalOpen, appearanceModalOpen, notifModalOpen])

  const handleSaveAppearance = async (event) => {
    event.preventDefault()
    setSavingAppearance(true)
    setFeedback({ type: '', message: '' })
    try {
      const updated = await updateMyAppearance({
        bg_type: appearance.bg_type,
        bg_color: appearance.bg_color || '#f6f7f9',
        card_opacity: Number(appearance.card_opacity),
        card_border_color: appearance.card_border_color || '',
      })
      setUser(updated)
      setAppearance({
        ...DEFAULT_APPEARANCE,
        ...(updated.appearance_settings || {}),
      })
      setAppearanceModalOpen(false)
      setFeedback({ type: 'success', message: 'Background & card style updated across all tabs.' })
    } catch (error) {
      setFeedback({ type: 'error', message: error.message })
    } finally {
      setSavingAppearance(false)
    }
  }

  const handleBackgroundUpload = async (event) => {
    const file = event.target.files?.[0]
    if (!file) return
    setUploadingBg(true)
    setFeedback({ type: '', message: '' })
    try {
      const updated = await uploadBackgroundImage(file)
      setUser(updated)
      setAppearance((prev) => ({
        ...prev,
        ...(updated.appearance_settings || {}),
        bg_type: 'image',
      }))
      setFeedback({ type: 'success', message: 'Background image uploaded and applied.' })
    } catch (error) {
      setFeedback({ type: 'error', message: error.message })
    } finally {
      setUploadingBg(false)
      if (bgInputRef.current) bgInputRef.current.value = ''
    }
  }

  const handleResetAppearance = async () => {
    setSavingAppearance(true)
    setFeedback({ type: '', message: '' })
    try {
      const updated = await updateMyAppearance({
        bg_type: 'default',
        bg_color: '#f6f7f9',
        card_opacity: 1.0,
        card_border_color: '',
      })
      setUser(updated)
      setAppearance({
        ...DEFAULT_APPEARANCE,
        ...(updated.appearance_settings || {}),
      })
      setAppearanceModalOpen(false)
      setFeedback({ type: 'success', message: 'Restored default TeamFlow background.' })
    } catch (error) {
      setFeedback({ type: 'error', message: error.message })
    } finally {
      setSavingAppearance(false)
    }
  }

  const handleSaveVisibility = async (event) => {
    event.preventDefault()
    setSavingVisibility(true)
    setFeedback({ type: '', message: '' })
    try {
      const updated = await updateMyVisibility(visibility)
      setUser(updated)
      setVisibilityModalOpen(false)
      setFeedback({ type: 'success', message: 'Profile visibility settings saved.' })
    } catch (error) {
      setFeedback({ type: 'error', message: error.message })
    } finally {
      setSavingVisibility(false)
    }
  }

  const handleSaveNotificationPrefs = async (event) => {
    event.preventDefault()
    setSavingNotifPrefs(true)
    setFeedback({ type: '', message: '' })
    try {
      const updated = await updateMyNotificationSettings(notifPrefs)
      setUser(updated)
      setNotifModalOpen(false)
      setFeedback({ type: 'success', message: 'Notification preferences saved.' })
    } catch (error) {
      setFeedback({ type: 'error', message: error.message })
    } finally {
      setSavingNotifPrefs(false)
    }
  }

  const handleAvatarChange = async (event) => {
    const file = event.target.files?.[0]
    if (!file) return
    setUploadingAvatar(true)
    setFeedback({ type: '', message: '' })
    try {
      const updated = await uploadMyAvatar(file)
      setUser(updated)
      setFeedback({ type: 'success', message: 'Profile picture updated.' })
    } catch (error) {
      setFeedback({ type: 'error', message: error.message })
    } finally {
      setUploadingAvatar(false)
      if (avatarInputRef.current) avatarInputRef.current.value = ''
    }
  }

  const handleSearchUsers = async (event) => {
    event.preventDefault()
    setSearching(true)
    try {
      const results = await searchUsers(searchQuery.trim())
      setSearchResults(results)
    } catch (error) {
      setFeedback({ type: 'error', message: error.message })
    } finally {
      setSearching(false)
    }
  }

  const refreshSearchIfActive = async () => {
    if (searchQuery.trim() || searchResults.length > 0) {
      const results = await searchUsers(searchQuery.trim())
      setSearchResults(results)
    }
  }

  const handleSendFriendRequest = async (receiverId) => {
    try {
      await sendFriendRequest(receiverId)
      setFeedback({ type: 'success', message: 'Friend request sent.' })
      await Promise.all([loadFriendsData(), refreshSearchIfActive()])
    } catch (error) {
      setFeedback({ type: 'error', message: error.message })
    }
  }

  const handleAcceptRequest = async (requestId) => {
    try {
      await acceptFriendRequest(requestId)
      setFeedback({ type: 'success', message: 'Friend request accepted!' })
      await Promise.all([
        loadFriendsData(),
        loadAnalytics(analyticsRange),
        refreshSearchIfActive(),
      ])
    } catch (error) {
      setFeedback({ type: 'error', message: error.message })
    }
  }

  const handleRejectRequest = async (requestId) => {
    try {
      await rejectFriendRequest(requestId)
      setFeedback({ type: 'success', message: 'Friend request declined.' })
      await Promise.all([loadFriendsData(), refreshSearchIfActive()])
    } catch (error) {
      setFeedback({ type: 'error', message: error.message })
    }
  }

  const handleRemoveFriend = async (friendUserId, friendName) => {
    if (!window.confirm(`Remove ${friendName} from your friends list?`)) return
    try {
      await removeFriend(friendUserId)
      setFeedback({ type: 'success', message: `Removed ${friendName} from friends.` })
      await Promise.all([
        loadFriendsData(),
        loadAnalytics(analyticsRange),
        refreshSearchIfActive(),
      ])
    } catch (error) {
      setFeedback({ type: 'error', message: error.message })
    }
  }

  if (loading) {
    return (
      <div className="tf-loading-screen" style={{ minHeight: '50vh', background: 'transparent' }}>
        <div className="tf-spinner" />
        <span>Loading your profile &amp; analytics...</span>
      </div>
    )
  }

  return (
    <div className="profile-page">
      <div className="tf-page-head">
        <div>
          <h1 className="tf-page-title">Profile &amp; Work Analysis</h1>
          <p className="tf-page-subtitle">
            Manage your personal profile, connect with teammates, and track real work metrics.
          </p>
        </div>
      </div>

      {feedback.message && (
        <div className={`tf-alert tf-alert--${feedback.type}`} role="status">
          {feedback.message}
        </div>
      )}

      {/* C. Personal Work Analysis (Real DB Metrics) */}
      {analytics && (
        <section className="analytics-section" aria-labelledby="analytics-heading">
          <div className="analytics-kpi-grid">
            <article className="tf-card kpi-card">
              <div className="kpi-top">
                <span className="kpi-icon kpi-icon--orange">T</span>
                <span className="kpi-label">Teams Joined</span>
              </div>
              <strong className="kpi-value">{analytics.total_teams_joined}</strong>
              <span className="kpi-foot">{analytics.owned_teams} owned by you</span>
            </article>

            <article className="tf-card kpi-card">
              <div className="kpi-top">
                <span className="kpi-icon kpi-icon--blue">W</span>
                <span className="kpi-label">Total Submissions</span>
              </div>
              <strong className="kpi-value">{analytics.total_submissions}</strong>
              <span className="kpi-foot">
                {analytics.total_messages_sent} team messages sent
              </span>
            </article>

            <article className="tf-card kpi-card">
              <div className="kpi-top">
                <span className="kpi-icon kpi-icon--green">✓</span>
                <span className="kpi-label">Completed Work</span>
              </div>
              <strong className="kpi-value">{analytics.completed_submissions}</strong>
              <span className="kpi-foot">
                {analytics.completion_rate}% completion rate
              </span>
            </article>

            <article className="tf-card kpi-card">
              <div className="kpi-top">
                <span className="kpi-icon kpi-icon--amber">⏳</span>
                <span className="kpi-label">Pending Review</span>
              </div>
              <strong className="kpi-value">{analytics.pending_submissions}</strong>
              <span className="kpi-foot">
                {analytics.reviewed_submissions} reviewed · {analytics.total_friends} friends
              </span>
            </article>
          </div>

          <div className="analytics-charts-grid">
            <article className="tf-card">
              <div className="tf-card-head">
                <div>
                  <h2 id="analytics-heading" className="tf-card-title">
                    Submission Breakdown
                  </h2>
                  <p className="tf-card-desc">
                    Live distribution calculated from your database submissions.
                  </p>
                </div>
              </div>
              <SubmissionDonutChart
                completed={analytics.completed_submissions}
                reviewed={analytics.reviewed_submissions}
                pending={analytics.pending_submissions}
                total={analytics.total_submissions}
              />
            </article>

            <article className="tf-card">
              <div className="tf-card-head">
                <div>
                  <h2 className="tf-card-title">Productivity Trend</h2>
                  <p className="tf-card-desc">
                    Actual work submissions and team messages over time.
                  </p>
                </div>
                <div className="workspace-filter-pills" role="group" aria-label="Analytics range">
                  <button
                    type="button"
                    className={`filter-pill ${
                      analyticsRange === 'weekly' ? 'filter-pill--active' : ''
                    }`}
                    onClick={() => setAnalyticsRange('weekly')}
                  >
                    Weekly
                  </button>
                  <button
                    type="button"
                    className={`filter-pill ${
                      analyticsRange === 'monthly' ? 'filter-pill--active' : ''
                    }`}
                    onClick={() => setAnalyticsRange('monthly')}
                  >
                    Monthly
                  </button>
                </div>
              </div>
              <ProductivityTrendChart series={analytics.activity_series} />
            </article>
          </div>

          {analytics.submissions_by_team.length > 0 && (
            <article className="tf-card">
              <div className="tf-card-head">
                <div>
                  <h2 className="tf-card-title">Work by Team</h2>
                  <p className="tf-card-desc">
                    Your real submission progress across every team you belong to.
                  </p>
                </div>
              </div>
              <div className="team-breakdown-grid">
                {analytics.submissions_by_team.map((item) => {
                  const pct =
                    item.total > 0 ? Math.round((item.completed / item.total) * 100) : 0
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
        </section>
      )}

      {/* A. Profile Management & B. Friends Management */}
      <div className="profile-lower-grid">
        {/* A. Profile Management */}
        <section className="tf-card" aria-labelledby="profile-settings-heading">
          <div className="tf-card-head">
            <div>
              <h2 id="profile-settings-heading" className="tf-card-title">
                Profile Settings
              </h2>
              <p className="tf-card-desc">
                Update your photo, public display details, and bio.
              </p>
            </div>
            <div className="settings-menu-wrap" ref={settingsMenuRef}>
              <button
                type="button"
                className="settings-icon-btn"
                aria-label="Profile settings options"
                aria-expanded={settingsMenuOpen}
                aria-haspopup="menu"
                onClick={() => setSettingsMenuOpen((prev) => !prev)}
                title="Settings"
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="3" />
                  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                </svg>
              </button>
              {settingsMenuOpen && (
                <div className="settings-dropdown" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    className="settings-dropdown-item"
                    onClick={() => {
                      setSettingsMenuOpen(false)
                      setVisibility({
                        ...DEFAULT_VISIBILITY,
                        ...(user?.visibility_settings || {}),
                      })
                      setVisibilityModalOpen(true)
                    }}
                  >
                    Change Visibility
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="settings-dropdown-item"
                    onClick={() => {
                      setSettingsMenuOpen(false)
                      setAppearance({
                        ...DEFAULT_APPEARANCE,
                        ...(user?.appearance_settings || {}),
                      })
                      setAppearanceModalOpen(true)
                    }}
                  >
                    Change Background
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="settings-dropdown-item"
                    onClick={() => {
                      setSettingsMenuOpen(false)
                      setNotifPrefs({
                        ...DEFAULT_NOTIF_PREFS,
                        ...(user?.notification_settings || {}),
                      })
                      setNotifModalOpen(true)
                    }}
                  >
                    Notification Preferences
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="profile-avatar-row">
            <Avatar src={user?.avatar_url} name={user?.full_name} size={74} />
            <div>
              <strong className="profile-display-name">{user?.full_name}</strong>
              <span className="profile-display-email">{user?.email}</span>
              <div className="profile-avatar-actions">
                <label className="file-picker-label">
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="file-picker-input"
                    onChange={handleAvatarChange}
                  />
                  <span className="tf-btn tf-btn--secondary tf-btn--sm">
                    {uploadingAvatar ? 'Uploading...' : 'Change Photo'}
                  </span>
                </label>
              </div>
            </div>
          </div>

          <form className="teams-form" onSubmit={handleSaveProfile}>
            <div className="teams-field">
              <label htmlFor="prof-fullname" className="form-label">
                Full Name
              </label>
              <input
                id="prof-fullname"
                type="text"
                className="tf-input"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
              />
            </div>

            <div className="teams-field">
              <label htmlFor="prof-username" className="form-label">
                Username
              </label>
              <input
                id="prof-username"
                type="text"
                className="tf-input"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
            </div>

            <div className="teams-field">
              <label htmlFor="prof-title" className="form-label">
                Role / Title
              </label>
              <input
                id="prof-title"
                type="text"
                className="tf-input"
                placeholder="e.g. Frontend Developer, Product Designer"
                value={jobTitle}
                onChange={(e) => setJobTitle(e.target.value)}
              />
            </div>

            <div className="teams-field">
              <label htmlFor="prof-bio" className="form-label">
                Bio
              </label>
              <textarea
                id="prof-bio"
                className="tf-textarea"
                placeholder="Tell teammates what you focus on..."
                value={bio}
                onChange={(e) => setBio(e.target.value)}
              />
            </div>

            <button
              type="submit"
              className="tf-btn tf-btn--primary"
              disabled={savingProfile}
            >
              {savingProfile ? 'Saving Changes...' : 'Save Profile'}
            </button>
          </form>
        </section>

        {/* B. Friends Management */}
        <section className="tf-card" aria-labelledby="friends-heading">
          <div className="tf-card-head">
            <div>
              <h2 id="friends-heading" className="tf-card-title">
                Friends &amp; Connections ({friends.length})
              </h2>
              <p className="tf-card-desc">
                Search registered users, respond to requests, and manage your network.
              </p>
            </div>
          </div>

          <form className="join-code-row" onSubmit={handleSearchUsers}>
            <input
              type="text"
              className="tf-input"
              placeholder="Search users by name, username, or email..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            <button
              type="submit"
              className="tf-btn tf-btn--primary"
              disabled={searching}
            >
              {searching ? 'Searching...' : 'Search'}
            </button>
          </form>

          {searchResults.length > 0 && (
            <div className="friends-block">
              <h3 className="teams-subhead">Search Results</h3>
              <ul className="friends-list">
                {searchResults.map((person) => (
                  <li key={person.id} className="friend-row">
                    <button
                      type="button"
                      className="friend-user friend-user--clickable"
                      onClick={() => onViewProfile?.(person.id)}
                    >
                      <Avatar
                        src={person.avatar_url}
                        name={person.full_name}
                        size={36}
                      />
                      <div>
                        <strong>{person.full_name}</strong>
                        <span>@{person.username}</span>
                      </div>
                    </button>
                    <div>
                      {person.relationship === 'friend' && (
                        <span className="tf-badge tf-badge--completed">Friends</span>
                      )}
                      {person.relationship === 'request_sent' && (
                        <span className="tf-badge tf-badge--pending">Requested</span>
                      )}
                      {person.relationship === 'request_received' && (
                        <button
                          type="button"
                          className="tf-btn tf-btn--primary tf-btn--sm"
                          onClick={() => handleAcceptRequest(person.pending_request_id)}
                        >
                          Accept Request
                        </button>
                      )}
                      {person.relationship === 'none' && (
                        <button
                          type="button"
                          className="tf-btn tf-btn--secondary tf-btn--sm"
                          onClick={() => handleSendFriendRequest(person.id)}
                        >
                          Add Friend
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {incomingReqs.length > 0 && (
            <div className="friends-block">
              <h3 className="teams-subhead">
                Incoming Requests ({incomingReqs.length})
              </h3>
              <ul className="friends-list">
                {incomingReqs.map((req) => (
                  <li key={req.id} className="friend-row">
                    <button
                      type="button"
                      className="friend-user friend-user--clickable"
                      onClick={() => onViewProfile?.(req.sender.id)}
                    >
                      <Avatar
                        src={req.sender.avatar_url}
                        name={req.sender.full_name}
                        size={36}
                      />
                      <div>
                        <strong>{req.sender.full_name}</strong>
                        <span>@{req.sender.username}</span>
                      </div>
                    </button>
                    <div className="invite-item-actions">
                      <button
                        type="button"
                        className="tf-btn tf-btn--primary tf-btn--sm"
                        onClick={() => handleAcceptRequest(req.id)}
                      >
                        Accept
                      </button>
                      <button
                        type="button"
                        className="tf-btn tf-btn--secondary tf-btn--sm"
                        onClick={() => handleRejectRequest(req.id)}
                      >
                        Reject
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {outgoingReqs.length > 0 && (
            <div className="friends-block">
              <h3 className="teams-subhead">
                Sent Requests ({outgoingReqs.length})
              </h3>
              <ul className="friends-list">
                {outgoingReqs.map((req) => (
                  <li key={req.id} className="friend-row">
                    <div className="friend-user">
                      <Avatar
                        src={req.receiver.avatar_url}
                        name={req.receiver.full_name}
                        size={34}
                      />
                      <div>
                        <strong>{req.receiver.full_name}</strong>
                        <span>@{req.receiver.username}</span>
                      </div>
                    </div>
                    <span className="tf-badge tf-badge--pending">Pending</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="friends-block">
            <h3 className="teams-subhead">Your Friends ({friends.length})</h3>
            {friends.length === 0 ? (
              <div className="tf-empty">
                <strong>No friends added yet</strong>
                Use the search bar above to find colleagues on TeamFlow and connect.
              </div>
            ) : (
              <ul className="friends-list">
                {friends.map((item) => (
                  <li key={item.friendship_id} className="friend-row">
                    <button
                      type="button"
                      className="friend-user friend-user--clickable"
                      onClick={() => onViewProfile?.(item.user.id)}
                    >
                      <Avatar
                        src={item.user.avatar_url}
                        name={item.user.full_name}
                        size={36}
                      />
                      <div>
                        <strong>{item.user.full_name}</strong>
                        <span>
                          @{item.user.username}
                          {item.user.job_title ? ` · ${item.user.job_title}` : ''}
                        </span>
                      </div>
                    </button>
                    <button
                      type="button"
                      className="tf-btn tf-btn--danger tf-btn--sm"
                      onClick={() =>
                        handleRemoveFriend(item.user.id, item.user.full_name)
                      }
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>

      {visibilityModalOpen && (
        <div
          className="visibility-modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setVisibilityModalOpen(false)
          }}
        >
          <div
            className="visibility-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="visibility-modal-title"
          >
            <div className="visibility-modal-head">
              <div>
                <h2 id="visibility-modal-title" className="tf-card-title">
                  Profile Visibility
                </h2>
                <p className="tf-card-desc">
                  Choose who can view each section of your profile.
                </p>
              </div>
              <button
                type="button"
                className="visibility-modal-close"
                aria-label="Close visibility settings"
                onClick={() => setVisibilityModalOpen(false)}
              >
                ×
              </button>
            </div>

            <form className="visibility-modal-form" onSubmit={handleSaveVisibility}>
              <div className="visibility-list">
                {VISIBILITY_FIELDS.map(({ key, label }) => (
                  <div key={key} className="visibility-row">
                    <label htmlFor={`vis-${key}`} className="visibility-label">
                      {label}
                    </label>
                    <select
                      id={`vis-${key}`}
                      className="tf-select visibility-select"
                      value={visibility[key] || 'everyone'}
                      onChange={(e) =>
                        setVisibility((prev) => ({ ...prev, [key]: e.target.value }))
                      }
                    >
                      {VISIBILITY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              <div className="visibility-modal-actions">
                <button
                  type="button"
                  className="tf-btn tf-btn--secondary"
                  onClick={() => setVisibilityModalOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="tf-btn tf-btn--primary"
                  disabled={savingVisibility}
                >
                  {savingVisibility ? 'Saving...' : 'Save Visibility'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {appearanceModalOpen && (
        <div
          className="visibility-modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setAppearanceModalOpen(false)
          }}
        >
          <div
            className="visibility-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="appearance-modal-title"
          >
            <div className="visibility-modal-head">
              <div>
                <h2 id="appearance-modal-title" className="tf-card-title">
                  Background &amp; Card Style
                </h2>
                <p className="tf-card-desc">
                  Personalize your background, card transparency, and border across all 3 tabs.
                </p>
              </div>
              <button
                type="button"
                className="visibility-modal-close"
                aria-label="Close appearance settings"
                onClick={() => setAppearanceModalOpen(false)}
              >
                ×
              </button>
            </div>

            <form className="visibility-modal-form" onSubmit={handleSaveAppearance}>
              <div className="appearance-body">
                {/* Live mini preview */}
                <div
                  className="appearance-preview"
                  style={
                    appearance.bg_type === 'color'
                      ? { backgroundColor: appearance.bg_color, backgroundImage: 'none' }
                      : appearance.bg_type === 'image' && appearance.bg_image_url
                        ? {
                            backgroundImage: `url("${resolveAssetUrl(appearance.bg_image_url)}")`,
                            backgroundSize: 'cover',
                            backgroundPosition: 'center',
                          }
                        : undefined
                  }
                >
                  <div
                    className="appearance-preview-card"
                    style={{
                      background: `rgba(255, 255, 255, ${appearance.card_opacity})`,
                      borderColor:
                        appearance.card_border_color || 'rgba(15, 23, 42, 0.1)',
                    }}
                  >
                    <strong>Card Preview</strong>
                    <span>
                      Opacity {Math.round(appearance.card_opacity * 100)}%
                    </span>
                  </div>
                </div>

                {/* Background Type Selector */}
                <div className="appearance-group">
                  <span className="form-label">Background Type</span>
                  <div className="workspace-filter-pills" role="group" aria-label="Background type">
                    {[
                      { id: 'default', label: 'Default' },
                      { id: 'color', label: 'Color' },
                      { id: 'image', label: 'Image' },
                    ].map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        className={`filter-pill ${
                          appearance.bg_type === mode.id ? 'filter-pill--active' : ''
                        }`}
                        onClick={() =>
                          setAppearance((prev) => ({ ...prev, bg_type: mode.id }))
                        }
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Solid Color Controls */}
                {appearance.bg_type === 'color' && (
                  <div className="appearance-group">
                    <label htmlFor="bg-color-input" className="form-label">
                      Background Color
                    </label>
                    <div className="appearance-color-row">
                      <input
                        id="bg-color-input"
                        type="color"
                        className="appearance-color-picker"
                        value={appearance.bg_color || '#f6f7f9'}
                        onChange={(e) =>
                          setAppearance((prev) => ({
                            ...prev,
                            bg_type: 'color',
                            bg_color: e.target.value,
                          }))
                        }
                      />
                      <div className="appearance-swatches">
                        {BG_COLOR_PRESETS.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            className={`color-swatch ${
                              appearance.bg_color === hex ? 'color-swatch--active' : ''
                            }`}
                            style={{ backgroundColor: hex }}
                            aria-label={`Use background color ${hex}`}
                            onClick={() =>
                              setAppearance((prev) => ({
                                ...prev,
                                bg_type: 'color',
                                bg_color: hex,
                              }))
                            }
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* Background Image Upload */}
                {appearance.bg_type === 'image' && (
                  <div className="appearance-group">
                    <span className="form-label">Background Image</span>
                    <div className="appearance-upload-row">
                      <label className="file-picker-label">
                        <input
                          ref={bgInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          className="file-picker-input"
                          onChange={handleBackgroundUpload}
                        />
                        <span className="tf-btn tf-btn--secondary tf-btn--sm">
                          {uploadingBg
                            ? 'Uploading...'
                            : appearance.bg_image_url
                              ? 'Upload New Image'
                              : 'Upload Background Image'}
                        </span>
                      </label>
                      {!appearance.bg_image_url && (
                        <span className="tf-card-desc">PNG, JPG, WEBP up to 8 MB</span>
                      )}
                    </div>
                  </div>
                )}

                {/* Card Transparency & Border Color */}
                <div className="appearance-group">
                  <div className="appearance-slider-head">
                    <label htmlFor="card-opacity-slider" className="form-label">
                      Card Transparency (Opacity)
                    </label>
                    <span className="appearance-slider-val">
                      {Math.round(appearance.card_opacity * 100)}%
                    </span>
                  </div>
                  <input
                    id="card-opacity-slider"
                    type="range"
                    min="0.35"
                    max="1"
                    step="0.05"
                    className="appearance-range"
                    value={appearance.card_opacity}
                    onChange={(e) =>
                      setAppearance((prev) => ({
                        ...prev,
                        card_opacity: parseFloat(e.target.value),
                      }))
                    }
                  />
                </div>

                <div className="appearance-group">
                  <label htmlFor="card-border-input" className="form-label">
                    Card Border Color
                  </label>
                  <div className="appearance-color-row">
                    <input
                      id="card-border-input"
                      type="color"
                      className="appearance-color-picker"
                      value={appearance.card_border_color || '#e5e7eb'}
                      onChange={(e) =>
                        setAppearance((prev) => ({
                          ...prev,
                          card_border_color: e.target.value,
                        }))
                      }
                    />
                    <div className="appearance-swatches">
                      {BORDER_COLOR_PRESETS.map((hex) => (
                        <button
                          key={hex || 'default'}
                          type="button"
                          className={`color-swatch ${
                            appearance.card_border_color === hex
                              ? 'color-swatch--active'
                              : ''
                          }`}
                          style={{
                            backgroundColor: hex || '#f3f4f6',
                          }}
                          title={hex ? hex : 'Default subtle border'}
                          aria-label={hex ? `Border ${hex}` : 'Default subtle border'}
                          onClick={() =>
                            setAppearance((prev) => ({
                              ...prev,
                              card_border_color: hex,
                            }))
                          }
                        >
                          {!hex && '∅'}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <div className="visibility-modal-actions visibility-modal-actions--split">
                <button
                  type="button"
                  className="tf-btn tf-btn--secondary tf-btn--sm"
                  disabled={savingAppearance}
                  onClick={handleResetAppearance}
                >
                  Reset Default
                </button>
                <div className="invite-item-actions">
                  <button
                    type="button"
                    className="tf-btn tf-btn--secondary"
                    onClick={() => setAppearanceModalOpen(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="tf-btn tf-btn--primary"
                    disabled={
                      savingAppearance ||
                      (appearance.bg_type === 'image' && !appearance.bg_image_url)
                    }
                  >
                    {savingAppearance ? 'Saving...' : 'Save Style'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {notifModalOpen && (
        <div
          className="visibility-modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setNotifModalOpen(false)
          }}
        >
          <div
            className="visibility-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="notif-prefs-modal-title"
          >
            <div className="visibility-modal-head">
              <div>
                <h2 id="notif-prefs-modal-title" className="tf-card-title">
                  Notification Preferences
                </h2>
                <p className="tf-card-desc">
                  Choose which alerts you want delivered. Disabled categories are enforced on the server.
                </p>
              </div>
              <button
                type="button"
                className="visibility-modal-close"
                aria-label="Close notification preferences"
                onClick={() => setNotifModalOpen(false)}
              >
                ×
              </button>
            </div>

            <form className="visibility-modal-form" onSubmit={handleSaveNotificationPrefs}>
              <div className="visibility-list">
                {NOTIFICATION_FIELDS.map(({ key, label, hint }) => (
                  <label key={key} className="notif-pref-row" htmlFor={`notif-${key}`}>
                    <div className="notif-pref-text">
                      <strong>{label}</strong>
                      <span>{hint}</span>
                    </div>
                    <input
                      id={`notif-${key}`}
                      type="checkbox"
                      className="tf-toggle-checkbox"
                      checked={Boolean(notifPrefs[key])}
                      onChange={(e) =>
                        setNotifPrefs((prev) => ({ ...prev, [key]: e.target.checked }))
                      }
                    />
                  </label>
                ))}
              </div>

              <div className="visibility-modal-actions">
                <button
                  type="button"
                  className="tf-btn tf-btn--secondary"
                  onClick={() => setNotifModalOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="tf-btn tf-btn--primary"
                  disabled={savingNotifPrefs}
                >
                  {savingNotifPrefs ? 'Saving...' : 'Save Preferences'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}

export function PublicProfileView({ userId, onBack, onOpenWorkspace }) {
  const [profile, setProfile] = useState(null)
  const [range, setRange] = useState('weekly')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState({ type: '', message: '' })

  const reloadProfile = useCallback(async (nextRange) => {
    const data = await fetchPublicProfile(userId, nextRange)
    setProfile(data)
  }, [userId])

  useEffect(() => {
    let active = true
    fetchPublicProfile(userId, range)
      .then((data) => {
        if (active) setProfile(data)
      })
      .catch((error) => {
        if (active) {
          setFeedback({ type: 'error', message: error.message || 'Could not load profile.' })
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [userId, range])

  const runFriendAction = async (actionFn, successMsg) => {
    setBusy(true)
    setFeedback({ type: '', message: '' })
    try {
      await actionFn()
      await reloadProfile(range)
      setFeedback({ type: 'success', message: successMsg })
    } catch (error) {
      setFeedback({ type: 'error', message: error.message })
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return (
      <div className="tf-loading-screen" style={{ minHeight: '50vh', background: 'transparent' }}>
        <div className="tf-spinner" />
        <span>Loading user profile...</span>
      </div>
    )
  }

  if (!profile) {
    return (
      <div className="profile-page">
        <button type="button" className="tf-btn tf-btn--secondary tf-btn--sm" onClick={onBack}>
          ← Back
        </button>
        <div className="tf-card">
          <div className="tf-empty">
            <strong>Profile unavailable</strong>
            {feedback.message || 'This user could not be found.'}
          </div>
        </div>
      </div>
    )
  }

  const vis = profile.visible_sections || {}
  const displayName = vis.basic_info && profile.full_name ? profile.full_name : `@${profile.username}`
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
                Add Friend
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
