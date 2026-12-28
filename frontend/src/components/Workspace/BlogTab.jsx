import { useCallback, useEffect, useState } from 'react'
import { Avatar } from '../Avatar'
import { ButtonSpinner, ErrorState } from '../Feedback/Feedback'
import { BlogTabSkeleton, useDelayedLoading } from '../Skeleton/Skeleton'
import { getSnapshot, setSnapshot } from '../../services/cache'
import { updateTeam } from '../../services/teams'
import {
  createTeamBlogPost,
  deleteTeamBlogPost,
  fetchTeamBlog,
  updateTeamBlogPost,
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

export function BlogTab({ teamDetail, currentUser, onFeedback, onTeamUpdated }) {
  const teamId = teamDetail.id
  const isLeaderOrMgr =
    teamDetail.my_role === 'owner' || teamDetail.my_role === 'manager'
  const canCreate = isLeaderOrMgr || Boolean(teamDetail.allow_member_blogs)

  const snapKey = `blog:${teamId}`
  const initialSnap = getSnapshot(snapKey)
  const [posts, setPosts] = useState(() => initialSnap || [])
  const [loading, setLoading] = useState(() => !initialSnap)
  const [loadError, setLoadError] = useState('')
  const showSkeleton = useDelayedLoading(loading)
  const [togglingPerm, setTogglingPerm] = useState(false)
  const [busyId, setBusyId] = useState(null)

  // Modal state
  const [modalOpen, setModalOpen] = useState(false)
  const [editingPost, setEditingPost] = useState(null)
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [saving, setSaving] = useState(false)

  const loadPosts = useCallback(async ({ showSkeleton: showSkel = false } = {}) => {
    if (showSkel) setLoading(true)
    setLoadError('')
    try {
      const list = await fetchTeamBlog(teamId)
      setPosts(list)
      setSnapshot(snapKey, list)
    } catch (error) {
      const msg = error.message || 'Could not load team blog.'
      setLoadError(msg)
      throw error
    } finally {
      if (showSkel) setLoading(false)
    }
  }, [teamId, snapKey])

  useEffect(() => {
    let active = true
    fetchTeamBlog(teamId)
      .then((list) => {
        if (active) {
          setPosts(list)
          setSnapshot(snapKey, list)
          setLoadError('')
        }
      })
      .catch((error) => {
        if (active) {
          const msg = error.message || 'Could not load team blog.'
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
        loadPosts().catch(() => {})
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => document.removeEventListener('visibilitychange', onVisibilityChange)
  }, [loadPosts])

  const openCreateModal = () => {
    setEditingPost(null)
    setTitle('')
    setContent('')
    setModalOpen(true)
  }

  const openEditModal = (post) => {
    setEditingPost(post)
    setTitle(post.title)
    setContent(post.content)
    setModalOpen(true)
  }

  const handleSavePost = async (event) => {
    event.preventDefault()
    if (title.trim().length < 2 || !content.trim()) {
      onFeedback('error', 'Please enter a title and content for the post.')
      return
    }
    setSaving(true)
    try {
      if (editingPost) {
        await updateTeamBlogPost(teamId, editingPost.id, {
          title: title.trim(),
          content: content.trim(),
        })
        onFeedback('success', 'Blog post updated.')
      } else {
        await createTeamBlogPost(teamId, {
          title: title.trim(),
          content: content.trim(),
        })
        onFeedback('success', 'Blog post published!')
      }
      setModalOpen(false)
      await loadPosts()
    } catch (error) {
      onFeedback('error', error.message)
    } finally {
      setSaving(false)
    }
  }

  const handleDeletePost = async (post) => {
    if (!window.confirm(`Delete blog post "${post.title}"?`)) return
    setBusyId(post.id)
    try {
      await deleteTeamBlogPost(teamId, post.id)
      onFeedback('success', 'Blog post deleted.')
      await loadPosts()
    } catch (error) {
      onFeedback('error', error.message)
    } finally {
      setBusyId(null)
    }
  }

  const handleToggleMemberBlogs = async () => {
    if (!isLeaderOrMgr || togglingPerm) return
    setTogglingPerm(true)
    try {
      const next = !teamDetail.allow_member_blogs
      await updateTeam(teamId, { allow_member_blogs: next })
      onFeedback(
        'success',
        next
          ? 'Members can now publish posts in Team Blog.'
          : 'Only Owners and Managers can publish new blog posts.'
      )
      await onTeamUpdated?.()
    } catch (error) {
      onFeedback('error', error.message)
    } finally {
      setTogglingPerm(false)
    }
  }

  if (loading) {
    return showSkeleton ? <BlogTabSkeleton /> : null
  }

  if (loadError && posts.length === 0) {
    return (
      <div className="tf-card">
        <ErrorState
          title="Could not load team blog"
          message={loadError}
          onRetry={() => loadPosts({ showSkeleton: true }).catch(() => {})}
        />
      </div>
    )
  }

  return (
    <div className="workspace-subtab-stack tf-anim-enter">
      <section className="tf-card">
        <div className="tf-card-head tasks-head-wrap">
          <div>
            <h2 className="tf-card-title">Team Blog ({posts.length})</h2>
            <p className="tf-card-desc">
              Share sprint notes, release updates, and technical write-ups with {teamDetail.name}.
            </p>
          </div>
          <div className="tasks-head-actions">
            <span
              className={`tf-badge ${
                teamDetail.allow_member_blogs ? 'tf-badge--completed' : 'tf-badge--member'
              }`}
            >
              {teamDetail.allow_member_blogs
                ? 'Members Can Publish'
                : 'Leadership Publishing Only'}
            </span>
            {isLeaderOrMgr && (
              <button
                type="button"
                className="tf-btn tf-btn--secondary tf-btn--sm"
                disabled={togglingPerm}
                onClick={handleToggleMemberBlogs}
              >
                {togglingPerm && <ButtonSpinner />}
                <span>
                  {teamDetail.allow_member_blogs ? 'Restrict to Leadership' : 'Allow Members'}
                </span>
              </button>
            )}
            {canCreate && (
              <button
                type="button"
                className="tf-btn tf-btn--primary tf-btn--sm"
                onClick={openCreateModal}
              >
                + Write Post
              </button>
            )}
          </div>
        </div>

        {posts.length === 0 ? (
          <div className="tf-empty">
            <strong>No blog posts yet</strong>
            {canCreate
              ? 'Click "+ Write Post" to share the first update with your team.'
              : 'Blog publishing is currently restricted to Owners and Managers.'}
          </div>
        ) : (
          <div className="blog-posts-list">
            {posts.map((post) => {
              const isAuthor = post.author?.id === currentUser?.id
              const canManage = isAuthor || isLeaderOrMgr
              const wasEdited =
                post.updated_at &&
                post.created_at &&
                new Date(post.updated_at).getTime() - new Date(post.created_at).getTime() > 2000

              return (
                <article key={post.id} className="blog-post-card tf-anim-enter">
                  <div className="blog-post-head">
                    <div className="submission-author">
                      <Avatar
                        src={post.author?.avatar_url}
                        name={post.author?.full_name || 'Member'}
                        size={34}
                      />
                      <div>
                        <h3 className="blog-post-title">{post.title}</h3>
                        <span className="blog-post-meta">
                          {post.author?.full_name || 'Former Member'} ·{' '}
                          {formatDateTime(post.created_at)}
                          {wasEdited ? ' (edited)' : ''}
                        </span>
                      </div>
                    </div>

                    {canManage && (
                      <div className="task-icon-actions">
                        <button
                          type="button"
                          className="pin-action-btn"
                          disabled={busyId === post.id}
                          onClick={() => openEditModal(post)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="pin-action-btn chat-menu-item--danger"
                          disabled={busyId === post.id}
                          onClick={() => handleDeletePost(post)}
                        >
                          Delete
                        </button>
                      </div>
                    )}
                  </div>

                  <p className="blog-post-content">{post.content}</p>
                </article>
              )
            })}
          </div>
        )}
      </section>

      {modalOpen && (
        <div
          className="tf-modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModalOpen(false)
          }}
        >
          <div className="tf-modal-card tf-anim-pop" role="dialog" aria-modal="true">
            <div className="visibility-modal-head" style={{ marginBottom: 0 }}>
              <div>
                <h2 className="tf-card-title">
                  {editingPost ? 'Edit Blog Post' : 'Publish Blog Post'}
                </h2>
                <p className="tf-card-desc">
                  Visible exclusively to members of {teamDetail.name}.
                </p>
              </div>
              <button
                type="button"
                className="visibility-modal-close"
                aria-label="Close blog modal"
                onClick={() => setModalOpen(false)}
              >
                ×
              </button>
            </div>

            <form className="teams-form" onSubmit={handleSavePost}>
              <div className="teams-field">
                <label htmlFor="blog-title-input" className="form-label">
                  Title
                </label>
                <input
                  id="blog-title-input"
                  type="text"
                  className="tf-input"
                  placeholder="e.g. Week 4 Release Notes"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />
              </div>

              <div className="teams-field">
                <label htmlFor="blog-content-input" className="form-label">
                  Content
                </label>
                <textarea
                  id="blog-content-input"
                  className="tf-textarea"
                  style={{ minHeight: 160 }}
                  placeholder="Write your update, decisions, or notes for the team..."
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  required
                />
              </div>

              <div className="tf-modal-actions">
                <button
                  type="button"
                  className="tf-btn tf-btn--secondary"
                  onClick={() => setModalOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="tf-btn tf-btn--primary"
                  disabled={saving}
                >
                  {saving && <ButtonSpinner />}
                  <span>{saving ? 'Saving...' : editingPost ? 'Save Post' : 'Publish Post'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
