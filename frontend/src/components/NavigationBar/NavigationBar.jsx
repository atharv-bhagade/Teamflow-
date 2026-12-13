import './NavigationBar.css'

function TeamsNavIcon() {
  return (
    <svg
      width="21"
      height="21"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  )
}

function WorkspaceNavIcon() {
  return (
    <svg
      width="21"
      height="21"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="3" width="7.5" height="7.5" rx="2" />
      <rect x="13.5" y="3" width="7.5" height="7.5" rx="2" />
      <rect x="3" y="13.5" width="7.5" height="7.5" rx="2" />
      <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2" />
    </svg>
  )
}

function ProfileNavIcon() {
  return (
    <svg
      width="21"
      height="21"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20c0-3.8 3.6-6 8-6s8 2.2 8 6" />
    </svg>
  )
}

const TABS = [
  { id: 'teams', path: '/teams', label: 'Teams', Icon: TeamsNavIcon },
  { id: 'workspace', path: '/workspace', label: 'Workspace', Icon: WorkspaceNavIcon },
  { id: 'profile', path: '/profile', label: 'Profile', Icon: ProfileNavIcon },
]

export function NavigationBar({ activeTab, onSelectTab }) {
  const activeIndex = Math.max(
    0,
    TABS.findIndex((tab) => tab.id === activeTab)
  )

  return (
    <nav className="tf-bottom-nav-wrap" aria-label="Main dashboard navigation">
      <div className="tf-bottom-nav" role="tablist">
        <span
          className="tf-bottom-nav-indicator"
          style={{ transform: `translateX(${activeIndex * 100}%)` }}
          aria-hidden="true"
        />
        {TABS.map(({ id, label, Icon }) => {
          const isActive = activeTab === id
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`tf-bottom-nav-tab ${
                isActive ? 'tf-bottom-nav-tab--active' : ''
              }`}
              onClick={() => onSelectTab(id)}
            >
              <span className="tf-bottom-nav-icon">
                <Icon />
              </span>
              <span className="tf-bottom-nav-label">{label}</span>
            </button>
          )
        })}
      </div>
    </nav>
  )
}
