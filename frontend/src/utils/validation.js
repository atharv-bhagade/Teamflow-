const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const USERNAME_PATTERN = /^[a-zA-Z0-9._-]+$/

export function validateField(name, values) {
  const raw = values[name] ?? ''
  const trimmed = raw.trim()

  switch (name) {
    case 'fullName':
      if (!trimmed) {
        return 'Full name is required.'
      }
      if (trimmed.length < 2) {
        return 'Full name must be at least 2 characters.'
      }
      return ''

    case 'username':
      if (!trimmed) {
        return 'Username is required.'
      }
      if (trimmed.length < 3) {
        return 'Username must be at least 3 characters.'
      }
      if (!USERNAME_PATTERN.test(trimmed)) {
        return 'Use only letters, numbers, dots, hyphens, or underscores.'
      }
      return ''

    case 'email':
      if (!trimmed) {
        return 'Email address is required.'
      }
      if (!EMAIL_PATTERN.test(trimmed)) {
        return 'Please enter a valid email address.'
      }
      return ''

    case 'password':
      if (!raw) {
        return 'Password is required.'
      }
      if (raw.length < 8) {
        return 'Password must be at least 8 characters.'
      }
      return ''

    case 'confirmPassword':
      if (!raw) {
        return 'Please confirm your password.'
      }
      if (raw !== (values.password ?? '')) {
        return 'Passwords do not match.'
      }
      return ''

    default:
      return ''
  }
}

export function validateSignUpForm(values) {
  const fields = ['fullName', 'username', 'email', 'password', 'confirmPassword']
  const errors = {}

  for (const field of fields) {
    const error = validateField(field, values)
    if (error) {
      errors[field] = error
    }
  }

  return errors
}
