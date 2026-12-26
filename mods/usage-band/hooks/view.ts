// Every figure the band and the details pane show, worked out once from the stored stats and the
// engine's usage. Pure, so tests can drive it without an engine.
import type { SessionUsage } from 'claude-code'

import type { Calibration, Fit, ModelRow, RateLimit, Stats, Tokens, WindowUse } from '../types'
import { CONFIDENT_SPANS, factorOf, familyOf } from './calibrate'
import { costOf } from './prices'
import { fmtSpan, fmtTokens, level, windowMark, windowSpan } from './pills'
import { isoSec } from './models'
import type { Alert, Column, Pill, Seg } from './pills'

export type Detail = 0 | 1 | 2

// This session's share of a limit, in percent of the limit: always an estimate (hooks/models.ts rule 4).
export type Share = { pct: number }
// stale: the last reading seen, not a live one; its pace is not projected.
// unpriced: models of this session in the window that have no price here, so its share cannot be worked out.
export type Limit = { kind: string; label?: string; pct: number; left?: number; mark?: number; fullIn?: number; alert?: Alert; stale?: boolean; session?: Share; unpriced?: string[] }

const worse = (a?: Alert, b?: Alert): Alert | undefined => (a === 'hot' || b === 'hot' ? 'hot' : a ?? b)

// Pace: usage per elapsed ms, carried forward. Warns only when the window fills before it resets, and only once this much of
// the window has passed: early on a few percent project to anything. Of 78 five-hour windows on one Mac, 10% (30 minutes)
// kept all 4 warnings that came true and cut the false ones from 22 to 8. Lydra's limits.rs holds the same number.
const PACE_FROM = 10
export function readLimit(usage: SessionUsage, kind: string, now: number): Limit | undefined {
  const l = usage.rateLimits.find(r => r.kind === kind)
  if (l === undefined) return undefined
  const left = l.resetsAt ? Date.parse(l.resetsAt) - now : undefined
  const mark = windowMark(kind, l.resetsAt, now)
  const span = windowSpan(kind)
  let fullIn: number | undefined
  if (mark !== undefined && span !== undefined && left !== undefined && mark >= PACE_FROM && l.percentUsed > 0 && l.percentUsed < 100) {
    const msPerPct = (span * (mark / 100)) / l.percentUsed
    const ms = (100 - l.percentUsed) * msPerPct
    if (ms < left) fullIn = Math.round(ms)
  }
  const label = (l as RateLimit).label
  return { kind, ...(label ? { label } : {}), pct: l.percentUsed, left, mark, fullIn, alert: worse(level(l.percentUsed), fullIn !== undefined ? 'warn' : undefined) }
}

export type Context = { used: number; max: number; pct: number; compactAt?: number; compactPct?: number; turnsLeft?: number; growth?: number; alert?: Alert }

// Turns to auto-compact: the context's average rise over the last few turns since the last compaction.
export function readContext(s: Stats, usage: SessionUsage): Context {
  const used = usage.context.tokens ?? 0
  const max = s.maxTokens ?? usage.context.window
  const pct = max > 0 ? (used / max) * 100 : 0
  const compactAt = s.compactAt
  const compactPct = compactAt !== undefined && max > 0 ? (compactAt / max) * 100 : undefined
  const recent = s.scan.log.slice(-Math.max(0, Math.min(s.scan.sinceCompact, s.scan.log.length))).filter(t => t.ctx > 0).slice(-6)
  const growth = recent.length >= 2 ? (recent[recent.length - 1]!.ctx - recent[0]!.ctx) / (recent.length - 1) : undefined
  const turnsLeft = growth !== undefined && growth > 0 && compactAt !== undefined && compactAt > used ? Math.ceil((compactAt - used) / growth) : undefined
  // Nearness to the compaction is what matters; with auto-compact off, nearness to the window.
  const alert = level(compactAt !== undefined && compactAt > 0 ? (used / compactAt) * 100 : pct)
  return { used, max, pct, compactAt, compactPct, turnsLeft, growth, alert }
}

export const cacheRate = (s: Stats) => {
  const t = s.scan.tokens
  const all = t.input + t.cacheRead + t.cacheWrite
  return all > 0 ? (t.cacheRead / all) * 100 : undefined
}

// A reading polled from the account within this long beats the engine's, which only this session's replies move.
const POLLED_FRESH_MS = 180_000
export const polledFresh = (s: Stats, now: number) => s.limitsAt !== undefined && now - s.limitsAt < POLLED_FRESH_MS && (s.lastLimits?.length ?? 0) > 0

// The limits file is shared by every session and version, so an entry not in this shape is dropped.
export const isRateLimit = (l: unknown): l is RateLimit => {
  const r = l as Partial<RateLimit> | null
  return typeof r?.kind === 'string' && typeof r.percentUsed === 'number' && (r.resetsAt === undefined || typeof r.resetsAt === 'string')
}

// A kept reading is good until its window resets; after that its figure means nothing.
export const keptLimits = (kept: RateLimit[], now: number) => kept.filter(l => l.resetsAt === undefined || Date.parse(l.resetsAt) > now)

// The model ids each limit counts: "" for all. A kind not listed (a new per-model window) gets no session line.
// shortcut: claude-mythos-* is left out of Fable until it is known to count there.
const LIMIT_MODELS: Record<string, string> = { five_hour: '', seven_day: '', seven_day_fable: 'claude-fable-' }
// The live value moves by microseconds between readings: the minute is the window's identity.
export const windowKey = (resetsAt: string) => new Date(Math.round(Date.parse(resetsAt) / 60_000) * 60_000).toISOString().slice(0, 16)

// The window query's LIM argument and each kind's key, for the limits that have a reset time and a known model set.
export function windowSpec(limits: RateLimit[]): { lim: string; keys: Record<string, string> } {
  const keys: Record<string, string> = {}
  const parts: string[] = []
  for (const l of limits) {
    const span = windowSpan(l.kind)
    const prefix = LIMIT_MODELS[l.kind]
    if (l.resetsAt === undefined || span === undefined || prefix === undefined || !Number.isFinite(Date.parse(l.resetsAt))) continue
    keys[l.kind] = windowKey(l.resetsAt)
    parts.push(`${l.kind},${isoSec(Date.parse(`${keys[l.kind]}:00Z`) - span)},${prefix},${keys[l.kind]}`)
  }
  return { lim: parts.join(';'), keys }
}

// The spans query's KINDS argument: each limit kind and the model prefix it counts.
export const spanKinds = () => Object.entries(LIMIT_MODELS).map(([k, p]) => `${k},${p}`).join(';')

// The owner's call of 2026-12-11: no gap of 5 points or more is shown as one figure.
export const SHARE_RANGE_MAX = 5
// The widest gap (between the low and high of own untagged use, or between the two time halves' figures) that still shows.
export const gapLimit = (figure: number) => Math.min(SHARE_RANGE_MAX, Math.max(1, 0.15 * figure))
// A family above this part of the session's cost with a factor of 0 hides the share: its weight is unknown, not nothing.
const ZERO_FACTOR_SHARE = 0.05

// One value or none: this session's own rows priced at API rates times the learned rate (hooks/calibrate.ts) and its
// family's factor. Never the bar divided among this Mac's sessions: use from another Mac, the phone or claude.ai is in
// the bar but not in the ledger, so a split would credit it to local sessions. Own untagged rows (selfU) leave a range:
// low counts them as another account's, high as this one's; the midpoint shows while the range is within gapLimit.
// Hidden: no confident rate, the two time halves too far apart, a figure above the bar + 1, a family with a factor of 0,
// an unpriced model, or no own tagged use.
export function sessionShare(pct: number, rows: WindowUse[], cal?: Calibration): Share | undefined {
  if (cal === undefined || cal.kept < CONFIDENT_SPANS) return undefined
  const own: { cls: WindowUse['cls']; family: string; usd: number }[] = []
  for (const r of rows) {
    const usd = costOf(r.model, r)
    if (usd === undefined) return undefined
    own.push({ cls: r.cls, family: familyOf(r.model), usd })
  }
  const total = own.reduce((n, o) => n + o.usd, 0)
  if (!own.some(o => o.cls === 'selfT' && o.usd > 0)) return undefined
  const byFamily = new Map<string, number>()
  for (const o of own) byFamily.set(o.family, (byFamily.get(o.family) ?? 0) + o.usd)
  for (const [family, usd] of byFamily) if (usd > ZERO_FACTOR_SHARE * total && factorOf(cal, family) === 0) return undefined
  const range = (f: Fit) => {
    const at = (cls: WindowUse['cls']) => own.filter(o => o.cls === cls).reduce((n, o) => n + o.usd * f.rate * factorOf(f, o.family), 0)
    const low = at('selfT')
    return { low, high: low + at('selfU') }
  }
  const full = range(cal)
  const figure = (full.low + full.high) / 2
  if (full.high - full.low > gapLimit(figure) || figure > pct + 1) return undefined
  const [a, b] = cal.halves.map(h => {
    const r = range(h)
    return (r.low + r.high) / 2
  })
  return Math.abs(a! - b!) > gapLimit(figure) || Math.abs(figure - (a! + b!) / 2) > gapLimit(figure) ? undefined : { pct: figure }
}

// The one wording of a share's figure. legend (band): "≈9%", "<1%". words (alt text, pane): "about 9%", "less than 1%".
export function shareFigure(s: Share, form: 'legend' | 'words'): string {
  const n = Math.round(s.pct)
  if (s.pct < 0.5) return form === 'legend' ? '<1%' : 'less than 1%'
  return form === 'legend' ? `≈${n}%` : `about ${n}%`
}

// The pane's sentence: "This session used about 14% of the 5-hour limit."
export const shareSentence = (s: Share, limit: string) => `This session used ${shareFigure(s, 'words')} of the ${limit} limit.`
export const unpricedSentence = (models: string[]) => `This session's share is hidden: usage-band has no price for ${models.join(', ')} yet.`

export function limitPill(l: Limit | undefined, detail: Detail): Pill | undefined {
  if (l === undefined) return undefined
  const share = l.session
  const is5h = l.kind === 'five_hour'
  const pct = Math.round(l.pct)
  return {
    tone: is5h ? 'limit5h' : 'limit7d',
    glyph: '',
    alert: l.alert,
    title:
      (l.stale ? 'Last known reading, not a live one. ' : '') +
      `${windowLabel(l.kind, 'long')} limit: ${pct}% used` +
      (l.left !== undefined ? `, resets in ${fmtSpan(l.left)}` : '') +
      (l.fullIn !== undefined ? `. At this pace it is full in ${fmtSpan(l.fullIn)}, before the reset` : '') +
      '. The tick is how far through the window the clock is.' +
      (share ? ` This session: ${shareFigure(share, 'words')} of the limit.` : '') +
      (l.unpriced ? ` ${unpricedSentence(l.unpriced)}` : ''),
    segs: [
      { kind: 'icon', name: is5h ? 'gauge' : 'calendar' },
      { kind: 'text', s: windowLabel(l.kind, 'short'), dim: true },
      { kind: 'bar', pct: l.pct, mark: l.mark, share: share?.pct },
      { kind: 'text', s: `${pct}%`, bold: !l.stale, dim: l.stale },
      ...(share ? ([{ kind: 'legend', s: shareFigure(share, 'legend'), pct: l.pct }] as const) : []),
      ...(l.unpriced ? ([{ kind: 'text', s: 'no price', warn: true }] as const) : []),
      ...(detail >= 2 && l.fullIn !== undefined ? ([{ kind: 'text', s: `full ${fmtSpan(l.fullIn)}`, warn: true }] as const) : []),
      ...(l.left !== undefined ? ([{ kind: 'sep' }, { kind: 'icon', name: 'history', dim: true }, { kind: 'text', s: fmtSpan(l.left), dim: true }] as const) : []),
    ],
  }
}

function contextPill(c: Context, compactions: number, detail: Detail): Pill {
  return {
    tone: 'ctx',
    glyph: 'ctx',
    alert: c.alert,
    title:
      `Context: ${c.used.toLocaleString()} of ${c.max.toLocaleString()} tokens. ` +
      (c.compactAt !== undefined ? `Auto-compact at ${c.compactAt.toLocaleString()}. ` : 'Auto-compact is off. ') +
      (c.turnsLeft !== undefined ? `About ${c.turnsLeft} turns to it, at ${fmtTokens(c.growth ?? 0)} a turn. ` : '') +
      `Compacted ${compactions} ${compactions === 1 ? 'time' : 'times'} this session.`,
    segs: [
      { kind: 'icon', name: 'layers' },
      { kind: 'text', s: 'ctx', dim: true },
      { kind: 'bar', pct: c.pct },
      { kind: 'text', s: `${Math.round(c.pct)}%`, bold: true },
      ...(detail >= 1 && c.turnsLeft !== undefined ? ([{ kind: 'text', s: `~${c.turnsLeft}t`, warn: c.turnsLeft <= 3 }] as const) : []),
      { kind: 'sep' },
      { kind: 'text', s: `${fmtTokens(c.used)}/${fmtTokens(c.max)}`, dim: true },
      { kind: 'icon', name: 'fold' },
      { kind: 'text', s: `×${compactions}`, bold: true },
    ],
  }
}

// The card two rows tall: the label on line 1, the verdict on line 2.
function testsPill(s: Stats): Pill | undefined {
  const t = s.tests
  if (t === undefined) return undefined
  const counts = t.state === 'fail' ? `${t.failed ?? ''} failed`.trim() : t.passed !== undefined ? `${t.passed} passed` : 'passed'
  return {
    tone: t.state,
    glyph: t.state === 'pass' ? '✓' : t.state === 'fail' ? '✗' : '○',
    title: t.state === 'stale' ? 'Code changed since the last test run' : `Last test run: ${counts}`,
    segs: [{ kind: 'icon', name: t.state === 'pass' ? 'check' : t.state === 'fail' ? 'cross' : 'flask' }, { kind: 'text', s: 'tests', dim: true }],
    sub: [{ kind: 'text', s: t.state === 'stale' ? 'stale' : counts, bold: true }],
  }
}

// Extra weekly windows (seven_day_fable, ...): "Fable 7d" short, "Fable 7-day" long.
// label: the API's display name; the kind's suffix is the fallback.
export function windowLabel(kind: string, form: 'short' | 'long', label?: string): string {
  const name = label ? `${label} ` : kind.startsWith('seven_day_') ? kind.slice(10).split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ') + ' ' : ''
  const base = kind === 'five_hour' ? ['5h', '5-hour'] : ['7d', '7-day']
  return name + base[form === 'short' ? 0 : 1]
}

export type View = {
  meters: (detail: Detail) => Column[]
  session: (detail: Detail) => Column[]
  pills: Pill[]
  limits: (Limit | undefined)[]
  // Extra weekly windows: drawn in the details pane only, never in the band.
  extras: Limit[]
  // Per-model shares of the all-models weekly limit ("Fable", 11): drawn inside the pane's 7-day row.
  shares: { label: string; pct: number }[]
  context: Context
  avg?: number
  last?: number
  cache?: number
}

// Neither the engine's reading nor the kept one says when it was taken, but use only rises within a window: the later
// window, then the higher percent, is the newer. A point of slack, since the two round differently.
const isNewer = (kept: RateLimit, engine: RateLimit) => {
  if (kept.resetsAt === undefined || engine.resetsAt === undefined) return false
  const [k, e] = [windowKey(kept.resetsAt), windowKey(engine.resetsAt)]
  return k === e ? kept.percentUsed >= engine.percentUsed + 1 : k > e
}

// The limits the band and pane draw, minus windows since reset: a fresh poll, else for each kind the newer of the engine's
// reading and the kept one. stale: the kinds drawn from the kept one.
export function liveLimits(s: Stats, usage: SessionUsage, now: number): { limits: RateLimit[]; stale: ReadonlySet<string> } {
  const kept = keptLimits(s.lastLimits ?? [], now)
  if (polledFresh(s, now)) return { limits: kept, stale: new Set() }
  const engine = keptLimits(usage.rateLimits as RateLimit[], now)
  const old = kept.filter(k => {
    const e = engine.find(l => l.kind === k.kind)
    return e === undefined || isNewer(k, e)
  })
  const stale = new Set(old.map(l => l.kind))
  return { limits: [...engine.filter(l => !stale.has(l.kind)), ...old], stale }
}

export function buildView(s: Stats, usage: SessionUsage, now: number): View {
  const { scan, scanError, turnCosts } = s
  const { limits: rates, stale } = liveLimits(s, usage, now)
  const live: SessionUsage = { ...usage, rateLimits: rates as SessionUsage['rateLimits'] }
  // No line while the scan is behind, or for a window the last query did not cover (its key differs).
  const withShare = (l: Limit): Limit => {
    const r = rates.find(x => x.kind === l.kind)
    if (s.modelsMore || r?.resetsAt === undefined || s.windows === undefined) return l
    const key = windowKey(r.resetsAt)
    const rows = s.windows.filter(w => w.kind === l.kind && w.key === key)
    const unpriced = [...new Set(rows.filter(w => costOf(w.model, w) === undefined).map(w => w.model))]
    if (unpriced.length > 0) return { ...l, unpriced }
    const session = rows.length > 0 ? sessionShare(l.pct, rows, s.calibration?.find(c => c.kind === l.kind)) : undefined
    return session ? { ...l, session } : l
  }
  const read = (kind: string) => {
    const l = readLimit(live, kind, now)
    return l && withShare(stale.has(kind) ? { ...l, stale: true, fullIn: undefined, alert: level(l.pct) } : l)
  }
  const limits = [read('five_hour'), read('seven_day')]
  const extras = live.rateLimits.filter(r => r.kind.startsWith('seven_day_')).flatMap(r => read(r.kind) ?? [])
  const shares = live.rateLimits.flatMap(r => {
    const of = (r as RateLimit).ofWeekly
    return r.kind.startsWith('seven_day_') && typeof of === 'number' ? [{ label: windowLabel(r.kind, 'short', (r as RateLimit).label).replace(/ 7d$/, ''), pct: of }] : []
  })
  const context = readContext(s, usage)
  const cache = cacheRate(s)
  const inTokens = scan.tokens.input + scan.tokens.cacheWrite
  const last = turnCosts[turnCosts.length - 1]
  const avg = usage.cost && scan.turns > 0 ? usage.cost.usd / scan.turns : undefined

  const agent = (detail: Detail): Pill => ({
    tone: 'time',
    glyph: 'agent',
    title: scanError ? `Could not read the transcript: ${scanError}` : `Agent time ${fmtSpan(scan.agentMs)} over ${scan.turns} turns`,
    segs: [
      ...(scanError ? ([{ kind: 'text', s: '⚠', bold: true }] as const) : []),
      { kind: 'icon', name: 'bot' },
      { kind: 'text', s: 'agent', dim: true },
      { kind: 'text', s: fmtSpan(scan.agentMs), bold: true },
      { kind: 'text', s: detail >= 1 ? `${scan.turns} ${scan.turns === 1 ? 'turn' : 'turns'}` : `${scan.turns}t`, dim: true },
    ],
  })
  const input = (detail: Detail): Pill => ({
    tone: 'in',
    glyph: '↑',
    title:
      `Input sent: ${inTokens.toLocaleString()} tokens (uncached + cache writes). Cache reads: ${scan.tokens.cacheRead.toLocaleString()}` +
      (cache !== undefined ? `. ${Math.round(cache)}% of input came from the cache` : ''),
    segs: [
      { kind: 'icon', name: 'upload' },
      { kind: 'text', s: 'in', dim: true },
      { kind: 'text', s: fmtTokens(inTokens), bold: true },
      ...(detail >= 1 && cache !== undefined ? ([{ kind: 'text', s: `${Math.round(cache)}% cached`, dim: true }] as const) : []),
    ],
  })
  const output: Pill = {
    tone: 'out',
    glyph: '↓',
    title: `Output: ${scan.tokens.output.toLocaleString()} tokens`,
    segs: [{ kind: 'icon', name: 'download' }, { kind: 'text', s: 'out', dim: true }, { kind: 'text', s: fmtTokens(scan.tokens.output), bold: true }],
  }
  const cost = (detail: Detail): Pill | undefined =>
    usage.cost && {
      tone: 'cost',
      glyph: '$',
      title:
        `Session cost $${usage.cost.usd.toFixed(2)}` +
        (last !== undefined ? `. Last turn $${last.toFixed(2)}` : '') +
        (avg !== undefined ? `. Average $${avg.toFixed(2)} a turn over ${scan.turns} turns` : '') +
        (turnCosts.length > 1 ? `. Bars: the last ${turnCosts.length} turns` : ''),
      segs: [
        { kind: 'icon', name: 'coin' },
        { kind: 'text', s: `$${usage.cost.usd.toFixed(2)}`, bold: true },
        ...(detail >= 1 && last !== undefined ? ([{ kind: 'text', s: `last $${last.toFixed(2)}`, dim: true }] as const) : []),
        ...(detail >= 2 && avg !== undefined ? ([{ kind: 'text', s: `⌀ $${avg.toFixed(2)}`, dim: true }] as const) : []),
        ...(detail >= 2 && turnCosts.length > 1 ? ([{ kind: 'spark', values: turnCosts }] as const) : []),
      ],
    }

  const tests = testsPill(s)
  // With a test run seen:                  Without:
  //   5h | in  | ctx         | tests          5h | in  | ctx
  //   7d | out | agent, cost | (tests)        7d | out | agent, cost
  // The tests card is two rows tall: its label, then its verdict.
  // Narrow, the meters and the session stack as two grids of the same shape.
  const meters = (detail: Detail): Column[] => [
    [limitPill(limits[0], detail), limitPill(limits[1], detail)],
    [input(detail), output],
  ]
  const session = (detail: Detail): Column[] => {
    const c = cost(detail)
    const ctx = contextPill(context, scan.compactions, detail)
    const work: Column = [ctx, c ? [agent(detail), c] : agent(detail)]
    return tests ? [work, [tests]] : [work]
  }
  const pills = [...meters(2), ...session(2)].flat(2).filter((p): p is Pill => p !== undefined)
  return { meters, session, pills, limits, extras, shares, context, avg, last, cache }
}

// The layouts to try, roomiest first: two lines with full, then less, detail; then four lines.
// Two lines at full, then less, detail; then four lines the same way. Detail goes before height.
export const layouts = (v: View): Column[][][] => [
  ...([2, 1, 0] as const).map(d => [[...v.meters(d), ...v.session(d)]]),
  ...([2, 1, 0] as const).map(d => [v.meters(d), v.session(d)]),
]

export type ModelLine = Tokens & { model: string; tokens: number; sessions: number; usd?: number; share: number }
export type Models = { lines: ModelLine[]; sessions: number; tokens: number; usd?: number; unpriced: number; byCost: boolean }

// The card's figures for one period and source. Share is of the estimated cost when every model is priced, else
// of tokens (byCost false). A model with no price has no usd and is counted in unpriced; the total sums the priced ones.
export function buildModels(rows: ModelRow[] | undefined, period: ModelRow['period'], source: ModelRow['source']): Models | undefined {
  if (rows === undefined) return undefined
  const mine = rows.filter(r => r.period === period && r.source === source)
  const all = mine.find(r => r.model === '*')
  const lines = mine
    .filter(r => r.model !== '*')
    .map(r => ({ ...r, tokens: r.input + r.output + r.cacheRead + r.cacheWrite, usd: costOf(r.model, r), share: 0 }))
  const unpriced = lines.filter(l => l.usd === undefined).length
  const usd = lines.length > unpriced ? lines.reduce((n, l) => n + (l.usd ?? 0), 0) : undefined
  const tokens = lines.reduce((n, l) => n + l.tokens, 0)
  const byCost = unpriced === 0 && usd !== undefined && usd > 0
  for (const l of lines) l.share = byCost ? ((l.usd ?? 0) / usd!) * 100 : tokens > 0 ? (l.tokens / tokens) * 100 : 0
  lines.sort((a, b) => (byCost ? (b.usd ?? 0) - (a.usd ?? 0) : b.tokens - a.tokens))
  return { lines, sessions: all?.sessions ?? 0, tokens, usd, unpriced, byCost }
}
