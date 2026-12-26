import { describe, expect, test } from 'claude-code/testing'

import type { Calibration, Stats, WindowUse } from '../types'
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
    for (const c of ['pnpm test', 'pnpm run test:unit', 'uv run pytest -q', 'cd x && vitest run', 'claude plugin test ./m', 'go test ./...', 'CI=1 timeout 60 pnpm -C app test', 'pnpm exec vitest run', 'cargo --locked test', 'cargo nextest run', 'xcodebuild -scheme A test', 'node --test', '(cd a; ./gradlew test)']) expect(isTestCommand(c)).toBe(true)
    for (const c of ['ls tests', 'cat test.txt', 'git commit -m "add test"', 'pnpm build', 'grep -rn jest src', 'pnpm add -D vitest', 'git commit -m "fix; jest config"', "git commit -F - <<'EOF'\npnpm test\nEOF", 'vitest --version']) expect(isTestCommand(c)).toBe(false)
    expect(testOutcome(false, ' 12 pass\n 0 fail\n')).toEqual({ state: 'pass', passed: 12, failed: 0 })
    expect(testOutcome(false, 'Tests: 2 failed, 10 passed')).toEqual({ state: 'fail', passed: 10, failed: 2 })
    expect(testOutcome(true, 'boom').state).toBe('fail')
    expect(isCode('/a/b.tsx')).toBe(true)
    expect(isCode('/a/README.md')).toBe(false)
  })
})

const use = (cls: WindowUse['cls'], output: number, model = 'claude-opus-5-5', kind = 'five_hour', key = 'k'): WindowUse => ({ kind, key, cls, model, input: 0, output, cacheRead: 0, cacheWrite: 0 })

// US$ 3 of Opus 5.5 output is 150,000 tokens; at rate 2 it is 6 points.
const cal = (over: Partial<Calibration> = {}): Calibration => ({ kind: 'five_hour', rate: 2, factors: {}, halves: [{ rate: 2, factors: {} }, { rate: 2, factors: {} }], kept: 10, dropped: 0, ...over })

describe('this session\'s share of a limit', () => {
  test('own tagged cost times the rate; hidden with too few spans or time halves too far apart', () => {
    const rows = [use('selfT', 150_000)]
    expect(sessionShare(20, rows, cal())).toEqual({ pct: 6 })
    expect(sessionShare(20, rows, cal({ kept: 7 }))).toBeUndefined()
    // halves 6 x 1.8 / 2 = 5.4 and 6 x 2.2 / 2 = 6.6: 1.2 points apart, the gap limit at 6 is max(1, 0.9) = 1
    expect(sessionShare(20, rows, cal({ halves: [{ rate: 1.8, factors: {} }, { rate: 2.2, factors: {} }] }))).toBeUndefined()
    expect(sessionShare(20, rows, cal({ halves: [{ rate: 1.85, factors: {} }, { rate: 2.15, factors: {} }] }))).toEqual({ pct: 6 })
  })
  test('own untagged use: the midpoint within the gap limit, hidden beyond it', () => {
    // low 6, high 6.6: 0.6 wide, under the limit of 1 at 6.3
    expect(Math.abs(sessionShare(20, [use('selfT', 150_000), use('selfU', 15_000)], cal())!.pct - 6.3)).toBeLessThan(1e-9)
    // low 6, high 7.2: 1.2 wide
    expect(sessionShare(20, [use('selfT', 150_000), use('selfU', 30_000)], cal())).toBeUndefined()
  })
  test('the figure in both forms: an estimate, under half a point', () => {
    expect(shareFigure({ pct: 1.2 }, 'legend')).toBe('≈1%')
    expect(shareFigure({ pct: 1.2 }, 'words')).toBe('about 1%')
    expect(shareFigure({ pct: 0.4 }, 'legend')).toBe('<1%')
    expect(shareFigure({ pct: 0.4 }, 'words')).toBe('less than 1%')
  })
  test('no priced use of this session in the window: no share', () => {
    expect(sessionShare(5, [use('selfT', 0), use('selfU', 100)], cal())).toBeUndefined()
  })
  test('no line: no use, or a model with no price', () => {
    expect(sessionShare(5, [], cal())).toBeUndefined()
    expect(sessionShare(5, [use('selfT', 100), use('selfT', 50, 'claude-unknown-9')], cal())).toBeUndefined()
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
    // US$ 7 at rate 2: 14 points. The 7-day limit has no fit of its own: no line there.
    const windows = [use('selfT', 350_000, 'claude-opus-5-5', 'five_hour', key), use('selfT', 350_000, 'claude-opus-5-5', 'seven_day', key)]
    const calibration = [cal()]
    const v = buildView({ ...base, windows, calibration }, u, NOW)
    expect(v.limits[0]!.session).toEqual({ pct: 14 })
    expect(v.limits[1]!.session).toBeUndefined()
    expect(buildView({ ...base, windows, calibration, modelsMore: true }, u, NOW).limits[0]!.session).toBeUndefined()
    const old = windows.map(w => ({ ...w, key: '2026-10-16T09:00' }))
    expect(buildView({ ...base, windows: old, calibration }, u, NOW).limits[0]!.session).toBeUndefined()
    const bar = (p?: { segs: { kind: string; share?: number }[] }) => p?.segs.find(x => x.kind === 'bar')?.share
    expect(bar(limitPill(v.limits[0], 2))).toBe(14)
    expect(bar(limitPill(v.limits[1], 2))).toBeUndefined()
    expect(limitPill(v.limits[0], 2)!.title).toContain('This session: about 14% of the limit')
  })
})

describe('band legend', () => {
  const l = { kind: 'five_hour', pct: 46 }
  const legend = (s: { pct: number } | undefined) => limitPill({ ...l, session: s }, 2)!.segs.find(x => x.kind === 'legend') as { s: string } | undefined
  test('figure text: estimate, under half a point; none without a share', () => {
    expect(legend({ pct: 9 })?.s).toBe('≈9%')
    expect(legend({ pct: 0.4 })?.s).toBe('<1%')
    expect(legend(undefined)).toBeUndefined()
  })
  test('the pill widens by the legend', () => {
    const on = limitPill({ ...l, session: { pct: 14 } }, 2)!
    const off = limitPill({ ...l }, 2)!
    expect(pillWidth(on) - pillWidth(off)).toBeGreaterThan(9 + 3 + 5)
    expect(bandText([on])).toContain('■≈14%')
  })
})

describe('band segment', () => {
  const l = { kind: 'seven_day', pct: 30 }
  test('no segment without a real share; the title names it', () => {
    expect(limitPill({ ...l }, 2)!.segs.some(x => x.kind === 'legend')).toBe(false)
    expect(limitPill({ ...l, session: { pct: 3 } }, 2)!.title).toContain('about 3%')
  })
})

describe('share sentence', () => {
  test('reads as a percent of the named limit', () => {
    expect(shareSentence({ pct: 8.6 }, '7-day')).toBe('This session used about 9% of the 7-day limit.')
    expect(shareSentence({ pct: 0.2 }, 'Fable 7-day')).toBe('This session used less than 1% of the Fable 7-day limit.')
  })
})
