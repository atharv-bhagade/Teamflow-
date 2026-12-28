import { useEffect, useState } from 'react'
import './Skeleton.css'

// Only show a loading skeleton when loading genuinely takes noticeable time (avoids flashes on fast loads/tab switches)
// eslint-disable-next-line react-refresh/only-export-components
export function useDelayedLoading(isLoading, delayMs = 220) {
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (!isLoading) {
      const resetId = setTimeout(() => setVisible(false), 0)
      return () => clearTimeout(resetId)
    }
    const timer = setTimeout(() => setVisible(true), delayMs)
    return () => clearTimeout(timer)
  }, [isLoading, delayMs])

  return isLoading && visible
}

export function DelayedFallback({ delayMs = 220, children }) {
  const show = useDelayedLoading(true, delayMs)
  return show ? children : null
}

export function Skel({ width = '100%', height = 14, circle = false, pill = false, style }) {
  const classes = ['tf-skel']
  if (circle) classes.push('tf-skel--circle')
  if (pill) classes.push('tf-skel--pill')
  return (
    <div
      className={classes.join(' ')}
      style={{
        width: typeof width === 'number' ? `${width}px` : width,
        height: typeof height === 'number' ? `${height}px` : height,
        ...style,
      }}
      aria-hidden="true"
    />
  )
}

export function AuthPageSkeleton() {
  return (
    <main className="tf-skel-auth-wrap" aria-busy="true" aria-label="Loading authentication page">
      <section className="tf-skel-auth-card tf-skel-stack" style={{ gap: 18 }}>
        <div className="tf-skel-stack" style={{ alignItems: 'center', marginBottom: 8 }}>
          <Skel width={140} height={36} pill />
          <Skel width="62%" height={24} />
          <Skel width="82%" height={14} />
        </div>
        {[1, 2, 3].map((i) => (
          <div key={i} className="tf-skel-stack" style={{ gap: 6 }}>
            <Skel width={90} height={12} />
            <Skel width="100%" height={46} />
          </div>
        ))}
        <Skel width="100%" height={48} style={{ borderRadius: 14, marginTop: 4 }} />
      </section>
    </main>
  )
}

export function HostPanelSkeleton() {
  return (
    <div className="tf-skel-stack" style={{ gap: 18 }} aria-busy="true" aria-label="Loading team management">
      <div className="tf-skel-inner tf-skel-between">
        <div className="tf-skel-stack" style={{ gap: 6, width: '45%' }}>
          <Skel width={110} height={11} />
          <Skel width={130} height={20} />
        </div>
        <div className="tf-skel-row">
          <Skel width={88} height={34} />
          <Skel width={120} height={34} />
        </div>
      </div>

      <div className="tf-skel-stack" style={{ gap: 8 }}>
        <Skel width={120} height={14} />
        <div className="tf-skel-row">
          <Skel width="100%" height={42} />
          <Skel width={110} height={42} />
        </div>
      </div>

      <div className="tf-skel-stack" style={{ gap: 8 }}>
        <Skel width={140} height={14} />
        {[1, 2, 3].map((i) => (
          <div key={i} className="tf-skel-inner tf-skel-between" style={{ padding: '10px 14px' }}>
            <div className="tf-skel-row">
              <Skel width={36} height={36} circle />
              <div className="tf-skel-stack" style={{ gap: 5 }}>
                <Skel width={120} height={13} />
                <Skel width={80} height={11} />
              </div>
            </div>
            <Skel width={72} height={24} pill />
          </div>
        ))}
      </div>
    </div>
  )
}

export function TeamsPageSkeleton() {
  return (
    <div className="tf-skel-page" aria-busy="true" aria-label="Loading teams dashboard">
      <div className="tf-skel-between" style={{ flexWrap: 'wrap' }}>
        <div className="tf-skel-stack" style={{ gap: 8, width: 320, maxWidth: '100%' }}>
          <Skel width={140} height={30} />
          <Skel width="100%" height={14} />
        </div>
        <div className="tf-skel-row">
          <Skel width={90} height={34} pill />
          <Skel width={90} height={34} pill />
        </div>
      </div>

      <div className="tf-skel-grid-2">
        {[1, 2].map((i) => (
          <div key={i} className="tf-skel-card tf-skel-stack" style={{ gap: 14 }}>
            <div className="tf-skel-between">
              <div className="tf-skel-stack" style={{ gap: 6, width: '70%' }}>
                <Skel width={140} height={18} />
                <Skel width="95%" height={13} />
              </div>
              <Skel width={58} height={24} pill />
            </div>
            <Skel width="100%" height={42} />
            <Skel width="100%" height={84} />
            <Skel width="100%" height={42} />
          </div>
        ))}
      </div>

      <div className="tf-skel-card tf-skel-stack" style={{ gap: 16 }}>
        <div className="tf-skel-stack" style={{ gap: 6 }}>
          <Skel width={190} height={18} />
          <Skel width={320} height={13} style={{ maxWidth: '100%' }} />
        </div>
        <div className="tf-skel-host-grid">
          <div className="tf-skel-stack" style={{ gap: 8 }}>
            {[1, 2].map((i) => (
              <div key={i} className="tf-skel-inner tf-skel-stack" style={{ gap: 8 }}>
                <Skel width="75%" height={15} />
                <div className="tf-skel-between">
                  <Skel width={60} height={20} pill />
                  <Skel width={70} height={12} />
                </div>
              </div>
            ))}
          </div>
          <HostPanelSkeleton />
        </div>
      </div>

      <div className="tf-skel-card tf-skel-stack" style={{ gap: 16 }}>
        <Skel width={150} height={18} />
        <div className="tf-skel-grid-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="tf-skel-inner tf-skel-stack" style={{ gap: 10 }}>
              <div className="tf-skel-between">
                <Skel width="60%" height={16} />
                <Skel width={58} height={22} pill />
              </div>
              <Skel width="95%" height={13} />
              <Skel width="75%" height={13} />
              <div className="tf-skel-between" style={{ marginTop: 8 }}>
                <Skel width={84} height={26} />
                <Skel width={116} height={34} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export function WorkspaceBodySkeleton() {
  return (
    <div className="tf-skel-page" aria-busy="true" aria-label="Loading workspace content">
      {/* Team Info Banner */}
      <div className="tf-skel-card tf-skel-stack" style={{ gap: 16 }}>
        <div className="tf-skel-between" style={{ flexWrap: 'wrap' }}>
          <div className="tf-skel-stack" style={{ gap: 8, width: 320, maxWidth: '100%' }}>
            <div className="tf-skel-row">
              <Skel width={180} height={24} />
              <Skel width={64} height={22} pill />
            </div>
            <Skel width="85%" height={14} />
          </div>
          <div className="tf-skel-stack" style={{ gap: 6, width: 160 }}>
            <Skel width="100%" height={13} />
            <Skel width="80%" height={13} />
          </div>
        </div>
        <div className="tf-skel-row" style={{ flexWrap: 'wrap' }}>
          {[1, 2, 3, 4].map((i) => (
            <Skel key={i} width={132} height={36} pill />
          ))}
        </div>
      </div>

      {/* Sub-tab bar */}
      <div className="tf-skel-row" style={{ flexWrap: 'wrap' }}>
        <Skel width={136} height={40} />
        <Skel width={84} height={40} />
        <Skel width={116} height={40} />
        <Skel width={104} height={40} />
      </div>

      {/* 2-Column Submissions + Chat */}
      <div className="tf-skel-ws-grid">
        <div className="tf-skel-card tf-skel-stack" style={{ gap: 14 }}>
          <div className="tf-skel-between">
            <Skel width={150} height={18} />
            <Skel width={120} height={30} pill />
          </div>
          <Skel width="100%" height={42} />
          <Skel width="100%" height={80} />
          <div className="tf-skel-between">
            <Skel width={130} height={34} />
            <Skel width={120} height={40} />
          </div>
          {[1, 2].map((i) => (
            <div key={i} className="tf-skel-inner tf-skel-stack" style={{ gap: 10 }}>
              <div className="tf-skel-between">
                <div className="tf-skel-row">
                  <Skel width={32} height={32} circle />
                  <div className="tf-skel-stack" style={{ gap: 5 }}>
                    <Skel width={140} height={14} />
                    <Skel width={110} height={11} />
                  </div>
                </div>
                <Skel width={70} height={22} pill />
              </div>
              <Skel width="92%" height={13} />
              <Skel width="68%" height={13} />
            </div>
          ))}
        </div>

        <div className="tf-skel-card tf-skel-stack" style={{ gap: 14 }}>
          <div className="tf-skel-between">
            <Skel width={120} height={18} />
            <Skel width={74} height={32} />
          </div>
          <div className="tf-skel-inner tf-skel-stack" style={{ gap: 12, minHeight: 340 }}>
            <div className="tf-skel-chat-bubble tf-skel-stack" style={{ gap: 6 }}>
              <Skel width={110} height={11} />
              <Skel width="90%" height={13} />
            </div>
            <div className="tf-skel-chat-bubble tf-skel-chat-bubble--mine tf-skel-stack" style={{ gap: 6 }}>
              <Skel width={90} height={11} />
              <Skel width="85%" height={13} />
            </div>
            <div className="tf-skel-chat-bubble tf-skel-stack" style={{ gap: 6 }}>
              <Skel width={120} height={11} />
              <Skel width="95%" height={13} />
              <Skel width="60%" height={13} />
            </div>
          </div>
          <div className="tf-skel-row">
            <Skel width="100%" height={42} />
            <Skel width={80} height={42} />
          </div>
        </div>
      </div>

      {/* Activity */}
      <div className="tf-skel-card tf-skel-stack" style={{ gap: 12 }}>
        <Skel width={180} height={18} />
        {[1, 2, 3].map((i) => (
          <div key={i} className="tf-skel-inner tf-skel-between">
            <div className="tf-skel-row" style={{ flex: 1 }}>
              <Skel width={34} height={34} circle />
              <div className="tf-skel-stack" style={{ gap: 6, flex: 1 }}>
                <Skel width="55%" height={13} />
                <Skel width="35%" height={11} />
              </div>
            </div>
            <Skel width={80} height={12} />
          </div>
        ))}
      </div>
    </div>
  )
}

export function WorkspacePageSkeleton() {
  return (
    <div className="tf-skel-page" aria-busy="true" aria-label="Loading team workspace">
      <div className="tf-skel-between" style={{ flexWrap: 'wrap' }}>
        <div className="tf-skel-stack" style={{ gap: 8, width: 320, maxWidth: '100%' }}>
          <Skel width={210} height={30} />
          <Skel width="100%" height={14} />
        </div>
        <Skel width={220} height={42} />
      </div>
      <WorkspaceBodySkeleton />
    </div>
  )
}

export function TasksTabSkeleton() {
  return (
    <div className="tf-skel-card tf-skel-stack" style={{ gap: 18 }} aria-busy="true" aria-label="Loading team tasks">
      <div className="tf-skel-between" style={{ flexWrap: 'wrap' }}>
        <div className="tf-skel-stack" style={{ gap: 6, width: 260, maxWidth: '100%' }}>
          <Skel width={160} height={18} />
          <Skel width="100%" height={13} />
        </div>
        <div className="tf-skel-row" style={{ flexWrap: 'wrap' }}>
          <Skel width={240} height={34} pill />
          <Skel width={104} height={34} />
        </div>
      </div>

      <div className="tf-skel-grid-2">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="tf-skel-inner tf-skel-stack" style={{ gap: 10 }}>
            <div className="tf-skel-row">
              <Skel width={64} height={22} pill />
              <Skel width={58} height={22} pill />
              <Skel width={74} height={22} pill />
            </div>
            <Skel width="75%" height={16} />
            <Skel width="95%" height={13} />
            <div className="tf-skel-between" style={{ marginTop: 4 }}>
              <div className="tf-skel-row">
                <Skel width={22} height={22} circle />
                <Skel width={96} height={12} />
              </div>
              <Skel width={90} height={12} />
            </div>
            <div className="tf-skel-row" style={{ paddingTop: 8 }}>
              <Skel width={96} height={32} />
              <Skel width={116} height={32} />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export function ContributionsTabSkeleton() {
  return (
    <div className="tf-skel-page" aria-busy="true" aria-label="Loading contributions">
      <div className="tf-skel-card tf-skel-stack" style={{ gap: 16 }}>
        <div className="tf-skel-between" style={{ flexWrap: 'wrap' }}>
          <div className="tf-skel-stack" style={{ gap: 6, width: 280, maxWidth: '100%' }}>
            <Skel width={220} height={18} />
            <Skel width="100%" height={13} />
          </div>
          <div className="tf-skel-row">
            <Skel width={120} height={26} pill />
            <Skel width={100} height={34} />
          </div>
        </div>
        <div className="tf-skel-grid-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="tf-skel-inner tf-skel-stack" style={{ gap: 10 }}>
              <div className="tf-skel-between">
                <div className="tf-skel-row">
                  <Skel width={36} height={36} circle />
                  <div className="tf-skel-stack" style={{ gap: 5 }}>
                    <Skel width={100} height={13} />
                    <Skel width={70} height={11} />
                  </div>
                </div>
                <Skel width={54} height={24} pill />
              </div>
              <div className="tf-skel-row">
                <Skel width={56} height={11} />
                <Skel width={64} height={11} />
                <Skel width={50} height={11} />
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="tf-skel-card tf-skel-stack" style={{ gap: 12 }}>
        <Skel width={190} height={18} />
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="tf-skel-inner tf-skel-between">
            <div className="tf-skel-row" style={{ flex: 1 }}>
              <Skel width={34} height={34} circle />
              <div className="tf-skel-stack" style={{ gap: 6, flex: 1 }}>
                <Skel width="50%" height={13} />
                <Skel width="75%" height={12} />
              </div>
            </div>
            <Skel width={80} height={12} />
          </div>
        ))}
      </div>
    </div>
  )
}

export function BlogTabSkeleton() {
  return (
    <div className="tf-skel-card tf-skel-stack" style={{ gap: 16 }} aria-busy="true" aria-label="Loading team blog">
      <div className="tf-skel-between" style={{ flexWrap: 'wrap' }}>
        <div className="tf-skel-stack" style={{ gap: 6, width: 260, maxWidth: '100%' }}>
          <Skel width={150} height={18} />
          <Skel width="100%" height={13} />
        </div>
        <div className="tf-skel-row">
          <Skel width={130} height={26} pill />
          <Skel width={105} height={34} />
        </div>
      </div>

      {[1, 2].map((i) => (
        <div key={i} className="tf-skel-inner tf-skel-stack" style={{ gap: 10 }}>
          <div className="tf-skel-row">
            <Skel width={34} height={34} circle />
            <div className="tf-skel-stack" style={{ gap: 6, flex: 1 }}>
              <Skel width="48%" height={16} />
              <Skel width="30%" height={11} />
            </div>
          </div>
          <Skel width="100%" height={13} />
          <Skel width="94%" height={13} />
          <Skel width="72%" height={13} />
        </div>
      ))}
    </div>
  )
}

export function ChartsSkeleton() {
  return (
    <div className="tf-skel-grid-2" aria-busy="true" aria-label="Loading analytics charts">
      <div className="tf-skel-card tf-skel-stack" style={{ gap: 16 }}>
        <Skel width={180} height={18} />
        <div className="tf-skel-row" style={{ gap: 22, flexWrap: 'wrap' }}>
          <Skel width={144} height={144} circle />
          <div className="tf-skel-stack" style={{ flex: 1, minWidth: 160, gap: 14 }}>
            <Skel width="100%" height={14} />
            <Skel width="100%" height={14} />
            <Skel width="100%" height={14} />
          </div>
        </div>
      </div>
      <div className="tf-skel-card tf-skel-stack" style={{ gap: 16 }}>
        <div className="tf-skel-between">
          <Skel width={160} height={18} />
          <Skel width={132} height={30} pill />
        </div>
        <Skel width="100%" height={160} />
      </div>
    </div>
  )
}

export function ProfilePageSkeleton() {
  return (
    <div className="tf-skel-page" aria-busy="true" aria-label="Loading profile and analytics">
      <div className="tf-skel-stack" style={{ gap: 8, width: 320, maxWidth: '100%' }}>
        <Skel width={230} height={30} />
        <Skel width="100%" height={14} />
      </div>

      <div className="tf-skel-grid-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="tf-skel-card tf-skel-stack" style={{ gap: 10, padding: 20 }}>
            <div className="tf-skel-row">
              <Skel width={34} height={34} circle />
              <Skel width={100} height={13} />
            </div>
            <Skel width={64} height={30} />
            <Skel width="75%" height={12} />
          </div>
        ))}
      </div>

      <ChartsSkeleton />

      <div className="tf-skel-grid-2">
        <div className="tf-skel-card tf-skel-stack" style={{ gap: 14 }}>
          <Skel width={150} height={18} />
          <div className="tf-skel-row" style={{ gap: 14 }}>
            <Skel width={74} height={74} circle />
            <div className="tf-skel-stack" style={{ gap: 8, flex: 1 }}>
              <Skel width="55%" height={16} />
              <Skel width="65%" height={12} />
              <Skel width={110} height={32} />
            </div>
          </div>
          {[1, 2, 3].map((i) => (
            <Skel key={i} width="100%" height={42} />
          ))}
          <Skel width="100%" height={42} />
        </div>

        <div className="tf-skel-card tf-skel-stack" style={{ gap: 14 }}>
          <Skel width={190} height={18} />
          <div className="tf-skel-row">
            <Skel width="100%" height={42} />
            <Skel width={92} height={42} />
          </div>
          {[1, 2, 3].map((i) => (
            <div key={i} className="tf-skel-inner tf-skel-between" style={{ padding: '10px 12px' }}>
              <div className="tf-skel-row">
                <Skel width={36} height={36} circle />
                <div className="tf-skel-stack" style={{ gap: 5 }}>
                  <Skel width={110} height={13} />
                  <Skel width={76} height={11} />
                </div>
              </div>
              <Skel width={76} height={32} />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export function PublicProfileSkeleton() {
  return (
    <div className="tf-skel-page" aria-busy="true" aria-label="Loading public profile">
      <div className="tf-skel-row" style={{ gap: 14 }}>
        <Skel width={78} height={34} />
        <div className="tf-skel-stack" style={{ gap: 6 }}>
          <Skel width={160} height={24} />
          <Skel width={96} height={13} />
        </div>
      </div>

      <div className="tf-skel-card tf-skel-between" style={{ flexWrap: 'wrap' }}>
        <div className="tf-skel-row" style={{ gap: 16 }}>
          <Skel width={72} height={72} circle />
          <div className="tf-skel-stack" style={{ gap: 8 }}>
            <Skel width={160} height={20} />
            <Skel width={120} height={13} />
            <Skel width={240} height={13} />
          </div>
        </div>
        <Skel width={110} height={36} />
      </div>

      <div className="tf-skel-grid-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="tf-skel-card tf-skel-stack" style={{ gap: 10, padding: 20 }}>
            <Skel width={110} height={13} />
            <Skel width={56} height={28} />
            <Skel width="70%" height={12} />
          </div>
        ))}
      </div>

      <ChartsSkeleton />
    </div>
  )
}
