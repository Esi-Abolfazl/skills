import { describe, expect, mock, test } from 'claude-code/testing'

import { MODELS_SH, SPANS_AWK, WINDOW_AWK } from '../hooks/models'
import { brighter, meterColor } from '../hooks/pills'
import { bandRows, cardX } from './drawn'

const NOW = Date.parse('2026-10-16T12:00:00Z')
const BAND = { component: 'AbovePrompt', props: { hasSurvey: false, isWorking: false, maxRows: 6, bodyColumns: 200, scroll: { offset: 0, bodyRows: 6 } } } as const
const PANE = { component: 'Pane', requestId: 'usage-band', props: { title: 'Usage details', isFocused: true, bodyColumns: 80, placement: 'dock' } } as const

const engine = (on: (...a: never[]) => void) => {
  const o = on as unknown as (ev: string, fn: (...a: never[]) => unknown) => void
  o('session.usage', () => ({ value: { startedAt: NOW, context: { tokens: 1000, window: 10_000, percent: 10 }, rateLimits: [], cost: { usd: 1 } } }))
  o('clock.now', () => ({ value: NOW }))
}

describe('tests pill', () => {
  test('a Bash test run sets it, a later code edit stales it, a non-test command leaves it', async ($, on) => {
    engine(on as never)
    let out: { isError: boolean; text: string; task?: string } = { isError: false, text: ' 12 pass\n 0 fail\n' }
    // As core answers: the tool's record, the text the model reads, isError on a failure.
    on('tool.call', () => ({ result: { stdout: out.text, stderr: '', interrupted: false, backgroundTaskId: out.task }, text: out.text, ...(out.isError ? { isError: true } : {}) }) as never)

    const text = async () => {
      const ui = await $.ui.mount({ plugin: 'usage-band', surface: 'terminal', ...BAND } as never)
      await ui.resize({ columns: 200, rows: 4, in: 'band' } as never)
      const t = bandRows(await ui.drawn({ in: 'band' } as never)).join('\n')
      await ui.unmount()
      return t
    }

    await $.tool.call({ tool: 'Bash', command: 'ls tests' } as never)
    expect(await text()).not.toContain('tests')

    out = { isError: false, text: 'Command running in background', task: 'b1' }
    await $.tool.call({ tool: 'Bash', command: 'pnpm test' } as never)
    expect(await text()).not.toContain('tests')

    out = { isError: false, text: ' 12 pass\n 0 fail\n' }
    await $.tool.call({ tool: 'Bash', command: 'pnpm test' } as never)
    expect(await text()).toMatch(/✓ tests[^\n]*\n[^\n]*12 passed/)

    out = { isError: false, text: 'ok' }
    await $.tool.call({ tool: 'Edit', file_path: '/p/a.ts', old_string: 'a', new_string: 'b' } as never)
    expect(await text()).toMatch(/○ tests[^\n]*\n[^\n]*stale/)

    out = { isError: true, text: 'Tests: 2 failed, 10 passed' }
    await $.tool.call({ tool: 'Bash', command: 'vitest run' } as never)
    expect(await text()).toMatch(/✗ tests[^\n]*\n[^\n]*2 failed/)
  })
})

describe('click', () => {
  test('a click on the ctx card opens the pane with Context first', async ($, on) => {
    engine(on as never)
    const opened: string[] = []
    on('ui.open', (_$, e) => (opened.push((e as { id: string }).id), { value: { isPlaced: true } }) as never)

    // A section opened earlier closes: the clicked card's is the only one open.
    await $.ui.mount({ plugin: 'usage-band', surface: 'desktop', ...PANE } as never).then(async p => {
      await p.resize({ columns: 60, rows: 1, in: 'open-tokens' } as never)
      await p.pointer({ type: 'up', x: 5, y: 0, button: 'left', in: 'open-tokens' } as never)
      await p.unmount()
    })

    // Desktop: one strip per card row; the strip that gets the click is the row, the column is x.
    const band = await $.ui.mount({ plugin: 'usage-band', surface: 'desktop', ...BAND } as never)
    const strips = (await band.findAll({ type: 'Client' } as never)) as unknown as { key: string; props: { props: { boxes: { x: number; w: number; tone: string }[]; width: number } } }[]
    expect(strips.length).toBe(2)
    const top = strips.find(c => c.props.props.boxes.some(b => b.tone === 'ctx'))!
    const { boxes, width } = top.props.props
    const ctx = boxes.find(b => b.tone === 'ctx')!
    const cols = 94
    await band.resize({ columns: cols, rows: 1, in: top.key } as never)
    const x = Math.floor(((ctx.x + ctx.w / 2) / width) * cols)
    await band.pointer({ type: 'down', x, y: 0, button: 'left', in: top.key } as never)
    await band.pointer({ type: 'up', x, y: 0, button: 'left', in: top.key } as never)
    expect(opened).toEqual(['usage-band'])
    await band.unmount()

    // Terminal: a click on the ctx chip does the same.
    const term = await $.ui.mount({ plugin: 'usage-band', surface: 'terminal', ...BAND } as never)
    await term.resize({ columns: 200, rows: 4, in: 'band' } as never)
    const tx = cardX(await term.drawn({ in: 'band' } as never), 0, 'ctx')
    expect(tx).toBeGreaterThan(0)
    await term.pointer({ type: 'up', x: tx, y: 0, button: 'left', in: 'band' } as never)
    expect(opened).toEqual(['usage-band', 'usage-band'])
    await term.unmount()

    // The clicked card's section is drawn open; the others show their header only.
    const pane = await $.ui.mount({ plugin: 'usage-band', surface: 'desktop', ...PANE } as never)
    expect(await pane.find({ type: 'Text', text: /% used$/ } as never)).toBeDefined()
    expect(await pane.find({ type: 'Text', text: /^Cache reads/ } as never)).toBeUndefined()
    await pane.unmount()
  })
})

describe('details', () => {
  test('the pane draws every section', async ($, on) => {
    engine(on as never)
    for (const surface of ['terminal', 'desktop'] as const) {
      const pane = await $.ui.mount({ plugin: 'usage-band', surface, ...PANE } as never)
      const titles = ((await pane.findAll({ type: 'Client' } as never)) as unknown as { props: { props: { title: string } } }[]).map(c => c.props.props.title)
      expect(titles).toEqual(['Context', 'Limits', 'Tokens', 'Cost', 'Models', 'Turns', 'Tests'])
      await pane.unmount()
    }
  })
  test('every pane bar says what it shows and fits the slot (alt text, no fixed width)', async ($, on) => {
    on('session.usage', () => ({ value: { startedAt: NOW, context: { tokens: 1000, window: 10_000, percent: 10 }, cost: { usd: 1 },
      rateLimits: [
        { kind: 'five_hour', percentUsed: 20, resetsAt: new Date(NOW + 9_600_000).toISOString() },
        { kind: 'seven_day', percentUsed: 80, resetsAt: new Date(NOW + 300_000_000).toISOString() },
      ] } }) as never)
    on('clock.now', () => ({ value: NOW }) as never)
    const p = await $.ui.mount({ plugin: 'usage-band', surface: 'desktop', ...PANE } as never)
    await p.resize({ columns: 60, rows: 1, in: 'open-limits' } as never)
    await p.pointer({ type: 'up', x: 55, y: 0, button: 'left', in: 'open-limits' } as never)
    await p.unmount()
    const q = await $.ui.mount({ plugin: 'usage-band', surface: 'desktop', ...PANE } as never)
    const bars = (await q.findAll({ type: 'Svg' } as never)) as unknown as { props: { alt: string; width?: number } }[]
    expect(bars.map(b => b.props.alt)).toEqual(['Context 10% used', '5-hour 20% used', '7-day 80% used'])
    for (const b of bars) expect(b.props.width).toBeUndefined()
    await q.unmount()
  })
  test('the Limits bars draw no session segment and no sentence without a real share', async ($, on) => {
    on('session.usage', () => ({ value: { startedAt: NOW, context: { tokens: 1000, window: 10_000, percent: 10 }, cost: { usd: 1 },
      rateLimits: [
        { kind: 'five_hour', percentUsed: 10, resetsAt: new Date(NOW + 9_600_000).toISOString() },
        { kind: 'seven_day', percentUsed: 80, resetsAt: new Date(NOW + 300_000_000).toISOString() },
      ] } }) as never)
    on('clock.now', () => ({ value: NOW }) as never)
    const p = await $.ui.mount({ plugin: 'usage-band', surface: 'desktop', ...PANE } as never)
    await p.resize({ columns: 60, rows: 1, in: 'open-limits' } as never)
    await p.pointer({ type: 'up', x: 55, y: 0, button: 'left', in: 'open-limits' } as never)
    await p.unmount()
    const q = await $.ui.mount({ plugin: 'usage-band', surface: 'desktop', ...PANE } as never)
    const src = ((await q.findAll({ type: 'Svg' } as never)) as unknown as { props: { alt: string; source: string } }[]).filter(b => /used$/.test(b.props.alt) && !b.props.alt.startsWith('Context')).map(b => b.props.source)
    expect(src.length).toBe(2)
    for (const x of src) expect(x).not.toContain(brighter(meterColor(80)))
    expect(await q.find({ type: 'Text', text: /This session used/ } as never)).toBeUndefined()
    await q.unmount()
  })
  test('a header opens and closes its section', async ($, on) => {
    engine(on as never)
    // Anywhere on the header row, not only its title: the row is a Client that posts the toggle.
    type Pane = { resize: (a: never) => Promise<void>; pointer: (a: never) => Promise<void> }
    const click = async (pane: Pane) => {
      await pane.resize({ columns: 60, rows: 1, in: 'open-tokens' } as never)
      await pane.pointer({ type: 'up', x: 55, y: 0, button: 'left', in: 'open-tokens' } as never)
    }
    const lines = async () => {
      const pane = await $.ui.mount({ plugin: 'usage-band', surface: 'desktop', ...PANE } as never)
      const found = (await pane.find({ type: 'Text', text: /^Cache reads/ } as never)) !== undefined
      return { pane, found }
    }
    let { pane, found } = await lines()
    expect(found).toBe(false)
    await click(pane)
    await pane.unmount()
    ;({ pane, found } = await lines())
    expect(found).toBe(true)
    await click(pane)
    await pane.unmount()
    ;({ pane, found } = await lines())
    expect(found).toBe(false)
    await pane.unmount()
  })
})

describe('extra weekly limits', () => {
  test('the details pane lists them; the band does not', async ($, on) => {
    const at = (ms: number) => new Date(NOW + ms).toISOString()
    on('session.usage', () => ({ value: { startedAt: NOW, context: { tokens: 1000, window: 10_000, percent: 10 }, cost: { usd: 1 }, rateLimits: [
      { kind: 'five_hour', percentUsed: 20, resetsAt: at(3_600_000) },
      { kind: 'seven_day', percentUsed: 41, resetsAt: at(86_400_000) },
      { kind: 'seven_day_fable', percentUsed: 12, resetsAt: at(7_200_000), ofWeekly: 6 },
    ] } }) as never)
    on('clock.now', () => ({ value: NOW }))
    const band = await $.ui.mount({ plugin: 'usage-band', surface: 'terminal', ...BAND } as never)
    await band.resize({ columns: 200, rows: 4, in: 'band' } as never)
    expect(bandRows(await band.drawn({ in: 'band' } as never)).join('\n')).not.toContain('Fable')
    await band.unmount()
    const pane = await $.ui.mount({ plugin: 'usage-band', surface: 'desktop', ...PANE } as never)
    const cards = (await pane.findAll({ type: 'Client' } as never)) as unknown as { props: { props: { id: string; summary: string } } }[]
    expect(cards.find(c => c.props.props.id === 'limits')?.props.props.summary).toBe('5h 20% · Fable 7d 12% · 7d 41%')
    // Open the Limits card, then read its 7-day breakdown on a fresh mount.
    await (pane as any).resize({ columns: 60, rows: 1, in: 'open-limits' })
    await (pane as any).pointer({ type: 'up', x: 55, y: 0, button: 'left', in: 'open-limits' })
    await pane.unmount()
    const open = await $.ui.mount({ plugin: 'usage-band', surface: 'desktop', ...PANE } as never)
    expect(await open.find({ type: 'Text', text: /^Fable 6% and other models 35%\.$/ } as never)).toBeDefined()
    await open.unmount()
  })
})

// The share on its real data path: only process I/O, the engine's usage and the clock are mocked. The scan timer runs
// the scan, the scan runs the window and spans queries, their output reaches the band and the pane.
describe('session share, scan to screen', () => {
  const done = { exitCode: 0, stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
  const MODEL = 'claude-opus-5-5'
  const W = (kind: string, cls: string, output: number) => `W ${kind} ${cls} ${MODEL} 0 ${output} 0 0\n`
  // n 20-minute pairs of a kind, each a rise of 6 points over US$ 3 of this Mac's tagged use: rate 2.
  const P = (kind: string, n: number) =>
    Array.from({ length: n }, (_, i) => {
      const [t0, t1] = [i, i + 1].map(j => new Date(NOW - 10 * 3_600_000 + j * 1_200_000).toISOString().slice(0, 19))
      return `P ${kind} k ${t0} ${t1} 6\nU ${kind} k ${t0} T ${MODEL} 0 150000 0 0 0\n`
    }).join('')
  const SPANS = P('five_hour', 10) + P('seven_day', 10)
  const run = async ($: Parameters<Parameters<typeof test>[1]>[0], on: Parameters<Parameters<typeof test>[1]>[1], extra: string, scanExit = 0, spans = SPANS) => {
    const clock = mock.clock(on as never, { now: NOW })
    const o = on as unknown as (ev: string, fn: (...a: never[]) => unknown) => void
    const argvs: string[][] = []
    o('session.usage', () => ({ value: { startedAt: NOW, context: { tokens: 1000, window: 10_000, percent: 10 }, cost: { usd: 1 }, rateLimits: [
      { kind: 'five_hour', percentUsed: 14, resetsAt: new Date(NOW + 2 * 3_600_000 + 400).toISOString() },
      { kind: 'seven_day', percentUsed: 30, resetsAt: new Date(NOW + 50 * 3_600_000 + 400).toISOString() },
    ] } }))
    o('session.turns', () => ({ value: 1 }))
    o('session.id', () => ({ value: 'S' }))
    o('command.register', () => ({ value: undefined }))
    o('session.start', ((_$: unknown, e: unknown) => e) as never)
    o('env.get', ((_$: unknown, e: { name: string }) => ({ value: e.name === 'CLAUDE_CODE_ACCOUNT_UUID' ? 'A' : e.name === 'HOME' ? '/home/me' : undefined })) as never)
    o('process.run', ((_$: unknown, e: { argv: string[] }) => {
      argvs.push([...e.argv])
      // At rate 2: US$ 7 is 14 points of the 5-hour limit, US$ 5 is 10 points of the 7-day limit
      const out = e.argv.includes(WINDOW_AWK) ? W('five_hour', 'selfT', 350_000) + W('seven_day', 'selfT', 250_000) + extra : e.argv.includes(SPANS_AWK) ? spans : ''
      return { value: { ...done, exitCode: e.argv[2] === MODELS_SH ? scanExit : 0, stdout: e.argv[2] === MODELS_SH ? '' : out } }
    }) as never)
    await $.session.start({ cwd: '/p', surface: 'desktop', isInteractive: true } as never)
    await clock.advance(1)
    for (let i = 0; i < 100 && !argvs.some(a => a.includes(WINDOW_AWK)); i++) await new Promise(r => setTimeout(r, 5))
    await new Promise(r => setTimeout(r, 50))
    // Open the Limits card, then read it on a fresh mount.
    const p = await $.ui.mount({ plugin: 'usage-band', surface: 'desktop', ...PANE } as never)
    await p.resize({ columns: 60, rows: 1, in: 'open-limits' } as never)
    await p.pointer({ type: 'up', x: 55, y: 0, button: 'left', in: 'open-limits' } as never)
    await p.unmount()
    return argvs
  }
  const sources = async ($: Parameters<Parameters<typeof test>[1]>[0]) => {
    const pane = await $.ui.mount({ plugin: 'usage-band', surface: 'desktop', ...PANE } as never)
    const bars = (await pane.findAll({ type: 'Svg' } as never)) as unknown as { props: { alt: string; source: string } }[]
    const sentence = async (re: RegExp) => (await pane.find({ type: 'Text', text: re } as never)) !== undefined
    const any = await pane.find({ type: 'Text', text: /^This session used/ } as never)
    const five = await sentence(/^This session used about 14% of the 5-hour limit\.$/)
    const seven = await sentence(/^This session used about 10% of the 7-day limit\.$/)
    const bar5 = bars.find(b => b.props.alt === '5-hour 14% used')?.props.source ?? ''
    await pane.unmount()
    const band = await $.ui.mount({ plugin: 'usage-band', surface: 'desktop', ...BAND } as never)
    const drawn = ((await band.findAll({ type: 'Svg' } as never)) as unknown as { props: { source: string } }[]).map(b => b.props.source).join('')
    await band.unmount()
    return { any, five, seven, bar5, drawn }
  }

  test('the scan timer feeds the window query; the band and the pane show the share', async ($, on) => {
    const argvs = await run($, on, '')
    const q = argvs.find(a => a.includes(WINDOW_AWK))!
    expect(q.slice(0, 3)).toEqual(['env', 'LC_ALL=C', 'awk'])
    expect(q).toContain('SID=S')
    expect(q).toContain('ACC=A')
    expect(q).toContain('UPTO=2026-10-16T12:00:00')
    expect(q).toContain('BEATS=/home/me/.claude/usage-band/models/beats')
    expect(q).toContain('BEATS1=/home/me/.claude/usage-band/models/beats.1')
    expect(q).toContain('LIM=five_hour,2026-10-16T09:00:00,,2026-10-16T14:00;seven_day,2026-10-11T14:00:00,,2026-10-18T14:00')
    const f = argvs.find(a => a.includes(SPANS_AWK))!
    expect(f.slice(0, 3)).toEqual(['env', 'LC_ALL=C', 'awk'])
    expect(f).toContain('ACC=A')
    expect(f).toContain('FROM=2026-10-09T12:00:00')
    expect(f).toContain('UPTO=2026-10-16T12:00:00')
    expect(f).toContain('READS=/home/me/.claude/usage-band/models/readings')
    expect(f).toContain('READS1=/home/me/.claude/usage-band/models/readings.1')
    const x = await sources($)
    expect(x.five).toBe(true)
    expect(x.seven).toBe(true)
    expect(x.bar5).toContain(`fill="${brighter(meterColor(14))}"`)
    expect(x.drawn).toContain('class="share"')
    expect(x.drawn).toMatch(/class="t" style="fill:#[0-9a-f]{6}" x="[\d.]+" y="[\d.]+">≈14%</)
  })

  test('too few 5-hour spans for a confident rate: no share, on the 7-day limit either (its rate comes from the 5-hour one)', async ($, on) => {
    await run($, on, '', 0, P('five_hour', 7) + P('seven_day', 10))
    const x = await sources($)
    expect(x.five).toBe(false)
    expect(x.seven).toBe(false)
    expect(x.drawn).not.toMatch(/class="t" style="fill:#[0-9a-f]{6}" x="[\d.]+" y="[\d.]+">≈14%</)
  })

  test('a scan that another run locked out (exit 3) runs no window query', async ($, on) => {
    const argvs = await run($, on, '', 3)
    expect(argvs.some(a => a[2] === MODELS_SH)).toBe(true)
    expect(argvs.some(a => a.includes(WINDOW_AWK))).toBe(false)
  })
})
