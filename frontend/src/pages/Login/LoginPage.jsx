import { useEffect, useRef, useState } from 'react'
import { ButtonSpinner } from '../../components/Feedback/Feedback'
import {
  EyeIcon,
  EyeOffIcon,
  FacebookIcon,
  GoogleIcon,
  InstagramIcon,
} from '../../components/Icons'
import { TeamFlowLogo } from '../../components/TeamFlowLogo'
import { useAuth } from '../../context/AuthContext'
import { warmUpBackend } from '../../services/api'
import '../SignUpPage.css'

const SOCIAL_PROVIDERS = [
  { id: 'google', label: 'Google', Icon: GoogleIcon },
  { id: 'facebook', label: 'Facebook', Icon: FacebookIcon },
  { id: 'instagram', label: 'Instagram', Icon: InstagramIcon },
]

export function LoginPage({ onNavigate }) {
  const { login } = useAuth()
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState({})
  const [serverError, setServerError] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [placeholderNotice, setPlaceholderNotice] = useState('')

  const identifierRef = useRef(null)
  const passwordRef = useRef(null)

  useEffect(() => {
    warmUpBackend()
  }, [])

  const handleSubmit = async (event) => {
    event.preventDefault()
    setServerError('')
    setPlaceholderNotice('')

    const nextErrors = {}
    if (!identifier.trim()) {
      nextErrors.identifier = 'Email address or username is required.'
    }
    if (!password) {
      nextErrors.password = 'Password is required.'
    }
    setErrors(nextErrors)

    if (nextErrors.identifier) {
      identifierRef.current?.focus()
      return
    }
    if (nextErrors.password) {
      passwordRef.current?.focus()
      return
    }

    setSubmitting(true)
    try {
      await login({ identifier, password })
      onNavigate?.('/teams')
    } catch (error) {
      setServerError(error.message || 'Unable to sign in. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="signup-page">
      <section className="signup-card" aria-labelledby="login-heading">
        <header className="signup-header">
          <TeamFlowLogo />
          <h1 id="login-heading" className="signup-title">
            Welcome back
          </h1>
          <p className="signup-subtitle">
            Sign in to your TeamFlow workspace to collaborate with your teams.
          </p>
        </header>

        <form className="signup-form" onSubmit={handleSubmit} noValidate>
          <div className="form-field">
            <label htmlFor="login-identifier" className="form-label">
              Email or Username
            </label>
            <input
              ref={identifierRef}
              id="login-identifier"
              name="identifier"
              type="text"
              autoComplete="username"
              placeholder="alex@company.com or alexmorgan"
              value={identifier}
              onChange={(event) => {
                setIdentifier(event.target.value)
                setServerError('')
                if (errors.identifier) {
                  setErrors((prev) => ({ ...prev, identifier: '' }))
                }
              }}
              aria-invalid={Boolean(errors.identifier)}
              aria-describedby={errors.identifier ? 'login-identifier-error' : undefined}
              className={`form-input ${errors.identifier ? 'form-input--error' : ''}`}
              required
            />
            {errors.identifier && (
              <p id="login-identifier-error" className="form-error" role="alert">
                {errors.identifier}
              </p>
            )}
          </div>

          <div className="form-field">
            <label htmlFor="login-password" className="form-label">
              Password
            </label>
            <div className="password-wrapper">
              <input
                ref={passwordRef}
                id="login-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder="Enter your password"
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value)
                  setServerError('')
                  if (errors.password) {
                    setErrors((prev) => ({ ...prev, password: '' }))
                  }
                }}
                aria-invalid={Boolean(errors.password)}
                aria-describedby={errors.password ? 'login-password-error' : undefined}
                className={`form-input form-input--password ${
                  errors.password ? 'form-input--error' : ''
                }`}
                required
              />
              <button
                type="button"
                className="password-toggle"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
              >
                {showPassword ? <EyeOffIcon /> : <EyeIcon />}
              </button>
            </div>
            {errors.password && (
              <p id="login-password-error" className="form-error" role="alert">
                {errors.password}
              </p>
            )}
          </div>

          {serverError && (
            <p className="form-error" role="alert">
              {serverError}
            </p>
          )}

          <button
            type="submit"
            className="signup-submit-btn"
            disabled={submitting}
          >
            {submitting && <ButtonSpinner />}
            <span>{submitting ? 'Signing In...' : 'Sign In'}</span>
          </button>
        </form>

        <div className="signup-divider" role="separator" aria-label="Continue with">
          <span>Continue with</span>
        </div>

        <div className="social-grid" aria-label="Social sign-in options">
          {SOCIAL_PROVIDERS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              className="social-btn"
              onClick={() =>
                setPlaceholderNotice(
                  `${label} sign-in is a visual placeholder and is not yet connected.`
                )
              }
              aria-label={`Continue with ${label}`}
              title={`Continue with ${label}`}
            >
              <Icon />
            </button>
          ))}
        </div>

        {placeholderNotice && (
          <p className="placeholder-notice" role="status" aria-live="polite">
            {placeholderNotice}
          </p>
        )}

        <footer className="signup-footer">
          <span>Don&apos;t have an account?</span>{' '}
          <a
            href="/signup"
            className="signin-link"
            onClick={(event) => {
              event.preventDefault()
              onNavigate?.('/signup')
            }}
          >
            Create account
          </a>
        </footer>
      </section>
    </main>
  )
}
