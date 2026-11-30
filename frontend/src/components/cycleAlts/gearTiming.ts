/**
 * Equipped weapons from the sim "test" gearset (localhost Forever hunter).
 * Ranged haste: Ancient Sinew Wrapped Lamina (+15% quiver).
 * Melee: Nature's Cull with 2H Agility — no swing-speed haste.
 */

export const RANGED_WEAPON = {
  id: 19107,
  name: 'Bloodseeker',
  speed: 3.3,
} as const

export const MELEE_WEAPON = {
  id: 281588,
  name: "Nature's Cull",
  speed: 3.3,
  enchant: '2H Weapon — Agility (no haste)',
} as const

export const QUIVER = {
  name: 'Ancient Sinew Wrapped Lamina',
  bonus: 0.15,
} as const

export const RANGED_HASTE = 1 + QUIVER.bonus
export const MELEE_HASTE = 1 // no melee attack-speed buffs in this gear set

/** Natural Auto Shot interval with quiver. */
export const RANGED_SWING_SEC = RANGED_WEAPON.speed / RANGED_HASTE // ≈ 2.8696s

/** Natural MH swing interval (no melee haste). */
export const MELEE_SWING_SEC = MELEE_WEAPON.speed / MELEE_HASTE // 3.30s

/** Classic Auto Shot / Multi-Shot base cast (0.5s) after quiver. */
export const AUTO_WINDUP_SEC = 0.5 / RANGED_HASTE
export const MULTI_CAST_SEC = AUTO_WINDUP_SEC

/**
 * Forever Aimed Shot base cast is 2.0s (sim log: 1.739s = 2.0/1.15 without RF).
 * Scaled by ranged haste.
 */
export const AIMED_CAST_BASE_SEC = 2.0
export const AIMED_CAST_SEC = AIMED_CAST_BASE_SEC / RANGED_HASTE

export const GCD_SEC = 1.5

/** Player reaction after swing lands / cast finishes before weaving (matches sim default 150ms). */
export const REACTION_SEC = 0.15

/**
 * Clip-weave MH connect allowance: time for the Raptor white-hit to land after entering melee
 * without waiting out the full MH timer. leave ≈ CONNECT + REACTION = 0.85s.
 */
export const MELEE_CONNECT_SEC = 0.7

/**
 * Approximate run-in / run-out time for weave movement.
 * ~3 yd between 8 yd (min ranged) and 5 yd (melee range) at 7 yd/s base run speed ≈ 0.43s.
 * Rounded to 0.5s to account for server batching and acceleration.
 */
export const MOVE_SEC = 0.5

/** Immolation Trap cooldown — rotation is trap → trap. */
export const TRAP_CD_SEC = 15

export const GEAR_LINES = [
  `Ranged: ${RANGED_WEAPON.name} ${RANGED_WEAPON.speed.toFixed(1)}s · ${QUIVER.name} +${(QUIVER.bonus * 100).toFixed(0)}% → ${RANGED_SWING_SEC.toFixed(2)}s Auto`,
  `Melee: ${MELEE_WEAPON.name} ${MELEE_WEAPON.speed.toFixed(1)}s · ${MELEE_WEAPON.enchant} → ${MELEE_SWING_SEC.toFixed(2)}s swing`,
] as const
