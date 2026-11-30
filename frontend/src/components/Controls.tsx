import { useMemo, useState } from 'react'
import { hasVar } from '../api'
import type { Preset, Weapon } from '../api'

export type Tinker = {
  rangedWeapon: Weapon | null
  mhWeapon: Weapon | null
  ohWeapon: Weapon | null
  useAimedShot: boolean
  useMultiShot: boolean
  useArcaneShot: boolean
  useSummonHawk: boolean
  meleeWeave: boolean
  rangedRange: string
  walkInRange: string
  distanceFromTarget: number
  reactionTimeMs: number
  reactionTimeMaxMs: number
  duration: number
  iterations: number
  loggedRuns: number
  seed: number
}

type Props = {
  presets: Preset[]
  selected: string[]
  setSelected: (ids: string[]) => void
  tinker: Tinker
  setTinker: (t: Tinker) => void
  weapons: { ranged: Weapon[]; mainHand: Weapon[]; offHand: Weapon[] } | null
  baseWeapons: { ranged: number; mh: number }
  running: boolean
  onRun: () => void
  simplePlaystyle: string
  setSimplePlaystyle: (v: string) => void
}

function WeaponSelect({
  value,
  onChange,
  list,
  label,
  currentId,
}: {
  value: Weapon | null
  onChange: (w: Weapon | null) => void
  list: Weapon[] | null
  label: string
  currentId?: number
}) {
  const [q, setQ] = useState('')
  const options = useMemo(() => {
    if (!list) return []
    const ql = q.trim().toLowerCase()
    const filtered = ql ? list.filter(w => w.name.toLowerCase().includes(ql)) : list
    return filtered.slice(0, 60)
  }, [list, q])
  return (
    <div className="ctl">
      <label>{label}</label>
      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <input
          className="input"
          placeholder="search…"
          value={q}
          onChange={e => setQ(e.target.value)}
          style={{ width: 110, flex: 'none' }}
        />
        <select
          className="input"
          value={value?.id ?? currentId ?? ''}
          onChange={e => {
            const id = parseInt(e.target.value)
            onChange(list?.find(w => w.id === id) ?? null)
          }}
          style={{ flex: 1, minWidth: 0 }}
        >
          <option value="">— none —</option>
          {options.map(w => (
            <option key={w.id} value={w.id}>
              {(w.speed).toFixed(2)}s · {w.name} (ilvl {w.ilvl})
            </option>
          ))}
        </select>
      </div>
      {value && (
        <div className="hint">
          {value.speed.toFixed(2)}s swing · {value.dmgMin?.toFixed(0)}–{value.dmgMax?.toFixed(0)} dmg
        </div>
      )}
    </div>
  )
}

const Toggle = ({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string
  value: boolean
  onChange: (v: boolean) => void
  disabled?: boolean
}) => (
  <label className={'toggle' + (disabled ? ' disabled' : '')}>
    <input type="checkbox" checked={value} disabled={disabled} onChange={e => onChange(e.target.checked)} />
    <span>{label}</span>
  </label>
)

export default function Controls({
  presets,
  selected,
  setSelected,
  tinker,
  setTinker,
  weapons,
  baseWeapons,
  running,
  onRun,
  simplePlaystyle,
  setSimplePlaystyle,
}: Props) {
  const hasAplVar = (name: string) =>
    presets
      .filter(p => selected.includes(p.id) && p.kind === 'apl')
      .every(p => hasVar(p.rotation, name))

  const showAplToggles = presets.some(p => selected.includes(p.id) && p.kind === 'apl')
  const showSimple = presets.some(p => selected.includes(p.id) && p.kind === 'simple')
  const showWeaveControls = presets.some(p => selected.includes(p.id) && ['max_weave', 'normal_weave', 'clean_weave'].includes(p.id))

  const set = (patch: Partial<Tinker>) => setTinker({ ...tinker, ...patch })

  const togglePreset = (id: string) => {
    if (selected.includes(id)) setSelected(selected.filter(x => x !== id))
    else setSelected([...selected, id])
  }

  return (
    <div className="controls">
      <h2>Rotations</h2>
      <div className="presetList">
        {presets.map(p => (
          <label key={p.id} className={'toggle' + (selected.includes(p.id) ? ' checked' : '')}>
            <input type="checkbox" checked={selected.includes(p.id)} onChange={() => togglePreset(p.id)} />
            <span>{p.name}</span>
          </label>
        ))}
      </div>

      <h2>Sim settings</h2>
      <div className="ctl">
        <label>DPS iterations</label>
        <select className="input" value={tinker.iterations} onChange={e => set({ iterations: parseInt(e.target.value) })}>
          <option value={1000}>1,000 (fast)</option>
          <option value={3000}>3,000</option>
          <option value={10000}>10,000</option>
          <option value={25000}>25,000 (tight error bars)</option>
        </select>
      </div>
      <div className="ctl">
        <label>Logged fights for timeline</label>
        <select className="input" value={tinker.loggedRuns} onChange={e => set({ loggedRuns: parseInt(e.target.value) })}>
          <option value={6}>6</option>
          <option value={12}>12</option>
          <option value={24}>24</option>
          <option value={48}>48 (slow)</option>
        </select>
      </div>
      <div className="ctl">
        <label>Seed</label>
        <input
          className="input"
          type="number"
          value={tinker.seed}
          onChange={e => set({ seed: parseInt(e.target.value) || 0 })}
        />
      </div>

      <h2>Swing-timer tinkering</h2>
      <WeaponSelect
        label="Ranged weapon (ranged swing timer)"
        list={weapons?.ranged ?? null}
        value={tinker.rangedWeapon}
        onChange={w => set({ rangedWeapon: w })}
        currentId={baseWeapons.ranged}
      />
      <WeaponSelect
        label="Main hand (melee swing timer)"
        list={weapons?.mainHand ?? null}
        value={tinker.mhWeapon}
        onChange={w => set({ mhWeapon: w })}
        currentId={baseWeapons.mh}
      />
      <WeaponSelect
        label="Off hand"
        list={weapons?.offHand ?? null}
        value={tinker.ohWeapon}
        onChange={w => set({ ohWeapon: w })}
      />

      {showAplToggles && (
        <>
          <h3>Rotation toggles</h3>
          <Toggle label="Melee weave" value={tinker.meleeWeave} onChange={v => set({ meleeWeave: v })} disabled={showWeaveControls ? false : !hasAplVar('melee weave')} />
          <Toggle label="Use Aimed Shot" value={tinker.useAimedShot} onChange={v => set({ useAimedShot: v })} disabled={!hasAplVar('use aimed shot')} />
          <Toggle label="Use Multi-Shot" value={tinker.useMultiShot} onChange={v => set({ useMultiShot: v })} disabled={!hasAplVar('use multi-shot')} />
          <Toggle label="Use Arcane Shot" value={tinker.useArcaneShot} onChange={v => set({ useArcaneShot: v })} disabled={!hasAplVar('use arcane shot')} />
          <Toggle label="Use Summon Hawk" value={tinker.useSummonHawk} onChange={v => set({ useSummonHawk: v })} disabled={!hasAplVar('use summon hawk')} />
        </>
      )}
      {showWeaveControls && (
        <>
          <h3>Weave geometry</h3>
          <div className="ctl">
            <label>Ranged range (shoot spot, yd)</label>
            <input className="input" type="number" step="0.01" value={tinker.rangedRange} onChange={e => set({ rangedRange: e.target.value })} />
          </div>
          <div className="ctl">
            <label>Walk-in range (melee spot, yd)</label>
            <input className="input" type="number" step="0.01" value={tinker.walkInRange} onChange={e => set({ walkInRange: e.target.value })} />
          </div>
        </>
      )}
      {showSimple && (
        <>
          <h3>Simple rotation</h3>
          <div className="ctl">
            <label>Playstyle</label>
            <select className="input" value={simplePlaystyle} onChange={e => setSimplePlaystyle(e.target.value)}>
              <option value="Weave">Weave</option>
              <option value="Melee">Melee</option>
              <option value="Turret">Turret</option>
            </select>
          </div>
        </>
      )}

      <h2>Player & encounter</h2>
      <div className="ctl">
        <label>Distance from target (yd)</label>
        <input
          className="input"
          type="number"
          step="0.5"
          value={tinker.distanceFromTarget}
          onChange={e => set({ distanceFromTarget: parseFloat(e.target.value) || 0 })}
        />
      </div>
      <div className="ctl">
        <label>Reaction time (ms, avg / max)</label>
        <div style={{ display: 'flex', gap: 6 }}>
          <input
            className="input"
            type="number"
            value={tinker.reactionTimeMs}
            onChange={e => set({ reactionTimeMs: parseInt(e.target.value) || 0 })}
          />
          <input
            className="input"
            type="number"
            value={tinker.reactionTimeMaxMs}
            onChange={e => set({ reactionTimeMaxMs: parseInt(e.target.value) || 0 })}
          />
        </div>
      </div>
      <div className="ctl">
        <label>Fight duration (s)</label>
        <input
          className="input"
          type="number"
          value={tinker.duration}
          onChange={e => set({ duration: parseInt(e.target.value) || 0 })}
        />
      </div>

      <button className="runBtn" onClick={onRun} disabled={running || !selected.length}>
        {running ? 'Running…' : `Run ${selected.length} rotation${selected.length > 1 ? 's' : ''}`}
      </button>
    </div>
  )
}
