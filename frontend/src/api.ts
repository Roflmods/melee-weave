export type Preset = {
  id: string
  name: string
  kind: 'apl' | 'simple'
  file?: string
  rotation?: any
}

export type Weapon = {
  id: number
  name: string
  weaponType: number
  handType: number
  rangedWeaponType: number
  speed: number
  ilvl: number
  phase: number
  quality: number
  dmgMin: number
  dmgMax: number
}

export type RunResult = {
  seed: number
  dps?: number
  logs?: string
  error?: string
}

export type SimResultJson = {
  result: {
    raidMetrics: any
    logs?: string
    avgIterationDuration?: number
    firstIterationDuration?: number
    completedIterations?: number
  }
  request: any
}

const BASE = ''

async function j<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(BASE + url, init)
  if (!r.ok) {
    let detail = ''
    try {
      detail = await r.text()
    } catch {}
    throw new Error(`${url} -> ${r.status} ${detail.slice(0, 300)}`)
  }
  return r.json()
}

export const api = {
  health: () => j<{ ok: boolean; simVersion: any }>('/api/health'),
  presets: () => j<Preset[]>('/api/presets'),
  parsePreset: (preset: string) =>
    j<{ rotation: any; diagnostics: any[] }>('/api/siml/parse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ preset }),
    }),
  weapons: () => j<{ ranged: Weapon[]; mainHand: Weapon[]; offHand: Weapon[] }>('/api/weapons'),
  sim: (cfg: any) =>
    j<SimResultJson>('/api/sim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cfg),
    }),
  simBatch: (cfg: any) =>
    j<{ runs: RunResult[] }>('/api/sim/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cfg),
    }),
}

// Patch APL rotation variables (toggles / numeric tweaks).
export function patchRotation(rotation: any, patches: Record<string, string | boolean | number>): any {
  if (!rotation || rotation.type !== 'TypeAPL') return rotation
  const rot = JSON.parse(JSON.stringify(rotation))
  const vars = rot.valueVariables ?? []
  for (const [name, value] of Object.entries(patches)) {
    const v = vars.find((x: any) => x.name.toLowerCase().replace(/_/g, ' ') === name.toLowerCase().replace(/_/g, ' '))
    if (!v) continue
    if (typeof value === 'boolean') v.value = { const: { val: value ? 'true' : 'false' } }
    else v.value = { const: { val: String(value) } }
  }
  return rot
}

// Patch the Simple rotation's spec json.
export function patchSimple(rotation: any, patches: Record<string, any>): any {
  if (!rotation || rotation.type !== 'TypeSimple') return rotation
  const rot = JSON.parse(JSON.stringify(rotation))
  const inner = JSON.parse(rot.simple.specRotationJson)
  Object.assign(inner, patches)
  rot.simple.specRotationJson = JSON.stringify(inner)
  return rot
}

export function hasVar(rotation: any, name: string): boolean {
  if (!rotation || rotation.type !== 'TypeAPL') return false
  return (rotation.valueVariables ?? []).some(
    (v: any) => v.name.toLowerCase().replace(/_/g, ' ') === name.toLowerCase().replace(/_/g, ' '),
  )
}
