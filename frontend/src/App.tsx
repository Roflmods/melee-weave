import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, patchRotation, patchSimple } from './api'
import type { Preset, RunResult, SimResultJson, Weapon } from './api'
import { computeCycles, computeStats, parseLogs } from './logparse'
import type { FightStats, ParsedLog } from './logparse'
import Controls from './components/Controls'
import type { Tinker } from './components/Controls'
import Timeline from './components/Timeline'
import IntervalHistogram from './components/IntervalHistogram'
import CycleView from './components/CycleView'

type RotationRun = {
  presetId: string
  name: string
  rotation: any
  dps?: { avg: number; stdev: number }
  dpsIterations?: number
  batch?: RunResult[]
  batchParsed: { parsed: ParsedLog; stats: FightStats }[]
  error?: string
}

const DEFAULT_TINKER: Tinker = {
  rangedWeapon: null,
  mhWeapon: null,
  ohWeapon: null,
  useAimedShot: false,
  useMultiShot: true,
  useArcaneShot: true,
  useSummonHawk: false,
  meleeWeave: true,
  rangedRange: '13.19',
  walkInRange: '4.99',
  distanceFromTarget: 12,
  reactionTimeMs: 150,
  reactionTimeMaxMs: 350,
  duration: 180,
  iterations: 3000,
  loggedRuns: 12,
  seed: 1234567,
}

const SLOT_RANGED = 16
const SLOT_MH = 10
const SLOT_OH = 11

export default function App() {
  const [presets, setPresets] = useState<Preset[]>([])
  const [selected, setSelected] = useState<string[]>(['max_weave', 'normal_weave', 'clean_weave', 'simple'])
  const [weapons, setWeapons] = useState<{ ranged: Weapon[]; mainHand: Weapon[]; offHand: Weapon[] } | null>(null)
  const [tinker, setTinker] = useState<Tinker>(DEFAULT_TINKER)
  const [simplePlaystyle, setSimplePlaystyle] = useState('Weave')
  const [runs, setRuns] = useState<RotationRun[]>([])
  const [running, setRunning] = useState(false)
  const [status, setStatus] = useState<string>('')
  const [error, setError] = useState<string | null>(null)
  const [activeRun, setActiveRun] = useState(0)
  const [activeLogIdx, setActiveLogIdx] = useState(0)
  const [simOnline, setSimOnline] = useState<boolean | null>(null)

  useEffect(() => {
    api
      .health()
      .then(() => setSimOnline(true))
      .catch(() => setSimOnline(false))
    api.presets().then(setPresets).catch(() => {})
    api.weapons().then(setWeapons).catch(() => {})
  }, [])

  useEffect(() => {
    // presets arrive without parsed rotations; parse lazily when first needed
  }, [presets])

  const runAll = useCallback(async () => {
    setRunning(true)
    setError(null)
    setStatus('Parsing rotations…')
    try {
      const results = await Promise.all(
        selected.map(async presetId => {
          const preset = presets.find(p => p.id === presetId)!
          let rotation: any
          if (preset.kind === 'apl') {
            if (!preset.rotation) {
              const parsed = await api.parsePreset(presetId)
              preset.rotation = parsed.rotation
            }
            const patches: Record<string, string | boolean> = {}
            if (preset.rotation.valueVariables?.some((v: any) => v.name === 'Melee weave')) patches['melee weave'] = tinker.meleeWeave
            if (preset.rotation.valueVariables?.some((v: any) => v.name === 'Use Aimed Shot')) patches['use aimed shot'] = tinker.useAimedShot
            if (preset.rotation.valueVariables?.some((v: any) => v.name === 'Use Multi-Shot')) patches['use multi-shot'] = tinker.useMultiShot
            if (preset.rotation.valueVariables?.some((v: any) => v.name === 'Use Arcane Shot')) patches['use arcane shot'] = tinker.useArcaneShot
            if (preset.rotation.valueVariables?.some((v: any) => v.name === 'Use Summon Hawk')) patches['use summon hawk'] = tinker.useSummonHawk
            if (preset.rotation.valueVariables?.some((v: any) => v.name === 'Ranged range')) patches['ranged range'] = tinker.rangedRange
            if (preset.rotation.valueVariables?.some((v: any) => v.name === 'Walk-in range')) patches['walk-in range'] = tinker.walkInRange
            rotation = patchRotation(preset.rotation, patches)
          } else {
            rotation = patchSimple(preset.rotation ?? { type: 'TypeSimple', simple: { specRotationJson: '{"useMulti":true,"useArcane":true,"playstyle":"Weave","pullRange":25}' } }, {
              useMulti: tinker.useMultiShot,
              useArcane: tinker.useArcaneShot,
              playstyle: simplePlaystyle,
            })
          }

          const equipmentOverrides: Record<string, { id: number }> = {}
          if (tinker.rangedWeapon) equipmentOverrides[SLOT_RANGED] = { id: tinker.rangedWeapon.id }
          if (tinker.mhWeapon) equipmentOverrides[SLOT_MH] = { id: tinker.mhWeapon.id }
          if (tinker.ohWeapon) equipmentOverrides[SLOT_OH] = { id: tinker.ohWeapon.id }
          const playerOverrides: Record<string, any> = {}
          if (tinker.distanceFromTarget) playerOverrides.distanceFromTarget = tinker.distanceFromTarget
          playerOverrides.reactionTimeMs = tinker.reactionTimeMs
          playerOverrides.reactionTimeMaxMs = tinker.reactionTimeMaxMs
          const encounterOverrides = { duration: tinker.duration }

          setStatus(`Simulating ${preset.name}…`)
          const simCfg = { rotation, seed: tinker.seed, equipmentOverrides, playerOverrides, encounterOverrides }
          const [dpsRes, batchRes] = await Promise.all([
            api.sim({ ...simCfg, iterations: tinker.iterations }),
            api.simBatch({ ...simCfg, runs: tinker.loggedRuns }),
          ])
          const dpsJson = dpsRes as SimResultJson
          const dps = dpsJson.result?.raidMetrics?.parties?.[0]?.players?.[0]?.dps
          const batchParsed = (batchRes.runs ?? [])
            .filter(r => r.logs)
            .map(r => {
              const parsed = parseLogs(r.logs!)
              return { parsed, stats: computeStats(parsed), dps: r.dps }
            })
          return {
            presetId,
            name: preset.name,
            rotation,
            dps: dps ? { avg: dps.avg, stdev: dps.stdev } : undefined,
            dpsIterations: dpsJson.result?.completedIterations,
            batch: batchRes.runs,
            batchParsed,
          } as RotationRun
        }),
      )
      setRuns(results)
      setActiveRun(0)
      setActiveLogIdx(0)
      setStatus('')
    } catch (e: any) {
      setError(e.message ?? String(e))
      setStatus('')
    } finally {
      setRunning(false)
    }
  }, [selected, presets, tinker, simplePlaystyle])

  const active = runs[activeRun]
  const activeLog = active?.batchParsed[Math.min(activeLogIdx, (active?.batchParsed.length ?? 1) - 1)]

  const alignment = useMemo(() => {
    if (!active) return null
    const per = active.batchParsed.map(({ stats }) => {
      const rI: number[] = []
      for (let i = 1; i < stats.rangedAutos.length; i++) rI.push(stats.rangedAutos[i].end - stats.rangedAutos[i - 1].end)
      const mI: number[] = []
      for (let i = 1; i < stats.meleeSwings.length; i++) mI.push(stats.meleeSwings[i].t - stats.meleeSwings[i - 1].t)
      const median = (arr: number[]) => {
        if (!arr.length) return 0
        const s = [...arr].sort((a, b) => a - b)
        return s[Math.floor(s.length / 2)]
      }
      const rMed = median(rI)
      const lateAutos = rI.filter(v => v > rMed * 1.15).length
      return {
        duration: stats.duration,
        timeInMeleeFrac: stats.timeInMelee / stats.duration,
        autosPerMin: (stats.rangedAutos.length / stats.duration) * 60,
        meleePerMin: (stats.meleeSwings.length / stats.duration) * 60,
        meleeAbilitiesPerMin: (stats.meleeAbilities.length / stats.duration) * 60,
        rI,
        mI,
        rMed,
        lateFrac: rI.length ? lateAutos / rI.length : 0,
        autos: stats.rangedAutos.length,
        swings: stats.meleeSwings.length,
      }
    })
    const avg = (f: (x: any) => number) => (per.length ? per.reduce((s, x) => s + f(x), 0) / per.length : 0)
    return {
      per,
      timeInMeleeFrac: avg(x => x.timeInMeleeFrac),
      autosPerMin: avg(x => x.autosPerMin),
      meleePerMin: avg(x => x.meleePerMin),
      meleeAbilitiesPerMin: avg(x => x.meleeAbilitiesPerMin),
      lateFrac: avg(x => x.lateFrac),
      rMed: avg(x => x.rMed),
      allR: per.flatMap(x => x.rI),
      allM: per.flatMap(x => x.mI),
    }
  }, [active])

  return (
    <div className="app">
      <header>
        <h1>
          Hunter Weave Lab <span className="sub">melee-weave swing-timer playground</span>
        </h1>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <a href="#/cycle-alternatives" style={{ fontSize: 12, color: '#f0b45a' }}>
            Swing cycle alternatives →
          </a>
          <div className={'conn' + (simOnline === false ? ' bad' : '')}>
            {simOnline === null ? 'checking sim…' : simOnline ? 'sim exe connected (:3333)' : 'sim exe NOT reachable on :3333'}
          </div>
        </div>
      </header>

      <div className="main">
        <Controls
          presets={presets}
          selected={selected}
          setSelected={setSelected}
          tinker={tinker}
          setTinker={setTinker}
          weapons={weapons}
          baseWeapons={{ ranged: 280020, mh: 272496 }}
          running={running}
          onRun={runAll}
          simplePlaystyle={simplePlaystyle}
          setSimplePlaystyle={setSimplePlaystyle}
        />

        <section className="content">
          {error && <div className="error">⚠ {error}</div>}

          {runs.length > 0 && (
            <>
              <h2>DPS comparison</h2>
              <div className="summary">
                {runs.map((r, i) => (
                  <div key={r.presetId} className={'summaryRow' + (i === activeRun ? ' active' : '')} onClick={() => setActiveRun(i)}>
                    <div className="name">{r.name}</div>
                    <div className="bar">
                      <div
                        className="fill"
                        style={{
                          width:
                            (r.dps?.avg ?? 0) /
                              Math.max(...runs.map(x => x.dps?.avg ?? 0)) *
                              100 +
                            '%',
                        }}
                      />
                    </div>
                    <div className="dps">{r.dps ? `${r.dps.avg.toFixed(1)} ± ${(1.96 * r.dps.stdev).toFixed(0)}` : r.error ?? '—'}</div>
                  </div>
                ))}
                <table className="stats">
                  <thead>
                    <tr>
                      <th>Rotation</th>
                      <th>DPS (95% ±)</th>
                      <th>Time in melee</th>
                      <th>Auto shots/min</th>
                      <th>Melee swings/min</th>
                      <th>Melee abilities/min</th>
                      <th>Median auto interval</th>
                      <th>Delayed autos</th>
                    </tr>
                  </thead>
                  <tbody>
                    {runs.map((r, i) => {
                      const a = i === activeRun ? alignment : null
                      return (
                        <tr key={r.presetId} className={i === activeRun ? 'active' : ''} onClick={() => setActiveRun(i)}>
                          <td>{r.name}</td>
                          <td>{r.dps ? `${r.dps.avg.toFixed(1)} (${(1.96 * r.dps.stdev).toFixed(0)})` : '—'}</td>
                          <td>{a ? (a.timeInMeleeFrac * 100).toFixed(1) + '%' : '—'}</td>
                          <td>{a ? a.autosPerMin.toFixed(1) : '—'}</td>
                          <td>{a ? a.meleePerMin.toFixed(1) : '—'}</td>
                          <td>{a ? a.meleeAbilitiesPerMin.toFixed(1) : '—'}</td>
                          <td>{a ? a.rMed.toFixed(2) + 's' : '—'}</td>
                          <td>{a ? (a.lateFrac * 100).toFixed(0) + '%' : '—'}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              <h2>
                Timeline — <span className="accent">{active?.name}</span>
                {active && active.batchParsed.length > 0 && (
                  <select
                    className="input inline"
                    value={activeLogIdx}
                    onChange={e => setActiveLogIdx(parseInt(e.target.value))}
                  >
                    {active.batchParsed.map((_, i) => (
                      <option key={i} value={i}>
                        fight #{i + 1} (seed {active.batch![i].seed})
                      </option>
                    ))}
                  </select>
                )}
              </h2>
              {activeLog ? (
                <Timeline parsed={activeLog.parsed} stats={activeLog.stats} height={330} />
              ) : (
                <div className="hint">No logged fights for this rotation.</div>
              )}

              {/* ── Per-cycle swing alignment view ── */}
              {activeLog && (() => {
                const cycles = computeCycles(activeLog.stats)
                if (!cycles.length) return null
                return (
                  <>
                    <h2 style={{ marginTop: '1.4rem' }}>
                      Swing cycles — <span className="accent">{active?.name}</span>
                      <span style={{ fontSize: 11, color: '#7a7f94', marginLeft: 10 }}>
                        each row = one ranged shot cycle · blue pills = ranged abilities · amber = melee visit
                      </span>
                    </h2>
                    <CycleView cycles={cycles} maxRows={Math.min(cycles.length, 40)} />
                    {/* Cycle summary table */}
                    <details style={{ marginTop: 8 }}>
                      <summary style={{ cursor: 'pointer', fontSize: 12, color: '#7a7f94' }}>
                        cycle summary table ({cycles.length} cycles)
                      </summary>
                      <div style={{ overflowX: 'auto', marginTop: 6 }}>
                        <table className="stat-table" style={{ fontSize: 11 }}>
                          <thead>
                            <tr>
                              <th>#</th>
                              <th>duration</th>
                              <th>melee swings</th>
                              <th>time in melee</th>
                              <th>melee abilities</th>
                              <th>ranged abilities</th>
                              <th>delayed?</th>
                            </tr>
                          </thead>
                          <tbody>
                            {cycles.map(c => (
                              <tr key={c.idx} style={{ color: c.delayed ? '#ff9070' : undefined }}>
                                <td>{c.idx + 1}</td>
                                <td>{c.duration.toFixed(2)}s</td>
                                <td>{c.swings}</td>
                                <td>{c.timeInMelee.toFixed(2)}s</td>
                                <td>{c.meleeVisits.reduce((s, v) => s + v.abilities.length, 0)}</td>
                                <td>{c.rangedEvents.length}</td>
                                <td>{c.delayed ? '⚠ delayed' : '✓'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </details>
                  </>
                )
              })()}

              {alignment && (
                <>
                  <h2>Swing-timer alignment — {active?.name}</h2>
                  <div className="hists">
                    <div className="histCard">
                      <IntervalHistogram
                        intervals={alignment.allR}
                        label="gaps between Auto Shots (spikes = delayed shots)"
                        color="#4f8fd9"
                        expected={alignment.rMed}
                      />
                    </div>
                    <div className="histCard">
                      <IntervalHistogram
                        intervals={alignment.allM}
                        label="gaps between melee swings"
                        color="#e0a03c"
                        expected={alignment.per[0]?.mI.length ? undefined : undefined}
                      />
                    </div>
                    <div className="histCard notes">
                      <b>How to read this</b>
                      <p>
                        The Auto Shot histogram should be a tight spike at the ranged swing time. Bars to the right of
                        the green line are shots that got pushed late — usually a cast or walk that didn't line up.
                      </p>
                      <p>
                        Melee swing gaps pair with weave cycles: while in melee (amber bands on the timeline), one white
                        swing plus Raptor/Mongoose/Strider Kick is what you get before walking out.
                      </p>
                      <p>
                        Tinker with the ranged/melee weapons (left) to see how swing speeds reshape both histograms and
                        the DPS bar.
                      </p>
                    </div>
                  </div>
                </>
              )}
            </>
          )}

          {runs.length === 0 && !running && (
            <div className="empty">
              <p>
                Pick rotations on the left and hit <b>Run</b>. Every rotation runs {tinker.iterations.toLocaleString()} iterations for the DPS
                number plus {tinker.loggedRuns} fully logged fights for the timeline.
              </p>
              <p>
                The timeline shows each ability against the <b>ranged swing timer</b> and the <b>melee swing timer</b>,
                with the hunter's distance plotted below — so you can see exactly whether staying for one more melee
                swing or leaving early lines up with the next Auto Shot.
          </p>
        </div>
          )}

          {status && <div className="status">{status}</div>}
      </section>
        </div>
        </div>
  )
}
