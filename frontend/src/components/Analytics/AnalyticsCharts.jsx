export function SubmissionDonutChart({ completed, reviewed, pending, total }) {
  const radius = 56
  const strokeWidth = 14
  const circumference = 2 * Math.PI * radius

  const safeTotal = total || 1
  const segments = [
    { key: 'completed', label: 'Completed', value: completed, color: '#10B981' },
    { key: 'reviewed', label: 'Reviewed', value: reviewed, color: '#3B82F6' },
    { key: 'pending', label: 'Pending', value: pending, color: '#F97316' },
  ]

  const segmentLayout = segments.reduce(
    (acc, seg) => {
      const ratio = total > 0 ? seg.value / safeTotal : 0
      const length = ratio * circumference
      const next = { ...seg, length, offset: acc.offset }
      return {
        offset: acc.offset + length,
        items: [...acc.items, next],
      }
    },
    { offset: 0, items: [] }
  ).items

  return (
    <div className="analytics-donut-wrap">
      <div className="analytics-donut-svg-box">
        <svg viewBox="0 0 150 150" className="analytics-donut-svg" aria-label="Work submission status chart">
          <circle
            cx="75"
            cy="75"
            r={radius}
            fill="none"
            stroke="#EEF0F3"
            strokeWidth={strokeWidth}
          />
          {total > 0 &&
            segmentLayout.map((seg) =>
              seg.value > 0 ? (
                <circle
                  key={seg.key}
                  cx="75"
                  cy="75"
                  r={radius}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth={strokeWidth}
                  strokeDasharray={`${seg.length} ${circumference - seg.length}`}
                  strokeDashoffset={-seg.offset}
                  strokeLinecap="butt"
                  transform="rotate(-90 75 75)"
                />
              ) : null
            )}
        </svg>
        <div className="analytics-donut-center">
          <strong>{total}</strong>
          <span>submissions</span>
        </div>
      </div>

      <div className="analytics-bars">
        {segments.map((seg) => {
          const pct = total > 0 ? Math.round((seg.value / total) * 100) : 0
          return (
            <div key={seg.key} className="analytics-bar-row">
              <div className="analytics-bar-labels">
                <span className="analytics-bar-name">
                  <span
                    className="analytics-dot"
                    style={{ backgroundColor: seg.color }}
                  />
                  {seg.label}
                </span>
                <span className="analytics-bar-count">
                  {seg.value}/{total} ({pct}%)
                </span>
              </div>
              <div className="analytics-bar-track">
                <div
                  className="analytics-bar-fill"
                  style={{ width: `${pct}%`, backgroundColor: seg.color }}
                />
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function ProductivityTrendChart({ series = [] }) {
  const width = 420
  const height = 180
  const padX = 28
  const padTop = 18
  const padBottom = 30
  const plotW = width - padX * 2
  const plotH = height - padTop - padBottom

  const maxVal = Math.max(
    1,
    ...series.map((p) => Math.max(p.submissions || 0, p.messages || 0))
  )

  const toPoints = (key) =>
    series.map((point, index) => {
      const x =
        series.length <= 1
          ? padX + plotW / 2
          : padX + (index / (series.length - 1)) * plotW
      const y = padTop + plotH - ((point[key] || 0) / maxVal) * plotH
      return { x, y, value: point[key] || 0, label: point.label }
    })

  const buildPath = (pts) =>
    pts
      .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
      .join(' ')

  const subPoints = toPoints('submissions')
  const msgPoints = toPoints('messages')
  const subPath = buildPath(subPoints)
  const msgPath = buildPath(msgPoints)

  const subArea =
    subPoints.length > 0
      ? `${subPath} L ${subPoints[subPoints.length - 1].x.toFixed(1)} ${(
          padTop + plotH
        ).toFixed(1)} L ${subPoints[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
      : ''

  return (
    <div className="analytics-trend-wrap">
      <div className="analytics-trend-legend">
        <span>
          <i className="analytics-dot" style={{ background: '#F97316' }} />
          Work Submissions
        </span>
        <span>
          <i className="analytics-dot" style={{ background: '#3B82F6' }} />
          Team Messages
        </span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="analytics-trend-svg"
        role="img"
        aria-label="Productivity activity trend chart"
      >
        <defs>
          <linearGradient id="tf-orange-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#F97316" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#F97316" stopOpacity="0" />
          </linearGradient>
        </defs>

        {[0, 0.5, 1].map((step) => {
          const y = padTop + plotH - step * plotH
          return (
            <line
              key={step}
              x1={padX}
              y1={y}
              x2={width - padX}
              y2={y}
              stroke="#E5E7EB"
              strokeDasharray="3 4"
              strokeWidth="1"
            />
          )
        })}

        {subArea && <path d={subArea} fill="url(#tf-orange-area)" />}
        {msgPath && (
          <path
            d={msgPath}
            fill="none"
            stroke="#3B82F6"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
        {subPath && (
          <path
            d={subPath}
            fill="none"
            stroke="#F97316"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {msgPoints.map((pt, idx) => (
          <circle
            key={`m-${idx}`}
            cx={pt.x}
            cy={pt.y}
            r="3.5"
            fill="#FFFFFF"
            stroke="#3B82F6"
            strokeWidth="2"
          >
            <title>{`${pt.label}: ${pt.value} messages`}</title>
          </circle>
        ))}

        {subPoints.map((pt, idx) => (
          <circle
            key={`s-${idx}`}
            cx={pt.x}
            cy={pt.y}
            r="4"
            fill="#FFFFFF"
            stroke="#F97316"
            strokeWidth="2.2"
          >
            <title>{`${pt.label}: ${pt.value} submissions`}</title>
          </circle>
        ))}

        {subPoints.map((pt, idx) => (
          <text
            key={`lbl-${idx}`}
            x={pt.x}
            y={height - 8}
            textAnchor="middle"
            fontSize="11"
            fill="#6B7280"
          >
            {pt.label}
          </text>
        ))}
      </svg>
    </div>
  )
}
