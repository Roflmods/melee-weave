// Combat log parsing for the wowsims "forever" hunter sim log format.
// Mirrors the essential parts of the sim UI's combat_log parser (ui/sim/proto/combat_log).

export type ActionRef = {
  kind: 'spell' | 'other' | 'item'
  id: number
  tag?: number
  rank?: number
}

export type SimEvent =
  | {
      kind: 'cast'
      t: number
      action: ActionRef
      castTime: number
      gcd: number
      effectiveTime: number
    }
  | {
      kind: 'damage'
      t: number
      action: ActionRef
      outcome: 'hit' | 'crit' | 'miss' | 'dodge' | 'parry' | 'block' | 'glance' | 'crush'
      amount: number
      isTick: boolean
      sourceIsPlayer: boolean
    }
  | { kind: 'move'; t: number; from: number; to: number; dur: number }
  | { kind: 'stopped'; t: number; at: number }
  | { kind: 'queue'; t: number; action: ActionRef; fireAt: number }
  | { kind: 'aura'; t: number; action: ActionRef; gained: boolean }
  | { kind: 'cast-complete'; t: number; action: ActionRef }
  | { kind: 'cast-failed'; t: number; action: ActionRef; reason: string }
  | { kind: 'plain'; t: number; text: string }

const TS_RE = /\[(-?[0-9]+(?:\.[0-9]+)?)\]\s*(.*)/

const ACTION_RE = /\{(SpellID|OtherID|ItemID): (\d+)(?:, Tag: (-?\d+))?(?:, Rank: (\d+))?\}/

export function parseAction(text: string): ActionRef | null {
  const m = ACTION_RE.exec(text)
  if (!m) return null
  const kind = m[1] === 'SpellID' ? 'spell' : m[1] === 'OtherID' ? 'other' : 'item'
  return { kind, id: parseInt(m[2]), tag: m[3] ? parseInt(m[3]) : undefined, rank: m[4] ? parseInt(m[4]) : undefined }
}

function parseDur(v: string, unit: string): number {
  const n = parseFloat(v)
  return unit === 'ms' ? n / 1000 : n
}

const OUTCOMES = ['Miss', 'Dodge', 'Parry', 'BlockedCrit', 'Crit', 'Crush', 'Glance', 'Block', 'Hit'] as const

// Matches "] <action> [tick ]<Outcome>[ (N% Resist)] [ for N damage]" on the source's own attack lines.
const DAMAGE_RE = new RegExp(
  '\\] (\\{[^}]*\\})(?: (tick))? ((' + OUTCOMES.join('|') + '))(?: \\((\\d+)% (?:Resist|Pierced)\\))?(?: for (\\d+\\.\\d+) damage)?',
)

const CAST_RE =
  /Casting (\{[^}]*\}) \(Cost = (\d+\.?\d*), Cast Time = (\d+\.?\d*)(m?s), GCD = (\d+\.?\d*)(m?s), Effective Time = (\d+\.?\d*)(m?s)\)/
const MOVE_RE = /Walking from (-?\d+\.?\d*) to (-?\d+\.?\d*) yards over (\d+\.?\d*)s/
const STOP_RE = /Stopped walking at (-?\d+\.?\d*) yards/
const QUEUE_RE = /Queueing up (\{[^}]*\}) to cast at (\d*?m?)(\d+\.?\d*)(m?s)\./
const AURA_RE = /Aura (gained|faded|refreshed): (\{[^}]*\})/
const CAST_COMPLETE_RE = /Completed cast (\{[^}]*\})/
const CAST_FAILED_RE = /\] (\{[^}]*\}) failed to cast: ([^,]+)/

export type ParsedLog = {
  events: SimEvent[]
  duration: number
}

export function parseLogs(logs: string): ParsedLog {
  const events: SimEvent[] = []
  let duration = 0
  for (const raw of logs.split('\n')) {
    const ts = TS_RE.exec(raw)
    if (!ts) continue
    const t = parseFloat(ts[1])
    if (t > duration) duration = t
    const rest = ts[2]
    // only the player's own lines and the lines they cause on the target matter here
    const isPlayerLine = rest.startsWith('[Hunter')
    if (!isPlayerLine) continue

    let m: RegExpExecArray | null

    if ((m = DAMAGE_RE.exec(rest))) {
      const action = parseAction(m[1])!
      const outcomeTok = m[3] as string
      events.push({
        kind: 'damage',
        t,
        action,
        outcome: (outcomeTok === 'BlockedCrit' ? 'crit' : outcomeTok.toLowerCase()) as any,
        amount: m[5] ? parseFloat(m[5]) : 0,
        isTick: m[2] === 'tick',
        sourceIsPlayer: true,
      })
      continue
    }
    if ((m = CAST_RE.exec(rest))) {
      events.push({
        kind: 'cast',
        t,
        action: parseAction(m[1])!,
        castTime: parseDur(m[3], m[4]),
        gcd: parseDur(m[5], m[6]),
        effectiveTime: parseDur(m[7], m[8]),
      })
      continue
    }
    if ((m = MOVE_RE.exec(rest))) {
      events.push({ kind: 'move', t, from: parseFloat(m[1]), to: parseFloat(m[2]), dur: parseFloat(m[3]) })
      continue
    }
    if ((m = STOP_RE.exec(rest))) {
      events.push({ kind: 'stopped', t, at: parseFloat(m[1]) })
      continue
    }
    if ((m = QUEUE_RE.exec(rest))) {
      let fireAt = parseFloat(m[3])
      if (m[2] && m[2].endsWith('m')) fireAt = parseFloat(m[2].slice(0, -1)) * 60 + fireAt
      else if (m[4] === 'ms') fireAt /= 1000
      events.push({ kind: 'queue', t, action: parseAction(m[1])!, fireAt })
      continue
    }
    if ((m = AURA_RE.exec(rest))) {
      events.push({ kind: 'aura', t, action: parseAction(m[2])!, gained: m[1] !== 'faded' })
      continue
    }
    if ((m = CAST_COMPLETE_RE.exec(rest))) {
      events.push({ kind: 'cast-complete', t, action: parseAction(m[1])! })
      continue
    }
    if ((m = CAST_FAILED_RE.exec(rest))) {
      events.push({ kind: 'cast-failed', t, action: parseAction(m[1])!, reason: m[2] })
      continue
    }
  }
  return { events, duration }
}

// ---------------------------------------------------------------- derived stats

export const MELEE_RANGE = 5

export type FightStats = {
  duration: number
  rangedAutos: { start: number; end: number; hit: boolean; damage: number }[]
  meleeSwings: { t: number; hit: boolean; damage: number }[]
  meleeAbilities: { t: number; name: string }[]
  casts: { t: number; castTime: number; name: string; isMelee: boolean }[]
  timeInMelee: number
  moveEvents: { t: number; from: number; to: number; dur: number }[]
  // position at any time, as segments
  positionSegments: { t0: number; t1: number; from: number; to: number }[]
}

const SPELL_NAMES: Record<number, string> = {
  3045: 'Rapid Fire',
  14266: 'Raptor Strike',
  1317257: 'Strider Kick',
  14271: 'Mongoose Bite',
  14305: 'Immolation Trap',
  14268: 'Wing Clip',
  2974: 'Wing Clip',
  14287: 'Arcane Shot',
  2643: 'Multi-Shot',
  20904: 'Aimed Shot',
  13555: 'Serpent Sting',
  14325: "Hunter's Mark",
  14322: 'Aspect of the Hawk',
  1494: 'Track Beasts',
  19878: 'Track Demons',
  19879: 'Track Dragonkin',
  19880: 'Track Elementals',
  19882: 'Track Giants',
  19883: 'Track Humanoids',
  19884: 'Track Undead',
}

export function actionName(a: ActionRef): string {
  if (a.kind === 'other') {
    if (a.id === 4) return 'Auto Shot'
    if (a.id === 3) return 'Melee Swing'
    if (a.id === 20) return 'Move'
    return `Other ${a.id}`
  }
  if (a.kind === 'item') return `Item ${a.id}`
  return SPELL_NAMES[a.id] ?? `Spell ${a.id}`
}

export function computeStats(parsed: ParsedLog): FightStats {
  const { events, duration } = parsed
  const rangedAutos: FightStats['rangedAutos'] = []
  const meleeSwings: FightStats['meleeSwings'] = []
  const meleeAbilities: FightStats['meleeAbilities'] = []
  const casts: FightStats['casts'] = []
  const moveEvents: FightStats['moveEvents'] = []

  const MELEE_SPELLS = new Set([14266, 1317257, 14271, 14305, 2974, 14268])

  for (const e of events) {
    if (e.kind === 'cast') {
      const name = actionName(e.action)
      const isMelee = e.action.kind === 'spell' && MELEE_SPELLS.has(e.action.id)
      casts.push({ t: e.t, castTime: e.castTime, name, isMelee })
      if (e.action.kind === 'other' && e.action.id === 4) {
        // Auto Shot windup begins here
        rangedAutos.push({ start: e.t, end: e.t + e.castTime, hit: true, damage: 0 })
      }
    } else if (e.kind === 'damage') {
      if (e.action.kind === 'other' && e.action.id === 4) {
        const last = rangedAutos.length ? rangedAutos[rangedAutos.length - 1] : null
        if (last && Math.abs(last.end - e.t) < 0.5) {
          last.hit = e.outcome !== 'miss' && e.outcome !== 'dodge'
          last.damage = e.amount
        } else {
          rangedAutos.push({ start: e.t - 0.5, end: e.t, hit: e.outcome !== 'miss', damage: e.amount })
        }
      } else if (e.action.kind === 'other' && e.action.id === 3) {
        meleeSwings.push({ t: e.t, hit: e.outcome !== 'miss' && e.outcome !== 'dodge' && e.outcome !== 'parry', damage: e.amount })
      } else if (e.action.kind === 'spell' && MELEE_SPELLS.has(e.action.id) && !e.isTick) {
        meleeAbilities.push({ t: e.t, name: actionName(e.action) })
      }
    } else if (e.kind === 'move') {
      moveEvents.push(e)
    }
  }

  // position segments from walking events
  const positionSegments: FightStats['positionSegments'] = []
  let pos = 25
  let posT = 0
  const moves = [...moveEvents].sort((a, b) => a.t - b.t)
  const stops = events.filter((e): e is Extract<SimEvent, { kind: 'stopped' }> => e.kind === 'stopped').map(e => ({ t: e.t, at: e.at }))
  const timeline: { t: number; type: 'move' | 'stop'; data: any }[] = [
    ...moves.map(m => ({ t: m.t, type: 'move' as const, data: m })),
    ...stops.map(s => ({ t: s.t, type: 'stop' as const, data: s })),
  ].sort((a, b) => a.t - b.t)
  let curMove: { from: number; to: number; dur: number; t0: number } | null = null
  for (const ev of timeline) {
    if (ev.type === 'move') {
      curMove = { from: ev.data.from, to: ev.data.to, dur: ev.data.dur, t0: ev.t }
      pos = ev.data.from
      posT = ev.t
    } else {
      if (curMove) {
        const frac = Math.min(1, (ev.t - curMove.t0) / Math.max(curMove.dur, 0.001))
        const endPos = curMove.from + (curMove.to - curMove.from) * frac
        positionSegments.push({ t0: curMove.t0, t1: ev.t, from: curMove.from, to: endPos })
        pos = endPos
      }
      pos = ev.data.at
      curMove = null
    }
  }
  if (curMove) {
    const frac = Math.min(1, (duration - curMove.t0) / Math.max(curMove.dur, 0.001))
    positionSegments.push({ t0: curMove.t0, t1: duration, from: curMove.from, to: curMove.from + (curMove.to - curMove.from) * frac })
  } else {
    positionSegments.push({ t0: posT, t1: duration, from: pos, to: pos })
  }

  // time in melee: integrate position < 5
  let timeInMelee = 0
  for (const seg of positionSegments) {
    const dur = seg.t1 - seg.t0
    if (dur <= 0) continue
    if (seg.from < MELEE_RANGE && seg.to < MELEE_RANGE) timeInMelee += dur
    else if (seg.from < MELEE_RANGE || seg.to < MELEE_RANGE) {
      // crossing: approximate fraction inside
      const f = Math.abs(MELEE_RANGE - seg.from) / Math.abs(seg.to - seg.from || 1)
      timeInMelee += dur * Math.min(1, Math.max(0, f))
    }
  }

  return {
    duration,
    rangedAutos,
    meleeSwings,
    meleeAbilities,
    casts,
    timeInMelee,
    moveEvents,
    positionSegments,
  }
}

// ---------------------------------------------------------------- short names

export const ABILITY_SHORT: Record<string, string> = {
  'Multi-Shot': 'MS',
  'Arcane Shot': 'Arc',
  'Aimed Shot': 'Aim',
  'Serpent Sting': 'SS',
  "Hunter's Mark": 'HM',
  'Raptor Strike': 'RS',
  'Strider Kick': 'SK',
  'Mongoose Bite': 'MG',
  'Wing Clip': 'WC',
  'Immolation Trap': 'IT',
  'Rapid Fire': 'RF',
  'Aspect of the Hawk': 'Asp',
  'Auto Shot': '◉',
}

export function shortName(name: string): string {
  return ABILITY_SHORT[name] ?? name.slice(0, 4)
}

// ---------------------------------------------------------------- cycle model

export type CycleEvent = {
  dt: number  // seconds after this cycle's Auto Shot
  name: string
  short: string
  castTime: number  // 0 for instants
  /** GCD length for this cast; 0 = off-GCD (e.g. Raptor Strike). Default 1.5 when omitted. */
  gcdSec?: number
  isMelee: boolean
}

export type MeleeVisit = {
  dtFrom: number  // relative to cycle start
  dtTo: number
  swings: { dt: number; hit: boolean; damage: number }[]
  abilities: CycleEvent[]
}

export type Cycle = {
  idx: number
  shotTime: number    // when this cycle's Auto Shot fires (absolute)
  nextShotTime: number
  duration: number    // = nextShotTime - shotTime
  delayed: boolean    // noticeably longer than median
  meleeVisits: MeleeVisit[]
  rangedEvents: CycleEvent[]  // abilities used outside melee
  allEvents: CycleEvent[]     // everything in time order
  swings: number      // total melee swings this cycle
  timeInMelee: number
}

function posAt(segments: FightStats['positionSegments'], t: number): number {
  for (const seg of segments) {
    if (t >= seg.t0 && t <= seg.t1) {
      const frac = (t - seg.t0) / Math.max(seg.t1 - seg.t0, 0.001)
      return seg.from + (seg.to - seg.from) * frac
    }
  }
  return -1
}

export function computeCycles(stats: FightStats): Cycle[] {
  const shots = stats.rangedAutos
  if (shots.length < 2) return []

  // Compute median interval so we can flag delayed shots
  const intervals = shots.slice(1).map((s, i) => s.end - shots[i].end)
  const sorted = [...intervals].sort((a, b) => a - b)
  const median = sorted[Math.floor(sorted.length / 2)]

  const cycles: Cycle[] = []

  for (let i = 0; i < shots.length - 1; i++) {
    const shotTime = shots[i].end
    const nextShotTime = shots[i + 1].end
    const duration = nextShotTime - shotTime
    const delayed = duration > median * 1.08

    // Build ordered event list for this cycle
    const allEvents: CycleEvent[] = []

    // Ranged abilities (casts excluding Auto Shot / Move — weaving always requires movement)
    for (const c of stats.casts) {
      if (c.t <= shotTime || c.t > nextShotTime) continue
      if (c.name === 'Auto Shot' || c.name === 'Move') continue
      allEvents.push({ dt: c.t - shotTime, name: c.name, short: shortName(c.name), castTime: c.castTime, isMelee: c.isMelee })
    }
    // Melee abilities (from stats.meleeAbilities which records damage events)
    for (const a of stats.meleeAbilities) {
      if (a.t <= shotTime || a.t > nextShotTime) continue
      // Avoid duplicating if already captured from casts
      if (!allEvents.find(e => e.isMelee && Math.abs(e.dt - (a.t - shotTime)) < 0.05 && e.name === a.name)) {
        allEvents.push({ dt: a.t - shotTime, name: a.name, short: shortName(a.name), castTime: 0, isMelee: true })
      }
    }
    allEvents.sort((a, b) => a.dt - b.dt)

    // Identify melee visit windows from position segments
    const meleeSegments: { from: number; to: number }[] = []
    let inMelee = false
    let enteredAt = -1
    // Scan time in 50ms steps to find melee periods
    const step = 0.05
    for (let t = shotTime; t <= nextShotTime + 0.1; t += step) {
      const mel = posAt(stats.positionSegments, t) < MELEE_RANGE
      if (mel && !inMelee) { inMelee = true; enteredAt = t }
      if (!mel && inMelee) { inMelee = false; meleeSegments.push({ from: enteredAt, to: t }) }
    }
    if (inMelee) meleeSegments.push({ from: enteredAt, to: nextShotTime })

    // Build MeleeVisit objects
    const meleeVisits: MeleeVisit[] = meleeSegments.map(seg => {
      const swings = stats.meleeSwings
        .filter(s => s.t >= seg.from && s.t <= seg.to)
        .map(s => ({ dt: s.t - shotTime, hit: s.hit, damage: s.damage }))
      const abilities = allEvents.filter(e => e.isMelee && e.dt >= seg.from - shotTime && e.dt <= seg.to - shotTime)
      return { dtFrom: seg.from - shotTime, dtTo: seg.to - shotTime, swings, abilities }
    })

    // Ranged events = events not inside any melee visit
    const rangedEvents = allEvents.filter(e => !meleeVisits.some(v => e.dt >= v.dtFrom && e.dt <= v.dtTo))

    const totalSwings = meleeVisits.reduce((s, v) => s + v.swings.length, 0)
    const timeInMelee = meleeVisits.reduce((s, v) => s + (v.dtTo - v.dtFrom), 0)

    cycles.push({ idx: i, shotTime, nextShotTime, duration, delayed, meleeVisits, rangedEvents, allEvents, swings: totalSwings, timeInMelee })
  }

  return cycles
}
