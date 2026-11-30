import { chromium } from 'playwright'
import { fileURLToPath } from 'url'
import path from 'path'

const BASE = process.env.BASE_URL || 'http://localhost:5173'
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PX = 80
const GCD = 1.5
/** test gearset: Bloodseeker 3.3 + 15% quiver */
const AUTO = 3.3 / 1.15
/** Nature's Cull 3.3 */
const MH = 3.3
const REACTION = 0.15
/** Forever Aimed base cast 2.0s */
const AIMED = 2 / 1.15
const MULTI_CAST = 0.5 / 1.15

async function waitForServer(url, tries = 40) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url)
      if (r.ok || r.status === 404) return
    } catch {}
    await new Promise(r => setTimeout(r, 500))
  }
  throw new Error('server not up: ' + url)
}

await waitForServer(BASE)
const browser = await chromium.launch({
  headless: true,
  channel: process.env.PW_CHANNEL || 'msedge',
  args: ['--disable-dev-shm-usage', '--no-sandbox'],
})
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } })
const errors = []
page.on('pageerror', e => errors.push(String(e)))

await page.goto(BASE + '/#/cycle-alternatives', { waitUntil: 'networkidle' })
await page.waitForSelector('h1:has-text("weave panels")')

// Gear lines must match test gearset weapons
const gearText = await page.locator('.alts-gear').innerText()
if (!/Bloodseeker/i.test(gearText)) errors.push('Gear line missing Bloodseeker')
if (!/Nature'?s Cull/i.test(gearText)) errors.push("Gear line missing Nature's Cull")
if (/Deep Jungle|Arcanite Reaper/i.test(gearText)) {
  errors.push('Gear still shows old Deep Jungle / Arcanite weapons')
}

await page.getByRole('button', { name: 'Normal weave' }).click()
await page.waitForTimeout(150)

const rows = page.locator('.pc-row')
const nRows = await rows.count()
if (nRows < 2) errors.push(`Expected 2+ rows, got ${nRows}`)

// W01: Aimed + Serpent + Arcane (APL order; Aimed cast locks next) → ready ~3.24 → Auto #2 land + reaction
const w01Expect = 2 * AUTO + REACTION
// W02: Aimed + Arcane (Arcane after Aimed cast end) → ready ~1.74 → Auto #1 land + reaction
const w02Expect = AUTO + REACTION

const check = await page.evaluate(() => {
  const rows = [...document.querySelectorAll('.pc-row')]
  return rows.slice(0, 4).map(row => {
    const range = row.querySelector('.tb-range')
    const melee = row.querySelector('.tb-panel.melee')
    const rangeWeave = range?.querySelector('.tb-weave')
    const meleeWeave = melee?.querySelector('.tb-weave')
    const heads = [...(range?.querySelectorAll('.tb-head.range') ?? [])].map(el => el.textContent.trim())
    const headWidths = [...(range?.querySelectorAll('.tb-head.range') ?? [])].map(el =>
      Math.round(el.getBoundingClientRect().width),
    )
    const meleeHeads = [...(melee?.querySelectorAll('.tb-head.melee') ?? [])].map(el => el.textContent.trim())
    const gcdEls = [...(range?.querySelectorAll('.tb-bar.gcd') ?? [])]
    const gcdNames = gcdEls.map(el => el.textContent.trim())
    const meleeGcdNames = [...(melee?.querySelectorAll('.tb-bar.gcd') ?? [])].map(el =>
      el.textContent.trim(),
    )
    const rangeW = range ? range.getBoundingClientRect().width : 0
    const rangeLeft = range ? range.getBoundingClientRect().left : 0
    const gcdClipped = gcdEls.some(el => {
      const r = el.getBoundingClientRect()
      return r.right > rangeLeft + rangeW + 1
    })
    const meleeWidth = melee ? Math.round(parseFloat(melee.style.width)) : 0
    const rangeStyleW = range ? Math.round(parseFloat(range.style.width)) : null
    const meleeWeaveLeft = meleeWeave ? Math.round(parseFloat(meleeWeave.style.left)) : null
    return {
      heads,
      headWidths,
      meleeHeads,
      gcdNames,
      meleeGcdNames,
      gcdClipped,
      weaveLeft: rangeWeave ? Math.round(parseFloat(rangeWeave.style.left)) : null,
      meleeWeaveLeft,
      meleeWidth,
      rangeStyleW,
      weaveCount: row.querySelectorAll('.tb-weave').length,
      emptyRange: range ? range.querySelectorAll('.tb-head.range.empty').length : 0,
    }
  })
})

const w01 = check[0]
const w02 = check[1]
const w01Px = Math.round(w01Expect * PX)
const w02Px = Math.round(w02Expect * PX)

if (w01.weaveCount !== 2) errors.push(`W01: expected 2 weave lines, got ${w01.weaveCount}`)
if (w02.weaveCount !== 2) errors.push(`W02: expected 2 weave lines, got ${w02.weaveCount}`)
if (Math.abs(w01.weaveLeft - w01Px) > 3) {
  errors.push(`W01 range weave ${w01.weaveLeft}px != ${w01Px}px (Auto#2 land + reaction)`)
}
if (Math.abs(w02.weaveLeft - w02Px) > 3) {
  errors.push(`W02 range weave ${w02.weaveLeft}px != ${w02Px}px (Auto#1 land + reaction)`)
}

// Both lines sit just after an Auto land (+ reaction) — same offset past a boundary
const w01PastBoundary = w01.weaveLeft - Math.round(2 * AUTO * PX)
const w02PastBoundary = w02.weaveLeft - Math.round(AUTO * PX)
if (Math.abs(w01PastBoundary - w02PastBoundary) > 2) {
  errors.push(
    `Weave offset past Auto land differs: W01 ${w01PastBoundary}px vs W02 ${w02PastBoundary}px (should both be reaction)`,
  )
}

if (!w01.heads.some(t => /#2/.test(t))) errors.push('W01 should show Auto #2 (Aimed delays Auto)')
if (!w01.gcdNames.some(t => /Arcane/i.test(t))) errors.push('W01 must cast Arcane into the open Auto GCD')
if (!w01.gcdNames.some(t => /Aimed/i.test(t))) errors.push('W01 must cast Aimed')
if (!w01.gcdNames.some(t => /Serpent/i.test(t))) errors.push('W01 must cast Serpent')
// APL ranged priority when sting missing: Aimed before Serpent before Arcane
{
  const aimedI = w01.gcdNames.findIndex(t => /Aimed/i.test(t))
  const serpentI = w01.gcdNames.findIndex(t => /Serpent/i.test(t))
  const arcaneI = w01.gcdNames.findIndex(t => /Arcane/i.test(t))
  if (!(aimedI >= 0 && serpentI > aimedI && arcaneI > serpentI)) {
    errors.push(`W01 ranged order should be Aimed→Serpent→Arcane, got ${w01.gcdNames.join(', ')}`)
  }
}
// APL melee priority: Strider before Trap when both used
{
  const meleeNames = w01.meleeGcdNames || []
  const striderI = meleeNames.findIndex(t => /Strider/i.test(t))
  const trapI = meleeNames.findIndex(t => /Trap/i.test(t))
  if (!(striderI >= 0 && trapI > striderI)) {
    errors.push(`W01 melee order should be Strider→Trap, got ${meleeNames.join(', ')}`)
  }
}

// Normal never uses Multi-Shot
const allGcds = check.flatMap(c => c.gcdNames)
if (allGcds.some(t => /Multi/i.test(t))) errors.push('Normal weave must not cast Multi-Shot')

// Shot timers are always full Auto width — never a truncated stub
const fullAutoPx = Math.round(AUTO * PX)
for (let i = 0; i < check.length; i++) {
  const c = check[i]
  const headWidths = c.headWidths || []
  for (const w of headWidths) {
    if (Math.abs(w - fullAutoPx) > 2) {
      errors.push(
        `W${String(i + 1).padStart(2, '0')}: Auto head ${w}px != full shot ${fullAutoPx}px`,
      )
    }
  }
  // GCD bars must not be clipped by the range panel
  if (c.gcdClipped) {
    errors.push(`W${String(i + 1).padStart(2, '0')}: ranged GCD bar clipped by panel — shot cutoff`)
  }
}

// W01 full stay: leave after MH #1 land (+ reaction), show faded MH #2, red leave tag visible
const w01LeaveExpect = Math.round((MH + REACTION) * PX)
if (w01.meleeWeaveLeft == null) errors.push('W01 missing melee leave line')
else if (Math.abs(w01.meleeWeaveLeft - w01LeaveExpect) > 3) {
  errors.push(`W01 melee leave ${w01.meleeWeaveLeft}px != ${w01LeaveExpect}px (MH #1 land + reaction)`)
}
if (!w01.meleeHeads.some(t => /#2/.test(t))) errors.push('W01 should show faded MH #2 (leave after #1)')

// Panel width must be an exact multiple of full shot timers (no unlabeled stub after last Auto)
for (let i = 0; i < check.length; i++) {
  const c = check[i]
  const n = c.heads?.length ?? 0
  if (n < 1) continue
  const expectRangeW = Math.round(n * AUTO * PX)
  const rangeW = c.rangeStyleW
  if (rangeW != null && Math.abs(rangeW - expectRangeW) > 2) {
    errors.push(
      `W${String(i + 1).padStart(2, '0')}: range width ${rangeW}px != ${n} full Autos (${expectRangeW}px) — stub after shot`,
    )
  }
  // Weave line may extend up to reaction (0.15s) past panel edge — that's normal
  const reactionPx = Math.round(REACTION * PX)
  if (c.weaveLeft != null && rangeW != null && c.weaveLeft > rangeW + reactionPx + 2) {
    errors.push(`W${String(i + 1).padStart(2, '0')}: weave line past range panel`)
  }
}

// W02 clip: leave at connect + reaction inside a full MH shot timer
const CLIP_LEAVE = 0.7 + REACTION
const w02LeaveExpect = Math.round(CLIP_LEAVE * PX)
if (w02.meleeWeaveLeft == null) errors.push('W02 missing melee leave line')
else if (Math.abs(w02.meleeWeaveLeft - w02LeaveExpect) > 3) {
  errors.push(`W02 clip leave ${w02.meleeWeaveLeft}px != ${w02LeaveExpect}px`)
}
if (w02.meleeHeads.some(t => /#2/.test(t))) errors.push('W02 clip stay should not show MH #2')
const fullMhPx = Math.round(MH * PX)
if (w02.meleeWidth != null && Math.abs(w02.meleeWidth - fullMhPx) > 20) {
  errors.push(`W02 must show a full MH shot timer (~${fullMhPx}px), got ${w02.meleeWidth}px`)
}

await page.getByRole('button', { name: 'Max weave' }).click()
await page.waitForTimeout(100)
const maxGear = await page.locator('.alts-gear').innerText()
if (!/Bloodseeker/i.test(maxGear)) errors.push('Max view gear missing Bloodseeker')

const maxRows = page.locator('.pc-row')
const maxRowCount = await maxRows.count()

const maxAllCheck = await page.evaluate(() => {
  const rows = [...document.querySelectorAll('.pc-row')]
  return rows.map(row => {
    const range = row.querySelector('.tb-range')
    const melee = row.querySelector('.tb-panel.melee')
    const weave = range?.querySelector('.tb-weave')
    const heads = [...(range?.querySelectorAll('.tb-head.range') ?? [])].map(el => el.textContent.trim())
    const meleeHeads = [...(melee?.querySelectorAll('.tb-head.melee') ?? [])].map(el => el.textContent.trim())
    const gcds = [...(range?.querySelectorAll('.tb-bar.gcd') ?? [])].map(el => el.textContent.trim())
    const rangeStyleW = range ? Math.round(parseFloat(range.style.width)) : null
    return {
      heads,
      meleeHeads,
      gcds,
      weaveLeft: weave ? Math.round(parseFloat(weave.style.left)) : null,
      rangeStyleW,
    }
  })
})

// Every Max row: exactly 1 Auto segment (1 range, 1 melee)
for (let i = 0; i < maxAllCheck.length; i++) {
  const mc = maxAllCheck[i]
  if (mc.heads.length !== 1) {
    errors.push(`Max W${String(i + 1).padStart(2, '0')}: expected 1 Auto segment, got ${mc.heads.length} (${mc.heads.join(', ')})`)
  }
  if (mc.meleeHeads.length !== 1) {
    errors.push(`Max W${String(i + 1).padStart(2, '0')}: expected 1 MH segment, got ${mc.meleeHeads.length}`)
  }
  if (mc.gcds.length < 1) {
    errors.push(`Max W${String(i + 1).padStart(2, '0')}: expected at least 1 ranged GCD`)
  }
  // Range panel = exactly 1 Auto wide
  const expect1Auto = Math.round(AUTO * PX)
  if (mc.rangeStyleW != null && Math.abs(mc.rangeStyleW - expect1Auto) > 2) {
    errors.push(`Max W${String(i + 1).padStart(2, '0')}: range width ${mc.rangeStyleW}px != 1 Auto (${expect1Auto}px)`)
  }
}

const maxCheck = maxAllCheck[0] || { weaveLeft: null, empty: -1, gcds: [] }
const maxExpect = Math.round((AUTO + REACTION) * PX)
if (maxCheck.weaveLeft != null && Math.abs(maxCheck.weaveLeft - maxExpect) > 3) {
  errors.push(`Max W01 range weave ${maxCheck.weaveLeft}px != ${maxExpect}px`)
}
if (maxAllCheck.length < 1) errors.push('Max missing rows')

const shotPath = path.join(ROOT, 'tools', 'cycle-alts-validation.png')
await page.screenshot({ path: shotPath, fullPage: true })
await browser.close()

if (errors.length) {
  console.error('VALIDATION FAILED:')
  for (const e of errors) console.error(' -', e)
  console.error('debug', { w01, w02, w01Expect, w02Expect, AIMED, MULTI_CAST, GCD, AUTO, MH, maxCheck })
  process.exit(1)
}
console.log('VALIDATION OK — Bloodseeker/Nature\'s Cull timings; Normal fills open GCDs; Max+Normal weave lines at Auto land + reaction')
console.log('screenshot:', shotPath)
