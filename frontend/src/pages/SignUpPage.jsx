import { useEffect, useRef, useState } from 'react'
import { ButtonSpinner } from '../components/Feedback/Feedback'
import {
  EyeIcon,
  EyeOffIcon,
  FacebookIcon,
  GoogleIcon,
  InstagramIcon,
} from '../components/Icons'
import { TeamFlowLogo } from '../components/TeamFlowLogo'
import { useAuth } from '../context/AuthContext'
import { warmUpBackend } from '../services/api'
import { validateField, validateSignUpForm } from '../utils/validation'
import './SignUpPage.css'

const INITIAL_VALUES = {
  fullName: '',
  username: '',
  email: '',
  password: '',
  confirmPassword: '',
}

const SOCIAL_PROVIDERS = [
  { id: 'google', label: 'Google', Icon: GoogleIcon },
  { id: 'facebook', label: 'Facebook', Icon: FacebookIcon },
  { id: 'instagram', label: 'Instagram', Icon: InstagramIcon },
]

export function SignUpPage({ onNavigate }) {
  const { register } = useAuth()
  const [values, setValues] = useState(INITIAL_VALUES)
  const [errors, setErrors] = useState({})
  const [touched, setTouched] = useState({})
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [apiError, setApiError] = useState('')
  const [placeholderNotice, setPlaceholderNotice] = useState('')

  const fieldRefs = useRef({})

  useEffect(() => {
    warmUpBackend()
  }, [])

  const handleChange = (event) => {
    const { name, value } = event.target
    const nextValues = { ...values, [name]: value }
    setValues(nextValues)
    setApiError('')

    if (touched[name]) {
      setErrors((prev) => ({
        ...prev,
        [name]: validateField(name, nextValues),
      }))
    }

    if (name === 'password' && (touched.confirmPassword || nextValues.confirmPassword)) {
      setErrors((prev) => ({
        ...prev,
        confirmPassword: validateField('confirmPassword', nextValues),
      }))
    }
  }

  const handleBlur = (event) => {
    const { name } = event.target
    setTouched((prev) => ({ ...prev, [name]: true }))
    setErrors((prev) => ({
      ...prev,
      [name]: validateField(name, values),
    }))
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    setPlaceholderNotice('')
    setApiError('')

    const nextTouched = {
      fullName: true,
      username: true,
      email: true,
      password: true,
      confirmPassword: true,
    }
    setTouched(nextTouched)

    const nextErrors = validateSignUpForm(values)
    setErrors(nextErrors)

    const firstInvalidField = [
      'fullName',
      'username',
      'email',
      'password',
      'confirmPassword',
    ].find((field) => Boolean(nextErrors[field]))

    if (firstInvalidField) {
      fieldRefs.current[firstInvalidField]?.focus()
      return
    }

    setSubmitting(true)
    try {
      await register({
        fullName: values.fullName,
        username: values.username,
        email: values.email,
        password: values.password,
      })
      onNavigate?.('/teams')
    } catch (error) {
      setApiError(error.message || 'Unable to create account. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  const handleSocialClick = (providerLabel) => {
    setPlaceholderNotice(
      `${providerLabel} sign-up is a visual placeholder and is not yet connected.`
    )
  }

  const handleSignInClick = (event) => {
    event.preventDefault()
    onNavigate?.('/login')
  }

  return (
    <main className="signup-page">
      <section className="signup-card" aria-labelledby="signup-heading">
        <header className="signup-header">
          <TeamFlowLogo />
          <h1 id="signup-heading" className="signup-title">
            Create your account
          </h1>
          <p className="signup-subtitle">
            Get started with TeamFlow to manage projects and collaborate effortlessly.
          </p>
        </header>

        <form className="signup-form" onSubmit={handleSubmit} noValidate>
          <div className="form-field">
            <label htmlFor="fullName" className="form-label">
              Full Name
            </label>
            <input
              ref={(node) => {
                fieldRefs.current.fullName = node
              }}
              id="fullName"
              name="fullName"
              type="text"
              autoComplete="name"
              placeholder="Alex Morgan"
              value={values.fullName}
              onChange={handleChange}
              onBlur={handleBlur}
              aria-invalid={Boolean(errors.fullName)}
              aria-describedby={errors.fullName ? 'fullName-error' : undefined}
              className={`form-input ${errors.fullName ? 'form-input--error' : ''}`}
              required
            />
            {errors.fullName && (
              <p id="fullName-error" className="form-error" role="alert">
                {errors.fullName}
              </p>
            )}
          </div>

          <div className="form-field">
            <label htmlFor="username" className="form-label">
              Username
            </label>
            <input
              ref={(node) => {
                fieldRefs.current.username = node
              }}
              id="username"
              name="username"
              type="text"
              autoComplete="username"
              placeholder="alexmorgan"
              value={values.username}
              onChange={handleChange}
              onBlur={handleBlur}
              aria-invalid={Boolean(errors.username)}
              aria-describedby={errors.username ? 'username-error' : undefined}
              className={`form-input ${errors.username ? 'form-input--error' : ''}`}
              required
            />
            {errors.username && (
              <p id="username-error" className="form-error" role="alert">
                {errors.username}
              </p>
            )}
          </div>

          <div className="form-field">
            <label htmlFor="email" className="form-label">
              Email Address
            </label>
            <input
              ref={(node) => {
                fieldRefs.current.email = node
              }}
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              placeholder="alex@company.com"
              value={values.email}
              onChange={handleChange}
              onBlur={handleBlur}
              aria-invalid={Boolean(errors.email)}
              aria-describedby={errors.email ? 'email-error' : undefined}
              className={`form-input ${errors.email ? 'form-input--error' : ''}`}
              required
            />
            {errors.email && (
              <p id="email-error" className="form-error" role="alert">
                {errors.email}
              </p>
            )}
          </div>

          <div className="form-field">
            <label htmlFor="password" className="form-label">
              Password
            </label>
            <div className="password-wrapper">
              <input
                ref={(node) => {
                  fieldRefs.current.password = node
                }}
                id="password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="At least 8 characters"
                value={values.password}
                onChange={handleChange}
                onBlur={handleBlur}
                aria-invalid={Boolean(errors.password)}
                aria-describedby={errors.password ? 'password-error' : undefined}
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
              <p id="password-error" className="form-error" role="alert">
                {errors.password}
              </p>
            )}
          </div>

          <div className="form-field">
            <label htmlFor="confirmPassword" className="form-label">
              Confirm Password
            </label>
            <div className="password-wrapper">
              <input
                ref={(node) => {
                  fieldRefs.current.confirmPassword = node
                }}
                id="confirmPassword"
                name="confirmPassword"
                type={showConfirmPassword ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="Re-enter your password"
                value={values.confirmPassword}
                onChange={handleChange}
                onBlur={handleBlur}
                aria-invalid={Boolean(errors.confirmPassword)}
                aria-describedby={
                  errors.confirmPassword ? 'confirmPassword-error' : undefined
                }
                className={`form-input form-input--password ${
                  errors.confirmPassword ? 'form-input--error' : ''
                }`}
                required
              />
              <button
                type="button"
                className="password-toggle"
                onClick={() => setShowConfirmPassword((prev) => !prev)}
                aria-label={
                  showConfirmPassword
                    ? 'Hide confirm password'
                    : 'Show confirm password'
                }
                aria-pressed={showConfirmPassword}
              >
                {showConfirmPassword ? <EyeOffIcon /> : <EyeIcon />}
              </button>
            </div>
            {errors.confirmPassword && (
              <p id="confirmPassword-error" className="form-error" role="alert">
                {errors.confirmPassword}
              </p>
            )}
          </div>

          {apiError && (
            <p className="form-error" role="alert">
              {apiError}
            </p>
          )}

          <button
            type="submit"
            className="signup-submit-btn"
            disabled={submitting}
          >
            {submitting && <ButtonSpinner />}
            <span>{submitting ? 'Creating Account...' : 'Create Account'}</span>
          </button>
        </form>

        <div className="signup-divider" role="separator" aria-label="Continue with">
          <span>Continue with</span>
        </div>

        <div className="social-grid" aria-label="Social sign-up options">
          {SOCIAL_PROVIDERS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              className="social-btn"
              onClick={() => handleSocialClick(label)}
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
          <span>Already have an account?</span>{' '}
          <a href="/login" className="signin-link" onClick={handleSignInClick}>
            Sign in
          </a>
        </footer>
      </section>
    </main>
  )
}
