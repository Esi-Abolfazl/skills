// The limit and frame rules Lydra works out again in Rust, against the fixture both repos hold.
// After an intended rule change: update the expected values here, copy the file to Lydra/tests/fixtures/, and change
// Lydra's limits.rs or frames.rs with it.
// Usage: node --experimental-strip-types mods/usage-band/bench/lydra.mjs
import { deepStrictEqual } from 'node:assert'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'

// The hooks import each other without an extension.
registerHooks({ resolve: (s, c, next) => next(/^\.\.?\/.*\/?[a-z]+$/.test(s) ? `${s}.ts` : s, c) })
const load = name => import(new URL(`../hooks/${name}.ts`, import.meta.url).href)
const [{ buildView, isRateLimit, windowLabel }, { PALETTE, mix, parseFrameFile }, { FABLE }, { NO_SCAN }] = await Promise.all(['view', 'account', 'pills', 'scan'].map(load))
const fixture = JSON.parse(readFileSync(new URL('../tests/fixtures/usage-band-parity.json', import.meta.url), 'utf8'))

let bad = 0
const check = (name, got, want) => {
  try {
    deepStrictEqual(got, want)
  } catch (err) {
    bad++
    console.error(`FAIL ${name}\n${err.message}`)
  }
}

for (const c of fixture.limits) {
  let file = c.file
  if (c.rawText !== undefined) try { file = JSON.parse(c.rawText) } catch { file = undefined }
  const { at, limits } = Array.isArray(file) ? { limits: file } : (file ?? {})
  const lastLimits = (Array.isArray(limits) ? limits : []).filter(isRateLimit)
  const s = { transcript: '', scan: NO_SCAN, turnCosts: [], lastLimits, ...(typeof at === 'number' ? { limitsAt: at } : {}) }
  const v = buildView(s, { startedAt: 0, context: { tokens: 0, window: 1, percent: 0 }, rateLimits: [] }, c.nowMs)
  const rows = [v.limits[0], ...v.extras, v.limits[1]].filter(Boolean).map(l => {
    const from = lastLimits.find(x => x.kind === l.kind && (x.resetsAt === undefined || Date.parse(x.resetsAt) > c.nowMs))
    return { kind: l.kind, label: windowLabel(l.kind, 'long', l.label), pct: Math.round(l.pct), resetsAt: from.resetsAt ?? null, leftMs: l.left ?? null, mark: l.mark ?? null, fullInMs: l.fullIn ?? null, alert: l.alert ?? null, ofWeekly: from.ofWeekly === undefined ? null : Math.round(from.ofWeekly) }
  })
  check(`${c.name}: rows`, rows, c.expect.limits)
  const week = v.limits[1]
  const rest = week && Math.round(Math.max(0, week.pct - v.shares.reduce((n, x) => n + x.pct, 0)))
  check(`${c.name}: split`, week && v.shares.length > 0 ? { shares: v.shares.map(x => ({ label: x.label, pct: Math.round(x.pct) })), restPct: rest } : null, c.expect.split)
}
check('palette', PALETTE, fixture.frames.palette)
check('the Fable colour', FABLE, fixture.colors.fable)
for (const x of fixture.frames.strip) check(`strip ${x.color}`, mix(x.color, 80, '#000000'), x.solid)
for (const x of fixture.frames.files) check(`frame file ${x.text}`, parseFrameFile(x.text) ?? null, x.parsed)
console.log(bad === 0 ? `ok   ${fixture.limits.length} limit cases and ${fixture.frames.strip.length + fixture.frames.files.length} frame cases match` : `${bad} differ`)
process.exitCode = bad === 0 ? 0 : 1
