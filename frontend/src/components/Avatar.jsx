import { resolveAssetUrl } from '../services/api'

function getInitials(name) {
  if (!name) return '?'
  const parts = name.trim().split(/\s+/)
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

export function Avatar({ src, name, size = 36, className = '' }) {
  const url = resolveAssetUrl(src)
  const style = {
    width: `${size}px`,
    height: `${size}px`,
    fontSize: `${Math.max(11, Math.round(size * 0.36))}px`,
  }

  if (url) {
    return (
      <span className={`tf-avatar ${className}`} style={style}>
        <img
          src={url}
          alt={name || 'User avatar'}
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          className="tf-avatar-img"
        />
      </span>
    )
  }

  return (
    <span
      className={`tf-avatar tf-avatar--fallback ${className}`}
      style={style}
      aria-label={name || 'User avatar'}
    >
      {getInitials(name)}
    </span>
  )
}
