import { useEffect, useRef } from 'react'

type Props = {
  intervals: number[]
  label: string
  color: string
  expected?: number
  width?: number
  height?: number
}

// Histogram of gaps between consecutive swings, so delayed/early swings are obvious.
export default function IntervalHistogram({ intervals, label, color, expected, width = 260, height = 110 }: Props) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const dpr = window.devicePixelRatio || 1
    canvas.width = width * dpr
    canvas.height = height * dpr
    canvas.style.width = width + 'px'
    canvas.style.height = height + 'px'
    const ctx = canvas.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = '#1c1e26'
    ctx.fillRect(0, 0, width, height)

    if (!intervals.length) {
      ctx.fillStyle = '#666'
      ctx.font = '11px system-ui'
      ctx.fillText('no data', 10, 20)
      return
    }

    // buckets of 0.1s up to max (clip at p98)
    const sorted = [...intervals].sort((a, b) => a - b)
    const p98 = sorted[Math.floor(sorted.length * 0.98)]
    const maxBin = Math.min(Math.max(p98, expected ?? 0) * 1.3, 12)
    const binW = 0.1
    const nBins = Math.ceil(maxBin / binW)
    const bins = new Array(nBins).fill(0)
    let clipped = 0
    for (const v of intervals) {
      if (v >= maxBin) clipped++
      else bins[Math.min(nBins - 1, Math.floor(v / binW))]++
    }
    const peak = Math.max(...bins, 1)
    const plotH = height - 26
    const bw = width / nBins
    for (let i = 0; i < nBins; i++) {
      if (!bins[i]) continue
      const h = (bins[i] / peak) * (plotH - 4)
      const t0 = i * binW
      const late = expected !== undefined && t0 >= expected * 1.08
      ctx.fillStyle = late ? '#c96a4a' : color
      ctx.fillRect(i * bw, plotH - h, Math.max(1, bw - 0.5), h)
    }
    // expected swing time marker
    if (expected !== undefined && expected < maxBin) {
      const x = (expected / maxBin) * width
      ctx.strokeStyle = '#8fd98e'
      ctx.setLineDash([3, 3])
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x, plotH)
      ctx.stroke()
      ctx.setLineDash([])
      ctx.fillStyle = '#8fd98e'
      ctx.font = '9px system-ui'
      ctx.fillText(`${expected.toFixed(2)}s`, Math.min(x + 3, width - 40), 10)
    }
    ctx.fillStyle = '#9aa0b0'
    ctx.font = '10px system-ui'
    ctx.fillText(label, 6, height - 6)
    ctx.textAlign = 'right'
    ctx.fillText(`0–${maxBin.toFixed(1)}s${clipped ? ` (${clipped} >)` : ''}`, width - 6, height - 6)
    ctx.textAlign = 'left'
  }, [intervals, expected, color, label, width, height])

  return <canvas ref={ref} style={{ display: 'block', borderRadius: 4 }} />
}
