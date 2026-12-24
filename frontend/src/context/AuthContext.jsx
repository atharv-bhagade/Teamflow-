import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { getStoredToken, setStoredToken } from '../services/api'
import { fetchCurrentUser, loginAccount, registerAccount } from '../services/auth'
import { clearAllCache } from '../services/cache'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [token, setToken] = useState(() => getStoredToken())
  const [loading, setLoading] = useState(() => Boolean(getStoredToken()))

  const clearSession = useCallback(() => {
    clearAllCache()
    setStoredToken('')
    setToken('')
    setUser(null)
  }, [])

  const refreshUser = useCallback(async () => {
    const activeToken = getStoredToken()
    if (!activeToken) {
      setUser(null)
      setLoading(false)
      return null
    }
    try {
      const profile = await fetchCurrentUser()
      setUser(profile)
      return profile
    } catch {
      clearSession()
      return null
    } finally {
      setLoading(false)
    }
  }, [clearSession])

  useEffect(() => {
    const activeToken = getStoredToken()
    if (!activeToken) return undefined

    let active = true
    fetchCurrentUser()
      .then((profile) => {
        if (active) setUser(profile)
      })
      .catch(() => {
        if (active) clearSession()
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [clearSession])

  useEffect(() => {
    const handleUnauthorized = () => {
      clearSession()
    }
    window.addEventListener('teamflow:unauthorized', handleUnauthorized)
    return () => {
      window.removeEventListener('teamflow:unauthorized', handleUnauthorized)
    }
  }, [clearSession])

  const register = useCallback(async (payload) => {
    const data = await registerAccount(payload)
    setStoredToken(data.access_token)
    setToken(data.access_token)
    setUser(data.user)
    return data.user
  }, [])

  const login = useCallback(async (payload) => {
    const data = await loginAccount(payload)
    setStoredToken(data.access_token)
    setToken(data.access_token)
    setUser(data.user)
    return data.user
  }, [])

  const logout = useCallback(() => {
    clearSession()
  }, [clearSession])

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        isAuthenticated: Boolean(user && token),
        register,
        login,
        logout,
        refreshUser,
        setUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider')
  }
  return ctx
}
