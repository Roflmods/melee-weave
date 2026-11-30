import { useEffect, useMemo, useRef, useState } from 'react'
import type { FightStats, ParsedLog } from '../logparse'
import { shortName } from '../logparse'

const MELEE_RANGE = 5

type Props = {
  parsed: ParsedLog
  stats: FightStats
  height?: number
}

type WindowState = { t0: number; t1: number }

const LANE = {
  casts: 0,
  ranged: 1,
  melee: 2,
  distance: 3,
}

const LANE_H = [56, 46, 46, 74]
const AXIS_H = 22

const COLORS = {
  bg: '#16171d',
  laneBg: '#1c1e26',
  grid: '#2a2d38',
  text: '#9aa0b0',
  textBright: '#e8eaf2',
  rangedWindup: '#4f8fd9',
  rangedShot: '#7fb3ff',
  meleeSwing: '#e0a03c',
  meleeAbility: '#d97a3c',
  castRanged: '#3f7fb5',
  castInstant: '#3f7fb5',
  moveLine: '#7dcf8e',
  meleeBand: 'rgba(224,160,60,0.10)',
  deadBand: 'rgba(255,80,80,0.05)',
  shootSpot: '#4f8fd9aa',
}

export default function Timeline({ parsed, stats, height = 300 }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const [win, setWin] = useState<WindowState>({ t0: -5, t1: 60 })
  const [hover, setHover] = useState<{ x: number; y: number; text: string[] } | null>(null)
  const dragRef = useRef<{ x: number; win: WindowState } | null>(null)
  const widthRef = useRef(900)

  const duration = Math.max(parsed.duration, 1)

  useEffect(() => {
    setWin({ t0: -5, t1: Math.min(60, duration + 5) })
  }, [parsed])

  const layout = useMemo(() => {
    const topPad = 8
    const ys: number[] = []
    let y = topPad
    for (const h of LANE_H) {
      ys.push(y)
      y += h + 6
    }
    return { ys, total: y + AXIS_H }
  }, [])

  const draw = () => {
    const canvas = canvasRef.current
    if (!canvas) return
    const wrap = wrapRef.current
    const cssW = wrap ? wrap.clientWidth : 900
    widthRef.current = cssW
    const cssH = height
    const dpr = window.devicePixelRatio || 1
    if (canvas.width !== cssW * dpr || canvas.height !== cssH * dpr) {
      canvas.width = cssW * dpr
      canvas.height = cssH * dpr
      canvas.style.width = cssW + 'px'
      canvas.style.height = cssH + 'px'
    }
    const ctx = canvas.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = COLORS.bg
    ctx.fillRect(0, 0, cssW, cssH)

    const { t0, t1 } = win
    const span = Math.max(t1 - t0, 0.001)
    const X = (t: number) => ((t - t0) / span) * (cssW - 90) + 90
    const W = cssW

    const font = (size: number, bold = false) => {
      ctx.font = `${bold ? '600 ' : ''}${size}px "Segoe UI", system-ui, sans-serif`
    }

    // time axis ticks
    const tickStep = span > 120 ? 30 : span > 60 ? 10 : span > 25 ? 5 : span > 10 ? 2 : 1
    ctx.strokeStyle = COLORS.grid
    ctx.fillStyle = COLORS.text
    font(10)
    for (let t = Math.ceil(t0 / tickStep) * tickStep; t <= t1; t += tickStep) {
      const x = X(t)
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x, layout.total - AXIS_H)
      ctx.stroke()
      ctx.fillText(`${t}s`, x + 3, layout.total - 8)
    }

    const drawLaneLabel = (lane: number, label: string) => {
      ctx.save()
      ctx.translate(12, layout.ys[lane] + LANE_H[lane] / 2)
      ctx.rotate(-Math.PI / 2)
      ctx.fillStyle = COLORS.text
      font(9, true)
      ctx.textAlign = 'center'
      ctx.fillText(label, 0, 0)
      ctx.restore()
    }

    // lane backgrounds
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = COLORS.laneBg
      ctx.fillRect(90, layout.ys[i], W - 90, LANE_H[i])
      ctx.strokeStyle = COLORS.grid
      ctx.strokeRect(90.5, layout.ys[i] + 0.5, W - 91, LANE_H[i] - 1)
    }

    // ---- cycle boundary tints & lines (at each Auto Shot)
    const shotTimes = stats.rangedAutos.map(a => a.end)
    for (let si = 0; si < shotTimes.length; si++) {
      const tA = shotTimes[si]
      const tB = shotTimes[si + 1] ?? (tA + 5)
      if (tB < t0 || tA > t1) continue
      const xA = Math.max(X(tA), 90)
      const xB = Math.min(X(tB), W)
      // alternating tint
      if (si % 2 === 0) {
        ctx.fillStyle = 'rgba(100,120,200,0.04)'
        const totalH = layout.ys[3] + LANE_H[3]
        ctx.fillRect(xA, layout.ys[0], xB - xA, totalH - layout.ys[0])
      }
      // vertical line at shot
      ctx.strokeStyle = '#7fb3ff55'
      ctx.lineWidth = 1
      ctx.setLineDash([3, 3])
      ctx.beginPath()
      ctx.moveTo(X(tA), layout.ys[0])
      ctx.lineTo(X(tA), layout.ys[3] + LANE_H[3])
      ctx.stroke()
      ctx.setLineDash([])
      // cycle number label at top
      if (X(tB) - X(tA) > 20) {
        ctx.fillStyle = '#7fb3ff66'
        ctx.font = '8px "Segoe UI", system-ui, sans-serif'
        ctx.textAlign = 'left'
        ctx.fillText(`C${si + 1}`, X(tA) + 2, layout.ys[0] + 9)
      }
    }

    // ---- lane 0: casts
    const castY = layout.ys[LANE.casts]
    const castMid = castY + LANE_H[LANE.casts] / 2
    for (const c of stats.casts) {
      if (c.t < t0 - 5 || c.t > t1 + 1) continue
      const x = X(c.t)
      const isAuto = c.name === 'Auto Shot'
      if (isAuto) continue // drawn in ranged lane
      const col = c.isMelee ? COLORS.meleeAbility : COLORS.castRanged
      ctx.fillStyle = col
      if (c.castTime > 0.08) {
        // channel/cast bar
        const w = Math.max(4, X(c.t + c.castTime) - x)
        ctx.fillRect(x, castMid - 9, w, 18)
        // label: short name on bar if wide, else a small diamond
        if (w > 18) {
          ctx.fillStyle = '#fff'
          font(8, true)
          ctx.textAlign = 'center'
          ctx.fillText(shortName(c.name), x + Math.min(w / 2, 24), castMid + 3)
          ctx.textAlign = 'left'
          ctx.fillStyle = col
        }
      } else {
        // instant — small rounded pill with short name
        ctx.font = '9px "Segoe UI", system-ui, sans-serif'
        const lbl = shortName(c.name)
        const tw = ctx.measureText(lbl).width + 8
        const ph = 15
        const px = x - tw / 2
        const py = castMid - ph / 2
        ctx.fillStyle = c.isMelee ? '#5a3200cc' : '#1e4a7acc'
        ctx.strokeStyle = col
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.roundRect?.(px, py, tw, ph, 3) ??
          ctx.rect(px, py, tw, ph)
        ctx.fill()
        ctx.stroke()
        ctx.fillStyle = c.isMelee ? '#f0b060' : '#90c0ff'
        ctx.textAlign = 'center'
        ctx.fillText(lbl, x, castMid + 4)
        ctx.textAlign = 'left'
        ctx.lineWidth = 1
      }
    }

    // ---- lane 1: ranged swing timer
    const rngY = layout.ys[LANE.ranged]
    const rngMid = rngY + LANE_H[LANE.ranged] / 2
    drawLaneLabel(LANE.ranged, 'RANGED')
    const autos = stats.rangedAutos.filter(a => a.end >= t0 && a.start <= t1)
    // connective line
    ctx.strokeStyle = '#2f4f75'
    if (autos.length > 1) {
      ctx.beginPath()
      ctx.moveTo(X(autos[0].end), rngMid)
      for (let i = 1; i < autos.length; i++) ctx.lineTo(X(autos[i].end), rngMid)
      ctx.stroke()
    }
    autos.forEach((a, i) => {
      const xs = X(a.start)
      const xe = X(a.end)
      // windup bar
      ctx.fillStyle = a.hit ? COLORS.rangedWindup : '#777'
      ctx.fillRect(xs, rngMid - 7, Math.max(2, xe - xs), 14)
      // shot marker
      ctx.fillStyle = a.hit ? COLORS.rangedShot : '#ff5555'
      ctx.beginPath()
      ctx.arc(xe, rngMid, 4, 0, Math.PI * 2)
      ctx.fill()
      // interval label to next
      const next = autos[i + 1]
      if (next) {
        const gap = next.end - a.end
        const mid = (xe + X(next.end)) / 2
        if (X(next.end) - xe > 30) {
          ctx.fillStyle = gap > 3.6 ? '#ff9a6a' : COLORS.text
          font(9)
          ctx.textAlign = 'center'
          ctx.fillText(gap.toFixed(2) + 's', mid, rngMid - 11)
          ctx.textAlign = 'left'
        }
      }
    })

    // ---- lane 2: melee swing timer
    const melY = layout.ys[LANE.melee]
    const melMid = melY + LANE_H[LANE.melee] / 2
    drawLaneLabel(LANE.melee, 'MELEE')
    // in-melee background band (projected from position segments)
    for (const seg of stats.positionSegments) {
      const a = Math.max(seg.t0, t0)
      const b = Math.min(seg.t1, t1)
      if (b <= a) continue
      if (seg.from < MELEE_RANGE || seg.to < MELEE_RANGE) {
        ctx.fillStyle = COLORS.meleeBand
        ctx.fillRect(X(a), melY + 2, X(b) - X(a), LANE_H[LANE.melee] - 4)
      }
    }
    for (const s of stats.meleeSwings) {
      if (s.t < t0 || s.t > t1) continue
      const x = X(s.t)
      ctx.fillStyle = s.hit ? COLORS.meleeSwing : '#666'
      ctx.fillRect(x - 1.5, melMid - 10, 3, 20)
    }
    for (const s of stats.meleeAbilities) {
      if (s.t < t0 || s.t > t1) continue
      const x = X(s.t)
      ctx.font = '8px "Segoe UI", system-ui, sans-serif'
      const lbl = shortName(s.name)
      const tw = ctx.measureText(lbl).width + 6
      ctx.fillStyle = '#5a320088'
      ctx.strokeStyle = COLORS.meleeAbility
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.roundRect?.(x - tw / 2, melMid - 7, tw, 14, 2) ??
        ctx.rect(x - tw / 2, melMid - 7, tw, 14)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#f0b060'
      ctx.textAlign = 'center'
      ctx.fillText(lbl, x, melMid + 3)
      ctx.textAlign = 'left'
      ctx.lineWidth = 1
    }

    // ---- lane 3: distance
    const distY = layout.ys[LANE.distance]
    const dTop = distY + 10
    const dBot = distY + LANE_H[LANE.distance] - 16
    const Y = (yd: number) => dBot - (yd / 30) * (dBot - dTop)
    // dead zone band (5..13.19): too close to shoot, too far to melee
    ctx.fillStyle = COLORS.deadBand
    ctx.fillRect(90, Y(13.19), W - 90, Y(5) - Y(13.19))
    // melee zone
    ctx.fillStyle = COLORS.meleeBand
    ctx.fillRect(90, Y(5), W - 90, dBot - Y(5))
    // shoot spot line
    ctx.strokeStyle = COLORS.shootSpot
    ctx.setLineDash([4, 4])
    ctx.beginPath()
    ctx.moveTo(90, Y(13.19))
    ctx.lineTo(W, Y(13.19))
    ctx.stroke()
    ctx.setLineDash([])
    ctx.fillStyle = COLORS.text
    font(8)
    ctx.fillText('shoot spot 13.2', 93, Y(13.19) - 3)
    ctx.fillText('melee', 93, dBot - 3)

    // position polyline
    ctx.strokeStyle = COLORS.moveLine
    ctx.lineWidth = 1.5
    ctx.beginPath()
    let started = false
    for (const seg of stats.positionSegments) {
      const a = Math.max(seg.t0, t0)
      const b = Math.min(seg.t1, t1)
      if (b < a) continue
      const pa = seg.from + (seg.to - seg.from) * ((a - seg.t0) / Math.max(seg.t1 - seg.t0, 0.001))
      const pb = seg.from + (seg.to - seg.from) * ((b - seg.t0) / Math.max(seg.t1 - seg.t0, 0.001))
      if (!started) {
        ctx.moveTo(X(a), Y(pa))
        started = true
      } else {
        ctx.lineTo(X(a), Y(pa))
      }
      ctx.lineTo(X(b), Y(pb))
    }
    ctx.stroke()
    ctx.lineWidth = 1
    // yard scale labels
    ctx.fillStyle = COLORS.text
    for (const yd of [0, 5, 10, 15, 20, 25, 30]) {
      ctx.fillText(`${yd}`, 60, Y(yd) + 3)
    }
    drawLaneLabel(LANE.distance, 'DISTANCE')
    drawLaneLabel(LANE.casts, 'CASTS')

    // hover crosshair
    if (hover) {
      ctx.strokeStyle = '#ffffff33'
      ctx.beginPath()
      ctx.moveTo(hover.x, 0)
      ctx.lineTo(hover.x, layout.total - AXIS_H)
      ctx.stroke()
    }
  }

  useEffect(() => {
    draw()
  }, [win, stats, hover, height])

  useEffect(() => {
    const onResize = () => draw()
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const tAt = (clientX: number) => {
    const canvas = canvasRef.current!
    const rect = canvas.getBoundingClientRect()
    const x = clientX - rect.left
    const span = win.t1 - win.t0
    return { x, t: win.t0 + ((x - 90) / (rect.width - 90)) * span }
  }

  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault()
    const { t } = tAt(e.clientX)
    const factor = e.deltaY > 0 ? 1.15 : 1 / 1.15
    let a = win.t0 + (t - win.t0) * factor
    let b = win.t1 - (win.t1 - t) * factor
    if (b - a > duration + 10) {
      a = -5
      b = duration + 5
    }
    if (b - a < 2) {
      const mid = (a + b) / 2
      a = mid - 1
      b = mid + 1
    }
    setWin({ t0: a, t1: b })
  }

  const onMouseDown = (e: React.MouseEvent) => {
    dragRef.current = { x: e.clientX, win }
  }
  const onMouseMove = (e: React.MouseEvent) => {
    const { x, t } = tAt(e.clientX)
    if (dragRef.current) {
      const canvas = canvasRef.current!
      const rect = canvas.getBoundingClientRect()
      const dt = ((dragRef.current.x - e.clientX) / (rect.width - 90)) * (dragRef.current.win.t1 - dragRef.current.win.t0)
      setWin({ t0: dragRef.current.win.t0 + dt, t1: dragRef.current.win.t1 + dt })
    }
    // hover info
    const tolerance = (win.t1 - win.t0) * 0.006
    const lines: string[] = []
    const fmt = (tt: number) => `${tt.toFixed(2)}s`
    for (const c of stats.casts) {
      if (Math.abs(c.t - t) < tolerance && c.name !== 'Auto Shot') {
        lines.push(`${c.name}${c.castTime > 0.08 ? ` (${c.castTime.toFixed(2)}s cast)` : ''} @ ${fmt(c.t)}`)
      }
    }
    for (const a of stats.rangedAutos) {
      if (Math.abs(a.end - t) < tolerance) {
        lines.push(`Auto Shot fires @ ${fmt(a.end)}${a.damage ? ` — ${Math.round(a.damage)} dmg` : ''}`)
      }
    }
    for (const s of stats.meleeSwings) {
      if (Math.abs(s.t - t) < tolerance) {
        lines.push(`Melee swing @ ${fmt(s.t)}${s.damage ? ` — ${Math.round(s.damage)} dmg` : ''}`)
      }
    }
    for (const s of stats.meleeAbilities) {
      if (Math.abs(s.t - t) < tolerance) lines.push(`${s.name} @ ${fmt(s.t)}`)
    }
    for (const seg of stats.positionSegments) {
      if (t >= seg.t0 && t <= seg.t1) {
        const p = seg.from + (seg.to - seg.from) * ((t - seg.t0) / Math.max(seg.t1 - seg.t0, 0.001))
        lines.unshift(`Distance: ${p.toFixed(2)} yd`)
        break
      }
    }
    setHover(lines.length ? { x, y: e.clientY - (canvasRef.current?.getBoundingClientRect().top ?? 0), text: lines.slice(0, 8) } : null)
  }
  const onMouseUp = () => {
    dragRef.current = null
  }
  const onMouseLeave = () => {
    dragRef.current = null
    setHover(null)
  }

  return (
    <div ref={wrapRef} style={{ position: 'relative', width: '100%' }}>
      <canvas
        ref={canvasRef}
        style={{ width: '100%', height, cursor: dragRef.current ? 'grabbing' : 'crosshair', display: 'block' }}
        onWheel={onWheel}
        onMouseDown={onMouseDown}
        onMouseMove={onMouseMove}
        onMouseUp={onMouseUp}
        onMouseLeave={onMouseLeave}
      />
      {hover && (
        <div
          style={{
            position: 'absolute',
            left: Math.min(hover.x + 12, (wrapRef.current?.clientWidth ?? 400) - 240),
            top: 8,
            background: '#0e0f14ee',
            border: '1px solid #3a3d4a',
            borderRadius: 6,
            padding: '6px 9px',
            fontSize: 11,
            pointerEvents: 'none',
            whiteSpace: 'pre-line',
            color: COLORS.textBright,
            lineHeight: 1.5,
            zIndex: 5,
          }}
        >
          {hover.text.join('\n')}
        </div>
      )}
      <div style={{ fontSize: 10, color: COLORS.text, marginTop: 2 }}>
        scroll to zoom · drag to pan · hover for details
      </div>
    </div>
  )
}
