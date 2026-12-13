import { useCallback, useEffect, useState } from 'react'
import { DashboardLayout } from './components/DashboardLayout/DashboardLayout'
import { AuthProvider, useAuth } from './context/AuthContext'
import { LoginPage } from './pages/Login/LoginPage'
import { ProfilePage, PublicProfileView } from './pages/Profile/ProfilePage'
import { SignUpPage } from './pages/SignUpPage'
import { TeamsPage } from './pages/Teams/TeamsPage'
import { WorkspacePage } from './pages/Workspace/WorkspacePage'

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
    return (
      <div className="tf-loading-screen">
        <div className="tf-spinner" />
        <span>Loading TeamFlow...</span>
      </div>
    )
  }

  if (!isAuthenticated) {
    if (pathname === '/login') {
      return <LoginPage onNavigate={navigate} />
    }
    return <SignUpPage onNavigate={navigate} />
  }

  const activeTab = getTabFromPath(pathname)

  return (
    <DashboardLayout activeTab={activeTab} onSelectTab={handleSelectTab}>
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
            <ProfilePage onViewProfile={handleViewProfile} />
          )}
        </>
      )}
    </DashboardLayout>
  )
}

function App() {
  return (
    <AuthProvider>
      <AppRouter />
    </AuthProvider>
  )
}

export default App
