import { useCallback, useEffect, useMemo, useState } from 'react'
import { Avatar } from '../../components/Avatar'
import { ButtonSpinner, ErrorState } from '../../components/Feedback/Feedback'
import {
  HostPanelSkeleton,
  TeamsPageSkeleton,
  useDelayedLoading,
} from '../../components/Skeleton/Skeleton'
import { useAuth } from '../../context/AuthContext'
import { getSnapshot, setSnapshot } from '../../services/cache'
import {
  acceptInvitation,
  cancelTeamInvitation,
  createTeam,
  deleteTeam,
  fetchLeadershipHistory,
  fetchMyTeams,
  fetchPendingInvitations,
  fetchTeamDetail,
  fetchTeamInvitations,
  joinTeamByCode,
  leaveTeam,
  recoverTeamLeadership,
  rejectInvitation,
  removeTeamMember,
  sendTeamInvitation,
  transferTeamOwnership,
  updateMemberRole,
  updateTeam,
  updateTeamSuccession,
} from '../../services/teams'
import './TeamsPage.css'

const INACTIVITY_PRESETS = [7, 15, 30]

function formatShortDate(iso) {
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

export function TeamsPage({ onOpenWorkspace, onViewProfile }) {
  const { user } = useAuth()
  const initialSnap = getSnapshot('teams:page')
  const [teams, setTeams] = useState(() => initialSnap?.teams || [])
  const [pendingInvites, setPendingInvites] = useState(() => initialSnap?.pendingInvites || [])
  const [loading, setLoading] = useState(() => !initialSnap)
  const [loadError, setLoadError] = useState('')
  const [manageError, setManageError] = useState('')
  const [busyAction, setBusyAction] = useState('')
  const [feedback, setFeedback] = useState({ type: '', message: '' })

  // Create team form
  const [createName, setCreateName] = useState('')
  const [createDesc, setCreateDesc] = useState('')
  const [creating, setCreating] = useState(false)

  // Join by code form
  const [inviteCode, setInviteCode] = useState('')
  const [joining, setJoining] = useState(false)

  // Host / Manage state
  const [managedTeamId, setManagedTeamId] = useState(() => {
    const hosted = (initialSnap?.teams || []).filter(
      (t) => t.my_role === 'owner' || t.my_role === 'manager'
    )
    return hosted[0]?.id ?? null
  })
  const initialManagedSnap = managedTeamId ? getSnapshot(`teams:manage:${managedTeamId}`) : null
  const [managedDetail, setManagedDetail] = useState(() => initialManagedSnap?.detail || null)
  const [sentInvites, setSentInvites] = useState(() => initialManagedSnap?.invites || [])
  const [loadingManage, setLoadingManage] = useState(false)
  const [inviteTarget, setInviteTarget] = useState('')
  const [editName, setEditName] = useState(() => initialManagedSnap?.detail?.name || '')
  const [editDesc, setEditDesc] = useState(() => initialManagedSnap?.detail?.description || '')
  const [savingTeamToggle, setSavingTeamToggle] = useState(false)
  const [transferTargetId, setTransferTargetId] = useState('')
  const [backupLeaderId, setBackupLeaderId] = useState(() =>
    initialManagedSnap?.detail?.backup_leader_id
      ? String(initialManagedSnap.detail.backup_leader_id)
      : ''
  )
  const [inactivityDays, setInactivityDays] = useState(
    () => initialManagedSnap?.detail?.inactivity_days || 15
  )
  const [savingSuccession, setSavingSuccession] = useState(false)
  const [transferHistory, setTransferHistory] = useState(() => initialManagedSnap?.history || [])
  const [copiedCode, setCopiedCode] = useState('')

  const showPageSkeleton = useDelayedLoading(loading)
  const isWaitingForManaged =
    Boolean(managedTeamId) &&
    (loadingManage || !managedDetail || managedDetail.id !== managedTeamId)
  const showHostSkeleton = useDelayedLoading(isWaitingForManaged)

  const hostedTeams = useMemo(
    () => teams.filter((team) => team.my_role === 'owner' || team.my_role === 'manager'),
    [teams]
  )

  const showNotice = (type, message) => {
    setFeedback({ type, message })
  }

  const loadTeamsAndInvites = useCallback(async ({ force = false, showSkeleton = false } = {}) => {
    if (showSkeleton) setLoading(true)
    setLoadError('')
    try {
      const [myTeams, myInvites] = await Promise.all([
        fetchMyTeams({ force }),
        fetchPendingInvitations(),
      ])
      setTeams(myTeams)
      setPendingInvites(myInvites)
      setSnapshot('teams:page', { teams: myTeams, pendingInvites: myInvites })
      setManagedTeamId((prev) => {
        const hosted = myTeams.filter(
          (t) => t.my_role === 'owner' || t.my_role === 'manager'
        )
        if (prev && hosted.some((t) => t.id === prev)) return prev
        return hosted[0]?.id ?? null
      })
    } catch (error) {
      const msg = error.message || 'Failed to load teams.'
      setLoadError(msg)
      showNotice('error', msg)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    ;(async () => {
      try {
        const [myTeams, myInvites] = await Promise.all([
          fetchMyTeams(),
          fetchPendingInvitations(),
        ])
        if (!active) return
        setTeams(myTeams)
        setPendingInvites(myInvites)
        setSnapshot('teams:page', { teams: myTeams, pendingInvites: myInvites })
        setLoadError('')
        setManagedTeamId((prev) => {
          const hosted = myTeams.filter(
            (t) => t.my_role === 'owner' || t.my_role === 'manager'
          )
          if (prev && hosted.some((t) => t.id === prev)) return prev
          return hosted[0]?.id ?? null
        })
      } catch (error) {
        if (active) {
          const msg = error.message || 'Failed to load teams.'
          setLoadError(msg)
        }
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => {
      active = false
    }
  }, [])

  const loadManagedTeam = useCallback(async (teamId) => {
    if (!teamId) {
      setManagedDetail(null)
      setSentInvites([])
      setManageError('')
      return
    }
    setLoadingManage(true)
    setManageError('')
    try {
      const [detail, invites, history] = await Promise.all([
        fetchTeamDetail(teamId),
        fetchTeamInvitations(teamId),
        fetchLeadershipHistory(teamId),
      ])
      setManagedDetail(detail)
      setSentInvites(invites)
      setTransferHistory(history)
      setSnapshot(`teams:manage:${teamId}`, { detail, invites, history })
      setEditName(detail.name)
      setEditDesc(detail.description || '')
      setBackupLeaderId(detail.backup_leader_id ? String(detail.backup_leader_id) : '')
      setInactivityDays(detail.inactivity_days || 15)
      setTransferTargetId('')
    } catch (error) {
      const msg = error.message || 'Failed to load team management details.'
      setManageError(msg)
      showNotice('error', msg)
    } finally {
      setLoadingManage(false)
    }
  }, [])

  useEffect(() => {
    if (!managedTeamId) return undefined
    let active = true
    const cached = getSnapshot(`teams:manage:${managedTeamId}`)
    Promise.all([
      fetchTeamDetail(managedTeamId),
      fetchTeamInvitations(managedTeamId),
      fetchLeadershipHistory(managedTeamId),
    ])
      .then(([detail, invites, history]) => {
        if (!active) return
        setManageError('')
        setManagedDetail(detail)
        setSentInvites(invites)
        setTransferHistory(history)
        setSnapshot(`teams:manage:${managedTeamId}`, { detail, invites, history })
        setEditName(detail.name)
        setEditDesc(detail.description || '')
        setBackupLeaderId(detail.backup_leader_id ? String(detail.backup_leader_id) : '')
        setInactivityDays(detail.inactivity_days || 15)
        setTransferTargetId('')
      })
      .catch((error) => {
        if (active && !cached) {
          const msg = error.message || 'Failed to load team management details.'
          setManageError(msg)
        }
      })
    return () => {
      active = false
    }
  }, [managedTeamId])

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        fetchMyTeams({ force: true })
          .then((myTeams) => setTeams(myTeams))
          .catch(() => {})
        fetchPendingInvitations()
          .then((myInvites) => setPendingInvites(myInvites))
          .catch(() => {})
        if (managedTeamId) {
          Promise.all([
            fetchTeamDetail(managedTeamId),
            fetchTeamInvitations(managedTeamId),
            fetchLeadershipHistory(managedTeamId),
          ])
            .then(([detail, invites, history]) => {
              setManagedDetail(detail)
              setSentInvites(invites)
              setTransferHistory(history)
            })
            .catch(() => {})
        }
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => document.removeEventListener('visibilitychange', onVisibilityChange)
  }, [managedTeamId])

  const handleCreateTeam = async (event) => {
    event.preventDefault()
    if (createName.trim().length < 2) {
      showNotice('error', 'Team name must be at least 2 characters.')
      return
    }
    setCreating(true)
    try {
      const created = await createTeam({
        name: createName.trim(),
        description: createDesc.trim(),
      })
      setCreateName('')
      setCreateDesc('')
      showNotice(
        'success',
        `Created "${created.name}" — Invite code: ${created.invite_code}`
      )
      await loadTeamsAndInvites()
      setManagedTeamId(created.id)
    } catch (error) {
      showNotice('error', error.message)
    } finally {
      setCreating(false)
    }
  }

  const handleJoinByCode = async (event) => {
    event.preventDefault()
    if (!inviteCode.trim()) {
      showNotice('error', 'Enter a team invitation code first.')
      return
    }
    setJoining(true)
    try {
      const joined = await joinTeamByCode(inviteCode.trim())
      setInviteCode('')
      showNotice('success', `You joined "${joined.name}".`)
      await loadTeamsAndInvites()
    } catch (error) {
      showNotice('error', error.message)
    } finally {
      setJoining(false)
    }
  }

  const handleRespondInvite = async (invitationId, action) => {
    const actionKey = `invite-${action}-${invitationId}`
    setBusyAction(actionKey)
    try {
      if (action === 'accept') {
        await acceptInvitation(invitationId)
        showNotice('success', 'Invitation accepted! You are now a team member.')
      } else {
        await rejectInvitation(invitationId)
        showNotice('success', 'Invitation declined.')
      }
      await loadTeamsAndInvites({ force: true })
    } catch (error) {
      showNotice('error', error.message)
    } finally {
      setBusyAction('')
    }
  }

  const handleSendInvite = async (event) => {
    event.preventDefault()
    if (!managedTeamId || !inviteTarget.trim()) return
    setBusyAction('send-invite')
    try {
      const sent = await sendTeamInvitation(managedTeamId, inviteTarget.trim())
      setInviteTarget('')
      showNotice(
        'success',
        `Invitation sent to @${sent.invitee.username}. They will join once they accept.`
      )
      await loadManagedTeam(managedTeamId)
    } catch (error) {
      showNotice('error', error.message)
    } finally {
      setBusyAction('')
    }
  }

  const handleCancelInvite = async (invitationId) => {
    setBusyAction(`cancel-inv-${invitationId}`)
    try {
      await cancelTeamInvitation(invitationId)
      showNotice('success', 'Pending invitation cancelled.')
      await loadManagedTeam(managedTeamId)
    } catch (error) {
      showNotice('error', error.message)
    } finally {
      setBusyAction('')
    }
  }

  const handleUpdateSettings = async (event) => {
    event.preventDefault()
    if (!managedTeamId) return
    setBusyAction('save-details')
    try {
      await updateTeam(managedTeamId, {
        name: editName.trim(),
        description: editDesc.trim(),
      })
      showNotice('success', 'Team details updated.')
      await Promise.all([loadTeamsAndInvites({ force: true }), loadManagedTeam(managedTeamId)])
    } catch (error) {
      showNotice('error', error.message)
    } finally {
      setBusyAction('')
    }
  }

  const handleToggleTeamSetting = async (field, nextValue, label) => {
    if (!managedTeamId || savingTeamToggle) return
    setSavingTeamToggle(true)
    try {
      await updateTeam(managedTeamId, { [field]: nextValue })
      showNotice('success', `${label} ${nextValue ? 'enabled' : 'disabled'}.`)
      await Promise.all([loadTeamsAndInvites(), loadManagedTeam(managedTeamId)])
    } catch (error) {
      showNotice('error', error.message)
    } finally {
      setSavingTeamToggle(false)
    }
  }

  const handleChangeRole = async (memberUserId, nextRole) => {
    try {
      await updateMemberRole(managedTeamId, memberUserId, nextRole)
      showNotice('success', `Updated member role to ${nextRole}.`)
      await loadManagedTeam(managedTeamId)
    } catch (error) {
      showNotice('error', error.message)
    }
  }

  const handleRemoveMember = async (memberUserId, memberName) => {
    if (!window.confirm(`Remove ${memberName} from this team?`)) return
    setBusyAction(`remove-${memberUserId}`)
    try {
      await removeTeamMember(managedTeamId, memberUserId)
      showNotice('success', `${memberName} was removed from the team.`)
      await Promise.all([loadTeamsAndInvites({ force: true }), loadManagedTeam(managedTeamId)])
    } catch (error) {
      showNotice('error', error.message)
    } finally {
      setBusyAction('')
    }
  }

  const handleTransferOwnership = async () => {
    if (!transferTargetId || !managedDetail) return
    const targetMember = managedDetail.members.find(
      (m) => String(m.user_id) === String(transferTargetId)
    )
    if (!targetMember) return
    const confirmed = window.confirm(
      `Transfer ownership of "${managedDetail.name}" to ${targetMember.user.full_name} (@${targetMember.user.username})? You will become a normal team member.`
    )
    if (!confirmed) return

    setBusyAction('transfer-owner')
    try {
      await transferTeamOwnership(managedDetail.id, targetMember.user_id)
      showNotice(
        'success',
        `Ownership transferred to ${targetMember.user.full_name}.`
      )
      await loadTeamsAndInvites({ force: true })
    } catch (error) {
      showNotice('error', error.message)
    } finally {
      setBusyAction('')
    }
  }

  const handleDeleteTeam = async (targetTeam = managedDetail) => {
    if (!targetTeam) return
    const confirmed = window.confirm(
      `Permanently delete "${targetTeam.name}" along with its messages, tasks, and work submissions?`
    )
    if (!confirmed) return
    setBusyAction(`delete-team-${targetTeam.id}`)
    try {
      await deleteTeam(targetTeam.id)
      showNotice('success', `Deleted "${targetTeam.name}".`)
      await loadTeamsAndInvites({ force: true })
    } catch (error) {
      showNotice('error', error.message)
    } finally {
      setBusyAction('')
    }
  }

  const handleLeaveTeam = async (team) => {
    const confirmed = window.confirm(
      `Leave "${team.name}"? You will lose access to its workspace, chat, and tasks unless invited again.`
    )
    if (!confirmed) return
    setBusyAction(`leave-team-${team.id}`)
    try {
      await leaveTeam(team.id)
      showNotice('success', `You left "${team.name}".`)
      await loadTeamsAndInvites({ force: true })
    } catch (error) {
      showNotice('error', error.message)
    } finally {
      setBusyAction('')
    }
  }

  const handleSaveSuccession = async (event) => {
    event.preventDefault()
    if (!managedDetail) return
    setSavingSuccession(true)
    try {
      await updateTeamSuccession(managedDetail.id, {
        backup_leader_id: backupLeaderId ? Number(backupLeaderId) : null,
        inactivity_days: Number(inactivityDays),
      })
      showNotice('success', 'Leadership succession settings saved.')
      await Promise.all([loadTeamsAndInvites(), loadManagedTeam(managedDetail.id)])
    } catch (error) {
      showNotice('error', error.message)
    } finally {
      setSavingSuccession(false)
    }
  }

  const handleRecoverLeadership = async (team) => {
    const confirmed = window.confirm(
      `Execute authorized leadership recovery for "${team.name}" and become the new team leader? All tasks, messages, files, and history will be preserved.`
    )
    if (!confirmed) return
    setBusyAction(`recover-${team.id}`)
    try {
      await recoverTeamLeadership(team.id, user?.id)
      showNotice('success', `Leadership of "${team.name}" recovered successfully.`)
      await loadTeamsAndInvites({ force: true })
    } catch (error) {
      showNotice('error', error.message)
    } finally {
      setBusyAction('')
    }
  }

  const handleCopyCode = async (code) => {
    try {
      await navigator.clipboard.writeText(code)
      setCopiedCode(code)
      setTimeout(() => setCopiedCode(''), 1800)
    } catch {
      showNotice('success', `Invite code: ${code}`)
    }
  }

  const transferableMembers = useMemo(() => {
    if (!managedDetail) return []
    return managedDetail.members.filter((m) => m.user_id !== user?.id)
  }, [managedDetail, user])

  if (loading) {
    return showPageSkeleton ? <TeamsPageSkeleton /> : null
  }

  if (loadError && teams.length === 0 && pendingInvites.length === 0) {
    return (
      <div className="teams-page">
        <div className="tf-page-head">
          <div>
            <h1 className="tf-page-title">Teams</h1>
            <p className="tf-page-subtitle">
              Create new project teams, respond to invitations, and manage teams you host.
            </p>
          </div>
        </div>
        <div className="tf-card">
          <ErrorState
            title="Could not load your teams"
            message={loadError}
            onRetry={() => loadTeamsAndInvites({ force: true, showSkeleton: true })}
          />
        </div>
      </div>
    )
  }

  return (
    <div className="teams-page">
      <div className="tf-page-head">
        <div>
          <h1 className="tf-page-title">Teams</h1>
          <p className="tf-page-subtitle">
            Create new project teams, respond to invitations, and manage teams you host.
          </p>
        </div>
        <div className="teams-summary-pills">
          <span className="teams-pill">
            <strong>{teams.length}</strong> Joined
          </span>
          <span className="teams-pill">
            <strong>{hostedTeams.length}</strong> Hosted
          </span>
          {pendingInvites.length > 0 && (
            <span className="teams-pill teams-pill--accent">
              <strong>{pendingInvites.length}</strong> Pending Invites
            </span>
          )}
        </div>
      </div>

      {feedback.message && (
        <div className={`tf-alert tf-alert--${feedback.type}`} role="status">
          {feedback.message}
        </div>
      )}

      {/* Top Grid: A. Create a Team & B. Join a Team */}
      <div className="teams-action-grid">
        {/* A. Create a Team */}
        <section className="tf-card" aria-labelledby="create-team-heading">
          <div className="tf-card-head">
            <div>
              <h2 id="create-team-heading" className="tf-card-title">
                Create a Team
              </h2>
              <p className="tf-card-desc">
                Start a new workspace — you automatically become the team owner with a shareable code.
              </p>
            </div>
            <span className="teams-section-tag">Create</span>
          </div>

          <form className="teams-form" onSubmit={handleCreateTeam}>
            <div className="teams-field">
              <label htmlFor="team-name" className="form-label">
                Team Name
              </label>
              <input
                id="team-name"
                type="text"
                className="tf-input"
                placeholder="e.g. Product Engineering"
                value={createName}
                onChange={(e) => setCreateName(e.target.value)}
                required
              />
            </div>

            <div className="teams-field">
              <label htmlFor="team-desc" className="form-label">
                Description
              </label>
              <textarea
                id="team-desc"
                className="tf-textarea"
                placeholder="What is this team working on?"
                value={createDesc}
                onChange={(e) => setCreateDesc(e.target.value)}
              />
            </div>

            <button
              type="submit"
              className="tf-btn tf-btn--primary"
              disabled={creating}
            >
              {creating && <ButtonSpinner />}
              <span>{creating ? 'Creating Team...' : 'Create Team'}</span>
            </button>
          </form>
        </section>

        {/* B. Join a Team */}
        <section className="tf-card" aria-labelledby="join-team-heading">
          <div className="tf-card-head">
            <div>
              <h2 id="join-team-heading" className="tf-card-title">
                Join a Team
              </h2>
              <p className="tf-card-desc">
                Enter an invitation code or respond to your pending invitations.
              </p>
            </div>
            <span className="teams-section-tag">Join</span>
          </div>

          <form className="join-code-row" onSubmit={handleJoinByCode}>
            <input
              type="text"
              className="tf-input"
              placeholder="Enter invite code (e.g. TF-8K2P9A)"
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
              aria-label="Team invitation code"
            />
            <button
              type="submit"
              className="tf-btn tf-btn--primary"
              disabled={joining}
            >
              {joining && <ButtonSpinner />}
              <span>{joining ? 'Joining...' : 'Join'}</span>
            </button>
          </form>

          <div className="invites-block">
            <h3 className="teams-subhead">
              Pending Invitations ({pendingInvites.length})
            </h3>
            {pendingInvites.length === 0 ? (
              <div className="tf-empty">
                <strong>No pending invitations</strong>
                When a team owner invites you, it will appear here for your approval.
              </div>
            ) : (
              <ul className="invites-list">
                {pendingInvites.map((inv) => (
                  <li key={inv.id} className="invite-item">
                    <div className="invite-item-info">
                      <strong>{inv.team_name}</strong>
                      <span>
                        Invited by {inv.invited_by.full_name} (@{inv.invited_by.username})
                      </span>
                    </div>
                    <div className="invite-item-actions">
                      <button
                        type="button"
                        className="tf-btn tf-btn--primary tf-btn--sm"
                        disabled={Boolean(busyAction)}
                        onClick={() => handleRespondInvite(inv.id, 'accept')}
                      >
                        {busyAction === `invite-accept-${inv.id}` && <ButtonSpinner />}
                        <span>Accept</span>
                      </button>
                      <button
                        type="button"
                        className="tf-btn tf-btn--secondary tf-btn--sm"
                        disabled={Boolean(busyAction)}
                        onClick={() => handleRespondInvite(inv.id, 'reject')}
                      >
                        {busyAction === `invite-reject-${inv.id}` && <ButtonSpinner />}
                        <span>Reject</span>
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>

      {/* C. Host / Manage a Team */}
      <section className="tf-card host-section" aria-labelledby="host-team-heading">
        <div className="tf-card-head">
          <div>
            <h2 id="host-team-heading" className="tf-card-title">
              Host &amp; Manage Teams
            </h2>
            <p className="tf-card-desc">
              Manage members, invite collaborators, edit team details, or transfer ownership.
            </p>
          </div>
          <span className="teams-section-tag">Host</span>
        </div>

        {hostedTeams.length === 0 ? (
          <div className="tf-empty">
            <strong>You aren&apos;t hosting any teams yet</strong>
            Create a team above to become a team owner and access management controls.
          </div>
        ) : (
          <div className="host-layout">
            <div className="host-selector" role="tablist" aria-label="Hosted teams">
              {hostedTeams.map((team) => (
                <button
                  key={team.id}
                  type="button"
                  role="tab"
                  aria-selected={managedTeamId === team.id}
                  className={`host-tab ${
                    managedTeamId === team.id ? 'host-tab--active' : ''
                  }`}
                  onClick={() => setManagedTeamId(team.id)}
                >
                  <span className="host-tab-name">{team.name}</span>
                  <span className="host-tab-meta">
                    <span className={`tf-badge tf-badge--${team.my_role}`}>
                      {team.my_role}
                    </span>
                    <span>{team.member_count} members</span>
                  </span>
                </button>
              ))}
            </div>

            <div className="host-panel">
              {manageError && (!managedDetail || managedDetail.id !== managedTeamId) ? (
                <ErrorState
                  title="Could not load team controls"
                  message={manageError}
                  onRetry={() => loadManagedTeam(managedTeamId)}
                  retrying={loadingManage}
                />
              ) : isWaitingForManaged ? (
                showHostSkeleton ? <HostPanelSkeleton /> : null
              ) : (
                <>
                  <div className="host-code-bar">
                    <div>
                      <span className="host-code-label">Team Invite Code</span>
                      <code className="host-code-value">{managedDetail.invite_code}</code>
                    </div>
                    <div className="host-code-actions">
                      <button
                        type="button"
                        className="tf-btn tf-btn--secondary tf-btn--sm"
                        onClick={() => handleCopyCode(managedDetail.invite_code)}
                      >
                        {copiedCode === managedDetail.invite_code ? 'Copied!' : 'Copy Code'}
                      </button>
                      <button
                        type="button"
                        className="tf-btn tf-btn--primary tf-btn--sm"
                        onClick={() => onOpenWorkspace(managedDetail.id)}
                      >
                        Open Workspace
                      </button>
                    </div>
                  </div>

                  {/* Invite by username/email */}
                  <div className="host-subsection">
                    <h3 className="teams-subhead">Invite Member</h3>
                    <form className="join-code-row" onSubmit={handleSendInvite}>
                      <input
                        type="text"
                        className="tf-input"
                        placeholder="Username or email address"
                        value={inviteTarget}
                        onChange={(e) => setInviteTarget(e.target.value)}
                      />
                      <button
                        type="submit"
                        className="tf-btn tf-btn--primary"
                        disabled={busyAction === 'send-invite'}
                      >
                        {busyAction === 'send-invite' && <ButtonSpinner />}
                        <span>{busyAction === 'send-invite' ? 'Sending...' : 'Send Invite'}</span>
                      </button>
                    </form>

                    {sentInvites.length > 0 && (
                      <div className="sent-invites">
                        <span className="sent-invites-label">Pending sent invitations:</span>
                        <div className="sent-invites-chips">
                          {sentInvites.map((inv) => (
                            <span key={inv.id} className="sent-invite-chip">
                              @{inv.invitee.username}
                              <button
                                type="button"
                                onClick={() => handleCancelInvite(inv.id)}
                                aria-label={`Cancel invitation for ${inv.invitee.username}`}
                              >
                                ×
                              </button>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Member roster */}
                  <div className="host-subsection">
                    <h3 className="teams-subhead">
                      Team Members ({managedDetail.member_count})
                    </h3>
                    <ul className="member-manage-list">
                      {managedDetail.members.map((member) => {
                        const isSelf = member.user_id === user?.id
                        const isOwnerRole = member.role === 'owner'
                        const canManageRoles =
                          managedDetail.my_role === 'owner' && !isOwnerRole
                        const canRemove =
                          !isOwnerRole &&
                          !isSelf &&
                          (managedDetail.my_role === 'owner' ||
                            (managedDetail.my_role === 'manager' &&
                              member.role === 'member'))

                        return (
                          <li key={member.id} className="member-manage-row">
                            <button
                              type="button"
                              className="member-manage-user friend-user--clickable"
                              onClick={() => onViewProfile?.(member.user_id)}
                            >
                              <Avatar
                                src={member.user.avatar_url}
                                name={member.user.full_name}
                                size={36}
                              />
                              <div>
                                <strong>
                                  {member.user.full_name} {isSelf ? '(You)' : ''}
                                </strong>
                                <span>@{member.user.username}</span>
                              </div>
                            </button>

                            <div className="member-manage-controls">
                              <span className={`tf-badge tf-badge--${member.role}`}>
                                {member.role}
                              </span>
                              {canManageRoles && (
                                <select
                                  className="tf-select member-role-select"
                                  value={member.role}
                                  onChange={(e) =>
                                    handleChangeRole(member.user_id, e.target.value)
                                  }
                                  aria-label={`Change role for ${member.user.full_name}`}
                                >
                                  <option value="member">Member</option>
                                  <option value="manager">Manager</option>
                                </select>
                              )}
                              {canRemove && (
                                <button
                                  type="button"
                                  className="tf-btn tf-btn--danger tf-btn--sm"
                                  disabled={busyAction === `remove-${member.user_id}`}
                                  onClick={() =>
                                    handleRemoveMember(
                                      member.user_id,
                                      member.user.full_name
                                    )
                                  }
                                >
                                  {busyAction === `remove-${member.user_id}` && <ButtonSpinner />}
                                  <span>Remove</span>
                                </button>
                              )}
                            </div>
                          </li>
                        )
                      })}
                    </ul>
                  </div>

                  {/* Team Workspace Feature Toggles (Owner sees all 3; Manager sees Blog toggle) */}
                  <div className="host-subsection team-toggles-box">
                    <h3 className="teams-subhead">Workspace Permissions &amp; Visibility</h3>
                    <div className="team-toggles-list">
                      {managedDetail.my_role === 'owner' && (
                        <>
                          <label className="team-toggle-row">
                            <div>
                              <strong>Public Contribution Visibility</strong>
                              <span>
                                Allow all team members to view everyone&apos;s contribution records (otherwise Owner-only).
                              </span>
                            </div>
                            <input
                              type="checkbox"
                              className="tf-toggle-checkbox"
                              disabled={savingTeamToggle}
                              checked={Boolean(managedDetail.contributions_public)}
                              onChange={(e) =>
                                handleToggleTeamSetting(
                                  'contributions_public',
                                  e.target.checked,
                                  'Public contribution visibility'
                                )
                              }
                            />
                          </label>

                          <label className="team-toggle-row">
                            <div>
                              <strong>Allow Member Self-Created Tasks</strong>
                              <span>
                                Let regular members create and manage their own self-tasks before completion.
                              </span>
                            </div>
                            <input
                              type="checkbox"
                              className="tf-toggle-checkbox"
                              disabled={savingTeamToggle}
                              checked={Boolean(managedDetail.allow_member_self_tasks)}
                              onChange={(e) =>
                                handleToggleTeamSetting(
                                  'allow_member_self_tasks',
                                  e.target.checked,
                                  'Member self-created tasks'
                                )
                              }
                            />
                          </label>
                        </>
                      )}

                      <label className="team-toggle-row">
                        <div>
                          <strong>Allow Members to Publish Blog Posts</strong>
                          <span>
                            When disabled, only Owners and Managers can publish posts in Team Blog.
                          </span>
                        </div>
                        <input
                          type="checkbox"
                          className="tf-toggle-checkbox"
                          disabled={savingTeamToggle}
                          checked={Boolean(managedDetail.allow_member_blogs)}
                          onChange={(e) =>
                            handleToggleTeamSetting(
                              'allow_member_blogs',
                              e.target.checked,
                              'Member blog posting'
                            )
                          }
                        />
                      </label>
                    </div>
                  </div>

                  {/* Owner-only controls: Succession, Edit settings, Transfer Ownership, Delete */}
                  {managedDetail.my_role === 'owner' && (
                    <>
                      <form className="host-subsection succession-box" onSubmit={handleSaveSuccession}>
                        <div className="succession-box-head">
                          <div>
                            <h3 className="teams-subhead">Automatic Leadership Succession</h3>
                            <p className="tf-card-desc">
                              Automatically transfers ownership to your backup leader if you have no meaningful team activity for the configured period.
                            </p>
                          </div>
                          <span className="succession-active-pill">
                            Last active: {formatShortDate(managedDetail.leader_last_active_at)}
                          </span>
                        </div>

                        <div className="succession-controls-grid">
                          <div className="teams-field">
                            <label htmlFor="backup-leader-select" className="form-label">
                              Backup Leader
                            </label>
                            <select
                              id="backup-leader-select"
                              className="tf-select"
                              value={backupLeaderId}
                              onChange={(e) => setBackupLeaderId(e.target.value)}
                            >
                              <option value="">None (requires recovery if inactive)</option>
                              {transferableMembers.map((m) => (
                                <option key={m.user_id} value={m.user_id}>
                                  {m.user.full_name} (@{m.user.username})
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="teams-field">
                            <label htmlFor="inactivity-days-select" className="form-label">
                              Inactivity Timeout
                            </label>
                            <div className="inactivity-preset-row">
                              {INACTIVITY_PRESETS.map((days) => (
                                <button
                                  key={days}
                                  type="button"
                                  className={`status-chip ${
                                    Number(inactivityDays) === days ? 'status-chip--active' : ''
                                  }`}
                                  onClick={() => setInactivityDays(days)}
                                >
                                  {days}d
                                </button>
                              ))}
                              <input
                                id="inactivity-days-select"
                                type="number"
                                min="1"
                                max="365"
                                className="tf-input inactivity-custom-input"
                                value={inactivityDays}
                                onChange={(e) => setInactivityDays(e.target.value)}
                                aria-label="Custom inactivity days"
                              />
                            </div>
                          </div>
                        </div>

                        <button
                          type="submit"
                          className="tf-btn tf-btn--primary tf-btn--sm"
                          style={{ width: 'fit-content' }}
                          disabled={savingSuccession}
                        >
                          {savingSuccession && <ButtonSpinner />}
                          <span>{savingSuccession ? 'Saving...' : 'Save Succession Settings'}</span>
                        </button>
                      </form>

                      <div className="owner-controls-grid">
                        <form className="host-subsection" onSubmit={handleUpdateSettings}>
                          <h3 className="teams-subhead">Team Settings</h3>
                          <div className="teams-form">
                            <input
                              type="text"
                              className="tf-input"
                              value={editName}
                              onChange={(e) => setEditName(e.target.value)}
                              placeholder="Team name"
                              required
                            />
                            <textarea
                              className="tf-textarea"
                              value={editDesc}
                              onChange={(e) => setEditDesc(e.target.value)}
                              placeholder="Team description"
                            />
                            <button
                              type="submit"
                              className="tf-btn tf-btn--secondary"
                              disabled={busyAction === 'save-details'}
                            >
                              {busyAction === 'save-details' && <ButtonSpinner />}
                              <span>{busyAction === 'save-details' ? 'Saving...' : 'Save Team Details'}</span>
                            </button>
                          </div>
                        </form>

                        <div className="host-subsection owner-danger-box">
                          <h3 className="teams-subhead">Ownership &amp; Danger Zone</h3>
                          <p className="tf-card-desc">
                            Transfer ownership to another existing member. You will remain a regular member.
                          </p>
                          <div className="transfer-row">
                            <select
                              className="tf-select"
                              value={transferTargetId}
                              onChange={(e) => setTransferTargetId(e.target.value)}
                              disabled={transferableMembers.length === 0}
                            >
                              <option value="">
                                {transferableMembers.length === 0
                                  ? 'Add another member first'
                                  : 'Select new team owner...'}
                              </option>
                              {transferableMembers.map((m) => (
                                <option key={m.user_id} value={m.user_id}>
                                  {m.user.full_name} (@{m.user.username})
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              className="tf-btn tf-btn--secondary"
                              disabled={!transferTargetId || busyAction === 'transfer-owner'}
                              onClick={handleTransferOwnership}
                            >
                              {busyAction === 'transfer-owner' && <ButtonSpinner />}
                              <span>Transfer</span>
                            </button>
                          </div>

                          <button
                            type="button"
                            className="tf-btn tf-btn--danger"
                            disabled={busyAction === `delete-team-${managedDetail.id}`}
                            onClick={() => handleDeleteTeam(managedDetail)}
                          >
                            {busyAction === `delete-team-${managedDetail.id}` && <ButtonSpinner />}
                            <span>
                              {busyAction === `delete-team-${managedDetail.id}`
                                ? 'Deleting...'
                                : 'Delete Team'}
                            </span>
                          </button>
                        </div>
                      </div>
                    </>
                  )}

                  {/* Permanent Leadership Transfer History */}
                  {transferHistory.length > 0 && (
                    <div className="host-subsection">
                      <h3 className="teams-subhead">
                        Leadership Transfer History ({transferHistory.length})
                      </h3>
                      <ul className="transfer-history-list">
                        {transferHistory.map((item) => (
                          <li key={item.id} className="transfer-history-item">
                            <div>
                              <span className={`tf-badge tf-badge--${item.transfer_type === 'automatic' ? 'owner' : item.transfer_type === 'recovery' ? 'pending' : 'member'}`}>
                                {item.transfer_type}
                              </span>{' '}
                              <strong>{item.from_user?.full_name || 'Previous leader'}</strong> →{' '}
                              <strong>{item.to_user?.full_name || 'New leader'}</strong>
                              <p className="transfer-history-reason">{item.reason}</p>
                            </div>
                            <time className="transfer-history-time">
                              {formatShortDate(item.transferred_at)}
                            </time>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </section>

      {/* All My Teams Overview */}
      <section className="tf-card" aria-labelledby="my-teams-heading">
        <div className="tf-card-head">
          <div>
            <h2 id="my-teams-heading" className="tf-card-title">
              Your Teams ({teams.length})
            </h2>
            <p className="tf-card-desc">
              Select any team to jump directly into its collaborative workspace.
            </p>
          </div>
        </div>

        {teams.length === 0 ? (
          <div className="tf-empty">
            <strong>No teams yet</strong>
            Create your first team or join an existing one with an invite code above.
          </div>
        ) : (
          <div className="my-teams-grid">
            {teams.map((team) => (
              <article key={team.id} className="my-team-card">
                <div className="my-team-card-top">
                  <h3>{team.name}</h3>
                  <span className={`tf-badge tf-badge--${team.my_role}`}>
                    {team.my_role}
                  </span>
                </div>
                <p className="my-team-card-desc">
                  {team.description || 'No description provided yet.'}
                </p>
                <div className="my-team-card-meta">
                  <span>{team.member_count} {team.member_count === 1 ? 'member' : 'members'}</span>
                  <span>Owner: {team.owner.full_name}</span>
                </div>
                {team.backup_leader && (
                  <div className="my-team-card-meta">
                    <span>Backup Leader: {team.backup_leader.full_name}</span>
                    <span>{team.inactivity_days}d timer</span>
                  </div>
                )}
                {team.needs_leadership_recovery && (
                  <div className="tf-recovery-banner">
                    <div>
                      <strong>Leader inactive ({team.inactivity_days}+ days)</strong>
                      <span>No backup leader selected.</span>
                    </div>
                    {team.can_recover_leadership && (
                      <button
                        type="button"
                        className="tf-btn tf-btn--primary tf-btn--sm"
                        disabled={busyAction === `recover-${team.id}`}
                        onClick={() => handleRecoverLeadership(team)}
                      >
                        {busyAction === `recover-${team.id}` && <ButtonSpinner />}
                        <span>Recover Leadership</span>
                      </button>
                    )}
                  </div>
                )}
                <div className="my-team-card-foot">
                  <code className="my-team-code">{team.invite_code}</code>
                  <div className="invite-item-actions">
                    {team.my_role === 'owner' ? (
                      <button
                        type="button"
                        className="tf-btn tf-btn--danger tf-btn--sm"
                        disabled={busyAction === `delete-team-${team.id}`}
                        onClick={() => handleDeleteTeam(team)}
                      >
                        {busyAction === `delete-team-${team.id}` && <ButtonSpinner />}
                        <span>Delete</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="tf-btn tf-btn--danger tf-btn--sm"
                        disabled={busyAction === `leave-team-${team.id}`}
                        onClick={() => handleLeaveTeam(team)}
                      >
                        {busyAction === `leave-team-${team.id}` && <ButtonSpinner />}
                        <span>Leave</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="tf-btn tf-btn--primary tf-btn--sm"
                      onClick={() => onOpenWorkspace(team.id)}
                    >
                      Open Workspace
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
