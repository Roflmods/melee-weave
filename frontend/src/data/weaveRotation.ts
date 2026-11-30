import {
  AIMED_CAST_SEC,
  GCD_SEC,
  MELEE_CONNECT_SEC,
  MELEE_SWING_SEC,
  MULTI_CAST_SEC,
  RANGED_SWING_SEC,
  REACTION_SEC,
  TRAP_CD_SEC,
} from '../components/cycleAlts/gearTiming'

export type RotKind = 'max' | 'normal'

/** Ability bars at true duration (no min-width fudge). Swing timers are segments, not bars. */
export type TimedBar = {
  id: string
  name: string
  short: string
  /** Seconds from the start of its section (range or melee). */
  at: number
  dur: number
  castSec?: number
  kind: 'gcd'
  isTrap?: boolean
}

/** One Auto Shot cycle in the RANGE section — always RANGED_SWING_SEC wide. */
export type AutoSegment = {
  idx: number
  /** Start time within the range section. */
  start: number
  dur: number
  /** No GCD started in this Auto window — shot still fires. */
  empty: boolean
}

/** One MH swing cycle in the MELEE section — always MELEE_SWING_SEC wide. */
export type SwingSegment = {
  idx: number
  start: number
  dur: number
  /** No GCD started in this MH window — swing still fires. */
  empty: boolean
  /** Raptor Strike queued on this swing. */
  raptor: boolean
}

export type WeaveStep = {
  idx: number
  t0: number
  rangeDur: number
  meleeDur: number
  duration: number
  autoSegments: AutoSegment[]
  swingSegments: SwingSegment[]
  rangedGcds: TimedBar[]
  meleeGcds: TimedBar[]
  /**
   * RANGE dotted line: last moment to walk in without clipping the Auto you waited for.
   * Normal: (Auto land) + reaction. Max (noAutoWait): ability-move-ready + reaction.
   */
  rangeWeaveAt: number
  /**
   * MELEE dotted line: last moment to walk out without clipping the MH you waited for.
   * Clip weaves: connect + reaction. Full stays: MH #1 land + reaction (leave — do not wait for #2).
   */
  meleeWeaveAt: number
  /** True = stay through MH #1 land; false = clip-leave after connect. */
  fullMeleeStay: boolean
  trap: boolean
  completesRotation: boolean
  /**
   * Max weave: auto fires at t=0, press one GCD, leave immediately.
   * Range section is GCD-sized, not a full Auto timer (one shot per visit, no dead time).
   */
  noAutoWait?: boolean
}

function rgcd(
  at: number,
  name: string,
  short: string,
  id: string,
  dur = GCD_SEC,
  castSec?: number,
): TimedBar {
  return { id, name, short, at, dur, castSec, kind: 'gcd' }
}

function mgcd(
  at: number,
  name: string,
  short: string,
  id: string,
  isTrap = false,
): TimedBar {
  return { id, name, short, at, dur: GCD_SEC, kind: 'gcd', isTrap }
}

/** Empty = no GCD *started* in this window (casts may spill from prior segment). */
function gcdStartsIn(abilities: TimedBar[], start: number, end: number): boolean {
  return abilities.some(a => a.at >= start - 1e-6 && a.at < end - 1e-6)
}

/** Earliest you can move after abilities (instants at press; casts block until cast ends). */
export function abilityMoveReady(abilities: TimedBar[]): number {
  if (!abilities.length) return 0
  return abilities.reduce((m, a) => Math.max(m, a.at + (a.castSec ?? 0)), 0)
}

/**
 * Next swing land on the segment grid at or after `ready`.
 * Lands are always at period, 2*period, … — never mid-timer.
 */
export function nextSwingLand(ready: number, period: number): number {
  if (ready <= 1e-12) return period
  const k = Math.max(1, Math.ceil(ready / period - 1e-12))
  return k * period
}

/** Round up to whole shot periods — never display a truncated Auto / MH timer. */
function fullShotCount(endSec: number, period: number): number {
  return Math.max(1, Math.ceil((endSec - 1e-9) / period))
}

function abilityContentEnd(abilities: TimedBar[]): number {
  return abilities.reduce((m, a) => Math.max(m, a.at + a.dur), 0)
}

/**
 * Auto segments: cover the Auto you wait for AND any GCD bar that spills past a boundary.
 * Always whole Auto periods (never a cutoff shot timer).
 */
export function buildAutoSegments(abilities: TimedBar[], autoLand: number): AutoSegment[] {
  const end = Math.max(autoLand, abilityContentEnd(abilities))
  const n = fullShotCount(end, RANGED_SWING_SEC)
  const segs: AutoSegment[] = []
  for (let i = 0; i < n; i++) {
    const start = i * RANGED_SWING_SEC
    const segEnd = start + RANGED_SWING_SEC
    segs.push({
      idx: i,
      start,
      dur: RANGED_SWING_SEC,
      empty: !gcdStartsIn(abilities, start, segEnd),
    })
  }
  return segs
}

/**
 * MH segments: cover the swing you commit to AND any melee GCD spill.
 * Always whole MH periods (never a cutoff shot timer).
 */
export function buildSwingSegments(
  abilities: TimedBar[],
  mhLandOrWeave: number,
  raptorIdxs: number[] = [0],
): SwingSegment[] {
  const end = Math.max(mhLandOrWeave, abilityContentEnd(abilities))
  const n = fullShotCount(end, MELEE_SWING_SEC)
  const raptor = new Set(raptorIdxs)
  const segs: SwingSegment[] = []
  for (let i = 0; i < n; i++) {
    const start = i * MELEE_SWING_SEC
    const segEnd = start + MELEE_SWING_SEC
    segs.push({
      idx: i,
      start,
      dur: MELEE_SWING_SEC,
      empty: !gcdStartsIn(abilities, start, segEnd),
      raptor: raptor.has(i),
    })
  }
  return segs
}

/**
 * RANGE weave deadline: last moment to walk in without losing DPS.
 * Wait until shots are done and the Auto you need has landed, then reaction.
 * Line always sits just after an Auto land on the shot timer.
 */
export function computeRangeWeaveAt(abilities: TimedBar[]): { autoLand: number; weaveAt: number } {
  const ready = abilityMoveReady(abilities)
  const autoLand = nextSwingLand(ready, RANGED_SWING_SEC)
  // Secure the Auto (land), then react — walking later only delays melee.
  const weaveAt = Math.max(autoLand, ready) + REACTION_SEC
  return { autoLand, weaveAt }
}

/**
 * MELEE weave deadline: last moment to walk out without losing DPS.
 * - Clip (minSwings=1): after MH connects and melee presses are out — leaving later delays ranged.
 * - Full (minSwings>=2): after MH #1 lands and melee presses are out — do not wait for MH #2.
 * Line is always just after that commit (+ reaction).
 */
export function computeMeleeWeaveAt(
  minSwings: number,
  abilities: TimedBar[] = [],
): { swingLand: number; weaveAt: number } {
  const swingLand = minSwings >= 2 ? MELEE_SWING_SEC : MELEE_CONNECT_SEC
  const ready = Math.max(swingLand, abilityMoveReady(abilities))
  return { swingLand, weaveAt: ready + REACTION_SEC }
}

function step(
  idx: number,
  t0: number,
  rangedGcds: TimedBar[],
  meleeGcds: TimedBar[],
  minSwings: number,
  trap: boolean,
  completesRotation: boolean,
  raptorIdxs: number[] = [0],
  noAutoWait = false,
): WeaveStep {
  const fullMeleeStay = minSwings >= 2

  // ── RANGE section ─────────────────────────────────────────────────────────
  let rangeWeaveAt: number

  if (noAutoWait) {
    // Max weave: auto fires at t=0, press one GCD, leave immediately.
    // Weave line = ability-move-ready + reaction (don't wait for next Auto).
    const ready = abilityMoveReady(rangedGcds)
    rangeWeaveAt = ready + REACTION_SEC
  } else {
    rangeWeaveAt = computeRangeWeaveAt(rangedGcds).weaveAt
  }

  // Always show full Auto shot timer segments — the red line shows when to move.
  const autoLand = computeRangeWeaveAt(rangedGcds).autoLand
  const autoSegments = buildAutoSegments(rangedGcds, autoLand)

  // Panel width is ALWAYS an exact multiple of full shot timers — never a stub/pad
  // after the last Auto/MH where the weave line could sit without a shot header.
  let rangeShots = Math.max(
    autoSegments.length,
    fullShotCount(Math.max(autoLand, abilityContentEnd(rangedGcds)), RANGED_SWING_SEC),
  )
  // Add a faded segment whenever the weave line extends past the last shot boundary.
  while (rangeWeaveAt > rangeShots * RANGED_SWING_SEC + 1e-9) rangeShots++
  while (autoSegments.length < rangeShots) {
    const i = autoSegments.length
    const start = i * RANGED_SWING_SEC
    autoSegments.push({
      idx: i,
      start,
      dur: RANGED_SWING_SEC,
      empty: !gcdStartsIn(rangedGcds, start, start + RANGED_SWING_SEC),
    })
  }
  const rangeDur = rangeShots * RANGED_SWING_SEC

  // ── MELEE section ─────────────────────────────────────────────────────────
  const { swingLand, weaveAt: meleeWeaveAt } = computeMeleeWeaveAt(minSwings, meleeGcds)

  // Always full MH shot timers — never truncate a swing segment.
  // Full stays: MH #1 + faded MH #2; leave just after #1 lands (do not wait for #2).
  // Clip stays: full MH #1 with leave line early inside it.
  const swingSegments = buildSwingSegments(meleeGcds, swingLand, raptorIdxs)
  if (fullMeleeStay && swingSegments.length === 1) {
    swingSegments.push({
      idx: 1,
      start: MELEE_SWING_SEC,
      dur: MELEE_SWING_SEC,
      empty: true,
      raptor: false,
    })
  }

  let meleeShots = Math.max(
    swingSegments.length,
    fullShotCount(Math.max(swingLand, abilityContentEnd(meleeGcds)), MELEE_SWING_SEC),
  )
  while (meleeWeaveAt > meleeShots * MELEE_SWING_SEC + 1e-9) meleeShots++
  while (swingSegments.length < meleeShots) {
    const i = swingSegments.length
    const start = i * MELEE_SWING_SEC
    swingSegments.push({
      idx: i,
      start,
      dur: MELEE_SWING_SEC,
      empty: !gcdStartsIn(meleeGcds, start, start + MELEE_SWING_SEC),
      raptor: false,
    })
  }

  const meleeDur = meleeShots * MELEE_SWING_SEC
  return {
    idx,
    t0,
    rangeDur,
    meleeDur,
    duration: rangeDur + meleeDur,
    autoSegments,
    swingSegments,
    rangedGcds,
    meleeGcds,
    rangeWeaveAt,
    meleeWeaveAt,
    fullMeleeStay,
    trap,
    completesRotation,
    noAutoWait,
  }
}

/**
 * Max weave (sim default.apl / Melee Weave Max): alternate range and melee one shot each.
 * Auto fires → instant GCD → walk in → MH connect + Raptor → walk out.
 * At range: Serpent / Arcane / Multi (Aimed off by default). One GCD per range visit, leave immediately.
 */
function buildMax(): WeaveStep[] {
  type Pat = {
    rangedName: string
    rangedShort: string
    castSec?: number
    meleeName: string
    meleeShort: string
    trap?: boolean
    done?: boolean
  }

  const patterns: Pat[] = [
    { rangedName: 'Arcane Shot', rangedShort: 'Arcane', meleeName: 'Immolation Trap', meleeShort: 'Trap', trap: true },
    { rangedName: 'Multi-Shot', rangedShort: 'Multi', castSec: MULTI_CAST_SEC, meleeName: 'Strider Kick', meleeShort: 'Strider' },
    { rangedName: 'Arcane Shot', rangedShort: 'Arcane', meleeName: 'Mongoose Bite', meleeShort: 'Mongoose' },
    { rangedName: 'Multi-Shot', rangedShort: 'Multi', castSec: MULTI_CAST_SEC, meleeName: 'Wing Clip', meleeShort: 'Wing Clip' },
    { rangedName: 'Serpent Sting', rangedShort: 'Serpent', meleeName: 'Strider Kick', meleeShort: 'Strider' },
    {
      rangedName: 'Arcane Shot',
      rangedShort: 'Arcane',
      meleeName: 'Immolation Trap',
      meleeShort: 'Trap',
      trap: true,
      done: true,
    },
  ]

  const rows: WeaveStep[] = []
  let t0 = 0
  for (let i = 0; i < patterns.length; i++) {
    const p = patterns[i]
    const ranged = [rgcd(0, p.rangedName, p.rangedShort, `rg${i}`, GCD_SEC, p.castSec)]
    const s = step(
      i,
      t0,
      ranged,
      [mgcd(0, p.meleeName, p.meleeShort, `mg${i}`, !!p.trap)],
      1,
      !!p.trap,
      !!p.done,
      [0],  // raptorIdxs
      true, // noAutoWait — max alternates 1 auto + 1 MH, no dead time at range
    )
    rows.push(s)
    t0 += s.duration
  }
  void TRAP_CD_SEC
  return rows
}

/**
 * Normal weave (normal_weave.apl.siml):
 * Ranged priority: Aimed → Serpent (if missing) → Arcane (if Aimed CD > 0.5s). No Multi.
 * Walk in only once Aimed + Arcane are both cooling and Auto has just fired.
 * Melee priority: Raptor → Strider → Mongoose → Trap → Wing Clip.
 * Full stays use all 3 GCD slots (last is Wing Clip); clip stays use 1.
 * Aimed cast locks the next GCD until cast end (not 1.5s).
 */
function buildNormal(): WeaveStep[] {
  const rows: WeaveStep[] = []
  let t0 = 0
  // Aimed cast (> GCD) blocks the next press until the cast finishes — matches Forever logs.
  const afterAimed = AIMED_CAST_SEC

  // W01 — Aimed + Serpent + Arcane (fills Auto #2); stay for Strider + Trap + Wing Clip
  {
    const ranged = [
      rgcd(0, 'Aimed Shot', 'Aimed', 'nrg0', Math.max(GCD_SEC, AIMED_CAST_SEC), AIMED_CAST_SEC),
      rgcd(afterAimed, 'Serpent Sting', 'Serpent', 'nrg1'),
      rgcd(afterAimed + GCD_SEC, 'Arcane Shot', 'Arcane', 'nrg2'),
    ]
    const melee = [
      mgcd(0, 'Strider Kick', 'Strider', 'nmg0'),
      mgcd(GCD_SEC, 'Immolation Trap', 'Trap', 'nmg0b', true),
      mgcd(GCD_SEC * 2, 'Wing Clip', 'Wing Clip', 'nmg0c'),
    ]
    const s = step(0, t0, ranged, melee, 2, true, false)
    rows.push(s)
    t0 += s.duration
  }

  // W02 — Aimed + Arcane (no Multi); clip after Strider
  {
    const ranged = [
      rgcd(0, 'Aimed Shot', 'Aimed', 'nrg3', Math.max(GCD_SEC, AIMED_CAST_SEC), AIMED_CAST_SEC),
      rgcd(afterAimed, 'Arcane Shot', 'Arcane', 'nrg4'),
    ]
    const s = step(1, t0, ranged, [mgcd(0, 'Strider Kick', 'Strider', 'nmg1')], 1, false, false)
    rows.push(s)
    t0 += s.duration
  }

  // W03 — Aimed + Arcane fill; full stay with Strider + Mongoose + Wing Clip
  {
    const ranged = [
      rgcd(0, 'Aimed Shot', 'Aimed', 'nrg5', Math.max(GCD_SEC, AIMED_CAST_SEC), AIMED_CAST_SEC),
      rgcd(afterAimed, 'Arcane Shot', 'Arcane', 'nrg6'),
    ]
    const melee = [
      mgcd(0, 'Strider Kick', 'Strider', 'nmg2'),
      mgcd(GCD_SEC, 'Mongoose Bite', 'Mongoose', 'nmg2b'),
      mgcd(GCD_SEC * 2, 'Wing Clip', 'Wing Clip', 'nmg2c'),
    ]
    const s = step(2, t0, ranged, melee, 2, false, false)
    rows.push(s)
    t0 += s.duration
  }

  // W04 — Serpent + Arcane (Aimed still cooling, sting falling off); Trap then leave
  {
    const ranged = [
      rgcd(0, 'Serpent Sting', 'Serpent', 'nrg7'),
      rgcd(GCD_SEC, 'Arcane Shot', 'Arcane', 'nrg8'),
    ]
    const s = step(3, t0, ranged, [mgcd(0, 'Immolation Trap', 'Trap', 'nmg3', true)], 1, true, true)
    rows.push(s)
  }

  return rows
}

export const WEAVE_BY_KIND: Record<RotKind, WeaveStep[]> = {
  max: buildMax(),
  normal: buildNormal(),
}

export function stepLabel(s: WeaveStep): string {
  return `W${String(s.idx + 1).padStart(2, '0')}`
}
