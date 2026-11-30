/**
 * Exact-scale weave timeline.
 * RANGE / MELEE split into Auto / MH segments. Faded = no GCDs started.
 * Dotted weave line: last safe move without DPS loss (swing land/connect + reaction).
 * Full melee stays show faded MH #2 after the leave line — leave after #1, do not wait for #2.
 */
import type { TimedBar, WeaveStep } from '../../data/weaveRotation'
import {
  GCD_SEC,
  MELEE_SWING_SEC,
  RANGED_SWING_SEC,
  barStyle,
  fmt,
  secToPx,
} from './shared'

function CastFill({ bar }: { bar: TimedBar }) {
  if (!bar.castSec || bar.castSec <= 0 || bar.dur <= 0) return null
  return <i className="tb-cast" style={{ width: `${(bar.castSec / bar.dur) * 100}%` }} />
}

function WeaveLine({ at, title }: { at: number; title: string }) {
  return <div className="tb-weave" style={{ left: secToPx(at) }} title={title} />
}

function RangeSection({ step }: { step: WeaveStep }) {
  return (
    <div className="tb-range" style={{ width: secToPx(step.rangeDur) }}>
      <WeaveLine
        at={step.rangeWeaveAt}
        title={`Last move-in without DPS loss @ ${fmt(step.rangeWeaveAt)} — Auto landed + reaction`}
      />
      <div className="tb-auto-heads">
        {step.autoSegments.map(seg => (
          <div
            key={seg.idx}
            className={'tb-head range' + (seg.empty ? ' empty' : '')}
            style={{ width: secToPx(seg.dur) }}
            title={
              seg.empty
                ? `Auto ${seg.idx + 1}: ${RANGED_SWING_SEC.toFixed(2)}s — fires, no GCDs`
                : `Auto ${seg.idx + 1}: ${RANGED_SWING_SEC.toFixed(2)}s`
            }
          >
            RANGE · Auto {RANGED_SWING_SEC.toFixed(2)}s
            {step.autoSegments.length > 1 ? ` · #${seg.idx + 1}` : ''}
          </div>
        ))}
      </div>
      <div className="tb-body range" style={{ width: secToPx(step.rangeDur), minHeight: 56 }}>
        {step.autoSegments.map(seg => (
          <div
            key={`bg-${seg.idx}`}
            className={'tb-auto-bg' + (seg.empty ? ' empty' : '')}
            style={{ left: secToPx(seg.start), width: secToPx(seg.dur) }}
          />
        ))}
        <div className="tb-ruler">
          <span>0</span>
          {step.autoSegments.map(seg => (
            <span
              key={`rm-${seg.idx}`}
              className="tb-ruler-mark"
              style={{ left: secToPx(seg.start + GCD_SEC) }}
              title="GCD 1.5s"
            >
              {seg.idx === 0 ? '1.5' : ''}
            </span>
          ))}
          {step.autoSegments.map(seg => (
            <span
              key={`re-${seg.idx}`}
              className="tb-ruler-mark end"
              style={{ left: secToPx(seg.start + seg.dur) }}
              title={`Auto ${seg.idx + 1} lands`}
            >
              {(seg.start + seg.dur).toFixed(2)}
            </span>
          ))}
        </div>
        {step.rangedGcds.map(b => {
          const s = barStyle(b)
          return (
            <div
              key={b.id}
              className="tb-bar gcd ranged"
              style={{ ...s, top: 22 }}
              title={`${b.name} · ${b.dur.toFixed(2)}s @ ${fmt(b.at)}`}
            >
              <CastFill bar={b} />
              <strong>{b.short}</strong>
              <em>
                {fmt(b.at)} · {b.dur.toFixed(2)}s
              </em>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function MeleeSection({ step }: { step: WeaveStep }) {
  const leaveTitle = step.fullMeleeStay
    ? `Last move-out without DPS loss @ ${fmt(step.meleeWeaveAt)} — MH #1 landed + reaction (do not wait for MH #2)`
    : `Last move-out without DPS loss @ ${fmt(step.meleeWeaveAt)} — MH connected + reaction (clip; do not wait out MH)`

  return (
    <div className="tb-panel melee" style={{ width: secToPx(step.meleeDur) }}>
      <WeaveLine at={step.meleeWeaveAt} title={leaveTitle} />
      <div className="tb-auto-heads">
        {step.swingSegments.map(seg => (
          <div
            key={seg.idx}
            className={
              'tb-head melee' +
              (seg.empty ? ' empty' : '') +
              (step.fullMeleeStay && seg.idx >= 1 ? ' after-leave' : '')
            }
            style={{ width: secToPx(seg.dur) }}
            title={
              step.fullMeleeStay && seg.idx >= 1
                ? `MH #${seg.idx + 1}: leave before this — already walked out after MH #1`
                : seg.empty
                  ? `MH ${seg.idx + 1}: ${MELEE_SWING_SEC.toFixed(2)}s — fires, no GCDs`
                  : `MH ${seg.idx + 1}: ${MELEE_SWING_SEC.toFixed(2)}s${seg.raptor ? ' + Raptor' : ''}`
            }
          >
            MELEE · MH {MELEE_SWING_SEC.toFixed(2)}s
            {step.swingSegments.length > 1 ? ` · #${seg.idx + 1}` : ''}
            {seg.raptor ? <span className="tb-raptor">Raptor</span> : null}
          </div>
        ))}
      </div>
      <div className="tb-body melee" style={{ width: secToPx(step.meleeDur), minHeight: 56 }}>
        {step.swingSegments.map(seg => (
          <div
            key={`bg-${seg.idx}`}
            className={
              'tb-auto-bg melee' +
              (seg.empty ? ' empty' : '') +
              (step.fullMeleeStay && seg.idx >= 1 ? ' after-leave' : '')
            }
            style={{ left: secToPx(seg.start), width: secToPx(seg.dur) }}
          />
        ))}
        <div className="tb-ruler">
          <span>0</span>
          {step.swingSegments.map(seg => (
            <span
              key={`rm-${seg.idx}`}
              className="tb-ruler-mark"
              style={{ left: secToPx(seg.start + GCD_SEC) }}
              title="GCD 1.5s"
            >
              {seg.idx === 0 ? '1.5' : ''}
            </span>
          ))}
          {step.swingSegments.map(seg => (
            <span
              key={`re-${seg.idx}`}
              className="tb-ruler-mark end"
              style={{ left: secToPx(seg.start + seg.dur) }}
              title={`MH ${seg.idx + 1} lands`}
            >
              {(seg.start + seg.dur).toFixed(2)}
            </span>
          ))}
        </div>
        {step.meleeGcds.map(b => {
          const s = barStyle(b)
          return (
            <div
              key={b.id}
              className={'tb-bar gcd melee' + (b.isTrap ? ' trap' : '')}
              style={{ ...s, top: 22 }}
              title={`${b.name} · GCD ${b.dur.toFixed(2)}s @ ${fmt(b.at)}`}
            >
              <strong>{b.short}</strong>
              <em>
                {fmt(b.at)} · {b.dur.toFixed(2)}s
              </em>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function StepTimeline({ step }: { step: WeaveStep }) {
  return (
    <div className="tb-pair v-panels" style={{ width: secToPx(step.duration) }}>
      <RangeSection step={step} />
      <MeleeSection step={step} />
    </div>
  )
}
