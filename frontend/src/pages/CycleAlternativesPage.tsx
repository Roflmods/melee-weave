import { useEffect, useState } from 'react'
import { WEAVE_BY_KIND, type RotKind } from '../data/weaveRotation'
import {
  GEAR_LINES,
  GCD_SEC,
  MELEE_SWING_SEC,
  RANGED_SWING_SEC,
  TRAP_CD_SEC,
  scaleBlurb,
} from '../components/cycleAlts/shared'
import PhaseV1ChipPanels from '../components/cycleAlts/PhaseV1ChipPanels'
import '../components/cycleAlts/alts.css'

export default function CycleAlternativesPage() {
  const [rot, setRot] = useState<RotKind>('max')
  const steps = WEAVE_BY_KIND[rot]

  useEffect(() => {
    const id = window.location.hash.replace(/^#\/?/, '')
    if (id === 'alt-panels' || id.startsWith('alt-')) {
      document.getElementById('alt-panels')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }, [])

  return (
    <div className="alts-page">
      <header className="alts-header">
        <div>
          <a className="alts-back" href="#/">
            ← Back to lab
          </a>
          <h1>Phase Cards — weave panels</h1>
          <p className="alts-lead">
            Each row is <b>RANGE → MELEE</b>. RANGE splits into Auto segments of{' '}
            <b>{RANGED_SWING_SEC.toFixed(2)}s</b>; MELEE into MH swings of <b>{MELEE_SWING_SEC.toFixed(2)}s</b>.
            Dotted line = last moment to move without DPS loss (shot land + reaction). Full melee stays show faded MH
            #2 — leave after MH #1 lands, do not wait for #2. Clip stays leave early inside MH #1. Faded = no GCDs.
            GCDs <b>{GCD_SEC.toFixed(1)}s</b>. Trap→trap ({TRAP_CD_SEC}s CD).
          </p>
          <ul className="alts-gear">
            {GEAR_LINES.map(line => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <p className="alts-scale">{scaleBlurb()}</p>
        </div>
        <div className="alts-side">
          <div className="alts-rot-toggle" role="group" aria-label="Rotation type">
            <button type="button" className={rot === 'max' ? 'active' : ''} onClick={() => setRot('max')}>
              Max weave
            </button>
            <button type="button" className={rot === 'normal' ? 'active' : ''} onClick={() => setRot('normal')}>
              Normal weave
            </button>
          </div>
          <div className="alts-key">
            <span className="k ranged">Auto segment {RANGED_SWING_SEC.toFixed(2)}s</span>
            <span className="k ranged">Ranged GCD {GCD_SEC.toFixed(1)}s</span>
            <span className="k melee">MH segment {MELEE_SWING_SEC.toFixed(2)}s</span>
            <span className="k melee">Melee GCD {GCD_SEC.toFixed(1)}s</span>
          </div>
        </div>
      </header>

      <section id="alt-panels" className="alts-section">
        <div className="alts-section-head">
          <h2>
            <span className="alts-num">1</span> Panels
          </h2>
          <p>
            RANGE splits every Auto ({RANGED_SWING_SEC.toFixed(2)}s); MELEE every MH ({MELEE_SWING_SEC.toFixed(2)}s).
            Dotted line = last safe weave move (shot land + reaction). Full stays: leave after MH #1 (faded #2). Clip:
            leave early inside MH #1. Raptor tags the swing it applies to.
          </p>
        </div>
        <div className="alts-frame">
          <PhaseV1ChipPanels steps={steps} />
        </div>
      </section>

      <footer className="alts-footer">
        {rot === 'max'
          ? `Max: ${steps.length} rows; one Auto + one MH per row. Red line = leave immediately after GCD (don't wait for next Auto).`
          : `Normal: Aimed / leave windows can span multiple Auto or MH segments. ${steps.length} rows trap→trap.`}
      </footer>
    </div>
  )
}
