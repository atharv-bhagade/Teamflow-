import { useEffect, useState } from 'react'
import './Feedback.css'

export function ButtonSpinner() {
  return <span className="tf-btn-spinner" aria-hidden="true" />
}

export function UpdateAvailableBanner() {
  const [waitingWorker, setWaitingWorker] = useState(null)

  useEffect(() => {
    const onSwUpdate = (event) => {
      if (event?.detail?.worker) {
        setWaitingWorker(event.detail.worker)
      }
    }
    window.addEventListener('teamflow:sw-update', onSwUpdate)
    return () => window.removeEventListener('teamflow:sw-update', onSwUpdate)
  }, [])

  if (!waitingWorker) return null

  const handleRefresh = () => {
    waitingWorker.postMessage({ type: 'SKIP_WAITING' })
  }

  return (
    <div className="tf-update-banner" role="status" aria-live="polite">
      <span>A new version of TeamFlow is available.</span>
      <button
        type="button"
        className="tf-btn tf-btn--primary tf-btn--sm"
        onClick={handleRefresh}
      >
        Refresh
      </button>
    </div>
  )
}

export function ErrorState({
  title = 'Something went wrong',
  message = 'We could not load this section right now. Please try again.',
  onRetry,
  retrying = false,
}) {
  return (
    <div className="tf-error-state" role="alert">
      <div className="tf-error-state-icon" aria-hidden="true">
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="12" cy="12" r="10" />
          <line x1="12" y1="8" x2="12" y2="12" />
          <line x1="12" y1="16" x2="12.01" y2="16" />
        </svg>
      </div>
      <h3 className="tf-error-state-title">{title}</h3>
      <p className="tf-error-state-msg">{message}</p>
      {onRetry && (
        <button
          type="button"
          className="tf-btn tf-btn--primary tf-btn--sm"
          disabled={retrying}
          onClick={onRetry}
        >
          {retrying && <ButtonSpinner />}
          <span>{retrying ? 'Retrying...' : 'Retry'}</span>
        </button>
      )}
    </div>
  )
}
