// cacheWrite1h: the part of cacheWrite written with a 1 hour lifetime, which costs more; absent when there is none.
export type Tokens = { input: number; output: number; cacheRead: number; cacheWrite: number; cacheWrite1h?: number }
// log: the last turns, oldest first, ctx the context the turn's last reply was answered over;
// sinceCompact: turns since the last compaction (all of them when there was none).
export type TurnLog = { startAt: number; ms: number; ctx: number }
export type Scan = { agentMs: number; turns: number; tokens: Tokens; compactions: number; log: TurnLog[]; sinceCompact: number }
// A rate limit as the engine reports it: kind five_hour or seven_day, percentUsed 0 to 100.
// ofWeekly: a per-model limit's use as a share of the all-models weekly limit (weekly_scoped_shares).
// label: the API's display name of a per-model limit ("Fable").
export type RateLimit = { kind: string; percentUsed: number; resetsAt?: string; ofWeekly?: number; label?: string }
// One model's sums over a period and source, from the models ledger (hooks/models.ts); dollars are worked out when drawn.
export type ModelRow = Tokens & { period: 'day' | 'week' | 'month' | 'all'; source: 'all' | 'main' | 'sub'; model: string; sessions: number }
// This session's tokens in one limit window for one model and class, from the window query (hooks/models.ts WINDOW_AWK);
// key is the window's resetsAt to the minute. Classes: selfT tagged to this account, selfU untagged.
export type WindowUse = Tokens & { kind: string; key: string; cls: 'selfT' | 'selfU'; model: string }
// The spans query (hooks/models.ts SPANS_AWK): a pair is two readings of one limit window, the second a strict rise of dpct
// points; a use is this Mac's tokens of one model in a pair (t0 names the pair), cls T tagged to the account, X untagged.
export type SpanPair = { kind: string; key: string; t0: string; t1: string; dpct: number }
export type SpanUse = Tokens & { kind: string; key: string; t0: string; cls: 'T' | 'X'; model: string }
// The fit (hooks/calibrate.ts): rate in percent of the limit per US$ of API-priced use, a factor per model family
// (absent means 1). Calibration: one limit kind's fit over its kept spans, and the same fit on each time half.
export type Fit = { rate: number; factors: Record<string, number> }
export type Calibration = Fit & { kind: string; halves: [Fit, Fit]; kept: number; dropped: number }
export type Tests = { state: 'pass' | 'fail' | 'stale'; passed?: number; failed?: number }
// maxTokens: the window /context measures against (the compaction window, which may be under the model's).
// scanError: why the last transcript read failed, shown on the band instead of silent zeros.
// turnCosts: the last turns' cost, newest last, each the session cost's rise over that turn; costBase: the total
// when the last turn ended. The transcript records no prices, so these are kept as the session goes.
export type Stats = {
  transcript: string
  scan: Scan
  maxTokens?: number
  compactAt?: number
  scanError?: string
  turnCosts: number[]
  costBase?: number
  // The last rate limits seen, in any session: the engine reports them only with a reply, so a session
  // opened or resumed shows these, faded, until its own first one.
  lastLimits?: RateLimit[]
  // When lastLimits was last polled from the account (ms); fresh readings outrank the engine's.
  limitsAt?: number
  // The models card: sums per period, source and model; why a read failed; whether a first scan is still catching up.
  models?: ModelRow[]
  modelsError?: string
  modelsMore?: boolean
  // This session's use in each of the account's limit windows, read once the models scan has caught up.
  windows?: WindowUse[]
  // The rate per limit kind (hooks/calibrate.ts), refit at most every 10 minutes; a failed fit keeps the last one.
  calibration?: Calibration[]
  // This session's tokens priced against the engine's cost, read after a turn's scan: stale when they disagree.
  parity?: { est: number; engine: number; stale: boolean }
  // The models card's filters.
  period?: 'day' | 'week' | 'month' | 'all'
  source?: 'all' | 'main' | 'sub'
  // The last test run's outcome, 'stale' once code changed after it; absent before any run.
  tests?: Tests
  // The pane section a clicked card asked for; it opens when clicked.
  focus?: string
  // The pane's sections drawn open; the rest show their header and summary only.
  open?: string[]
}

declare module 'claude-code' {
  interface PluginState {
    'usage-band': { stats: Stats; frames: { loaded: boolean; frames: Record<string, { label: string; color: string; solid: string; side: 'off' | 'left' | 'right' }> } }
  }
}
