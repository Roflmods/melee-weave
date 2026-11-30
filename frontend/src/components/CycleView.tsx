/**
 * CycleView – the core "swing-timer alignment" panel.
 *
 * Layout  (one canvas row per ranged shot cycle):
 *
 *   ◉ ── [RS] [SK] ──── ████melee████ ─────────── ◉
 *       ranged spells    amber = in melee          next shot
 *         (blue pills)   │ swing marks │
 *                        ability names inside band
 *
 * The x-axis is time-within-cycle (0 → cycle.duration).
 * A light dashed vertical marks the median interval so it's easy to see
 * which cycles ran long (delayed Auto Shot).
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import type { Cycle } from '../logparse'

// ── palette ──────────────────────────────────────────────────────────────────
const C = {
  bg:            '#16171d',
  rowBg:         '#1c1e26',
  rowBgAlt:      '#191b24',
  rowActive:     '#202435',
  headerBg:      '#13141b',
  grid:          '#282c3a',
  text:          '#9aa0b0',
  textBright:    '#e8eaf2',
  shot:          '#7fb3ff',    // Auto Shot dot
  shotWin:       '#4f8fd9',    // windup bar
  meleeIn:       'rgba(224,160,60,0.18)',  // melee band fill
  meleeEdge:     '#c8882488',
  swing:         '#e0a03c',
  swingMiss:     '#666',
  pillBlue:      '#1e4a7a',
  pillBlueText:  '#90c0ff',
  pillAmber:     '#5a3200',
  pillAmberText: '#f0b060',
  pillBlueBdr:   '#4f8fd9',
  pillAmberBdr:  '#d08030',
  medianLine:    '#7dcf8e88',
  delayTint:     'rgba(255,80,60,0.07)',
  axisText:      '#6a7080',
}

const ROW_H    = 44     // px per cycle row
const LABEL_W  = 44     // "C01" label column width
const PAD_R    = 10     // right padding
const SHOT_R   = 5      // Auto Shot dot radius
const PILL_H   = 16
const PILL_PAD = 4
const MELEE_BAND_H = 22  // height of the in-melee amber band

type Props = {
  cycles: Cycle[]
  /** cap how many cycles to show (scroll beyond) */
  maxRows?: number
  /** highlight one cycle (from hovering elsewhere) */
  highlighted?: number
  onHighlight?: (idx: number | undefined) => void
}

export default function CycleView({ cycles, maxRows = 60, onHighlight, highlighted }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const wrapRef   = useRef<HTMLDivElement>(null)
  const [hoverRow, setHoverRow] = useState<number | undefined>(undefined)

  const visible = cycles.slice(0, maxRows)

  // Compute axis scale: fixed X = max cycle duration (capped to p95 so one outlier doesn't squish everything)
  const { axisMax, medianDur } = useMemo(() => {
    if (!cycles.length) return { axisMax: 5, medianDur: 3.5 }
    const durs = [...cycles.map(c => c.duration)].sort((a, b) => a - b)
    const p95  = durs[Math.floor(durs.length * 0.95)]
    const med  = durs[Math.floor(durs.length / 2)]
    return { axisMax: Math.min(Math.max(p95 * 1.15, med * 1.4), 12), medianDur: med }
  }, [cycles])

  const totalH = ROW_H * visible.length + 28  // +28 for axis

  useEffect(() => {
    const canvas = canvasRef.current
    const wrap   = wrapRef.current
    if (!canvas || !wrap) return

    const dpr  = window.devicePixelRatio || 1
    const cssW = wrap.clientWidth
    const cssH = totalH

    if (canvas.width !== cssW * dpr || canvas.height !== cssH * dpr) {
      canvas.width  = cssW * dpr
      canvas.height = cssH * dpr
      canvas.style.width  = cssW + 'px'
      canvas.style.height = cssH + 'px'
    }

    const ctx = canvas.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = C.bg
    ctx.fillRect(0, 0, cssW, cssH)

    const plotW = cssW - LABEL_W - PAD_R
    const X     = (dt: number) => LABEL_W + (dt / axisMax) * plotW

    // ── axis ticks ──────────────────────────────────────────────────────────
    const tickStep = axisMax > 8 ? 2 : axisMax > 4 ? 1 : 0.5
    ctx.strokeStyle = C.grid
    ctx.fillStyle   = C.axisText
    ctx.font        = '9px "Segoe UI", system-ui, sans-serif'
    ctx.textAlign   = 'center'
    for (let t = 0; t <= axisMax; t += tickStep) {
      const x = X(t)
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x, ROW_H * visible.length)
      ctx.stroke()
      ctx.fillText(`${t}s`, x, ROW_H * visible.length + 14)
    }

    // ── median duration reference line ──────────────────────────────────────
    const xMed = X(medianDur)
    ctx.strokeStyle = C.medianLine
    ctx.setLineDash([4, 4])
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(xMed, 0)
    ctx.lineTo(xMed, ROW_H * visible.length)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.lineWidth = 1
    ctx.fillStyle = '#7dcf8ecc'
    ctx.textAlign = 'left'
    ctx.font      = '9px "Segoe UI", system-ui, sans-serif'
    ctx.fillText(`med ${medianDur.toFixed(2)}s`, xMed + 3, 10)

    // ── label column header ─────────────────────────────────────────────────
    ctx.fillStyle = C.headerBg
    ctx.fillRect(0, 0, LABEL_W, ROW_H * visible.length + 28)
    ctx.fillStyle = C.axisText
    ctx.textAlign = 'center'
    ctx.font      = '8px "Segoe UI", system-ui, sans-serif'
    ctx.fillText('cycle', LABEL_W / 2, 10)

    // ── rows ────────────────────────────────────────────────────────────────
    for (let ri = 0; ri < visible.length; ri++) {
      const cycle = visible[ri]
      const y0    = ri * ROW_H
      const yMid  = y0 + ROW_H / 2

      // row background
      const isHov = hoverRow === ri || highlighted === ri
      ctx.fillStyle = isHov ? C.rowActive : ri % 2 === 0 ? C.rowBg : C.rowBgAlt
      ctx.fillRect(LABEL_W, y0, plotW, ROW_H)

      // delayed tint
      if (cycle.delayed) {
        ctx.fillStyle = C.delayTint
        ctx.fillRect(X(medianDur), y0, Math.max(0, X(cycle.duration) - X(medianDur)), ROW_H)
      }

      // row separator
      ctx.strokeStyle = C.grid
      ctx.beginPath()
      ctx.moveTo(0, y0 + ROW_H - 0.5)
      ctx.lineTo(cssW, y0 + ROW_H - 0.5)
      ctx.stroke()

      // ── label ─────────────────────────────────────────────────────────
      ctx.fillStyle   = isHov ? C.textBright : C.text
      ctx.font        = '10px "Segoe UI", system-ui, sans-serif'
      ctx.textAlign   = 'center'
      ctx.fillText(`C${String(cycle.idx + 1).padStart(2, '0')}`, LABEL_W / 2, yMid - 3)
      ctx.font      = '9px "Segoe UI", system-ui, sans-serif'
      ctx.fillStyle = cycle.delayed ? '#ff9070' : C.axisText
      ctx.fillText(cycle.duration.toFixed(2) + 's', LABEL_W / 2, yMid + 9)

      // ── in-melee bands ────────────────────────────────────────────────
      for (const v of cycle.meleeVisits) {
        const xa = X(v.dtFrom)
        const xb = X(Math.min(v.dtTo, cycle.duration))
        const bh = MELEE_BAND_H
        const by = yMid - bh / 2
        ctx.fillStyle   = C.meleeIn
        ctx.fillRect(xa, by, xb - xa, bh)
        ctx.strokeStyle = C.meleeEdge
        ctx.strokeRect(xa + 0.5, by + 0.5, xb - xa - 1, bh - 1)

        // ── melee swing ticks ──────────────────────────────────────────
        for (const sw of v.swings) {
          const xs = X(Math.min(sw.dt, cycle.duration))
          ctx.strokeStyle = sw.hit ? C.swing : C.swingMiss
          ctx.lineWidth   = 2
          ctx.beginPath()
          ctx.moveTo(xs, by + 1)
          ctx.lineTo(xs, by + bh - 1)
          ctx.stroke()
          ctx.lineWidth = 1
          if (sw.hit && sw.damage > 0) {
            ctx.fillStyle   = '#f0c880'
            ctx.font        = '8px "Segoe UI", system-ui, sans-serif'
            ctx.textAlign   = 'center'
            ctx.fillText(String(Math.round(sw.damage)), xs, by - 1)
          }
        }
      }

      // ── pill layout: collect all events, resolve overlaps ─────────────
      // Pills go on a "track" above/at the row midline; each pill has a
      // small width.  We use two track rows to avoid overlaps.
      const font9 = '9px "Segoe UI", system-ui, sans-serif'
      ctx.font = font9

      type PillInfo = {
        x: number; label: string; isMelee: boolean; castTime: number; track: number
      }
      const pills: PillInfo[] = []
      let lastEndByTrack: [number, number] = [-999, -999]

      for (const ev of cycle.allEvents) {
        const dtCapped = Math.min(ev.dt, axisMax * 0.98)
        const lbl   = ev.short
        const tw    = ctx.measureText(lbl).width
        const pw    = tw + PILL_PAD * 2
        const x0    = X(dtCapped) - pw / 2
        // pick track with least overlap
        let track = 0
        if (x0 < lastEndByTrack[0] + 2) track = 1
        lastEndByTrack[track] = x0 + pw

        pills.push({ x: X(dtCapped), label: lbl, isMelee: ev.isMelee, castTime: ev.castTime, track })
      }

      for (const p of pills) {
        const lbl   = p.label
        const tw    = ctx.measureText(lbl).width + PILL_PAD * 2
        const ph    = PILL_H
        const px    = Math.min(p.x - tw / 2, cssW - PAD_R - tw)
        const inMeleeRow = p.isMelee
        const trackOff   = p.track === 0 ? -ROW_H / 2 + 7 : -ROW_H / 2 + 7 + ph + 2
        const py         = yMid + trackOff

        ctx.fillStyle   = inMeleeRow ? C.pillAmber : C.pillBlue
        ctx.strokeStyle = inMeleeRow ? C.pillAmberBdr : C.pillBlueBdr
        ctx.lineWidth   = 1
        ctx.beginPath()
        const r = 3
        ctx.moveTo(px + r, py)
        ctx.lineTo(px + tw - r, py)
        ctx.quadraticCurveTo(px + tw, py, px + tw, py + r)
        ctx.lineTo(px + tw, py + ph - r)
        ctx.quadraticCurveTo(px + tw, py + ph, px + tw - r, py + ph)
        ctx.lineTo(px + r, py + ph)
        ctx.quadraticCurveTo(px, py + ph, px, py + ph - r)
        ctx.lineTo(px, py + r)
        ctx.quadraticCurveTo(px, py, px + r, py)
        ctx.closePath()
        ctx.fill()
        ctx.stroke()

        ctx.fillStyle = inMeleeRow ? C.pillAmberText : C.pillBlueText
        ctx.font      = font9
        ctx.textAlign = 'center'
        ctx.fillText(lbl, px + tw / 2, py + ph - 4)

        // cast-time stub if > 0.3s
        if (p.castTime > 0.3) {
          const castW = (p.castTime / axisMax) * plotW
          ctx.fillStyle   = inMeleeRow ? '#7a4a0040' : '#3a6a9040'
          ctx.strokeStyle = inMeleeRow ? C.pillAmberBdr : C.pillBlueBdr
          ctx.fillRect(p.x, py + ph + 1, castW, 2)
        }
      }

      // ── Auto Shot dots ────────────────────────────────────────────────
      // Start of this cycle (t=0)
      const xs0 = X(0)
      ctx.fillStyle   = C.shot
      ctx.strokeStyle = '#fff4'
      ctx.beginPath()
      ctx.arc(xs0, yMid + 2, SHOT_R, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()

      // End of cycle = next shot (if within axis)
      if (cycle.duration <= axisMax * 1.02) {
        const xsEnd = X(cycle.duration)
        ctx.fillStyle   = C.shot
        ctx.strokeStyle = '#fff4'
        ctx.beginPath()
        ctx.arc(xsEnd, yMid + 2, SHOT_R, 0, Math.PI * 2)
        ctx.fill()
        ctx.stroke()
        // connecting arrow stub
        ctx.strokeStyle = C.shotWin + '88'
        ctx.lineWidth   = 1.5
        ctx.beginPath()
        ctx.moveTo(xs0 + SHOT_R + 2, yMid + 2)
        ctx.lineTo(xsEnd - SHOT_R - 2, yMid + 2)
        ctx.stroke()
        ctx.lineWidth = 1
      }

      // ── windup bar on the shot itself (blue fill) ────────────────────
      const windupDur = visible[ri]?.duration * 0.08  // approximation
      if (windupDur > 0 && X(windupDur) - X(0) > 2) {
        ctx.fillStyle = C.shotWin + '44'
        ctx.fillRect(X(0) + SHOT_R, yMid - 3, X(windupDur) - X(0), 6)
      }
    }

    // ── x-axis bottom line ──────────────────────────────────────────────────
    ctx.strokeStyle = C.grid
    ctx.beginPath()
    ctx.moveTo(LABEL_W, ROW_H * visible.length)
    ctx.lineTo(cssW,    ROW_H * visible.length)
    ctx.stroke()

    ctx.fillStyle = C.axisText
    ctx.textAlign = 'left'
    ctx.font      = '9px "Segoe UI", system-ui, sans-serif'
    ctx.fillText('time within cycle →', LABEL_W + 4, ROW_H * visible.length + 24)
  }, [visible, axisMax, medianDur, hoverRow, highlighted, totalH])

  const rowAt = (clientY: number) => {
    const canvas = canvasRef.current
    if (!canvas) return -1
    const rect = canvas.getBoundingClientRect()
    return Math.floor((clientY - rect.top) / ROW_H)
  }

  const onMouseMove = (e: React.MouseEvent) => {
    const r = rowAt(e.clientY)
    setHoverRow(r >= 0 && r < visible.length ? r : undefined)
    onHighlight?.(r >= 0 && r < visible.length ? r : undefined)
  }
  const onMouseLeave = () => { setHoverRow(undefined); onHighlight?.(undefined) }

  return (
    <div ref={wrapRef} style={{ position: 'relative', overflowX: 'auto', overflowY: 'auto', maxHeight: 480 }}>
      <canvas
        ref={canvasRef}
        style={{ display: 'block', cursor: 'default' }}
        onMouseMove={onMouseMove}
        onMouseLeave={onMouseLeave}
      />
    </div>
  )
}
