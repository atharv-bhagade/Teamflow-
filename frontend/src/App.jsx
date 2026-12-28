import { Suspense, lazy, useCallback, useEffect, useState } from 'react'
import { UpdateAvailableBanner } from './components/Feedback/Feedback'
import {
  AuthPageSkeleton,
  DelayedFallback,
  ProfilePageSkeleton,
  PublicProfileSkeleton,
  TeamsPageSkeleton,
  WorkspacePageSkeleton,
} from './components/Skeleton/Skeleton'
import { AuthProvider, useAuth } from './context/AuthContext'

const DashboardLayout = lazy(() =>
  import('./components/DashboardLayout/DashboardLayout').then((m) => ({
    default: m.DashboardLayout,
  }))
)
const LoginPage = lazy(() =>
  import('./pages/Login/LoginPage').then((m) => ({ default: m.LoginPage }))
)
const SignUpPage = lazy(() =>
  import('./pages/SignUpPage').then((m) => ({ default: m.SignUpPage }))
)
const TeamsPage = lazy(() =>
  import('./pages/Teams/TeamsPage').then((m) => ({ default: m.TeamsPage }))
)
const WorkspacePage = lazy(() =>
  import('./pages/Workspace/WorkspacePage').then((m) => ({
    default: m.WorkspacePage,
  }))
)
const ProfilePage = lazy(() =>
  import('./pages/Profile/ProfilePage').then((m) => ({ default: m.ProfilePage }))
)
const PublicProfileView = lazy(() =>
  import('./pages/Profile/PublicProfileView').then((m) => ({
    default: m.PublicProfileView,
  }))
)

const TAB_TO_PATH = {
  teams: '/teams',
  workspace: '/workspace',
  profile: '/profile',
}

function getTabFromPath(pathname) {
  if (pathname.startsWith('/workspace')) return 'workspace'
  if (pathname.startsWith('/profile')) return 'profile'
  return 'teams'
}

function RouteFallback({ label = 'Loading TeamFlow...' }) {
  return (
    <div className="tf-loading-screen">
      <div className="tf-spinner" />
      <span>{label}</span>
    </div>
  )
}

function AppRouter() {
  const { isAuthenticated, loading, user } = useAuth()
  const [pathname, setPathname] = useState(() => window.location.pathname || '/signup')
  const [selectedTeamId, setSelectedTeamId] = useState(null)
  const [viewingUserId, setViewingUserId] = useState(null)

  const navigate = useCallback((nextPath, { replace = false } = {}) => {
    if (window.location.pathname !== nextPath) {
      if (replace) {
        window.history.replaceState({}, '', nextPath)
      } else {
        window.history.pushState({}, '', nextPath)
      }
    }
    setPathname(nextPath)
  }, [])

  useEffect(() => {
    const onPopState = () => {
      setViewingUserId(null)
      setPathname(window.location.pathname || '/signup')
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  useEffect(() => {
    if (loading) return
    const isAuthRoute =
      pathname === '/' || pathname === '/signup' || pathname === '/login'
    if (isAuthenticated && isAuthRoute) {
      window.history.replaceState({}, '', '/teams')
    } else if (!isAuthenticated && !isAuthRoute) {
      window.history.replaceState({}, '', '/login')
    }
  }, [isAuthenticated, loading, pathname])

  useEffect(() => {
    if (!isAuthenticated) {
      document.title = pathname === '/login' ? 'Sign In — TeamFlow' : 'Sign Up — TeamFlow'
      return
    }
    if (viewingUserId) {
      document.title = 'Member Profile — TeamFlow'
      return
    }
    const tab = getTabFromPath(pathname)
    const titles = {
      teams: 'Teams — TeamFlow',
      workspace: 'Workspace — TeamFlow',
      profile: 'Profile — TeamFlow',
    }
    document.title = titles[tab] || 'TeamFlow'
  }, [isAuthenticated, pathname, viewingUserId])

  const handleSelectTab = useCallback(
    (tabId) => {
      setViewingUserId(null)
      navigate(TAB_TO_PATH[tabId] || '/teams')
    },
    [navigate]
  )

  const handleOpenWorkspace = useCallback(
    (teamId) => {
      setViewingUserId(null)
      setSelectedTeamId(teamId)
      navigate('/workspace')
    },
    [navigate]
  )

  const handleViewProfile = useCallback(
    (targetUserId) => {
      if (!targetUserId) return
      if (user && targetUserId === user.id) {
        setViewingUserId(null)
        navigate('/profile')
        return
      }
      setViewingUserId(targetUserId)
    },
    [navigate, user]
  )

  if (loading) {
    return <RouteFallback label="Loading TeamFlow..." />
  }

  if (!isAuthenticated) {
    return (
      <Suspense fallback={<DelayedFallback><AuthPageSkeleton /></DelayedFallback>}>
        {pathname === '/login' ? (
          <LoginPage onNavigate={navigate} />
        ) : (
          <SignUpPage onNavigate={navigate} />
        )}
      </Suspense>
    )
  }

  const activeTab = getTabFromPath(pathname)

  const pageSkeleton = viewingUserId ? (
    <PublicProfileSkeleton />
  ) : activeTab === 'workspace' ? (
    <WorkspacePageSkeleton />
  ) : activeTab === 'profile' ? (
    <ProfilePageSkeleton />
  ) : (
    <TeamsPageSkeleton />
  )

  return (
    <Suspense fallback={<DelayedFallback><RouteFallback label="Loading TeamFlow..." /></DelayedFallback>}>
      <DashboardLayout activeTab={activeTab} onSelectTab={handleSelectTab}>
        <Suspense fallback={<DelayedFallback>{pageSkeleton}</DelayedFallback>}>
          {viewingUserId ? (
            <PublicProfileView
              userId={viewingUserId}
              onBack={() => setViewingUserId(null)}
              onOpenWorkspace={handleOpenWorkspace}
            />
          ) : (
            <>
              {activeTab === 'teams' && (
                <TeamsPage
                  onOpenWorkspace={handleOpenWorkspace}
                  onViewProfile={handleViewProfile}
                />
              )}
              {activeTab === 'workspace' && (
                <WorkspacePage
                  selectedTeamId={selectedTeamId}
                  onSelectTeamId={setSelectedTeamId}
                  onGoToTeams={() => handleSelectTab('teams')}
                  onViewProfile={handleViewProfile}
                />
              )}
              {activeTab === 'profile' && (
                <ProfilePage
                  onViewProfile={handleViewProfile}
                  onAccountDeleted={() => navigate('/signup', { replace: true })}
                />
              )}
            </>
          )}
        </Suspense>
      </DashboardLayout>
    </Suspense>
  )
}

function App() {
  return (
    <AuthProvider>
      <UpdateAvailableBanner />
      <AppRouter />
    </AuthProvider>
  )
}

export default App
