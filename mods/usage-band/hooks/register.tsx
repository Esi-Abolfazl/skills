import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderChildren } from 'claude-code'

import type { Calibration, RateLimit, Stats } from '../types'
import { FABLE, bandSvg, brighter, bandText, bandWidth, fmtSpan, fmtTokens, meterColor, slotPx } from './pills'
import { NO_SCAN, SCAN_AWK, SCAN_SH, parseScan } from './scan'
import { isCode, isTestCommand, testOutcome } from './testrun'
import { ACCENT } from './cells'
import { PANEL_PAD, SLOT_UNDER, STRIP_PX, FRAME_USAGE, lookOf, panelSvg, parseFrameArgs, parseFrameFile, pickWithLabel } from './account'
import type { Frames } from './account'
import { VERSION } from './version'
import { APPEND_SH, BEAT_MS, BEAT_SLACK_S, LOG_KEEP_MS, LOG_PRUNE_BYTES, MODELS_AWK, MODELS_QUERY_AWK, MODELS_SESSION_AWK, MODELS_SH, PERIODS, PRUNE_LOG_SH, PRUNE_TURNS_SH, SOURCES, SPANS_AWK, SUMMARY_SH, WINDOW_AWK, beatLine, isoSec, parseQuery, parseSpans, parseWindows, readingLine, windowStarts } from './models'
import { calibrate } from './calibrate'
import { PROMOS, costOf, stale as pricesStale } from './prices'
import { buildModels, buildView, isRateLimit, layouts, liveLimits, polledFresh, shareSentence, spanKinds, unpricedSentence, windowKey, windowLabel, windowSpec } from './view'

type ClientEl = (p: { key: string; module: string; props: unknown; width: string; height?: string }) => never
type SvgEl = (p: { source: string; width?: number; height: number; alt: string }) => never
const PANE = 'usage-band'
// Surfaces that tore down one of this plugin's Clients: under load the desktop's module frame misses its
// watchdogs (10s to load, 2s to draw) and takes every instance of the plugin with it. There the sites
// draw without Clients until the next retry.
const down = new Set<string>()
const RETRY_MS = 30_000
const EMPTY: Stats = { transcript: '', scan: NO_SCAN, turnCosts: [] }
// Reading it in a render subscribes that draw, so a `set` redraws the band.
const framesAtom = atom({ plugin: 'usage-band', key: 'frames' } as const, { loaded: false, frames: {} as Frames })
// The host's variable, else the signed-in account the engine reports (a terminal has no variable). Absent with an API key,
// and for a moment at the start on a host's token.
const accountId = async ($: EngineInterface): Promise<string | undefined> =>
  (await $.env.get('CLAUDE_CODE_ACCOUNT_UUID').catch(() => undefined)) || (await $.session.identity().catch(() => undefined))?.accountId
// The account's frame file, shared with the Claude Accounts launcher: <config>/usage-band/frames/<uuid>.json.
const frameFile = async ($: EngineInterface, id: string) => `${await configDir($)}/usage-band/frames/${id}.json`
const storedFrames = async ($: EngineInterface): Promise<Frames> => {
  const id = await accountId($)
  const r = id ? await $.process.run(['cat', await frameFile($, id)]).catch(() => undefined) : undefined
  const f = r?.exitCode === 0 ? parseFrameFile(r.stdout) : undefined
  return id && f ? { [id]: f } : {}
}
// Re-reads the file into the atom (a launcher edit shows on the next poll); redraws only on a change.
const syncFrames = async ($: EngineInterface) => {
  const frames = await storedFrames($)
  await update($, framesAtom, a => (a.loaded && JSON.stringify(a.frames) === JSON.stringify(frames) ? a : { loaded: true, frames }))
}
// A render cannot write state, so before session.start has loaded the atom it reads the file itself.
const loadFrames = async ($: EngineInterface): Promise<Frames> => {
  const a = await read($, framesAtom)
  return a.loaded ? a.frames : storedFrames($)
}
const stats = atom({ plugin: 'usage-band', key: 'stats' } as const, EMPTY)
// A Stats kept by an older version lacks newer fields; the spread fills them in.
const load = async ($: EngineInterface): Promise<Stats> => {
  const s = { ...EMPTY, ...(await read($, stats)) }
  return { ...s, scan: { ...NO_SCAN, ...s.scan } }
}

// The transcript is the one record of the whole session (turns before this band loaded, reloads,
// compactions), so tokens, agent time and compactions are read from it, never kept as counters.
// Awaited by the hook that asks: work a hook leaves running is cut off when its dispatch ends.
// Each scan reads only the bytes past the last one (SCAN_SH), its state in <config>/usage-band/<session id>.state.
// The transcript is <config>/projects/<cwd, mangled>/<session id>.jsonl; found by id, not by re-deriving the mangling.
// Found here, not taken from UserPromptSubmit's transcript_path: a plugin in an outer tier can skip that hook.
const configDir = async ($: EngineInterface) => (await $.env.get('CLAUDE_CONFIG_DIR')) ?? `${await $.env.get('HOME')}/.claude`

async function findTranscript($: EngineInterface): Promise<string> {
  const known = (await load($)).transcript
  const id = await $.session.id()
  // A path kept from another session id (a /clear) is looked up again, even though that file still exists.
  if (known.endsWith(`/${id}.jsonl`) && (await $.fs.exists(known).catch(() => false))) return known
  // Copies of a session's transcript can sit under other project folders; the one being written is the newest.
  const r = await $.process.run(['find', `${await configDir($)}/projects`, '-maxdepth', '2', '-name', `${id}.jsonl`, '-exec', 'ls', '-t', '{}', '+'])
  const path = r.stdout.split('\n')[0]?.trim() ?? ''
  if (path !== '') await update($, stats, s => ({ ...EMPTY, ...s, transcript: path }))
  return path
}

// Atomic: another window or Lydra may read the file at any moment.
const writeFile = ($: EngineInterface, file: string, text: string) =>
  $.process.run(['/bin/sh', '-c', 'mkdir -p "$(dirname "$1")" && printf %s "$2" > "$1.tmp" && mv "$1.tmp" "$1"', 'sh', file, text])

// The last rate limits, one small file per account (sessions of one account share it, overwritten in place, so it
// never grows). Accounts share one config dir, so with no account id nothing is read or written: a file shared by all
// (limits.json, before 0.12.0) shows one account the other's limits.
// Shape: {at, limits, plan, polled}. `at` is when every row was last confirmed: readers (Lydra) call it old after
// POLLED_FRESH_MS (view.ts), so every poll moves it. Half a poll keeps two readings at once from writing twice.
// `polled` is the last poll's time, which a reply's reading written while polling is down does not move: only a poll
// may stand in for another window's (SHARED_MS).
const POLL_MS = 60_000
const KEEP_FRESH_MS = POLL_MS / 2
let keptAt = 0
let polledAt = 0
// When every row held was last confirmed at once.
let wholeAt = 0
// The account's plan name, kept in the same file; a failed poll never clears it.
let plan: string | undefined
const limitsFile = async ($: EngineInterface) => {
  const id = await accountId($)
  return id ? `${await configDir($)}/usage-band/limits/${id}.json` : undefined
}
async function readKeptLimits($: EngineInterface): Promise<{ polled?: number; limits: RateLimit[] } | undefined> {
  const file = await limitsFile($)
  const r = file ? await $.process.run(['cat', file]).catch(() => undefined) : undefined
  if (r?.exitCode !== 0) return undefined
  try {
    const kept: unknown = JSON.parse(r.stdout)
    const { plan: p, at, polled } = (kept ?? {}) as { plan?: unknown; at?: unknown; polled?: unknown }
    if (typeof p === 'string' && p !== '') plan ??= p
    if (typeof at === 'number') wholeAt = Math.max(wholeAt, at)
    if (typeof polled === 'number') polledAt = Math.max(polledAt, polled)
    const list = Array.isArray(kept) ? kept : (kept as { limits?: unknown } | null)?.limits
    // Shared by every session and version: an entry not in this shape would break every draw.
    return Array.isArray(list) ? { ...(typeof polled === 'number' ? { polled } : {}), limits: list.filter(isRateLimit) } : undefined
  } catch {
    return undefined
  }
}
const writeKept = async ($: EngineInterface, list: unknown[]) => {
  const file = await limitsFile($)
  if (file) await writeFile($, file, JSON.stringify({ at: wholeAt, limits: list, ...(plan ? { plan } : {}), ...(polledAt > 0 ? { polled: polledAt } : {}) }))
  keptAt = await $.clock.now()
}
// A terminal can sign in to another account while the session runs: nothing read for the last one may reach the new one's file.
let signedIn: string | undefined
async function dropOldAccount($: EngineInterface) {
  const id = await accountId($)
  if (id === undefined || id === signedIn) return
  const switched = signedIn !== undefined
  signedIn = id
  if (!switched) return
  plan = undefined
  keptAt = polledAt = wholeAt = planAt = 0
  await update($, stats, s => ({ ...EMPTY, ...s, lastLimits: undefined, limitsAt: undefined }))
}
// Written when the reading changed, or the file is older than KEEP_FRESH_MS.
// from: a poll and a reply with every row confirm them all; a mixed reading holds rows from an older one.
async function keepLimits($: EngineInterface, limits: RateLimit[], from: 'poll' | 'reply' | 'mixed') {
  const now = await $.clock.now()
  if (from === 'poll') polledAt = now
  const last = (await load($)).lastLimits
  const list = limits.map(({ kind, percentUsed, resetsAt, ofWeekly, label }) => ({ kind, percentUsed, resetsAt, ofWeekly, label }))
  const same = JSON.stringify(list) === JSON.stringify(last ?? null)
  if (same && now - keptAt < KEEP_FRESH_MS) return
  // The file has one age for all its rows, so an old row keeps the old age.
  if (from !== 'mixed' || wholeAt === 0) wholeAt = now
  await writeKept($, list)
  if (!same) await update($, stats, s => ({ ...EMPTY, ...s, lastLimits: JSON.parse(JSON.stringify(list)) }))
}

// Plan name for the launcher. shortcut: the endpoint is undocumented; a changed shape or a failure keeps the
// stored plan. Replace it when the engine exposes the account's plan itself.
const PROFILE_URL = 'https://api.anthropic.com/api/oauth/profile'
const PLAN_MS = 3_600_000
let planAt = 0
export function planName(orgType?: string, tier?: string): string | undefined {
  if (!orgType) return undefined
  if (orgType === 'claude_max') return tier?.endsWith('_20x') ? 'Max 20x' : tier?.endsWith('_5x') ? 'Max 5x' : 'Max'
  const known: Record<string, string> = { claude_pro: 'Pro', claude_team: 'Team', claude_enterprise: 'Enterprise' }
  return known[orgType] ?? orgType.replace(/^claude_/, '').split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
}
export function parsePlan(text: string): string | undefined {
  try {
    const b = JSON.parse(text) as { organization?: { organization_type?: unknown; rate_limit_tier?: unknown }; account?: { has_claude_max?: unknown; has_claude_pro?: unknown } } | null
    const str = (v: unknown) => (typeof v === 'string' && v !== '' ? v : undefined)
    const fromOrg = planName(str(b?.organization?.organization_type), str(b?.organization?.rate_limit_tier))
    if (fromOrg) return fromOrg
    if (b?.account?.has_claude_max === true) return 'Max'
    if (b?.account?.has_claude_pro === true) return 'Pro'
  } catch {}
  return undefined
}
async function pollPlan($: EngineInterface) {
  const now = await $.clock.now()
  if (now - planAt < PLAN_MS) return
  planAt = now
  try {
    const auth = (await $.session.authorize())?.handle
    if (auth === undefined) return
    const r = await $.http.fetch(PROFILE_URL, { auth, headers: { 'anthropic-beta': 'oauth-2025-04-20' } })
    const found = r.ok ? parsePlan(r.text) : undefined
    if (found === undefined || found === plan) return
    plan = found
    const list = (await load($)).lastLimits
    if (list) await writeKept($, list)
  } catch {}
}

// The engine's reading comes only from this session's own replies, so other sessions and claude.ai never move it.
// The account's usage endpoint (what /usage shows) is polled instead. The credential stays in the engine: the
// handle from authorize() is spent by $.http.fetch.
// shortcut: the endpoint is undocumented; a changed shape or a failure keeps the engine's reading, and a failure
// is not retried for BACKOFF_MS. Replace it when the engine exposes the account's limits itself.
const USAGE_URL = 'https://api.anthropic.com/api/oauth/usage'
const BACKOFF_MS = 300_000
// Another window's reading of the same account, kept this short a time ago, stands in for a poll of its own. With the
// timer's minute on top a reading is never older than 105 s, inside POLLED_FRESH_MS.
const SHARED_MS = 45_000
let backoffUntil = 0
let polling = false
export function parseUsage(text: string): RateLimit[] {
  let body: (Record<string, { utilization?: unknown; resets_at?: unknown } | null | undefined> & { limits?: unknown }) | null
  try {
    body = JSON.parse(text)
  } catch {
    return []
  }
  const windows: RateLimit[] = (['five_hour', 'seven_day'] as const).flatMap(kind => {
    const w = body?.[kind] as { utilization?: unknown; resets_at?: unknown } | null | undefined
    if (typeof w?.utilization !== 'number') return []
    return [{ kind, percentUsed: Math.round(w.utilization * 10) / 10, resetsAt: typeof w.resets_at === 'string' ? w.resets_at : undefined }]
  })
  // Per-model weekly limits (Fable, ...) come only in `limits` as weekly_scoped entries. They are kept as
  // seven_day_<model> for the launcher and the details pane; the band draws only five_hour and seven_day.
  const shares = new Map<number, number>()
  for (const x of Array.isArray((body as any)?.weekly_scoped_shares) ? (body as any).weekly_scoped_shares : [])
    if (typeof x?.limit_index === 'number' && typeof x?.used_percent_of_weekly === 'number') shares.set(x.limit_index, x.used_percent_of_weekly)
  const scoped = (Array.isArray(body?.limits) ? body.limits : []).flatMap((l: any, i: number) => {
    const name = l?.scope?.model?.display_name
    if (l?.kind !== 'weekly_scoped' || l.scope?.surface != null || typeof name !== 'string' || !name || typeof l.percent !== 'number') return []
    const ofWeekly = shares.get(i)
    return [{ kind: `seven_day_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`, percentUsed: l.percent, label: name, resetsAt: typeof l.resets_at === 'string' ? l.resets_at : undefined, ...(ofWeekly !== undefined ? { ofWeekly } : {}) }]
  })
  return [...windows, ...scoped]
}
async function pollLimits($: EngineInterface) {
  const now = await $.clock.now()
  if (polling) return
  await dropOldAccount($)
  // Fast turns would fetch once each; the timer's period is the freshness that matters.
  const at = (await load($)).limitsAt
  if (at !== undefined && now - at < POLL_MS / 2) return
  polling = true
  try {
    const shared = await readKeptLimits($)
    if (shared?.polled !== undefined && shared.limits.length > 0 && shared.polled <= now && now - shared.polled < SHARED_MS) {
      keptAt = shared.polled
      await update($, stats, s => ({ ...EMPTY, ...s, lastLimits: shared.limits, limitsAt: shared.polled }))
      // The window that polled it has logged it.
      const acc = await accountTag($)
      for (const l of shared.limits) if (l.resetsAt !== undefined && Number.isFinite(Date.parse(l.resetsAt))) written.set(readingId(acc, l.kind, windowKey(l.resetsAt)), l.percentUsed)
      return
    }
    if (now < backoffUntil) return
    const auth = (await $.session.authorize())?.handle
    if (auth === undefined) return
    const r = await $.http.fetch(USAGE_URL, { auth, headers: { 'anthropic-beta': 'oauth-2025-04-20' } })
    const limits = r.ok ? parseUsage(r.text) : []
    if (limits.length === 0) {
      backoffUntil = now + BACKOFF_MS
      return
    }
    await keepLimits($, limits, 'poll')
    // After the fetch: the reading is as old as the response, and a request that opens a window may land during the fetch.
    const readAt = await $.clock.now()
    await update($, stats, s => ({ ...EMPTY, ...s, limitsAt: now }))
    await logReadings($, limits, readAt).catch(() => undefined)
    void pollPlan($)
  } catch {
    backoffUntil = now + BACKOFF_MS
  } finally {
    polling = false
  }
}

// The readings log (hooks/models.ts SPANS_AWK reads it for the rate): a window's first reading, then a changed percent. A reload forgets what was
// written and may write one duplicate.
const written = new Map<string, number>()
const readingId = (acc: string, kind: string, key: string) => `${acc} ${kind} ${key}`
async function logReadings($: EngineInterface, limits: RateLimit[], now: number) {
  const [acc, dir] = [await accountTag($), await modelsDir($)]
  for (const l of limits) {
    if (l.resetsAt === undefined || !Number.isFinite(Date.parse(l.resetsAt))) continue
    const key = windowKey(l.resetsAt)
    const id = readingId(acc, l.kind, key)
    if (written.get(id) === l.percentUsed) continue
    await appendLine($, `${dir}/readings`, readingLine(acc, l.kind, key, now, l.percentUsed))
    written.set(id, l.percentUsed)
  }
}

// Per-model usage across all sessions (hooks/models.ts). Runs from timers, never from a hook that holds a dispatch:
// a dispatch's end cuts off work it left running. Each run reads about SCAN_BYTES, 15 to 45 s
// (1 GB took up to 86 s, too near the 120 s limit); while files are left the next run follows at once, so a first scan is several short runs.
const SCAN_BYTES = 500_000_000
const SCAN_RUNS = 40
const SCAN_MS = 300_000
// Below SCAN_MS, so the first timer to fire after it renews the shared summary for every window.
const SUMMARY_MIN = 4
// A scan locked out or cut short leaves this window's messages unread; it asks again this soon, not at the next timer.
const SCAN_AGAIN_MS = 60_000
let scanning = false
let scanAgain = false
let parityWanted = false
// Counts the times this window had messages to find, and the count a complete scan last covered.
let ownUse = 0
let ownRead = 0
let lastQuery = ''
let lastSummary = ''
// The scan and the period query each take seconds and grow with the ledger, so windows share them: an idle window has no
// use of its own to add, and reads the summary another window left. own: this window has messages to find.
async function scanModels($: EngineInterface, parity = false, own = parity) {
  if (own) ownUse++
  parityWanted ||= parity
  if (scanning) return
  scanning = true
  let failed = false
  try {
    const dir = await modelsDir($)
    const periods = async (ledger: string) => {
      const { D, W, M } = windowStarts(await $.clock.now())
      return $.process.run(['/bin/sh', '-c', SUMMARY_SH, 'sh', `${dir}/summary`, String(SUMMARY_MIN), ledger, MODELS_QUERY_AWK, D, W, M])
    }
    if (ownUse === ownRead && !(await isActive($))) {
      const q = await periods('')
      if (q.exitCode === 0) {
        if (q.stdout !== lastSummary) await update($, stats, s => ({ ...EMPTY, ...s, models: parseQuery(q.stdout), modelsMore: false, modelsError: undefined }))
        lastSummary = q.stdout
        return
      }
    }
    for (let run = 0; run < SCAN_RUNS; run++) {
      const started = await $.clock.now()
      const use = ownUse
      const r = await $.process.run(['/bin/sh', '-c', MODELS_SH, 'sh', `${await configDir($)}/projects`, dir, MODELS_AWK, String(SCAN_BYTES)], { timeoutMs: 120_000 })
      // 3: another session holds the lock; its ledger is read below all the same.
      if (r.exitCode !== 0 && r.exitCode !== 3) throw new Error(`models scan exited ${r.exitCode}: ${r.stderr.slice(0, 120)}`)
      const more = r.exitCode === 0 && r.stdout.includes('more')
      const complete = r.exitCode === 0 && !more
      // Only a scan that read everything may leave a summary for the others.
      let q = more ? undefined : await periods(r.exitCode === 0 ? `${dir}/ledger.2` : '')
      if (q === undefined || q.exitCode === 4) {
        const { D, W, M } = windowStarts(await $.clock.now())
        q = await $.process.run(['env', 'LC_ALL=C', 'awk', '-v', `D=${D}`, '-v', `W=${W}`, '-v', `M=${M}`, MODELS_QUERY_AWK, `${dir}/ledger.2`])
      }
      // The window that holds the lock has not made the ledger yet: the pane keeps saying that it reads.
      if (r.exitCode === 3 && q.exitCode !== 0) break
      if (q.exitCode !== 0) throw new Error(`models query exited ${q.exitCode}`)
      lastSummary = q.stdout
      // A turn that ended during the scan is not in the ledger yet: its check waits for the next one.
      const check = parityWanted && complete && ownUse === use ? await sessionParity($, dir) : undefined
      if (check !== undefined) parityWanted = false
      // Only after a scan that read everything: a locked-out or partial one leaves the ledger behind, so the old windows stay.
      const found = complete ? await sessionWindows($, dir, started) : undefined
      const calibration = complete ? await fitRates($, dir, started) : undefined
      if (calibration !== undefined) lastCalibration = calibration
      // An idle run that finds the same figures redraws nothing.
      const key = `${q.stdout}|${r.exitCode}|${more}|${JSON.stringify(found)}|${JSON.stringify(lastCalibration)}`
      if (key !== lastQuery || check !== undefined)
        await update($, stats, s => ({ ...EMPTY, ...s, models: parseQuery(q.stdout), ...(r.exitCode === 0 ? { modelsMore: more } : {}), modelsError: undefined, ...(check !== undefined ? { parity: check } : {}), ...(found !== undefined ? { windows: found } : {}), ...(calibration !== undefined ? { calibration } : {}) }))
      lastQuery = key
      if (complete) ownRead = use
      if (!more) break
    }
    await pruneLogs($, dir)
  } catch (err) {
    failed = true
    // The next good run must redraw even with the same figures: it clears the error.
    lastQuery = lastSummary = ''
    await update($, stats, s => ({ ...EMPTY, ...s, modelsError: String(err).slice(0, 160) }))
  } finally {
    scanning = false
  }
  // A failure waits for the timer, so a broken scan does not run every minute.
  if (failed || scanAgain || ownUse === ownRead) return
  scanAgain = true
  $.clock.after(SCAN_AGAIN_MS, () => {
    scanAgain = false
    void scanModels($)
  })
}
// Rotates beats and readings to .1 past the size limit, keeping 8 days (the 7-day window plus a day), from the scan timer.
const pruneLogs = async ($: EngineInterface, dir: string) => {
  const cut = isoSec((await $.clock.now()) - LOG_KEEP_MS)
  for (const [name, col] of [['beats', 3], ['readings', 4]] as const) {
    await $.process.run(['/bin/sh', '-c', PRUNE_LOG_SH, 'sh', `${dir}/${name}`, cut, String(LOG_PRUNE_BYTES), String(col)]).catch(() => undefined)
  }
  await $.process.run(['/bin/sh', '-c', PRUNE_TURNS_SH, 'sh', dir, String(LOG_KEEP_MS / 60_000)])
}
// This session's use in each of the account's current limit windows (WINDOW_AWK). end: the scan's start time.
// A failed query is empty, not "unchanged": a share from an older reading must not stay on screen.
async function sessionWindows($: EngineInterface, dir: string, end: number) {
  const none: never[] = []
  const usage = await $.session.usage().catch(() => undefined)
  if (usage === undefined) return none
  const now = await $.clock.now()
  const { lim, keys } = windowSpec(liveLimits(await load($), usage, now).limits)
  if (lim === '') return none
  const q = await $.process.run(['env', 'LC_ALL=C', 'awk', '-v', `SID=${await $.session.id()}`, '-v', `ACC=${await accountTag($)}`, '-v', `UPTO=${isoSec(end)}`, '-v', `SLACK=${BEAT_SLACK_S}`, '-v', `BEATS=${dir}/beats`, '-v', `BEATS1=${dir}/beats.1`, '-v', `READS=${dir}/readings`, '-v', `READS1=${dir}/readings.1`, '-v', `PROMOS=${PROMOS}`, '-v', `LIM=${lim}`, WINDOW_AWK, `${dir}/ledger.2`])
  return q.exitCode === 0 ? parseWindows(q.stdout, keys) : none
}
// The rate per limit kind (hooks/calibrate.ts) from the last FIT_DAYS of readings, at most every CALIBRATE_MS, and at once
// when the account changes. undefined keeps the last one: a failed run, or one too soon after the last.
const CALIBRATE_MS = 600_000
const FIT_DAYS = 7
let calibrated = { at: Number.NEGATIVE_INFINITY, acc: '' }
let lastCalibration: Calibration[] | undefined
async function fitRates($: EngineInterface, dir: string, end: number): Promise<Calibration[] | undefined> {
  const [now, acc] = [await $.clock.now(), await accountTag($)]
  if (acc === calibrated.acc && now - calibrated.at < CALIBRATE_MS) return undefined
  const q = await $.process.run(['env', 'LC_ALL=C', 'awk', '-v', `ACC=${acc}`, '-v', `SLACK=${BEAT_SLACK_S}`, '-v', `BEATS=${dir}/beats`, '-v', `BEATS1=${dir}/beats.1`, '-v', `READS=${dir}/readings`, '-v', `READS1=${dir}/readings.1`, '-v', `FROM=${isoSec(end - FIT_DAYS * 86_400_000)}`, '-v', `UPTO=${isoSec(end)}`, '-v', `PROMOS=${PROMOS}`, '-v', `KINDS=${spanKinds()}`, SPANS_AWK, `${dir}/ledger.2`], { timeoutMs: 120_000 })
  // Another account's rate must not stay on screen: a failed run after a switch clears it.
  if (q.exitCode !== 0) return acc === calibrated.acc ? undefined : []
  calibrated = { at: now, acc }
  const { pairs, uses } = parseSpans(q.stdout)
  return calibrate(pairs, uses)
}
// This session's priced ledger rows against the engine's own cost: a gap means the price table is stale (or a model is unpriced).
async function sessionParity($: EngineInterface, dir: string) {
  const engine = (await $.session.usage().catch(() => undefined))?.cost?.usd
  if (engine === undefined) return undefined
  const q = await $.process.run(['env', 'LC_ALL=C', 'awk', '-v', `SID=${await $.session.id()}`, MODELS_SESSION_AWK, `${dir}/ledger.2`])
  if (q.exitCode !== 0) return undefined
  const rows = parseQuery(q.stdout)
  const price = (source: 'main' | 'all') => rows.filter(r => r.source === source).reduce((n, r) => n + (costOf(r.model, r) ?? 0), 0)
  const [main, all] = [price('main'), price('all')]
  // Stale only when neither reading matches: the engine's cost may or may not include subagents.
  return { est: all, engine, stale: pricesStale(main, engine) && pricesStale(all, engine) }
}

// Appended, never read-modify-written: every window on the machine writes the same file ($.fs has no append).
const appendLine = async ($: EngineInterface, file: string, line: string) => {
  await $.process.run(['/bin/sh', '-c', APPEND_SH, 'sh', file, line])
}
// A window with no account id tags its beats "default": a stand-in, not an account (TAG_AWK).
const accountTag = async ($: EngineInterface) => (await accountId($)) || 'default'
const modelsDir = async ($: EngineInterface) => `${await configDir($)}/usage-band/models`
// Heartbeats tie ledger rows to an account (TAG_AWK): a row counts for the account whose window beat for its session
// within BEAT_SLACK_S of it. Subagents keep writing messages after the turn that started them ends, so a beat follows the
// session's activity (any step, main or subagent, or tool call), not its turns. A step still streaming counts as activity:
// its message lands when it ends, however long that takes.
const ACTIVE_MS = 120_000
// A step abandoned without closing never runs its finally: an open step counts only this long after it opened.
const STEP_MAX_MS = 15 * 60_000
let lastActivity = Number.NEGATIVE_INFINITY
const openSteps = new Map<string, number>()
const touch = async ($: EngineInterface) => {
  lastActivity = await $.clock.now()
}
async function beat($: EngineInterface) {
  const at = await $.clock.now()
  const [sid, acc, dir] = [await $.session.id(), await accountTag($), await modelsDir($)]
  await appendLine($, `${dir}/beats`, beatLine(sid, acc, at))
}
async function isActive($: EngineInterface) {
  const now = await $.clock.now()
  for (const [k, at] of openSteps) if (now - at > STEP_MAX_MS) openSteps.delete(k)
  return openSteps.size > 0 || now - lastActivity <= ACTIVE_MS
}
async function beatIfActive($: EngineInterface) {
  if (await isActive($)) await beat($)
}

const fail = ($: EngineInterface, scanError: string) => update($, stats, s => ({ ...EMPTY, ...s, scanError }))

async function rescan($: EngineInterface) {
  const transcript = await findTranscript($)
  // A new session has no transcript until its first prompt lands: nothing to scan yet, not an error.
  if (transcript === '') return (await $.session.turns().catch(() => 1)) === 0 ? undefined : fail($, 'transcript not found')
  const stateFile = `${await configDir($)}/usage-band/${await $.session.id()}.state`
  // A session's first scan reads the whole transcript (~8.5 s at 156 MB with macOS awk); the limit leaves room for far larger ones.
  const r = await $.process.run(['/bin/sh', '-c', SCAN_SH, 'sh', transcript, stateFile, SCAN_AWK], { timeoutMs: 120_000 })
  if (r.exitCode !== 0) return fail($, `scan exited ${r.exitCode}: ${r.stderr.slice(0, 120)}`)
  const scan = parseScan(r.stdout)
  // A local estimate (no API call): the window /context measures against, and where auto-compact runs.
  const breakdown = (await $.session.usage({ breakdown: 'summary' }).catch(() => undefined))?.context.breakdown
  const maxTokens = breakdown?.rawMaxTokens
  const compactAt = breakdown?.isAutoCompactEnabled ? breakdown.autoCompactThreshold : undefined
  await update($, stats, s => ({ ...EMPTY, ...s, scan, maxTokens: maxTokens ?? s.maxTokens, compactAt, scanError: undefined }))
}
const refresh = ($: EngineInterface) => rescan($).catch(err => fail($, String(err).slice(0, 160)))

const openDetails = ($: EngineInterface) => $.ui.open({ id: PANE, title: 'Usage details' })
// Nothing chosen yet: Context, the section most read, is the one drawn open.
const toggleSection = ($: EngineInterface, id: string) =>
  update($, stats, x => {
    const was = new Set(x.open ?? ['context'])
    if (!was.delete(id)) was.add(id)
    return { ...EMPTY, ...x, open: [...was] }
  })

const clock = (ms: number) => {
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export const register: Register = (on, options) => {
  on('session.start', async ($, e, next) => {
    // First, so a failure below never stops it. A Client that fails again is dropped again.
    $.clock.every(POLL_MS, () => void Promise.all([pollLimits($), syncFrames($)]))
    $.clock.every(BEAT_MS, () => void beatIfActive($).catch(() => undefined))
    $.clock.every(RETRY_MS, () => {
      if (down.size === 0) return
      down.clear()
      $.ui.invalidate('ui.render')
    })
    await syncFrames($)
    await $.command.register({ name: 'usage-band', description: 'Open the usage details pane (limits, context, tokens, turns, tests)' })
    // The cost so far is the baseline the next turn's own cost is measured from.
    const usd = (await $.session.usage().catch(() => undefined))?.cost?.usd
    const kept = await readKeptLimits($)
    await update($, stats, s => ({ ...EMPTY, ...s, costBase: usd ?? s.costBase, lastLimits: kept?.limits ?? s.lastLimits }))
    // Scan state of sessions untouched for two weeks is only a cache: a resumed one rescans in full.
    await $.process.run(['find', `${await configDir($)}/usage-band`, '-name', '*.state*', '-mtime', '+14', '-delete']).catch(() => undefined)
    $.clock.every(SCAN_MS, () => void scanModels($))
    // A resumed session has use of its own to count; a new one has none yet.
    const resumed = (await $.session.turns().catch(() => 1)) > 0
    $.clock.after(1, () => void scanModels($, false, resumed))
    $.clock.after(1, () => void pollLimits($))
    await beatIfActive($).catch(() => undefined)
    await refresh($)
    return next(e)
  }).catch(($, e, next) => next(e))

  on('turn.start', async ($, e, next) => {
    const started = await next(e)
    await touch($)
    await beat($).catch(() => undefined)
    return started
  }).catch(($, e, next) => next(e))

  on('turn.step', async function* ($, e, next) {
    await touch($)
    const key = `${e.agentId ?? ''}:${e.turnId}:${e.index}`
    openSteps.set(key, lastActivity)
    try {
      return yield* next(e)
    } finally {
      openSteps.delete(key)
      lastActivity = Math.max(lastActivity, await $.clock.now())
    }
  }).catch(async function* ($, e, next) {
    return yield* next(e)
  })

  on('command.run', { command: 'usage-band' }, async ($, e) => {
    const [verb, ...rest] = e.args.trim().split(/\s+/)
    if (verb === '') {
      await openDetails($)
      return { text: 'Usage details opened.' }
    }
    if (verb !== 'frame') return { text: FRAME_USAGE }
    const id = await accountId($)
    if (!id) return { text: `This window has no account id. ${FRAME_USAGE}` }
    // Fresh from the file: the launcher or another window may have changed it since the last poll.
    const mine = (await storedFrames($))[id]
    const word = rest.join(' ')
    if (word === '') return { text: (mine ? `Frame: ${mine.color} ${mine.label}, label ${mine.side}.` : 'No frame set.') + ' ' + FRAME_USAGE }
    const file = await frameFile($, id)
    if (word.toLowerCase() === 'off') await $.process.run(['rm', '-f', file])
    else {
      const t = parseFrameArgs(word)
      if (!t) return { text: FRAME_USAGE }
      // A label-less frame keeps the label already in the file; only its strip goes off.
      const label = t.label || mine?.label || ''
      await writeFile($, file, JSON.stringify({ label, color: t.color, side: t.side, at: await $.clock.now() }))
    }
    await syncFrames($)
    if (word.toLowerCase() === 'off') return { text: 'Frame removed.' }
    const now = (await storedFrames($))[id]
    return { text: now ? `Frame set: ${now.color}${now.side === 'off' ? ', label off.' : ` ${now.label}`}` : 'Frame write failed.' }
  })

  on('session.compact', async ($, e, next) => {
    const done = await next(e)
    if (e.agentId === undefined) await refresh($)
    return done
  }).catch(($, e, next) => next(e))

  // A test run sets the tests pill; a later code edit marks it stale. A run in the background has no outcome yet: its
  // result says only that it started, so the pill keeps the last one.
  on('tool.call', async ($, e, next) => {
    await touch($)
    if (e.tool === 'Bash' && isTestCommand(e.command)) {
      const ran = await next(e)
      const rec = ran.result as { stdout?: string; stderr?: string; backgroundTaskId?: string } | undefined
      if (ran.deny === undefined && !e.run_in_background && rec?.backgroundTaskId === undefined) {
        // Core sets `text` (the output as the model reads it); Bash's own record is the fallback.
        const tests = testOutcome(ran.isError === true, ran.text ?? `${rec?.stdout ?? ''}\n${rec?.stderr ?? ''}`)
        await update($, stats, s => ({ ...EMPTY, ...s, tests }))
      }
      return ran
    }
    if ((e.tool === 'Edit' || e.tool === 'Write') && isCode(e.file_path)) {
      const ran = await next(e)
      if (ran.deny === undefined && !ran.isError) {
        await update($, stats, s => (s.tests && s.tests.state !== 'stale' ? { ...s, tests: { state: 'stale' as const } } : s))
      }
      return ran
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    // Before the subagent return below: a short subagent run may see no timer beat.
    await touch($)
    await beat($).catch(() => undefined)
    if (e.agentId !== undefined) return done
    const usage = await $.session.usage().catch(() => undefined)
    // The polled figure is the account's; the reply's only fills in when polling is down. A fetch may take its whole timeout, so it runs from a timer.
    $.clock.after(1, () => void pollLimits($))
    if (usage && usage.rateLimits.length > 0) {
      await dropOldAccount($)
      const [s, now] = [await load($), await $.clock.now()]
      const { limits, stale } = liveLimits(s, usage, now)
      // Not while a newer reading of the account is kept: writing the reply's over it would date an old figure as new.
      if (!polledFresh(s, now) && !stale.has('five_hour') && !stale.has('seven_day')) await keepLimits($, limits, stale.size > 0 ? 'mixed' : 'reply').catch(() => undefined)
    }
    const usd = usage?.cost?.usd
    if (usd !== undefined) {
      await update($, stats, x => {
        const s = { ...EMPTY, ...x }
        // A total below the baseline means the ledger started over (/clear): the whole total is this turn's.
        const turn = s.costBase === undefined ? undefined : usd >= s.costBase ? usd - s.costBase : usd
        // A main turn always costs something: a zero is a turn already counted (a reload re-bases mid-turn).
        const isTurn = turn !== undefined && turn > 0
        return { ...s, costBase: usd, turnCosts: isTurn ? [...s.turnCosts, turn].slice(-10) : s.turnCosts }
      })
    }
    // The scan runs on a timer: this hook's dispatch would cut it off. Its parity check needs a ledger that has this turn.
    $.clock.after(1, () => void scanModels($, true))
    await refresh($)
    return done
  }).catch(($, e, next) => next(e))

  // A click on a card: open the details pane with that card's section first.
  on('ui.message', async ($, e, next) => {
    const toggle = (e.data as { toggle?: unknown } | null)?.toggle
    if (typeof toggle === 'string') {
      await toggleSection($, toggle)
      return {}
    }
    const pick = (e.data as { pick?: { row?: unknown; id?: unknown } } | null)?.pick
    if (pick && typeof pick.id === 'string' && (pick.row === 'period' || pick.row === 'source')) {
      const row = pick.row, id = pick.id
      if ((row === 'period' ? PERIODS : SOURCES).includes(id as never)) await update($, stats, s => ({ ...EMPTY, ...s, [row]: id }))
      return {}
    }
    const open = (e.data as { open?: unknown } | null)?.open
    if (typeof open !== 'string') return next(e)
    // The clicked card's section alone is open, scrolled to the top of the pane.
    await update($, stats, s => ({ ...EMPTY, ...s, focus: open, open: [open] }))
    await openDetails($)
    await $.ui.scroll({ to: { key: open }, in: PANE, block: 'start' }).catch(() => undefined)
    return {}
  }).catch(($, e, next) => next(e))

  // The engine draws the failed Client's site again once this answers; the render hooks leave it out.
  on('ui.fault', ($, e, next) => {
    down.add(e.surface)
    return next(e)
  })

  // Never calls next: this band replaces whatever plugins beneath would draw here.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)

    const v = buildView(await load($), await $.session.usage(), await $.clock.now())
    const alt = v.pills.map(p => p.title).join('. ')
    const table = $.ui.resolve(e)
    const { Box, Text } = table
    const opts = options ?? {}
    const look = lookOf(await accountId($), opts, await loadFrames($))
    // The panel is drawn larger by the host's padding and pulled out by one cell (Space is cells, not px;
    // shortcut: the desktop may ignore negative vertical margins, unverified).
    const room = (cols: number, strip: boolean) => slotPx(cols) + SLOT_UNDER - 2 * PANEL_PAD - (strip ? STRIP_PX - PANEL_PAD : 0)

    // The terminal: chips in its monospace cells, laid out to the region's real width; they take clicks.
    if (e.surface === 'terminal' && 'Client' in table && !down.has(e.surface)) {
      const { Client } = table as unknown as { Client: ClientEl }
      // Client props are plain JSON: the round trip drops unset fields and turns a missing cell into null.
      const props = JSON.parse(JSON.stringify({ layouts: layouts(v), ...look }))
      return <Client key="band" module="./band.client.tsx" props={props} width="100%" />
    }
    // Every other surface draws the SVG. Its cells are not monospace (the desktop's are proportional),
    // so the chips would not line up there.
    if ('Svg' in table) {
      const { Svg } = table as unknown as { Svg: SvgEl }
      const fitAt = (strip: boolean) => (look.account ? room(e.props.bodyColumns, strip) : slotPx(e.props.bodyColumns))
      const { grid: grids, strip } = pickWithLabel(look, layouts(v), (g, st) => bandWidth(...g) <= fitAt(st), g => g.length)
      const slot = fitAt(strip)
      // The bordered panel is drawn inside the SVG, so its rounded corners and the strip clip exactly.
      const side = strip ? look.labelSide : 'off'
      const svg = bandSvg(grids, slot)
      const panel = look.account ? panelSvg(look.account, side, svg) : undefined
      const whole = panel ?? svg
      const drawing = <Svg source={whole.source} width={whole.width} height={whole.height} alt={alt} />
      if (!('Client' in table) || down.has(e.surface)) return drawing
      // An Svg takes no clicks, so invisible strips lie over it, one per row of cards, each as tall as
      // its share of the drawing (rows are evenly spaced, so the strip edges fall in the gaps).
      const { Client } = table as unknown as { Client: ClientEl }
      const tops = [...new Set(svg.boxes.map(b => b.y))].sort((a, b) => a - b)
      const pct = (n: number, of: number) => `${Math.round((100 * n) / of)}%`
      const rows = tops.map(top => {
        // A two-row card belongs to every strip it spans.
        const row = JSON.parse(JSON.stringify({ boxes: svg.boxes.filter(b => b.y <= top && top < b.y + b.h), width: svg.width }))
        return (
          <Box key={`row-${top}`} width="100%" height={`${100 / tops.length}%`}>
            <Client key={`hit-${top}`} module="./hit.client.tsx" props={row} width="100%" height="100%" />
          </Box>
        )
      })
      return (
        // No size on the wrapper: a Box measures in cells, the Svg in pixels; it wraps the drawing.
        <Box position="relative">
          {drawing}
          <Box position="absolute" top={0} left={0} width="100%" height="100%" flexDirection="column">
            {panel ? (
              <>
                <Box height={pct(panel.y, whole.height)} />
                <Box height={pct(svg.height, whole.height)} flexDirection="row">
                  <Box width={pct(panel.x, whole.width)} />
                  <Box width={pct(svg.width, whole.width)} flexDirection="column">
                    {rows}
                  </Box>
                </Box>
              </>
            ) : (
              rows
            )}
          </Box>
        </Box>
      )
    }
    return (
      <Box flexDirection="row" gap={1} width={e.props.bodyColumns}>
        <Box flexGrow={1} flexShrink={1}>
          <Text dimColor wrap="truncate-end">
            {bandText(v.pills)}
          </Text>
        </Box>
      </Box>
    )
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const s = await load($)
    const usage = await $.session.usage({ breakdown: 'summary' }).catch(() => $.session.usage())
    const v = buildView(s, usage, await $.clock.now())
    const table = $.ui.resolve(e)
    const { Box, Text, Button } = table
    const Svg = 'Svg' in table ? (table as unknown as { Svg: SvgEl }).Svg : undefined
    const c = v.context
    const open = new Set(s.open ?? ['context'])
    const Client = 'Client' in table && !down.has(e.surface) ? (table as unknown as { Client: ClientEl }).Client : undefined
    const join = (...xs: (string | false | undefined)[]) => xs.filter(Boolean).join(' · ')
    const pct = (n: number) => `${n.toFixed(1).replace(/\.0$/, '')}%`
    // shortcut: the same cell-to-pixel factor as the band; measure again if the desktop changes its font.
    const barPx = Math.max(120, Math.floor((e.props.bodyColumns - 6) * 8.6))

    // This session's share as the fill's last part, in brighter(color); it takes its points from the fill's right end.
    // Accepted: in the 7-day bar the segment can cover the Fable part too, when the share exceeds the rest part.
    const withSession = (parts: { n: number; color: string }[], share: number | undefined, color: string) => {
      const fill = parts.reduce((n, p) => n + p.n, 0)
      const sh = Math.min(share ?? 0, fill)
      if (sh <= 0) return parts
      let left = sh
      const out = [...parts].reverse().map(p => {
        const take = Math.min(left, p.n)
        left -= take
        return { ...p, n: p.n - take }
      })
      return [...out.reverse(), { n: sh, color: brighter(color) }]
    }

    // A meter: coloured parts along one track, an optional amber line (auto-compact) and tick (the clock).
    const bar = (key: string, alt: string, parts: { n: number; color: string }[], total: number, marks: { at?: number; line?: number } = {}) => {
      if (total <= 0) return null
      if (Svg) {
        let x = 0
        const segs = parts
          .filter(p => p.n > 0)
          .map(p => {
            const w = (p.n / total) * barPx
            const r = `<rect x="${x.toFixed(1)}" y="2" width="${Math.max(1, w - 1.5).toFixed(1)}" height="6" fill="${p.color}"/>`
            x += w
            return r
          })
          .join('')
        const at = (v?: number) => (v === undefined ? '' : `<rect x="${((v / 100) * barPx - 1).toFixed(1)}" y="0" width="2" height="10" rx="1" fill="${marks.line === v ? '#eaa75c' : '#ecebe6'}"/>`)
        const source = `<svg xmlns="http://www.w3.org/2000/svg" width="${barPx}" height="10" viewBox="0 0 ${barPx} 10" preserveAspectRatio="none"><defs><clipPath id="r"><rect y="2" width="${barPx}" height="6" rx="3"/></clipPath></defs><rect y="2" width="${barPx}" height="6" rx="3" fill="#8a8983" fill-opacity=".25"/><g clip-path="url(#r)">${segs}</g>${at(marks.line)}${at(marks.at)}</svg>`
        // No width: the desktop fits the markup to the slot (barPx only sets the drawing's proportions).
        return <Svg key={key} source={source} height={10} alt={alt} />
      }
      const cells = Math.max(10, e.props.bodyColumns - 6)
      return (
        <Text key={key}>
          {parts.map((p, i) => <Text key={`${i}`} color={p.color}>{'━'.repeat(Math.round((p.n / total) * cells))}</Text>)}
          <Text dimColor>{'━'.repeat(Math.max(0, cells - parts.reduce((w, p) => w + Math.round((p.n / total) * cells), 0)))}</Text>
        </Text>
      )
    }
    // A row: a colour dot and the name on the left, the figure and its share right-aligned.
    const item = (label: string, value: string, share = '', o: { dot?: string; dim?: boolean } = {}) => (
      <Box key={`${label}|${value}`} flexDirection="row" justifyContent="space-between">
        <Box flexDirection="row" gap={1} flexShrink={1}>
          {o.dot !== undefined && <Text color={o.dot}>■</Text>}
          <Text dimColor={o.dim} wrap="truncate-end">{label}</Text>
        </Box>
        <Box flexDirection="row" gap={2}>
          <Text dimColor>{value}</Text>
          {share !== '' && (
            <Box width={6} justifyContent="flex-end">
              <Text dimColor={o.dim}>{share}</Text>
            </Box>
          )}
        </Box>
      </Box>
    )
    const headline = (key: string, big: string, right = '') => (
      <Box key={key} flexDirection="row" justifyContent="space-between" marginTop={1}>
        <Text bold>{big}</Text>
        <Text dimColor>{right}</Text>
      </Box>
    )
    // Phrases that wrap whole: a narrow pane moves the next phrase to its own line, never splits one.
    const note = (key: string, text: string | string[], warn = false) => (
      <Box key={key} marginTop={1} flexDirection="row" flexWrap="wrap" columnGap={2}>
        {(Array.isArray(text) ? text : [text]).map(t => (
          <Text key={t} dimColor={!warn} color={warn ? 'warning' : undefined}>
            {t}
          </Text>
        ))}
      </Box>
    )
    // A card: its title opens and closes it; closed, the summary on the right says the gist.
    const card = (id: string, title: string, summary: string, body: RenderChildren[]) => (
      <Box key={id} flexDirection="column" borderStyle="round" borderDimColor paddingX={1} marginBottom={1}>
        {Client ? (
          <Client key={`open-${id}`} module="./header.client.tsx" props={{ id, title, summary, open: open.has(id) }} width="100%" />
        ) : (
          <Box flexDirection="row" justifyContent="space-between">
            <Button key={`open-${id}`} plain onPress={() => toggleSection($, id)}>
              <Text dimColor>{open.has(id) ? '▾  ' : '▸  '}</Text>
              <Text bold>{title}</Text>
            </Button>
            {!open.has(id) && <Text dimColor>{summary}</Text>}
          </Box>
        )}
        {open.has(id) && body}
      </Box>
    )

    const PALETTE = ['#4a8df0', '#e0643a', '#1f9e6e', '#d39a1a', '#9c9b95']
    const parts = (usage.context.breakdown?.categories ?? []).filter(k => k.tokens > 0 && k.kind !== 'free')
    const live = parts.filter(k => !/deferred/i.test(k.name)).sort((x, y) => y.tokens - x.tokens)
    const deferred = parts.filter(k => /deferred/i.test(k.name))
    const color = (i: number) => PALETTE[Math.min(i, PALETTE.length - 1)]!
    const t = s.scan.tokens
    const log = s.scan.log.slice(-10)
    // turnCosts covers only turns since the band loaded: they line up with the newest turns.
    const turnCost = (i: number) => s.turnCosts[s.turnCosts.length - (log.length - i)]
    const limits = [v.limits[0], ...v.extras, v.limits[1]].filter((l): l is NonNullable<typeof l> => l !== undefined)
    const period = s.period ?? 'week'
    const source = s.source ?? 'all'
    const m = buildModels(s.models, period, source)
    const PERIOD_LABEL = { day: 'Day', week: 'Week', month: 'Month', all: 'All' } as const
    const SOURCE_LABEL = { all: 'Everything', main: 'Main', sub: 'Subagents' } as const
    const tabRow = <K extends string>(row: 'period' | 'source', ids: readonly K[], label: Record<K, string>, active: K) => (
      <Box key={row} flexDirection="row" gap={Client ? 0 : 1} marginTop={1} width="100%">
        {ids.map(id =>
          Client ? (
            // A segmented control: equal shares of the card width; a width in characters wraps in a proportional font.
            <Client key={`${row}-${id}`} module="./tab.client.tsx" props={{ row, id, label: label[id], active: id === active }} width={`${Math.floor(100 / ids.length)}%`} />
          ) : (
            <Button key={id} plain onPress={() => void update($, stats, x => ({ ...EMPTY, ...x, [row]: id }))}>
              <Text bold={id === active} underline={id === active} dimColor={id !== active}>{id === active ? `[${label[id]}]` : label[id]}</Text>
            </Button>
          ),
        )}
      </Box>
    )
    const usdText = (n: number | undefined) => (n === undefined ? 'n/a' : `$${n.toFixed(2)}`)
    // "$303.72+": a model with no price is not in the total.
    const totalText = m === undefined || m.usd === undefined ? '' : `${usdText(m.usd)}${m.unpriced > 0 ? '+' : ''}`
    const modelsBody: RenderChildren[] = [
      tabRow('period', PERIODS, PERIOD_LABEL, period),
      tabRow('source', SOURCES, SOURCE_LABEL, source),
      ...(s.modelsError ? [note('err', `Could not read the sessions: ${s.modelsError}`, true)] : []),
      ...(m === undefined
        ? [note('wait', 'Reading your sessions…')]
        : m.lines.length === 0
          ? [note('empty', 'No usage in this period.')]
          : [
              headline('h', m.usd !== undefined ? `${totalText} estimate` : `${fmtTokens(m.tokens)} tokens`, `${m.sessions} ${m.sessions === 1 ? 'session' : 'sessions'}`),
              bar('mb', m.byCost ? 'Cost by model' : 'Tokens by model', m.lines.map((l, i) => ({ n: m.byCost ? (l.usd ?? 0) : l.tokens, color: color(i) })), m.byCost ? (m.usd ?? 0) : m.tokens),
              ...m.lines.map((l, i) => item(l.model, join(fmtTokens(l.tokens), usdText(l.usd)), pct(l.share), { dot: color(i) })),
              note('basis', [m.byCost ? 'Share of estimated cost.' : 'Share of tokens.', 'Tokens include cache reads.', 'Estimated at API prices, not what a subscription pays.']),
              ...(m.unpriced > 0 ? [note('unpriced', `${m.unpriced} ${m.unpriced === 1 ? 'model has' : 'models have'} no price yet: counted in tokens only.`, true)] : []),
            ]),
      ...(s.modelsMore ? [note('more', 'Still reading older sessions: the figures grow.')] : []),
      ...(s.parity?.stale ? [note('parity', `Prices may be stale: this session's tokens price at ${usdText(s.parity.est)}, the engine says ${usdText(s.parity.engine)}.`, true)] : []),
    ]
    const verdict = s.tests && (s.tests.state === 'pass' ? 'Passed' : s.tests.state === 'fail' ? 'Failed' : 'Stale')
    const counts = s.tests && join(s.tests.passed !== undefined && `${s.tests.passed} passed`, s.tests.failed !== undefined && `${s.tests.failed} failed`)

    return (
      // At least the pane's height, so the spacer pins the version line to its bottom edge.
      <Box flexDirection="column" minHeight={e.props.scroll?.bodyRows}>
        {s.scanError && <Text color="warning">Could not read the transcript: {s.scanError}</Text>}
        {card('context', 'Context', `${Math.round(c.pct)}% · ${fmtTokens(c.used)} / ${fmtTokens(c.max)}`, [
          headline('h', `${Math.round(c.pct)}% used`, `${fmtTokens(c.used)} / ${fmtTokens(c.max)}`),
          bar('bar', `Context ${Math.round(c.pct)}% used`, live.length > 0 ? live.map((k, i) => ({ n: k.tokens, color: color(i) })) : [{ n: c.used, color: PALETTE[0]! }], c.max, { line: c.compactPct }),
          ...live.map((k, i) => item(k.name, fmtTokens(k.tokens), pct((k.tokens / c.max) * 100), { dot: color(i) })),
          ...(c.max > c.used ? [item('Free space', fmtTokens(c.max - c.used), pct(((c.max - c.used) / c.max) * 100), { dot: '#3a3a38' })] : []),
          ...deferred.map(k => item(k.name, fmtTokens(k.tokens), '—', { dot: '#5a5a57', dim: true })),
          note(
            'n',
            [
              c.compactAt !== undefined ? `${fmtTokens(Math.max(0, c.compactAt - c.used))} until auto-compact` : 'auto-compact off',
              join(c.turnsLeft !== undefined && `~${c.turnsLeft} turns`, `compacted ×${s.scan.compactions}`),
            ],
            c.alert !== undefined,
          ),
        ])}
        {card(
          'limits',
          'Limits',
          join(...limits.map(l => `${windowLabel(l.kind, 'short', l.label)} ${Math.round(l.pct)}%`)),
          limits.length === 0
            ? [note('none', 'No reading yet.')]
            : [
                ...(limits.some(l => l.stale) ? [note('stale', 'Last known figures, not live ones.')] : []),
                ...limits.flatMap(l => {
                const sess = l.session?.pct
                return [
                headline(`h-${l.kind}`, `${windowLabel(l.kind, 'long', l.label)} · ${Math.round(l.pct)}% used`, l.left !== undefined ? `resets in ${fmtSpan(l.left)}` : ''),
                ...(l.kind === 'seven_day' && v.shares.length > 0
                  ? (() => {
                      const used = v.shares.reduce((n, x) => n + x.pct, 0)
                      const rest = Math.max(0, l.pct - used)
                      return [
                        bar(`b-${l.kind}`, `${windowLabel(l.kind, 'long', l.label)} ${Math.round(l.pct)}% used`, withSession([...v.shares.map(x => ({ n: x.pct, color: FABLE })), { n: rest, color: meterColor(l.pct) }], sess, meterColor(l.pct)), 100, { at: l.mark }),
                        note(`s-${l.kind}`, `${v.shares.map(x => `${x.label} ${Math.round(x.pct)}%`).join(', ')} and other models ${Math.round(rest)}%.`),
                      ]
                    })()
                  : [bar(`b-${l.kind}`, `${windowLabel(l.kind, 'long', l.label)} ${Math.round(l.pct)}% used`, withSession([{ n: l.pct, color: meterColor(l.pct) }], sess, meterColor(l.pct)), 100, { at: l.mark })]),
                ...(l.session ? [note(`m-${l.kind}`, shareSentence(l.session, windowLabel(l.kind, 'long', l.label)))] : []),
                ...(l.unpriced ? [note(`u-${l.kind}`, unpricedSentence(l.unpriced), true)] : []),
                ...(l.fullIn !== undefined ? [note(`f-${l.kind}`, `Full in ~${fmtSpan(l.fullIn)}, before the reset.`, true)] : []),
              ]}),
              ],
        )}
        {card('tokens', 'Tokens', join(`in ${fmtTokens(t.input + t.cacheWrite)}`, `out ${fmtTokens(t.output)}`), [
          headline('h', `${fmtTokens(t.input + t.cacheWrite + t.output)} sent and received`, v.cache !== undefined ? `${Math.round(v.cache)}% cached` : ''),
          item('Input', fmtTokens(t.input + t.cacheWrite), '', { dot: ACCENT.in }),
          item('Output', fmtTokens(t.output), '', { dot: ACCENT.out }),
          item('Cache reads', fmtTokens(t.cacheRead), '', { dot: '#9c9b95', dim: true }),
        ])}
        {card('cost', 'Cost', usage.cost ? `$${usage.cost.usd.toFixed(2)}` : 'n/a', [
          headline('h', usage.cost ? `$${usage.cost.usd.toFixed(2)}` : 'n/a', `${s.scan.turns} turns`),
          ...(v.avg !== undefined ? [item('Average a turn', `$${v.avg.toFixed(2)}`)] : []),
          ...(v.last !== undefined ? [item('Last turn', `$${v.last.toFixed(2)}`)] : []),
        ])}
        {card('models', 'Models', m === undefined ? 'reading…' : join(PERIOD_LABEL[period], totalText || fmtTokens(m.tokens)), modelsBody)}
        {card(
          'turns',
          'Turns',
          join(`${s.scan.turns}`, `agent ${fmtSpan(s.scan.agentMs)}`),
          [
            headline('h', `${s.scan.turns} turns`, `agent ${fmtSpan(s.scan.agentMs)}`),
            ...(log.length === 0
              ? [note('none', 'No turns yet.')]
              : log
                  .map((turn, i) => {
                    const cost = turnCost(i)
                    return item(`${clock(turn.startAt)}  ${fmtSpan(turn.ms)}`, `ctx ${fmtTokens(turn.ctx)}`, cost !== undefined ? `$${cost.toFixed(2)}` : '')
                  })
                  .reverse()),
          ],
        )}
        {card(
          'tests',
          'Tests',
          s.tests === undefined ? 'none yet' : (verdict ?? '').toLowerCase(),
          s.tests === undefined
            ? [note('none', 'No test run seen yet.')]
            : [headline('h', verdict!, counts ?? ''), ...(s.tests.state === 'stale' ? [note('n', 'Code changed since the last run.')] : [])],
        )}
        <Box flexGrow={1} />
        <Text dimColor>usage-band v{VERSION}</Text>
      </Box>
    )
  }).catch(($, e, next) => next(e))
}
