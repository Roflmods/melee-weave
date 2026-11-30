/** V1 — Panels: exact-scale Auto / GCD / MH swing bars in RANGE + MELEE panels. */
import type { AltProps } from './shared'
import { fmt, stepLabel } from './shared'
import { StepTimeline } from './TimelineBars'

export default function PhaseV1ChipPanels({ steps }: AltProps) {
  return (
    <div className="pc-list">
      {steps.map(s => (
        <div
          key={s.idx}
          className={
            'pc-row' + (s.trap ? ' trap-row' : '') + (s.completesRotation ? ' complete-row' : '')
          }
        >
          <div className="pc-label">
            <strong>{stepLabel(s)}</strong>
            <span>{fmt(s.duration)}</span>
            {s.trap && (
              <span className="pc-trap-tag">{s.completesRotation ? 'trap · done' : 'trap'}</span>
            )}
          </div>
          <div className="pc-flow">
            <StepTimeline step={s} />
          </div>
        </div>
      ))}
    </div>
  )
}
