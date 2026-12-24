import teamflowLogo from '../assets/teamflow-logo.png'

export function TeamFlowLogo() {
  return (
    <div className="tf-wordmark" aria-label="TeamFlow">
      <span className="tf-wordmark-mark">
        <img
          src={teamflowLogo}
          alt="TeamFlow logo"
          width="38"
          height="38"
          decoding="async"
          className="tf-wordmark-img"
        />
      </span>
      <span className="tf-wordmark-text">
        <span className="tf-wordmark-team">Team</span>
        <span className="tf-wordmark-flow">Flow</span>
      </span>
    </div>
  )
}
