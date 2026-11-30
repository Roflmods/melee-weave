import type { TimedBar, WeaveStep } from '../../data/weaveRotation'
import { stepLabel } from '../../data/weaveRotation'
import { GCD_SEC, MELEE_SWING_SEC, RANGED_SWING_SEC, REACTION_SEC } from './gearTiming'

export {
  GCD_SEC,
  RANGED_SWING_SEC,
  MELEE_SWING_SEC,
  MULTI_CAST_SEC,
  AIMED_CAST_SEC,
  REACTION_SEC,
  MELEE_CONNECT_SEC,
  MOVE_SEC,
  TRAP_CD_SEC,
  GEAR_LINES,
  RANGED_WEAPON,
  MELEE_WEAPON,
  QUIVER,
} from './gearTiming'

export { stepLabel }
export type { WeaveStep, TimedBar, RotKind } from '../../data/weaveRotation'

/**
 * Shared time scale. 1.5s GCD = 120px; Auto ~2.87s ≈ 230px; MH 3.30s = 264px.
 * Never min-width bars — duration must stay visually honest.
 */
export const PX_PER_SEC = 80

export type AltProps = {
  steps: WeaveStep[]
}

export function fmt(t: number): string {
  return t.toFixed(2) + 's'
}

export function secToPx(sec: number): number {
  return sec * PX_PER_SEC
}

export function barStyle(bar: TimedBar): { left: number; width: number } {
  return { left: secToPx(bar.at), width: secToPx(bar.dur) }
}

export function scaleBlurb(): string {
  return `Scale ${PX_PER_SEC}px/s · GCD ${GCD_SEC.toFixed(1)}s · Auto ${RANGED_SWING_SEC.toFixed(2)}s · MH ${MELEE_SWING_SEC.toFixed(2)}s · dotted = last safe move (shot land + ${REACTION_SEC.toFixed(2)}s) · faded MH #2 = leave after #1`
}
