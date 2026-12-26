import { describe, expect, test } from 'claude-code/testing'

import { bandRows } from './drawn'

const BAND = { component: 'AbovePrompt', props: { hasSurvey: false, isWorking: false, maxRows: 6, bodyColumns: 200, scroll: { offset: 0, bodyRows: 6 } } } as const
const NOW = Date.parse('2026-10-16T12:00:00Z')
const SHARED = '/home/me/.claude/usage-band/limits.json'
const FILE = '/home/me/.claude/usage-band/limits/acc-1.json'
const env = (_$: unknown, e: { name: string }) => ({ value: e.name === 'HOME' ? '/home/me' : e.name === 'CLAUDE_CODE_ACCOUNT_UUID' ? 'acc-1' : undefined })
const WEEK = { kind: 'seven_day', percentUsed: 41, resetsAt: '2026-10-18T12:00:00Z' }

describe('kept limits', () => {
  test('a turn keeps a changed reading once; a new session draws it, skipping entries not in shape', async ($, on) => {
    let file = ''
    let writes = 0
    let rateLimits: unknown[] = [WEEK]
    on('env.get', env)
    on('session.id', () => ({ value: 'abc' }))
    on('session.turns', () => ({ value: 0 }))
    on('process.run', (_$, e) => {
      const a = e.argv
      if (a[0] === 'cat' && a[1] === FILE) return { value: { exitCode: file ? 0 : 1, stdout: file, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
      if (a[0] === '/bin/sh' && a[4] === FILE) (writes++, (file = String(a[5])))
      return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    })
    on('session.usage', () => ({ value: { startedAt: NOW, context: { tokens: 0, window: 1_000_000, percent: 0 }, rateLimits, cost: { usd: 1 } } }))
    on('clock.now', () => ({ value: NOW }))
    on('turn.complete', () => ({ text: '' }))
    on('session.start', (_$, e) => e)
    on('clock.every', () => ({ value: undefined }))
    on('command.register', () => ({ value: undefined }))
    const turn = { answer: '', durationMs: 0, isAborted: false, turnId: 't', reason: 'answer' } as const

    await $.turn.complete(turn)
    await $.turn.complete(turn)
    expect(writes).toBe(1)
    expect(JSON.parse(file)).toEqual({ at: NOW, limits: [WEEK] })

    // A file from another version or a broken write: the bad entries drop, the good one still draws.
    file = JSON.stringify({ at: 1, limits: [null, { kind: 'five_hour', percentUsed: '9' }, WEEK] })
    rateLimits = []
    await $.session.start({ cwd: '/p', surface: 'terminal', isInteractive: true } as never)
    const ui = await $.ui.mount({ plugin: 'usage-band', surface: 'terminal', ...BAND } as never)
    await ui.resize({ columns: 200, rows: 4, in: 'band' } as never)
    const text = bandRows(await ui.drawn({ in: 'band' } as never)).join('\n')
    expect(text).toContain('41%')
    expect(text).not.toContain('5h')
  })

  test('an engine-only reading keeps the per-model windows until they reset; the write is atomic', async ($, on) => {
    let file = ''
    let script = ''
    let rateLimits: unknown[] = []
    const FABLE = { kind: 'seven_day_fable', label: 'Fable', percentUsed: 21, resetsAt: '2026-10-18T12:00:00Z' }
    const GONE = { kind: 'seven_day_old', percentUsed: 5, resetsAt: '2026-10-10T12:00:00Z' }
    on('env.get', env)
    on('session.id', () => ({ value: 'abc' }))
    on('session.turns', () => ({ value: 0 }))
    on('process.run', (_$, e) => {
      const a = e.argv
      if (a[0] === '/bin/sh' && a[4] === FILE) (script = String(a[2]), (file = String(a[5])))
      return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    })
    on('session.usage', () => ({ value: { startedAt: NOW, context: { tokens: 0, window: 1_000_000, percent: 0 }, rateLimits, cost: { usd: 1 } } }))
    let now = NOW
    on('clock.now', () => ({ value: now }))
    on('turn.complete', () => ({ text: '' }))
    const turn = { answer: '', durationMs: 0, isAborted: false, turnId: 't', reason: 'answer' } as const

    rateLimits = [WEEK, FABLE, GONE]
    await $.turn.complete(turn)
    expect(script).toContain('"$1.tmp" && mv "$1.tmp" "$1"')
    rateLimits = [{ ...WEEK, percentUsed: 50 }]
    now += 3_600_000
    await $.turn.complete(turn)
    // The Fable row was not read again, so the file is not dated now; and no poll wrote it, so none may adopt it.
    expect(JSON.parse(file).at).toBe(NOW)
    expect(JSON.parse(file).polled).toBeUndefined()
    expect(JSON.parse(file).limits.map((l: { kind: string }) => l.kind)).toEqual(['seven_day', 'seven_day_fable'])
    expect(JSON.parse(file).limits[1].label).toBe('Fable')
  })

  test('the account id of the engine names the file when the variable is unset; with neither, no file is read or written', async ($, on) => {
    const files: string[] = []
    let accountId: string | undefined
    const old = JSON.stringify({ at: 1, limits: [WEEK] })
    on('env.get', (_$, e) => ({ value: e.name === 'HOME' ? '/home/me' : undefined }))
    on('session.identity', () => ({ value: { accountId, isVerified: true } }) as never)
    on('session.id', () => ({ value: 'abc' }))
    on('session.turns', () => ({ value: 0 }))
    on('process.run', (_$, e) => {
      const a = e.argv
      if (String(a[1]).includes('/usage-band/limits') || String(a[4]).includes('/usage-band/limits')) files.push(String(a[0] === 'cat' ? a[1] : a[4]))
      if (a[0] === 'cat') return { value: { exitCode: a[1] === SHARED ? 0 : 1, stdout: a[1] === SHARED ? old : '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
      return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    })
    on('session.usage', () => ({ value: { startedAt: NOW, context: { tokens: 0, window: 1_000_000, percent: 0 }, rateLimits: [WEEK], cost: { usd: 1 } } }))
    on('clock.now', () => ({ value: now }))
    on('turn.complete', () => ({ text: '' }))
    on('session.start', (_$, e) => e)
    on('clock.every', () => ({ value: undefined }))
    on('command.register', () => ({ value: undefined }))
    let now = NOW
    const turn = { answer: '', durationMs: 0, isAborted: false, turnId: 't', reason: 'answer' } as const
    await $.session.start({ cwd: '/p', surface: 'terminal', isInteractive: true } as never)
    await $.turn.complete(turn)
    expect(files).toEqual([])
    accountId = 'acc-1'
    now += 60_000
    await $.turn.complete(turn)
    expect(files).toEqual([FILE])
  })
})
