// Learns how many percent of a limit one US$ of API-priced use costs (the rate), per limit kind, from the spans query
// (hooks/models.ts SPANS_AWK). The share is this session's own rows times the rate (view.ts sessionShare): use from
// another Mac, the phone or claude.ai is in the bar but not in the ledger, so dividing the bar would credit it to local
// sessions. Outside use reaches the rate only as a bias, which the steps below keep small:
//   1. Consecutive pairs of one window merge into a span until the rise is at least SPAN_MIN_PCT points over SPAN_MIN_MS,
//      so whole-percent rounding and the poll's lag stay small against the rise. A run of pairs with no local use whose
//      rise stays under LAG_PCT points is the poll and ledger lag (a row is stamped at response end, the bar moves a
//      minute later): its pairs join the span being built at no cost. A run that reaches LAG_PCT points is outside use
//      and discards the span being built; the next local-use pair starts a new one. A pair with an unpriced model ends
//      the span too.
//   2. A span whose untagged cost is above UNTAGGED_MAX of its local cost is dropped (its account is unknown). The fit
//      uses tagged cost alone.
//   3. Rate: cost-weighted median of the span ratios rise / priced cost, so one odd span cannot pull it. Spans whose rise
//      is above 1.5 x rate x cost + 2 are dropped and the rate refit, at most ROUNDS times. Only high spans drop:
//      outside use only adds.
//   4. Family factors: a family (opus, sonnet, ...) with at least CONFIDENT_SPANS kept spans where it holds FAMILY_SHARE
//      of the cost gets a factor from a non-negative fit of the residuals; every other family keeps 1. The factors are
//      then rescaled so their cost-weighted mean over the kept spans is 1: the median rate stays the anchor and the
//      factors carry only relative weight (one qualifying family gets exactly 1).
//   5. Halves: the kept spans split by time and fit apart, so drift or a bias that differs over time shows as a gap.
// shortcut: cache reads and writes are weighed at the API price ratio; whether the limit does the same is not provable
// from local data. Family factors absorb part of it.
import type { Calibration, Fit, SpanPair, SpanUse } from '../types'
import { costOf } from './prices'

export const SPAN_MIN_PCT = 5
export const SPAN_MIN_MS = 15 * 60_000
export const CONFIDENT_SPANS = 8
const UNTAGGED_MAX = 0.1
const ROUNDS = 3
const LAG_PCT = 3
// 7-day points behind the ratio: at 20, whole-percent rounding leaves it within about 10%.
const RATIO_MIN_PCT = 20
const FAMILY_SHARE = 0.2

// Family by model name ("mythos" apart from "fable"); prices.ts keys by model id and prices Mythos as Fable, so the two differ.
export const familyOf = (model: string) => /^claude-([a-z]+)-/.exec(model)?.[1] ?? model
export const factorOf = (f: Fit, family: string) => f.factors[family] ?? 1

type Span = { t0: string; t1: string; rise: number; cost: Record<string, number>; total: number }
type Acc = { cost: Record<string, number>; untagged: number; unpriced: boolean }

const ms = (t: string) => Date.parse(`${t}Z`)

function spansOf(pairs: SpanPair[], uses: SpanUse[]): { spans: Span[]; dropped: number } {
  const at = new Map<string, Acc>()
  for (const u of uses) {
    const id = `${u.key} ${u.t0}`
    const a = at.get(id) ?? { cost: {}, untagged: 0, unpriced: false }
    at.set(id, a)
    const c = costOf(u.model, u)
    const fam = familyOf(u.model)
    if (c === undefined) a.unpriced = true
    else if (u.cls === 'T') a.cost[fam] = (a.cost[fam] ?? 0) + c
    else a.untagged += c
  }
  const spans: Span[] = []
  let dropped = 0
  let zr = 0
  let cur: (Span & { untagged: number }) | undefined
  let last: Span | undefined
  let lagged = 0
  const sorted = [...pairs].sort((a, b) => (a.key === b.key ? (a.t0 < b.t0 ? -1 : 1) : a.key < b.key ? -1 : 1))
  for (let i = 0; i < sorted.length; i++) {
    const p = sorted[i]!
    if (i > 0 && sorted[i - 1]!.key !== p.key) {
      cur = undefined
      last = undefined
      zr = 0
    }
    const a = at.get(`${p.key} ${p.t0}`)
    const tagged = a ? Object.values(a.cost).reduce((n, c) => n + c, 0) : 0
    if (a !== undefined && a.unpriced) {
      cur = undefined
      last = undefined
      zr = 0
      continue
    }
    if (a === undefined || tagged + a.untagged <= 0) {
      const wasLag = zr < LAG_PCT
      zr += p.dpct
      if (zr >= LAG_PCT) {
        cur = undefined
        // The run turned out to be outside use: take back what it added to the last span.
        if (wasLag && last !== undefined) last.rise -= lagged
        lagged = 0
      } else if (cur !== undefined) {
        cur.t1 = p.t1
        cur.rise += p.dpct
      } else if (last !== undefined) {
        last.t1 = p.t1
        last.rise += p.dpct
        lagged += p.dpct
      }
      continue
    }
    if (zr >= LAG_PCT) cur = undefined
    zr = 0
    lagged = 0
    if (cur === undefined) cur = { t0: p.t0, t1: p.t1, rise: 0, cost: {}, total: 0, untagged: 0 }
    cur.t1 = p.t1
    cur.rise += p.dpct
    cur.untagged += a.untagged
    cur.total += tagged
    for (const [f, c] of Object.entries(a.cost)) cur.cost[f] = (cur.cost[f] ?? 0) + c
    if (cur.rise >= SPAN_MIN_PCT && ms(cur.t1) - ms(cur.t0) >= SPAN_MIN_MS) {
      if (cur.untagged > UNTAGGED_MAX * (cur.total + cur.untagged)) dropped++
      else spans.push((last = { t0: cur.t0, t1: cur.t1, rise: cur.rise, cost: cur.cost, total: cur.total }))
      cur = undefined
    }
  }
  return { spans, dropped }
}

// Cost-weighted median of the span ratios: one span with a stale reading cannot pull the rate.
function rateOf(spans: Span[]): number {
  const r = spans.map(s => ({ x: s.rise / s.total, w: s.total })).sort((a, b) => a.x - b.x)
  const half = r.reduce((n, e) => n + e.w, 0) / 2
  let acc = 0
  for (const e of r) if ((acc += e.w) >= half) return e.x
  return 0
}

// Solves A x = b by Gaussian elimination; undefined when A is singular.
function solve(A: number[][], b: number[]): number[] | undefined {
  const n = b.length
  const m = A.map((row, i) => [...row, b[i]!])
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r]![c]!) > Math.abs(m[p]![c]!)) p = r
    if (Math.abs(m[p]![c]!) < 1e-12 * Math.max(1, Math.abs(m[c]![c]!))) return undefined
    ;[m[c], m[p]] = [m[p]!, m[c]!]
    for (let r = 0; r < n; r++) {
      if (r === c) continue
      const k = m[r]![c]! / m[c]![c]!
      for (let j = c; j <= n; j++) m[r]![j]! -= k * m[c]![j]!
    }
  }
  return m.map((row, i) => row[n]! / row[i]!)
}

// Residual r = rise - rate x cost (factors 1); the factor deviations d solve r = rate x sum(d_f x cost_f) by least squares,
// with a factor below 0 held at 0 and the rest refit.
function factorsOf(spans: Span[], rate: number): Record<string, number> {
  if (rate <= 0) return {}
  const counts: Record<string, number> = {}
  for (const s of spans) for (const [f, c] of Object.entries(s.cost)) if (c >= FAMILY_SHARE * s.total) counts[f] = (counts[f] ?? 0) + 1
  let free = Object.keys(counts).filter(f => counts[f]! >= CONFIDENT_SPANS)
  const zero: string[] = []
  while (free.length > 0) {
    const r = spans.map(s => s.rise - rate * s.total + rate * zero.reduce((n, f) => n + (s.cost[f] ?? 0), 0))
    const A = free.map(f => free.map(g => rate * rate * spans.reduce((n, s) => n + (s.cost[f] ?? 0) * (s.cost[g] ?? 0), 0)))
    const b = free.map(f => rate * spans.reduce((n, s, i) => n + r[i]! * (s.cost[f] ?? 0), 0))
    const d = solve(A, b)
    if (d === undefined) return {}
    const neg = free.filter((_, i) => 1 + d[i]! < 0)
    if (neg.length === 0) return normalised(spans, Object.fromEntries([...free.map((f, i) => [f, 1 + d[i]!] as const), ...zero.map(f => [f, 0] as const)]))
    zero.push(...neg)
    free = free.filter(f => !neg.includes(f))
  }
  return normalised(spans, Object.fromEntries(zero.map(f => [f, 0])))
}

// Rescales the factors so their cost-weighted mean over the spans is 1 (a family without a factor weighs in at 1).
function normalised(spans: Span[], factors: Record<string, number>): Record<string, number> {
  const costs: Record<string, number> = {}
  for (const s of spans) for (const [f, c] of Object.entries(s.cost)) costs[f] = (costs[f] ?? 0) + c
  const mean = Object.entries(costs).reduce((n, [f, c]) => n + c * (factors[f] ?? 1), 0) / Object.values(costs).reduce((n, c) => n + c, 0)
  return mean > 0 ? Object.fromEntries(Object.entries(factors).map(([f, x]) => [f, x / mean])) : {}
}

function fit(spans: Span[], rounds: number): Fit & { kept: Span[] } {
  let kept = spans
  let rate = rateOf(kept)
  for (let round = 0; round < rounds; round++) {
    const next = kept.filter(s => s.rise <= 1.5 * rate * s.total + 2)
    if (next.length === kept.length) break
    kept = next
    rate = rateOf(kept)
  }
  return { rate, factors: factorsOf(kept, rate), kept }
}

// 7-day points per 5-hour point, from the bars alone: the same use raises both, wherever it ran, so outside use and prices
// cannot bias it. A 7-day step counts when it was seen inside a 5-hour window whose rise is known. undefined: too few steps.
export function weeklyPerFiveHour(pairs: SpanPair[]): number | undefined {
  const first = new Map<string, string>()
  let five = 0
  for (const p of pairs) {
    if (p.kind !== 'five_hour') continue
    five += p.dpct
    if (!(first.get(p.key)! <= p.t0)) first.set(p.key, p.t0)
  }
  const windows = [...first]
  const seven = pairs.filter(p => p.kind === 'seven_day' && windows.some(([key, t0]) => p.t1 > t0 && p.t1 <= key)).reduce((n, p) => n + p.dpct, 0)
  return seven >= RATIO_MIN_PCT && five > 0 ? seven / five : undefined
}

// The 7-day rate is the 5-hour rate times that ratio. A 7-day span takes hours, so nearly every one holds outside use and a
// fit of its own reads high: it is used only for an account with no 5-hour limit. Too few steps: no rate (kept 0), no share.
export function calibrate(pairs: SpanPair[], uses: SpanUse[]): Calibration[] {
  const fits = fitKinds(pairs, uses)
  const five = fits.find(f => f.kind === 'five_hour')
  const ratio = weeklyPerFiveHour(pairs)
  if (five === undefined) return fits
  return fits.map(f => (f.kind !== 'seven_day' ? f : ratio === undefined ? { ...f, kept: 0 } : { ...five, kind: f.kind, rate: five.rate * ratio, halves: five.halves.map(h => ({ ...h, rate: h.rate * ratio })) as Calibration['halves'] }))
}

function fitKinds(pairs: SpanPair[], uses: SpanUse[]): Calibration[] {
  const kinds = [...new Set(pairs.map(p => p.kind))]
  return kinds.map(kind => {
    const { spans, dropped } = spansOf(
      pairs.filter(p => p.kind === kind),
      uses.filter(u => u.kind === kind),
    )
    const all = fit(spans, ROUNDS)
    const byTime = [...all.kept].sort((a, b) => (a.t0 < b.t0 ? -1 : 1))
    const half = Math.floor(byTime.length / 2)
    const half2 = (s: Span[]): Fit => ({ rate: rateOf(s), factors: all.factors })
    return { kind, rate: all.rate, factors: all.factors, halves: [half2(byTime.slice(0, half)), half2(byTime.slice(half))], kept: all.kept.length, dropped: dropped + spans.length - all.kept.length }
  })
}
