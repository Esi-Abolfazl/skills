import { describe, expect, mock, test } from 'claude-code/testing'

import type { ModelRow } from '../types'
import { APPEND_SH, MODELS_QUERY_AWK, hourOf, parseQuery, windowStarts } from '../hooks/models'
import { costOf, stale } from '../hooks/prices'
import { buildModels } from '../hooks/view'

const row = (model: string, o: Partial<ModelRow> = {}): ModelRow => ({ period: 'week', source: 'all', model, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, sessions: 1, ...o })

describe('models card figures', () => {
  test('a model with a price is costed, one without is n/a and counted', () => {
    expect(Math.round(costOf('claude-opus-5-5', { input: 1e6, output: 1e6, cacheRead: 1e6, cacheWrite: 1e6 })! * 100)).toBe(2920)
    // A 1 hour cache write costs twice the input rate, a 5 minute one 1.25 times.
    expect(costOf('claude-opus-5-6', { input: 0, output: 0, cacheRead: 0, cacheWrite: 1e6, cacheWrite1h: 6e5 })).toBe(6.8)
    expect(costOf('claude-haiku-4-5-20251001', { input: 1e6, output: 0, cacheRead: 0, cacheWrite: 0 })).toBe(1)
    expect(costOf('claude-unknown-9', { input: 1, output: 1, cacheRead: 1, cacheWrite: 1 })).toBeUndefined()
    const m = buildModels([row('claude-opus-5-5', { input: 1e6 }), row('claude-unknown-9', { input: 5e6 }), row('*', { sessions: 3 })], 'week', 'all')!
    expect(m.unpriced).toBe(1)
    expect(m.usd).toBe(4)
    // Share falls back to tokens while a model has no price: it must not read 100 % for the one priced model.
    expect(m.byCost).toBe(false)
    expect(m.lines.map(l => Math.round(l.share))).toEqual([83, 17])
    expect(m.sessions).toBe(3)
  })

  test('share sums to 100 when every model is priced, and the filter picks period and source', () => {
    const rows = [
      row('claude-opus-5-5', { output: 1e6 }),
      row('claude-sonnet-5-5', { output: 1e6 }),
      row('claude-opus-5-5', { period: 'day', output: 5e6 }),
      row('claude-opus-5-5', { source: 'sub', output: 7e6 }),
    ]
    const m = buildModels(rows, 'week', 'all')!
    expect(m.byCost).toBe(true)
    expect(Math.round(m.lines.reduce((n, l) => n + l.share, 0))).toBe(100)
    expect(m.lines[0]!.model).toBe('claude-opus-5-5')
    expect(buildModels(rows, 'day', 'all')!.lines[0]!.output).toBe(5e6)
    expect(buildModels(rows, 'week', 'sub')!.lines[0]!.output).toBe(7e6)
    expect(buildModels(rows, 'month', 'all')!.lines).toEqual([])
    expect(buildModels(undefined, 'week', 'all')).toBeUndefined()
  })

  test('windows start at the hour holding now minus the span', () => {
    const now = Date.parse('2026-11-10T12:30:00Z')
    expect(windowStarts(now)).toEqual({ D: '2026-11-09T12', W: '2026-11-03T12', M: '2026-10-11T12' })
    expect(hourOf(now)).toBe('2026-11-10T12')
  })

  test('the query output is read, junk lines dropped', () => {
    const rows = parseQuery('S week all claude-opus-5-5 1 2 3 4 5\nS bogus all x 1 2 3 4 5\nnoise\n')
    expect(rows).toEqual([{ period: 'week', source: 'all', model: 'claude-opus-5-5', input: 1, output: 2, cacheRead: 3, cacheWrite: 4, sessions: 5 }])
  })

  test('price parity: warns past 15 % and $0.50, not for small sums or small gaps', () => {
    expect(stale(10, 12)).toBe(true)
    expect(stale(10, 10.4)).toBe(false)
    expect(stale(0.1, 0.4)).toBe(false)
  })
})

const NOW = Date.parse('2026-11-10T12:00:00Z')
const PANE = (bodyColumns: number) => ({ component: 'Pane', requestId: 'usage-band', props: { title: 'Usage details', isFocused: true, bodyColumns, placement: 'dock' } }) as const
const QUERY = [
  'S week all claude-opus-5-5 0 1000000 0 0 4',
  'S week all * 0 1000000 0 0 4',
  'S day all claude-opus-5-5 0 3000000 0 0 1',
  'S day all * 0 3000000 0 0 1',
].join('\n')

describe('models card in the pane', () => {
  test('a timer scan fills it: models with an estimate, a period button changes the figures', async ($, on) => {
    const o = on as unknown as (ev: string, fn: (...a: never[]) => unknown) => void
    const clock = mock.clock(on as never, { now: NOW })
    const done = { exitCode: 0, stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
    o('env.get', ((_$: unknown, e: { name: string }) => ({ value: e.name === 'HOME' ? '/home/me' : undefined })) as never)
    o('session.id', () => ({ value: 'abc' }))
    o('session.turns', () => ({ value: 0 }))
    o('command.register', () => ({ value: undefined }))
    o('session.start', ((_$: unknown, e: unknown) => e) as never)
    o('session.usage', () => ({ value: { startedAt: NOW, context: { tokens: 1000, window: 10_000, percent: 10 }, rateLimits: [], cost: { usd: 1 } } }))
    o('process.run', ((_$: unknown, e: { argv: string[] }) => ({ value: { ...done, stdout: e.argv.includes(MODELS_QUERY_AWK) ? QUERY : '' } })) as never)

    await $.session.start({ cwd: '/p', surface: 'terminal', isInteractive: true } as never)
    await clock.advance(10)
    // Wide first; the choices are kept, so the narrow pane that follows starts on Day with the card open.
    for (const columns of [120, 40]) {
      const pane = await $.ui.mount({ plugin: 'usage-band', surface: 'desktop', ...PANE(columns) } as never)
      const header = async () => {
        const all = (await pane.findAll({ type: 'Client' } as never)) as unknown as { props: { props: { id: string; summary: string } } }[]
        return all.find(c => c.props.props.id === 'models')!.props.props.summary
      }
      const first = columns === 120
      expect(await header()).toBe(first ? 'Week · $20.00' : 'Day · $60.00')
      if (!first) {
        expect(await pane.find({ type: 'Text', text: /\$60\.00 estimate/ } as never)).toBeDefined()
        await pane.unmount()
        continue
      }
      // A click on the header opens the card; then the figures, and the period buttons, are drawn.
      await pane.resize({ columns, rows: 1, in: 'open-models' } as never)
      await pane.pointer({ type: 'up', x: columns - 5, y: 0, button: 'left', in: 'open-models' } as never)
      expect(await pane.find({ type: 'Text', text: /\$20\.00 estimate/ } as never)).toBeDefined()
      expect(await pane.find({ type: 'Text', text: /4 sessions/ } as never)).toBeDefined()
      expect(await pane.find({ type: 'Text', text: /claude-opus-5-5/ } as never)).toBeDefined()
      // The tabs are Clients that draw the chip; the selected one is the filled one.
      const tabs = (await pane.findAll({ type: 'Client' } as never)) as unknown as { key: string; props: { props: { id: string; active?: boolean } } }[]
      expect(tabs.find(t => t.props.props.id === 'week')!.props.props.active).toBe(true)
      await pane.resize({ columns: 5, rows: 1, in: 'period-day' } as never)
      await pane.pointer({ type: 'up', x: 2, y: 0, button: 'left', in: 'period-day' } as never)
      expect(await pane.find({ type: 'Text', text: /\$60\.00 estimate/ } as never)).toBeDefined()
      expect(await header()).toBe('Day · $60.00')
      await pane.unmount()
    }
  })
})

describe('scan timing', () => {
  test('the models scan runs from a timer, not inside the turn', async ($, on) => {
    const o = on as unknown as (ev: string, fn: (...a: never[]) => unknown) => void
    const clock = mock.clock(on as never, { now: NOW })
    let scanStarted = false
    o('env.get', ((_$: unknown, e: { name: string }) => ({ value: e.name === 'HOME' ? '/home/me' : undefined })) as never)
    o('session.id', () => ({ value: 'abc' }))
    o('session.turns', () => ({ value: 1 }))
    o('session.usage', () => ({ value: { startedAt: NOW, context: { tokens: 1, window: 10, percent: 0 }, rateLimits: [], cost: { usd: 1 } } }))
    o('turn.complete', () => ({ text: '' }))
    // The models scan never answers; every other command does.
    o('process.run', ((_$: unknown, e: { argv: string[] }) => {
      if (e.argv[0] === '/bin/sh' && String(e.argv[2]).includes('mkdir "$lock"')) {
        scanStarted = true
        return new Promise(() => undefined)
      }
      return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }) as never)
    await $.turn.complete({ answer: '', durationMs: 0, isAborted: false, turnId: 't', reason: 'answer' } as never)
    await clock.advance(10)
    expect(scanStarted).toBe(true)
  })
})

describe('heartbeats', () => {
  // Far from the other tests' clocks: the activity time is the module's own and outlives a test.
  const T0 = Date.parse('2027-06-01T12:00:00Z')
  const BEATS = '/home/me/.claude/usage-band/models/beats'
  const setup = (on: unknown, account?: string) => {
    const o = on as unknown as (ev: string, fn: (...a: never[]) => unknown) => void
    const clock = mock.clock(on as never, { now: T0 })
    const lines: string[] = []
    o('env.get', ((_$: unknown, e: { name: string }) => ({ value: e.name === 'HOME' ? '/home/me' : e.name === 'CLAUDE_CODE_ACCOUNT_UUID' ? account : undefined })) as never)
    o('session.id', () => ({ value: 'abc' }))
    o('session.turns', () => ({ value: 1 }))
    o('command.register', () => ({ value: undefined }))
    o('session.start', ((_$: unknown, e: unknown) => e) as never)
    o('session.usage', () => ({ value: { startedAt: T0, context: { tokens: 1, window: 10, percent: 0 }, rateLimits: [], cost: { usd: 1 } } }))
    o('turn.start', ((_$: unknown, e: { turnId: string }) => ({ turnId: e.turnId })) as never)
    o('turn.complete', () => ({ text: '' }))
    o('tool.call', () => ({ result: { stdout: '', stderr: '', interrupted: false }, text: '' }) as never)
    o('process.run', ((_$: unknown, e: { argv: string[] }) => {
      if (e.argv[0] === '/bin/sh' && e.argv[2] === APPEND_SH && e.argv[4] === BEATS) lines.push(e.argv[5]!)
      return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }) as never)
    return { clock, lines, o }
  }
  const at = (ms: number) => new Date(ms).toISOString().slice(0, 19)

  test('idle: no beat at start or on the timer', async ($, on) => {
    const { clock, lines } = setup(on)
    await $.session.start({ cwd: '/p', surface: 'terminal', isInteractive: true } as never)
    await clock.advance(5 * 60_000)
    expect(lines).toEqual([])
  })

  test('a beat at turn.start and turn.complete, main and subagent; no account id writes default', async ($, on) => {
    const { lines } = setup(on)
    await $.turn.start({ text: 'go', turnId: 't1' } as never)
    await $.turn.complete({ answer: '', durationMs: 5000, isAborted: false, turnId: 't2', reason: 'answer', agentId: 'agent-1' } as never)
    await $.turn.complete({ answer: '', durationMs: 60_000, isAborted: false, turnId: 't1', reason: 'answer' } as never)
    expect(lines).toEqual([`abc default ${at(T0)}`, `abc default ${at(T0)}`, `abc default ${at(T0)}`])
  })

  test('the timer beats every minute while activity is within 2 minutes, then stops; a subagent tool call is activity', async ($, on) => {
    const { clock, lines } = setup(on, 'acc-1')
    await $.session.start({ cwd: '/p', surface: 'terminal', isInteractive: true } as never)
    await clock.advance(10 * 60_000)
    expect(lines).toEqual([])
    const t = clock.now()
    await $.tool.call({ tool: 'Bash', command: 'ls', agentId: 'agent-1' } as never)
    await clock.advance(4 * 60_000)
    // The timer's phase: the beats fall within 2 minutes after the call, never after.
    expect(lines.length).toBe(2)
    for (const l of lines) {
      const [sid, acc, time] = l.split(' ')
      expect(sid).toBe('abc')
      expect(acc).toBe('acc-1')
      const ms = Date.parse(`${time}Z`) - t
      expect(ms > 0 && ms <= 120_000).toBe(true)
    }
  })

  test('a step still streaming keeps the timer beating; it stops 2 minutes after the step ends', async ($, on) => {
    const { clock, lines, o } = setup(on)
    o('turn.step', async function* (_$: unknown, e: { turnId: string; index: number }) {
      await clock.sleep(5 * 60_000)
      return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage: null }
    } as never)
    await $.session.start({ cwd: '/p', surface: 'terminal', isInteractive: true } as never)
    await clock.advance(10 * 60_000)
    expect(lines).toEqual([])
    const stream = $.turn.step({ turnId: 't', index: 0, model: 'claude-opus-5-5', messageCount: 1, agentId: 'agent-1' } as never)
    const drained = (async () => { for await (const _ of stream) void _ })()
    await clock.advance(5 * 60_000)
    await drained
    // Five minutes of a streaming step: a beat each minute, past the 2-minute idle bound.
    expect(lines.length).toBeGreaterThan(3)
    const during = lines.length
    await clock.advance(10 * 60_000)
    expect(lines.length - during).toBeLessThan(3)
    const after = lines.length
    await clock.advance(5 * 60_000)
    expect(lines.length).toBe(after)
  })

  test('a step that never closes stops counting 15 minutes after it opened', async ($, on) => {
    const { clock, lines, o } = setup(on)
    o('turn.step', async function* (_$: unknown, e: { turnId: string; index: number }) {
      await clock.sleep(24 * 60 * 60_000)
      return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage: null }
    } as never)
    await $.session.start({ cwd: '/p', surface: 'terminal', isInteractive: true } as never)
    void (async () => { for await (const _ of $.turn.step({ turnId: 't', index: 0, model: 'claude-opus-5-5', messageCount: 1 } as never)) void _ })()
    await clock.advance(20 * 60_000)
    const at20 = lines.length
    expect(at20).toBeGreaterThan(10)
    await clock.advance(10 * 60_000)
    expect(lines.length).toBe(at20)
  })
})

describe('readings log', () => {
  const T0 = Date.parse('2027-08-01T12:00:00Z')
  const READS = '/home/me/.claude/usage-band/models/readings'
  test('the first reading of a window and each changed percent are appended; an unchanged poll writes nothing', async ($, on) => {
    const o = on as unknown as (ev: string, fn: (...a: never[]) => unknown) => void
    const clock = mock.clock(on as never, { now: T0 })
    const lines: string[] = []
    let five = { utilization: 0, resets_at: '2027-08-01T15:00:00.412Z' }
    o('env.get', ((_$: unknown, e: { name: string }) => ({ value: e.name === 'HOME' ? '/home/me' : e.name === 'CLAUDE_CODE_ACCOUNT_UUID' ? 'acc-r' : undefined })) as never)
    o('session.id', () => ({ value: 'abc' }))
    o('session.turns', () => ({ value: 1 }))
    o('command.register', () => ({ value: undefined }))
    o('session.start', ((_$: unknown, e: unknown) => e) as never)
    o('session.usage', () => ({ value: { startedAt: T0, context: { tokens: 1, window: 10, percent: 0 }, rateLimits: [], cost: { usd: 1 } } }))
    o('session.authorize', () => ({ value: { handle: 'h', kind: 'bearer' } }))
    o('http.fetch', ((_$: unknown, e: { url: string }) => ({
      value: { status: 200, ok: true, headers: {}, text: e.url.endsWith('/usage') ? JSON.stringify({ five_hour: five, seven_day: { utilization: 40, resets_at: '2027-08-05T10:00:00Z' } }) : '{}' },
    })) as never)
    o('process.run', ((_$: unknown, e: { argv: string[] }) => {
      if (e.argv[0] === '/bin/sh' && e.argv[2] === APPEND_SH && e.argv[4] === READS) lines.push(e.argv[5]!)
      return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }) as never)
    const at = (ms: number) => new Date(ms).toISOString().slice(0, 19)
    await $.session.start({ cwd: '/p', surface: 'terminal', isInteractive: true } as never)
    await clock.advance(1)
    expect(lines).toEqual([`acc-r five_hour 2027-08-01T15:00 ${at(T0 + 1)} 0`, `acc-r seven_day 2027-08-05T10:00 ${at(T0 + 1)} 40`])
    await clock.advance(60_000)
    expect(lines.length).toBe(2)
    five = { ...five, utilization: 3, resets_at: '2027-08-01T15:00:00.9Z' }
    await clock.advance(60_000)
    expect(lines.slice(2)).toEqual([`acc-r five_hour 2027-08-01T15:00 ${at(T0 + 120_001)} 3`])
    await clock.advance(60_000)
    expect(lines.length).toBe(3)
    five = { utilization: 3, resets_at: '2027-08-01T20:00:00Z' }
    await clock.advance(60_000)
    expect(lines.slice(3)).toEqual([`acc-r five_hour 2027-08-01T20:00 ${at(T0 + 240_001)} 3`])
  })
})
