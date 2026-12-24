import { useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import { resolveAssetUrl } from '../../services/api'
import { fetchNotifications, markNotificationsRead } from '../../services/profile'
import {
  dismissBackupRecommendation,
  fetchBackupRecommendations,
  updateTeamSuccession,
} from '../../services/teams'
import { Avatar } from '../Avatar'
import { ButtonSpinner } from '../Feedback/Feedback'
import { NavigationBar } from '../NavigationBar/NavigationBar'
import { TeamFlowLogo } from '../TeamFlowLogo'
import './DashboardLayout.css'

function getHexLuminance(hex) {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex || '')) return 246
  const r = parseInt(hex.slice(1, 3), 16)
  const g = parseInt(hex.slice(3, 5), 16)
  const b = parseInt(hex.slice(5, 7), 16)
  return 0.299 * r + 0.587 * g + 0.114 * b
}

function formatShortTime(iso) {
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

export function DashboardLayout({ activeTab, onSelectTab, children }) {
  const { user, logout } = useAuth()

  // Notifications state
  const [notifications, setNotifications] = useState([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [notifOpen, setNotifOpen] = useState(false)
  const notifRef = useRef(null)

  // Backup Leader Recommendation popup state (re-checked every 60s; 15-min backend cooldown)
  const [recommendations, setRecommendations] = useState([])
  const [selectedBackupId, setSelectedBackupId] = useState('')
  const [submittingRec, setSubmittingRec] = useState(false)
  const [recError, setRecError] = useState('')

  const activeRec = recommendations[0] || null
  const activeBackupChoice =
    selectedBackupId ||
    (activeRec ? String(activeRec.recommended_member.id) : '')

  useEffect(() => {
    let active = true
    const loadAlerts = async () => {
      try {
        const [notifData, recs] = await Promise.all([
          fetchNotifications(),
          fetchBackupRecommendations(),
        ])
        if (!active) return
        setNotifications(notifData.items || [])
        setUnreadCount(notifData.unread_count || 0)
        setRecommendations(recs || [])
      } catch {
        // Ignore transient polling failures
      }
    }

    loadAlerts()
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadAlerts()
      }
    }, 60000)

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        loadAlerts()
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange)

    return () => {
      active = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [])

  useEffect(() => {
    if (!notifOpen) return undefined
    const handleOutside = (event) => {
      if (notifRef.current && !notifRef.current.contains(event.target)) {
        setNotifOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [notifOpen])

  const handleToggleNotifications = async () => {
    const nextOpen = !notifOpen
    setNotifOpen(nextOpen)
    if (nextOpen && unreadCount > 0) {
      try {
        await markNotificationsRead()
        setUnreadCount(0)
        setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })))
      } catch {
        // Ignore read error
      }
    }
  }

  const handleAssignBackup = async () => {
    if (!activeRec || !activeBackupChoice) return
    setSubmittingRec(true)
    setRecError('')
    try {
      await updateTeamSuccession(activeRec.team_id, {
        backup_leader_id: Number(activeBackupChoice),
      })
      setRecommendations((prev) => prev.filter((r) => r.team_id !== activeRec.team_id))
      setSelectedBackupId('')
    } catch (error) {
      setRecError(error.message || 'Could not assign backup leader.')
    } finally {
      setSubmittingRec(false)
    }
  }

  const handleDismissRecommendation = async () => {
    if (!activeRec) return
    setSubmittingRec(true)
    setRecError('')
    try {
      await dismissBackupRecommendation(activeRec.team_id)
      setRecommendations((prev) => prev.filter((r) => r.team_id !== activeRec.team_id))
      setSelectedBackupId('')
    } catch (error) {
      setRecError(error.message || 'Could not dismiss reminder.')
    } finally {
      setSubmittingRec(false)
    }
  }

  // Sample average luminance of custom background image for adaptive text contrast
  const bgTypeSetting = user?.appearance_settings?.bg_type || 'default'
  const bgImageSetting = user?.appearance_settings?.bg_image_url || ''
  const [imageLuminance, setImageLuminance] = useState(95)

  useEffect(() => {
    if (bgTypeSetting !== 'image' || !bgImageSetting) return undefined
    let active = true
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas')
        canvas.width = 24
        canvas.height = 24
        const ctx = canvas.getContext('2d')
        if (!ctx) return
        ctx.drawImage(img, 0, 0, 24, 24)
        const { data } = ctx.getImageData(0, 0, 24, 24)
        let sum = 0
        const pixels = data.length / 4
        for (let i = 0; i < data.length; i += 4) {
          sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
        }
        if (active && pixels > 0) setImageLuminance(sum / pixels)
      } catch {
        if (active) setImageLuminance(95)
      }
    }
    img.src = resolveAssetUrl(bgImageSetting)
    return () => {
      active = false
    }
  }, [bgTypeSetting, bgImageSetting])

  const { shellStyle, shellClass } = useMemo(() => {
    const app = user?.appearance_settings || {}
    const bgType = app.bg_type || 'default'
    const opacity =
      typeof app.card_opacity === 'number'
        ? Math.min(1, Math.max(0.35, app.card_opacity))
        : 1
    const borderColor = app.card_border_color || ''

    const style = {}
    if (opacity < 1) {
      style['--tf-card-bg'] = `rgba(255, 255, 255, ${opacity})`
      style['--tf-card-blur'] = 'blur(14px)'
    }
    if (borderColor) {
      style['--tf-card-border'] = borderColor
    }

    const classes = []
    let bgLuminance = 246

    if (bgType === 'color' && app.bg_color) {
      style.backgroundColor = app.bg_color
      style.backgroundImage = 'none'
      bgLuminance = getHexLuminance(app.bg_color)
      if (bgLuminance < 150) classes.push('tf-shell--dark-bg')
    } else if (bgType === 'image' && app.bg_image_url) {
      const bgUrl = resolveAssetUrl(app.bg_image_url)
      style.backgroundImage = `url("${bgUrl}")`
      style.backgroundSize = 'cover'
      style.backgroundPosition = 'center'
      style.backgroundAttachment = 'fixed'
      bgLuminance = imageLuminance
      classes.push('tf-shell--image-bg')
      if (bgLuminance < 150) classes.push('tf-shell--dark-bg')
    }

    // Blended luminance of translucent white card over the underlying background
    const effectiveCardLuminance = opacity * 255 + (1 - opacity) * bgLuminance
    if (effectiveCardLuminance < 175) {
      classes.push('tf-shell--light-card-text')
    }

    return { shellStyle: style, shellClass: classes.join(' ') }
  }, [user?.appearance_settings, imageLuminance])

  return (
    <div className={`tf-shell ${shellClass}`} style={shellStyle}>
      <header className="tf-topbar-wrap">
        <div className="tf-topbar">
          <button
            type="button"
            className="tf-topbar-brand"
            onClick={() => onSelectTab('teams')}
            aria-label="Go to Teams"
          >
            <TeamFlowLogo />
          </button>

          <div className="tf-topbar-actions">
            <div className="tf-notif-wrap" ref={notifRef}>
              <button
                type="button"
                className={`tf-notif-btn ${
                  notifications.some((n) => !n.is_read && n.type === 'deadline_urgent_10m')
                    ? 'tf-notif-btn--urgent tf-anim-danger-urgent'
                    : ''
                }`}
                onClick={handleToggleNotifications}
                aria-label="Notifications"
                aria-expanded={notifOpen}
                title="Notifications"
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
                  <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                  <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                </svg>
                {unreadCount > 0 && (
                  <span className="tf-notif-badge tf-anim-pop">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="tf-notif-popover tf-anim-pop" role="region" aria-label="Recent notifications">
                  <div className="tf-notif-head">
                    <strong>Notifications</strong>
                    <span>{notifications.length} recent</span>
                  </div>
                  {notifications.length === 0 ? (
                    <p className="tf-notif-empty">No notifications yet.</p>
                  ) : (
                    <ul className="tf-notif-list">
                      {notifications.map((n) => {
                        const isUrgent10m = n.type === 'deadline_urgent_10m'
                        const isOverdue = n.type === 'task_overdue'
                        return (
                          <li
                            key={n.id}
                            className={`tf-notif-item ${!n.is_read ? 'tf-notif-item--unread' : ''} ${
                              isUrgent10m
                                ? 'tf-notif-item--urgent tf-anim-danger-urgent'
                                : isOverdue
                                  ? 'tf-notif-item--overdue'
                                  : ''
                            }`}
                          >
                            {isUrgent10m && (
                              <span className="tf-danger-pill" aria-label="Urgent 10 minute deadline warning">
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                                  <path d="M12 2L1 21h22L12 2zm1 15h-2v-2h2v2zm0-4h-2V9h2v4z" />
                                </svg>
                                10 MIN DANGER ALERT
                              </span>
                            )}
                            <p>{n.message}</p>
                            <time>{formatShortTime(n.created_at)}</time>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              className="tf-topbar-user"
              onClick={() => onSelectTab('profile')}
              title="View your profile"
            >
              <Avatar src={user?.avatar_url} name={user?.full_name} size={32} />
              <div className="tf-topbar-user-meta">
                <span className="tf-topbar-user-name">{user?.full_name}</span>
                <span className="tf-topbar-user-handle">@{user?.username}</span>
              </div>
            </button>

            <button
              type="button"
              className="tf-logout-btn"
              onClick={logout}
            >
              Log out
            </button>
          </div>
        </div>
      </header>

      <main className="tf-shell-main">{children}</main>

      <NavigationBar activeTab={activeTab} onSelectTab={onSelectTab} />

      {/* Backup Leader Recommendation Popup (repeats every 15 minutes until chosen) */}
      {activeRec && (
        <div className="tf-modal-backdrop" role="presentation">
          <div
            className="tf-modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="backup-rec-title"
          >
            <div className="tf-modal-head">
              <div>
                <span className="tf-badge tf-badge--owner">Leadership Succession</span>
                <h2 id="backup-rec-title" className="tf-card-title" style={{ marginTop: 8 }}>
                  Choose a Backup Leader for {activeRec.team_name}
                </h2>
                <p className="tf-card-desc">
                  A member joined your team. Selecting a backup leader ensures automatic continuity if you are ever inactive.
                </p>
              </div>
            </div>

            <div className="tf-rec-highlight">
              <Avatar
                src={activeRec.recommended_member.avatar_url}
                name={activeRec.recommended_member.full_name}
                size={40}
              />
              <div>
                <strong>{activeRec.recommended_member.full_name}</strong>
                <span>
                  @{activeRec.recommended_member.username} · Recommended newest member
                </span>
              </div>
            </div>

            <div className="tf-rec-select-group">
              <label htmlFor="backup-rec-select" className="form-label">
                Select Backup Leader
              </label>
              <select
                id="backup-rec-select"
                className="tf-select"
                value={activeBackupChoice}
                onChange={(e) => setSelectedBackupId(e.target.value)}
              >
                {activeRec.eligible_members.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.full_name} (@{member.username})
                    {member.id === activeRec.recommended_member.id ? ' — Recommended' : ''}
                  </option>
                ))}
              </select>
            </div>

            {recError && <p className="tf-alert tf-alert--error">{recError}</p>}

            <div className="tf-modal-actions">
              <button
                type="button"
                className="tf-btn tf-btn--secondary"
                disabled={submittingRec}
                onClick={handleDismissRecommendation}
              >
                Remind Me in 15 min
              </button>
              <button
                type="button"
                className="tf-btn tf-btn--primary"
                disabled={submittingRec || !activeBackupChoice}
                onClick={handleAssignBackup}
              >
                {submittingRec && <ButtonSpinner />}
                <span>{submittingRec ? 'Saving...' : 'Set Backup Leader'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
