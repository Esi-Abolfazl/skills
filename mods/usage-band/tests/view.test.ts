import { describe, expect, test } from 'claude-code/testing'

import type { Stats, WindowUse } from '../types'
import { HOUR, bandText, bandWidth, pillWidth } from '../hooks/pills'
import { isCode, isTestCommand, testOutcome } from '../hooks/testrun'
import { buildView, cacheRate, layouts, limitPill, readContext, readLimit, sessionShare, shareFigure, shareSentence, windowKey, windowLabel, windowSpec } from '../hooks/view'
import { NO_SCAN } from '../hooks/scan'

const NOW = Date.parse('2026-10-16T12:00:00Z')
const usage = (over: object = {}) =>
  ({ startedAt: NOW, context: { tokens: 200_000, window: 1_000_000, percent: 20 }, rateLimits: [], cost: { usd: 4 }, ...over }) as never
const base: Stats = { transcript: '', scan: NO_SCAN, turnCosts: [] }

describe('view', () => {
  test('pace: 50% used 1h into 5h fills in 1h, before the 4h reset, so it warns', () => {
    const u = usage({ rateLimits: [{ kind: 'five_hour', percentUsed: 50, resetsAt: new Date(NOW + 4 * HOUR).toISOString() }] })
    const l = readLimit(u, 'five_hour', NOW)!
    expect(l.fullIn).toBe(HOUR)
    expect(l.alert).toBe('warn')
  })
  test('pace: behind the clock never warns; thresholds still colour it', () => {
    const u = usage({ rateLimits: [{ kind: 'seven_day', percentUsed: 90, resetsAt: new Date(NOW + 1 * HOUR).toISOString() }] })
    const l = readLimit(u, 'seven_day', NOW)!
    expect(l.fullIn).toBe(undefined)
    expect(l.alert).toBe('hot')
  })
  test('a per-model weekly row gets the 7-day mark and pace, and its API label', () => {
    const u = usage({ rateLimits: [{ kind: 'seven_day_fable', label: 'Fable', percentUsed: 50, resetsAt: new Date(NOW + 96 * HOUR).toISOString() }] })
    const l = readLimit(u, 'seven_day_fable', NOW)!
    expect(Math.round(l.mark! * 100)).toBe(4286)
    expect(l.fullIn).toBe(72 * HOUR)
    expect(l.label).toBe('Fable')
    expect([windowLabel('seven_day_fable', 'short', 'Fable'), windowLabel('seven_day_fable', 'long', 'Fable')]).toEqual(['Fable 7d', 'Fable 7-day'])
    expect(windowLabel('seven_day_big_one', 'short')).toBe('Big One 7d')
  })
  test('before a reply, the last kept limits show faded, without pace; a reset window drops out', () => {
    const at = (h: number) => new Date(NOW + h * HOUR).toISOString()
    const kept = [
      { kind: 'five_hour', percentUsed: 70, resetsAt: at(-1) },
      { kind: 'seven_day', percentUsed: 50, resetsAt: at(48) },
    ]
    const v = buildView({ ...base, lastLimits: kept }, usage(), NOW)
    expect(v.limits[0]).toBe(undefined)
    expect(v.limits[1]!.stale).toBe(true)
    expect(v.limits[1]!.fullIn).toBe(undefined)
    const fresh = buildView({ ...base, lastLimits: kept }, usage({ rateLimits: [{ kind: 'seven_day', percentUsed: 52, resetsAt: at(48) }] }), NOW)
    expect(fresh.limits[1]!.stale).toBe(undefined)
    expect(fresh.limits[1]!.pct).toBe(52)
  })
  test('context forecast: turns since the last compaction, at their average rise', () => {
    const log = [100_000, 150_000, 200_000].map((ctx, i) => ({ startAt: i, ms: 1, ctx }))
    const s: Stats = { ...base, compactAt: 400_000, maxTokens: 500_000, scan: { ...NO_SCAN, log: [{ startAt: 0, ms: 1, ctx: 480_000 }, ...log], sinceCompact: 3 } }
    const c = readContext(s, usage())
    expect(c.max).toBe(500_000)
    expect(c.pct).toBe(40)
    expect(c.growth).toBe(50_000)
    expect(c.turnsLeft).toBe(4)
    expect(c.alert).toBe(undefined)
  })
  test('cache rate is cache reads over all input', () => {
    expect(cacheRate({ ...base, scan: { ...NO_SCAN, tokens: { input: 10, output: 0, cacheRead: 80, cacheWrite: 10 } } })).toBe(80)
    expect(cacheRate(base)).toBe(undefined)
  })
  test('the tests pill sits beside ctx only once a run was seen', () => {
    expect(buildView(base, usage(), NOW).pills.some(p => p.segs.some(s => s.kind === 'text' && s.s === 'tests'))).toBe(false)
    // ctx over agent and cost either way; with a run seen, the tests card stands beside them, two rows tall.
    const tone = (p: unknown) => (p as { tone: string }).tone
    const v = buildView({ ...base, tests: { state: 'fail', failed: 2, passed: 10 } }, usage(), NOW)
    const [work, tests] = v.session(2)
    expect(tone(work![0])).toBe('ctx')
    expect((work![1] as unknown[]).map(tone)).toEqual(['time', 'cost'])
    expect(tests!.length).toBe(1)
    const card = tests![0] as { segs: { s?: string }[]; sub: { s?: string }[] }
    expect(card.segs.map(s => s.s).filter(Boolean)).toEqual(['tests'])
    expect(card.sub.map(s => s.s)).toEqual(['2 failed'])
    const none = buildView(base, usage(), NOW).session(2)
    expect(none.length).toBe(1)
    expect((none[0]![1] as unknown[]).map(tone)).toEqual(['time', 'cost'])
  })
})

describe('layout choice', () => {
  // The figures of a real screenshot at ~840px: 2 lines must fit an ~800px slot, inside it.
  test('a full band at ~800px stays on two lines, inside the slot', () => {
    const u = usage({
      context: { tokens: 333_700, window: 1_000_000 },
      cost: { usd: 12.97 },
      rateLimits: [
        { kind: 'five_hour', percentUsed: 0, resetsAt: new Date(NOW + 5 * HOUR).toISOString() },
        { kind: 'seven_day', percentUsed: 61, resetsAt: new Date(NOW + 113 * HOUR).toISOString() },
      ],
    })
    const log = [250_000, 280_000, 310_000, 333_700].map((ctx, i) => ({ startAt: i, ms: 1, ctx }))
    const s: Stats = {
      ...base,
      maxTokens: 500_000,
      compactAt: 400_000,
      turnCosts: [0.4, 1.2],
      scan: { ...NO_SCAN, turns: 13, agentMs: 35 * 60_000, sinceCompact: 4, log, tokens: { input: 400, output: 146_300, cacheRead: 30_000_000, cacheWrite: 290_000 } },
    }
    const all = layouts(buildView(s, u, NOW))
    const pick = all.find(g => bandWidth(...g) <= 800)
    expect(pick?.length).toBe(1)
    expect(bandWidth(...pick!)).toBeLessThan(801)
  })
})

describe('testrun', () => {
  test('test runners, summary counts and source edits', () => {
    for (const c of ['pnpm test', 'pnpm run test:unit', 'uv run pytest -q', 'cd x && vitest run', 'claude plugin test ./m', 'go test ./...']) expect(isTestCommand(c)).toBe(true)
    for (const c of ['ls tests', 'cat test.txt', 'git commit -m "add test"', 'pnpm build']) expect(isTestCommand(c)).toBe(false)
    expect(testOutcome(false, ' 12 pass\n 0 fail\n')).toEqual({ state: 'pass', passed: 12, failed: 0 })
    expect(testOutcome(false, 'Tests: 2 failed, 10 passed')).toEqual({ state: 'fail', passed: 10, failed: 2 })
    expect(testOutcome(true, 'boom').state).toBe('fail')
    expect(isCode('/a/b.tsx')).toBe(true)
    expect(isCode('/a/README.md')).toBe(false)
  })
})

const use = (cls: WindowUse['cls'], output: number, model = 'claude-opus-5-5', kind = 'five_hour', key = 'k'): WindowUse => ({ kind, key, cls, model, input: 0, output, cacheRead: 0, cacheWrite: 0 })

describe('this session\'s share of a limit', () => {
  test('alone in the window with nothing untagged: exact, the bar\'s own percent', () => {
    const s = sessionShare(14, [use('selfT', 100), use('acctT', 100)])!
    expect(s).toEqual({ pct: 14, exact: true })
    expect(shareFigure(s, 'legend')).toBe('14%')
  })
  test('shared with another session: one estimate, split by price', () => {
    const s = sessionShare(18, [use('selfT', 100), use('acctT', 200)])!
    expect(s.exact).toBe(false)
    expect(s.pct).toBe(9)
    expect(shareFigure(s, 'legend')).toBe('≈9%')
  })
  test('untagged use: a range under SHARE_RANGE_MAX points shows its midpoint as an estimate', () => {
    // low 100 x 951 / 1000 = 95.1, high 100: 4.9 points wide
    const s = sessionShare(100, [use('selfT', 951), use('acctT', 951), use('otherU', 49)])!
    expect(s.exact).toBe(false)
    expect(Math.abs(s.pct - 97.55)).toBeLessThan(1e-6)
    expect(shareFigure(s, 'legend')).toBe('≈98%')
    expect(shareSentence(s, '5-hour')).toBe('This session used about 98% of the 5-hour limit.')
  })
  test('untagged use: a range of SHARE_RANGE_MAX points or more hides the share, this session\'s or another\'s', () => {
    // low 100 x 950 / 1000 = 95, high 100: 5 points wide
    expect(sessionShare(100, [use('selfT', 950), use('acctT', 950), use('otherU', 50)])).toBeUndefined()
    // other sessions' untagged rows: low 100 x 100 / 200 = 50, high 100
    expect(sessionShare(100, [use('selfT', 100), use('acctT', 100), use('otherU', 100)])).toBeUndefined()
  })
  test('own untagged use narrow enough: between counting it as another\'s and as its own', () => {
    // low 20 x 100 / 200 = 10, high 20 x 102 / 202 = 10.099
    const s = sessionShare(20, [use('selfT', 100), use('acctT', 200), use('selfU', 2)])!
    expect(Math.abs(s.pct - 10.0495)).toBeLessThan(1e-3)
    expect(s.exact).toBe(false)
  })
  test('price weighs the models: a Haiku-heavy other session counts for little', () => {
    const s = sessionShare(10, [use('selfT', 1000), use('acctT', 1000), use('acctT', 1000, 'claude-haiku-5-5')])!
    expect(Math.round(s.pct)).toBe(10)
    expect(s.exact).toBe(false)
  })
  test('the figure in both forms: one point, an estimate, under half a point', () => {
    expect(shareFigure({ pct: 1, exact: true }, 'legend')).toBe('1%')
    expect(shareFigure({ pct: 1.2, exact: false }, 'legend')).toBe('≈1%')
    expect(shareFigure({ pct: 1.2, exact: false }, 'words')).toBe('about 1%')
    expect(shareFigure({ pct: 0.4, exact: false }, 'legend')).toBe('<1%')
    expect(shareFigure({ pct: 0.4, exact: false }, 'words')).toBe('less than 1%')
  })
  test('no priced use of this session in the window: no share', () => {
    expect(sessionShare(5, [use('selfT', 0), use('acctT', 100)])).toBeUndefined()
  })
  test('no line: no use on the account, or a model with no price in a split', () => {
    expect(sessionShare(5, [])).toBeUndefined()
    expect(sessionShare(5, [use('otherU', 100)])).toBeUndefined()
    expect(sessionShare(5, [use('selfT', 100), use('acctT', 100), use('acctT', 50, 'claude-unknown-9')])).toBeUndefined()
  })
  test('a resetsAt that moves by microseconds is one window', () => {
    expect(windowKey('2026-10-16T13:20:00.823456Z')).toBe(windowKey('2026-10-16T13:19:59.991Z'))
    const spec = windowSpec([
      { kind: 'five_hour', percentUsed: 1, resetsAt: '2026-10-16T13:20:00.823456Z' },
      { kind: 'seven_day_fable', percentUsed: 1, resetsAt: '2026-10-20T13:00:00.1Z' },
      { kind: 'seven_day_other', percentUsed: 1, resetsAt: '2026-10-20T13:00:00Z' },
      { kind: 'seven_day', percentUsed: 1 },
    ])
    expect(spec.lim).toBe('five_hour,2026-10-16T08:20:00,,2026-10-16T13:20;seven_day_fable,2026-10-13T13:00:00,claude-fable-,2026-10-20T13:00')
    expect(spec.keys).toEqual({ five_hour: '2026-10-16T13:20', seven_day_fable: '2026-10-20T13:00' })
  })
  test('the view puts it on the limit, only for the current window and once the scan caught up', () => {
    const resetsAt = new Date(NOW + 2 * HOUR + 400).toISOString()
    const u = usage({ rateLimits: [{ kind: 'five_hour', percentUsed: 14, resetsAt }, { kind: 'seven_day', percentUsed: 30, resetsAt: new Date(NOW + 50 * HOUR).toISOString() }] })
    const key = windowKey(new Date(NOW + 2 * HOUR).toISOString())
    const windows = [use('selfT', 100, 'claude-opus-5-5', 'five_hour', key), use('acctT', 100, 'claude-opus-5-5', 'five_hour', key)]
    const v = buildView({ ...base, windows }, u, NOW)
    expect(v.limits[0]!.session).toEqual({ pct: 14, exact: true })
    expect(v.limits[1]!.session).toBeUndefined()
    expect(buildView({ ...base, windows, modelsMore: true }, u, NOW).limits[0]!.session).toBeUndefined()
    // Rule 6: the limit rose before this machine's first use in the window; a reading of 0, or one of an older window, does not hide
    const start = (pctBefore?: number, k = key) => [{ kind: 'five_hour', key: k, firstLocal: '2026-10-16T10:00:00', ...(pctBefore !== undefined ? { pctBefore } : {}) }]
    expect(buildView({ ...base, windows, localStarts: start(2) }, u, NOW).limits[0]!.session).toBeUndefined()
    expect(buildView({ ...base, windows, localStarts: start(0) }, u, NOW).limits[0]!.session).toEqual({ pct: 14, exact: true })
    expect(buildView({ ...base, windows, localStarts: start() }, u, NOW).limits[0]!.session).toEqual({ pct: 14, exact: true })
    expect(buildView({ ...base, windows, localStarts: start(2, '2026-10-16T09:00') }, u, NOW).limits[0]!.session).toEqual({ pct: 14, exact: true })
    const old = windows.map(w => ({ ...w, key: '2026-10-16T09:00' }))
    expect(buildView({ ...base, windows: old }, u, NOW).limits[0]!.session).toBeUndefined()
    const bar = (p?: { segs: { kind: string; share?: number }[] }) => p?.segs.find(x => x.kind === 'bar')?.share
    expect(bar(limitPill(v.limits[0], 2))).toBe(14)
    expect(bar(limitPill(v.limits[1], 2))).toBeUndefined()
    expect(limitPill(v.limits[0], 2)!.title).toContain('This session: 14% of the limit')
  })
})

describe('band legend', () => {
  const l = { kind: 'five_hour', pct: 46 }
  const legend = (s: { pct: number; exact: boolean } | undefined) => limitPill({ ...l, session: s }, 2)!.segs.find(x => x.kind === 'legend') as { s: string } | undefined
  test('figure text: exact, estimate, under half a point; none without a share', () => {
    expect(legend({ pct: 14, exact: true })?.s).toBe('14%')
    expect(legend({ pct: 9, exact: false })?.s).toBe('≈9%')
    expect(legend({ pct: 0.4, exact: false })?.s).toBe('<1%')
    expect(legend(undefined)).toBeUndefined()
  })
  test('the pill widens by the legend', () => {
    const on = limitPill({ ...l, session: { pct: 14, exact: true } }, 2)!
    const off = limitPill({ ...l }, 2)!
    expect(pillWidth(on) - pillWidth(off)).toBeGreaterThan(9 + 3 + 5)
    expect(bandText([on])).toContain('■14%')
  })
})

describe('band segment', () => {
  const l = { kind: 'seven_day', pct: 30 }
  test('no segment without a real share; the title names it', () => {
    expect(limitPill({ ...l }, 2)!.segs.some(x => x.kind === 'legend')).toBe(false)
    expect(limitPill({ ...l, session: { pct: 3, exact: false } }, 2)!.title).toContain('about 3%')
  })
})

describe('share sentence', () => {
  test('reads as a percent of the named limit', () => {
    expect(shareSentence({ pct: 14, exact: true }, '5-hour')).toBe('This session used 14% of the 5-hour limit.')
    expect(shareSentence({ pct: 8.6, exact: false }, '7-day')).toBe('This session used about 9% of the 7-day limit.')
    expect(shareSentence({ pct: 0.2, exact: false }, 'Fable 7-day')).toBe('This session used less than 1% of the Fable 7-day limit.')
  })
})
