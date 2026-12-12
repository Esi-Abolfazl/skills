// The window query (WINDOW_AWK), the spans query (SPANS_AWK) and the fit (calibrate), the share on screen (sessionShare), the
// heartbeat log and its rotation, on hand-made files: real awk and sh, which the plugin tests lack.
// Usage: node mods/usage-band/bench/window.mjs
import { execFileSync, spawn } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const work = mkdtempSync(join(tmpdir(), 'usage-band-window-'))
// Node's ESM wants file extensions; the hooks import without. Run a copy of the figures' modules with them added.
const hooks = join(work, 'hooks')
mkdirSync(hooks)
for (const f of ['models', 'prices', 'pills', 'view', 'calibrate']) {
  const src = readFileSync(new URL(`../hooks/${f}.ts`, import.meta.url), 'utf8')
  writeFileSync(join(hooks, `${f}.ts`), src.replace(/from '(\.\/\w+)'/g, "from '$1.ts'"))
}
const { APPEND_SH, BEAT_SLACK_S, PRUNE_LOG_SH, PRUNE_TURNS_SH, SPANS_AWK, TAG_AWK, WINDOW_AWK, beatLine, isoSec, parseSpans, parseWindows, readingLine } = await import(join(hooks, 'models.ts'))
const { sessionShare } = await import(join(hooks, 'view.ts'))
const { calibrate, factorOf } = await import(join(hooks, 'calibrate.ts'))
const SL = ['-v', `SLACK=${BEAT_SLACK_S}`]
const check = (name, ok, got) => {
  if (!ok) {
    console.error(`FAIL ${name}`, got === undefined ? '' : JSON.stringify(got))
    process.exitCode = 1
  } else console.log(`ok   ${name}`)
}

// A window's beats for a session: one a minute from `from` to `to` (both included), as its timer writes them while it works.
const beats = (session, acc, from, to) => {
  const out = []
  for (let t = Date.parse(`2026-12-11T${from}Z`); t <= Date.parse(`2026-12-11T${to}Z`); t += 60_000) out.push(`${session} ${acc} ${new Date(t).toISOString().slice(0, 19)}`)
  return out
}
// Session S ran on account A, then was moved to B. Session T ran on B alone. Session U ran on B with no beats.
const BEATS = join(work, 'beats'), BEATS1 = join(work, 'beats.1')
writeFileSync(BEATS, [
  ...beats('S', 'A', '10:00:00', '10:10:00'),
  ...beats('S', 'B', '11:00:00', '11:10:00'),
  ...beats('T', 'B', '11:20:00', '11:30:00'),
  // two windows beat for S at once: its rows in the overlap have no account
  ...beats('S', 'A', '12:00:00', '12:10:00'),
  ...beats('S', 'B', '12:05:00', '12:15:00'),
  ...beats('V', 'A', '10:20:00', '10:30:00'), // another session on A
  ...beats('D', 'default', '09:00:00', '09:10:00'), // a window with no account id
  // P on A: its main turn ended at 14:00, its background subagent worked on until 14:05, so the timer beat on
  ...beats('P', 'A', '13:50:00', '14:05:00'),
  // Q: windows of two accounts beat for it 2 minutes 20 s apart
  'Q A 2026-12-11T15:59:00',
  'Q B 2026-12-11T16:01:20',
].join('\n') + '\n')
const row = (id, ts, session, input, src = 'main', model = 'claude-opus-5-5') => `${id} ${ts} ${model} ${session} ${src} ${input} 0 0 0`
const ledger = (rows) => {
  writeFileSync(join(work, 'ledger'), rows.join('\n') + '\n')
}
const query = (o) => {
  const lim = o.lim ?? 'five_hour,2026-12-11T08:00:00,'
  const keys = Object.fromEntries(lim.split(';').map(p => [p.split(',')[0], 'key']))
  const out = execFileSync('awk', [...SL, '-v', `SID=${o.sid ?? 'S'}`, '-v', `ACC=${o.acc}`, '-v', `UPTO=${o.end ?? '2026-12-11T13:00:00'}`, '-v', `BEATS=${BEATS}`, '-v', `BEATS1=${BEATS1}`, '-v', `LIM=${lim}`, WINDOW_AWK, join(work, 'ledger')]).toString()
  const sums = { selfT: 0, selfU: 0 }
  for (const r of parseWindows(out, keys)) if (!o.kind || r.kind === o.kind) sums[r.cls] += r.input
  return sums
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b)

ledger([
  row('m1', '2026-12-11T10:05:00', 'S', 1), // S on A
  row('m2', '2026-12-11T11:05:00', 'S', 2), // S on B
  row('m3', '2026-12-11T11:09:59', 'S', 4, 'sub', 'claude-sonnet-5-5'), // S's subagent on B
  row('m4', '2026-12-11T11:31:29', 'T', 8), // T on B, 89 s after its last beat: inside the slack
])
check('a moved session: in B\'s window only its B beats count, with its subagent row; another session\'s rows count nowhere', eq(query({ acc: 'B' }), { selfT: 6, selfU: 0 }), query({ acc: 'B' }))
check('a moved session: in A\'s window only its A beats count', eq(query({ acc: 'A' }), { selfT: 1, selfU: 0 }), query({ acc: 'A' }))

ledger([
  row('m5', '2026-12-11T12:07:00', 'S', 1), // beats of both accounts within 90 s
  row('m6', '2026-12-11T10', 'S', 2), // an hour-only row from before 0.10.0
  row('m7', '2026-12-11T10:05:00', 'U', 4), // a session with no beats
  row('m8', '2026-12-11T10:11:31', 'S', 8), // 91 s after S's last A beat: outside the slack
])
check('beats of two accounts, an hour-only row and a row past the slack are untagged', eq(query({ acc: 'A' }), { selfT: 0, selfU: 11 }), query({ acc: 'A' }))
check('a session with no beats is untagged', eq(query({ acc: 'A', sid: 'U' }), { selfT: 0, selfU: 4 }), query({ acc: 'A', sid: 'U' }))

const late = (o) => query({ end: '2026-12-11T17:00:00', ...o })
ledger([row('p1', '2026-12-11T14:02:00', 'P', 4, 'sub', 'claude-sonnet-5-5')])
check('a subagent row 2 minutes after the parent turn ended, with beats every 60 s, is tagged', eq(late({ acc: 'A', sid: 'P' }), { selfT: 4, selfU: 0 }), late({ acc: 'A', sid: 'P' }))
ledger([row('p2', '2026-12-11T14:06:31', 'P', 4, 'sub')])
check('a row with no beat within 90 s is untagged', eq(late({ acc: 'A', sid: 'P' }), { selfT: 0, selfU: 4 }), late({ acc: 'A', sid: 'P' }))
ledger([row('q1', '2026-12-11T16:00:00', 'Q', 2)])
check('beats of two accounts within 90 s of a row make it untagged', eq(late({ acc: 'A', sid: 'Q' }), { selfT: 0, selfU: 2 }) && eq(late({ acc: 'B', sid: 'Q' }), { selfT: 0, selfU: 2 }), late({ acc: 'A', sid: 'Q' }))
ledger([row('q2', '2026-12-11T15:58:00', 'Q', 2)])
check('one account\'s beat alone within 90 s tags the row', late({ acc: 'A', sid: 'Q' }).selfT === 2, late({ acc: 'A', sid: 'Q' }))

// The awk epoch function (no mktime on macOS awk) against JavaScript's, across month, year and leap-day edges
const secsFn = TAG_AWK
for (const t of ['1970-01-01T00:00:00', '2000-02-28T23:59:59', '2000-02-29T00:00:00', '2000-03-01T00:00:00', '2024-02-29T12:34:56', '2025-01-01T00:00:00', '2024-12-31T23:59:59', '2026-12-11T10:05:00', '2100-03-01T00:00:00']) {
  const got = Number(execFileSync('awk', [...SL, '-v', `T=${t}`, `${secsFn}\nBEGIN { printf "%d\\n", secs(T) }`]).toString())
  check(`epoch: ${t}`, got === Date.parse(`${t}Z`) / 1000, got)
}

ledger([
  row('m1', '2026-12-11T10:05:00', 'S', 1),
  row('m9', '2026-12-11T12:30:00', 'S', 2), // after the scan started
  row('m10', '2026-12-11T07:59:59', 'S', 4), // before the window
])
check('rows after UPTO and before the window are left out', eq(query({ acc: 'A', end: '2026-12-11T12:00:00' }), { selfT: 1, selfU: 0 }), query({ acc: 'A', end: '2026-12-11T12:00:00' }))

ledger([
  row('m1', '2026-12-11T10:05:00', 'S', 1),
  row('m11', '2026-12-11T10:06:00', 'S', 2, 'main', 'claude-fable-5-2'),
])
const lim = 'seven_day,2026-12-04T13:00:00,;seven_day_fable,2026-12-04T13:00:00,claude-fable-;five_hour,2026-12-11T10:05:30,'
check('the Fable window counts claude-fable-* rows only', query({ acc: 'A', lim, kind: 'seven_day_fable' }).selfT === 2 && query({ acc: 'A', lim, kind: 'seven_day' }).selfT === 3)
check('each limit uses its own window start', query({ acc: 'A', lim, kind: 'five_hour' }).selfT === 2)
check('no limits: no output', execFileSync('awk', [...SL, '-v', 'LIM=', '-v', `BEATS=${BEATS}`, '-v', `BEATS1=${BEATS1}`, WINDOW_AWK, join(work, 'ledger')]).toString() === '')

// "default" is a stand-in, not an account (rule 5): against a real ACC it is untagged, and the reverse
ledger([
  row('m1', '2026-12-11T10:05:00', 'S', 1), // S on A
  row('m12', '2026-12-11T09:05:00', 'D', 2), // D on "default"
])
check('a "default" row against a real account is untagged, not dropped', eq(query({ acc: 'A', sid: 'D' }), { selfT: 0, selfU: 2 }), query({ acc: 'A', sid: 'D' }))
check('a real-account row against "default" is untagged too; a default row counts as tagged', eq(query({ acc: 'default' }), { selfT: 0, selfU: 1 }) && eq(query({ acc: 'default', sid: 'D' }), { selfT: 2, selfU: 0 }), query({ acc: 'default' }))
ledger([row('m13', '2026-12-11T10:25:00', 'V', 2)])
check('rows of another real account stay out of a real account\'s query', eq(query({ acc: 'B', sid: 'V' }), { selfT: 0, selfU: 0 }), query({ acc: 'B', sid: 'V' }))

// The beats file rotation: renamed to beats.1, never rewritten
const dir = join(work, 'rot'); mkdirSync(dir)
const T = join(dir, 'beats'), T1 = `${T}.1`
const rot = (min = '1000') => execFileSync('/bin/sh', ['-c', PRUNE_LOG_SH, 'sh', T, '2026-12-03T00:00:00', min, '3'])
const mk = (tag, day, n) => Array.from({ length: n }, (_, i) => `${tag}${i} A 2026-${day}T10:00:00`).join('\n') + '\n'
writeFileSync(T, mk('a', '12-10', 50))
rot('100000')
check('rotation: below the limit nothing happens', existsSync(T) && !existsSync(T1))
rot()
check('rotation: over the limit with no beats.1 it rotates', !existsSync(T) && readFileSync(T1, 'utf8') === mk('a', '12-10', 50))
writeFileSync(T, mk('b', '12-11', 50))
rot()
check('rotation: a recent beats.1 means nothing happens', readFileSync(T, 'utf8') === mk('b', '12-11', 50) && readFileSync(T1, 'utf8') === mk('a', '12-10', 50))
writeFileSync(T1, mk('o', '11-01', 50))
rot()
check('rotation: an old beats.1 is deleted, then the file rotates', !existsSync(T) && readFileSync(T1, 'utf8') === mk('b', '12-11', 50))
// two rotations racing on the same files: one links, the other finds beats.1 taken and changes nothing
rmSync(T1)
writeFileSync(T, mk('r', '12-11', 50))
const racers = await Promise.all([1, 2].map(() => new Promise(res => spawn('/bin/sh', ['-c', PRUNE_LOG_SH, 'sh', T, '2026-12-03T00:00:00', '1000', '3']).on('close', res))))
check('rotation: two racing rotations exit 0 and leave beats.1 whole', racers.every(c => c === 0) && !existsSync(T) && readFileSync(T1, 'utf8') === mk('r', '12-11', 50), racers)
writeFileSync(T1, mk('b', '12-11', 50))
// leftover turn spans of 0.10.0: installed 0.10.0 windows still use them, so only a file untouched for 8 days goes
const turns = join(dir, 'turns'), turns1 = join(dir, 'turns.1')
writeFileSync(turns, 'S A 2026-12-11T10:00:00 2026-12-11T10:10:00\n')
writeFileSync(turns1, 'S A 2026-12-11T10:00:00 2026-12-11T10:10:00\n')
const nineDays = (Date.now() - 9 * 86_400_000) / 1000
utimesSync(turns1, nineDays, nineDays)
execFileSync('/bin/sh', ['-c', PRUNE_TURNS_SH, 'sh', dir, String(8 * 1440)])
check('turns: a fresh turns file is kept', existsSync(turns))
check('turns: a 9-day-old turns.1 is deleted', !existsSync(turns1))
utimesSync(turns, nineDays, nineDays)
execFileSync('/bin/sh', ['-c', PRUNE_TURNS_SH, 'sh', dir, String(8 * 1440)])
check('turns: once 9 days old, turns is deleted too', !existsSync(turns) && existsSync(T1))
// a beat in beats.1 still tags rows: S ran on account X there, and nowhere in beats
writeFileSync(T1, 'S X 2026-12-11T10:05:30\n')
writeFileSync(join(work, 'ledger'), row('r1', '2026-12-11T10:05:00', 'S', 3) + '\n')
const q1 = (beatsFile) => parseWindows(execFileSync('awk', [...SL, '-v', 'SID=S', '-v', 'ACC=X', '-v', 'UPTO=2026-12-11T13:00:00', '-v', `BEATS=${beatsFile}`, '-v', `BEATS1=${T1}`, '-v', 'LIM=five_hour,2026-12-11T08:00:00,', WINDOW_AWK, join(work, 'ledger')]).toString(), { five_hour: 'k' })
check('rotation: a beat in beats.1 tags rows in the window query', q1(T).some(r => r.cls === 'selfT' && r.input === 3), q1(T))
// an append racing the rotation: after the rename it lands in a new file, and is read
writeFileSync(T, mk('c', '12-11', 50))
rmSync(T1)
rot()
appendFileSync(T, 'S X 2026-12-11T10:05:30\n')
check('rotation: an append after the rename lands in the new file', existsSync(T1) && readFileSync(T, 'utf8') === 'S X 2026-12-11T10:05:30\n')
check('rotation: that append is read', q1(T).some(r => r.cls === 'selfT' && r.input === 3), q1(T))

// The beat log: many windows append at once, every line lands whole
const log = join(work, 'log', 'beats')
const lines = Array.from({ length: 40 }, (_, i) => beatLine(`sess-${i}`, i % 2 ? 'acc-1' : 'default', Date.parse('2026-12-11T10:00:00Z') + i * 1000))
await Promise.all(lines.map(l => new Promise(res => spawn('/bin/sh', ['-c', APPEND_SH, 'sh', log, l]).on('close', res))))
const got = readFileSync(log, 'utf8').trim().split('\n')
check('appends at once keep every line whole', got.length === 40 && lines.every(l => got.includes(l)), got.length)
check('a beat line is session account time, to the second', lines[0] === 'sess-0 default 2026-12-11T10:00:00', lines[0])

// the readings file rotates like beats, its time in field 4
const R = join(dir, 'readings'), R1 = `${R}.1`
const mkr = (day, n) => Array.from({ length: n }, (_, i) => `A five_hour 2026-${day}T13:00 2026-${day}T10:00:00 ${i}`).join('\n') + '\n'
const rotr = () => execFileSync('/bin/sh', ['-c', PRUNE_LOG_SH, 'sh', R, '2026-12-03T00:00:00', '1000', '4'])
writeFileSync(R, mkr('12-10', 50))
rotr()
check('readings rotation: over the limit it rotates', !existsSync(R) && readFileSync(R1, 'utf8') === mkr('12-10', 50))
writeFileSync(R, mkr('12-11', 50))
rotr()
check('readings rotation: a recent readings.1 means nothing happens', readFileSync(R, 'utf8') === mkr('12-11', 50) && readFileSync(R1, 'utf8') === mkr('12-10', 50))
writeFileSync(R1, mkr('11-01', 50))
rotr()
check('readings rotation: an old readings.1 is deleted, then the file rotates', !existsSync(R) && readFileSync(R1, 'utf8') === mkr('12-11', 50))

// The rate (SPANS_AWK, then calibrate) on hand-made readings, ledger and beats: the real awk and fit.
const SD = join(work, 'spans')
mkdirSync(SD)
const OPUS = 'claude-opus-5-5' // US$ 20 per million output tokens
const SONNET = 'claude-sonnet-5-5' // US$ 10 per million output tokens
const outFor = (usd, model = OPUS) => Math.round((usd / (model === OPUS ? 20 : 10)) * 1e6)
const spansOf = (acc, upto) => {
  const out = execFileSync('env', ['LC_ALL=C', 'awk', ...SL, '-v', `ACC=${acc}`, '-v', `BEATS=${join(SD, 'beats')}`, '-v', `BEATS1=${join(SD, 'beats.1')}`, '-v', `READS=${join(SD, 'readings')}`, '-v', `READS1=${join(SD, 'readings.1')}`, '-v', 'FROM=2026-12-05T00:00:00', '-v', `UPTO=${upto}`, '-v', 'KINDS=five_hour,;seven_day,', SPANS_AWK, join(SD, 'ledger')]).toString()
  const { pairs, uses } = parseSpans(out)
  return calibrate(pairs, uses).find(c => c.kind === 'five_hour')
}
// A 5-hour window of work, minute by minute: cost(m) is session S's use in minute m (a row 30 s in, a beat every minute it
// works), outside(m) the points other devices add. The poll reads the limit `lag` s after each minute and logs the whole
// percent on change, from two windows (each line twice).
let seed = 7
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
// model(m) is the model minute m's work runs on; weight[model] how much more or less of the limit one priced US$ of it takes.
const simulate = ({ rate, cost, outside = () => 0, lag = 37, delay = 0, model = () => OPUS, weight = {} }) => {
  const start = Date.parse('2026-12-11T08:00:00Z')
  const rows = [], beatsOut = [], reads = []
  const costs = Array.from({ length: 300 }, (_, m) => cost(m))
  let pct = 0, last = -1
  const usd = { [OPUS]: 0, [SONNET]: 0 }
  for (let m = 0; m < 300; m++) {
    const t = start + m * 60_000, c = costs[m]
    if (c > 0) {
      rows.push(row(`s${m}`, isoSec(t + 30_000), 'S', 0, 'main', model(m)).replace(/ 0 0 0 0$/, ` 0 ${outFor(c, model(m))} 0 0`))
      usd[model(m)] += c
      beatsOut.push(`S A ${isoSec(t + 20_000)}`)
    }
    pct += rate * (costs[m - delay] ?? 0) * (weight[model(m - delay)] ?? 1) + outside(m)
    const v = Math.floor(pct)
    if (v !== last) {
      const line = readingLine('A', 'five_hour', '2026-12-11T13:00', t + 60_000 + lag * 1000, v)
      reads.push(line, line)
      last = v
    }
  }
  writeFileSync(join(SD, 'ledger'), rows.join('\n') + '\n')
  writeFileSync(join(SD, 'beats'), beatsOut.join('\n') + '\n')
  writeFileSync(join(SD, 'readings'), reads.join('\n') + '\n')
  return { ...spansOf('A', '2026-12-11T13:30:00'), usd }
}
const RATE = 1.6
const work5h = (m) => (m % 37 < 4 ? 0 : 0.05 + 0.3 * rand())
// The bar moves two minutes after the work that caused it (poll and ledger lag), so each pause in work starts with a
// run of no-local-use pairs that carries the last minutes' rise; the span must keep it.
// The work mixes Opus and Sonnet, the share of Sonnet changing by 37-minute cycle; Sonnet takes 0.8 x the limit per priced
// US$. The factors are normalised, so the effective rates (rate x factor, what sessionShare uses) must keep their 0.8
// ratio and the cost-weighted effective rate must equal the true one.
const SONNET_W = 0.8
const share = [2, 5, 8]
const mixModel = (m) => ((m * 7) % 10 < share[Math.floor(m / 37) % 3] ? SONNET : OPUS)
const fit = simulate({ rate: RATE, cost: work5h, delay: 3, model: mixModel, weight: { [SONNET]: SONNET_W } })
const eff = (f, m) => f.rate * factorOf(f, m === OPUS ? 'opus' : 'sonnet')
const usdTotal = fit.usd[OPUS] + fit.usd[SONNET]
const trueRate = (RATE * (fit.usd[OPUS] + SONNET_W * fit.usd[SONNET])) / usdTotal
const gotRate = (eff(fit, OPUS) * fit.usd[OPUS] + eff(fit, SONNET) * fit.usd[SONNET]) / usdTotal
check('the fit recovers a hand-made rate and the Sonnet to Opus ratio under whole-percent readings and a 37 s poll lag', fit.kept >= 8 && Math.abs(eff(fit, SONNET) / eff(fit, OPUS) / SONNET_W - 1) < 0.1 && Math.abs(gotRate / trueRate - 1) < 0.05, { fit, trueRate, gotRate })
// Outside use: 30 minutes of it alone (pure outside pairs, 30 points), then three 15-minute stretches on top of local use
// (spans mixed with it, 27 points). Either one left in raises the rate by more than 5%.
const OUT_ALONE = (m) => m >= 100 && m < 130
const OUT_MIXED = (m) => [40, 160, 240].some(s => m >= s && m < s + 15)
const mixed = simulate({ rate: RATE, cost: (m) => (OUT_ALONE(m) ? 0 : work5h(m)), outside: (m) => (OUT_ALONE(m) ? 1 : OUT_MIXED(m) ? 0.6 : 0) })
check('outside use alone and mixed into spans leaves the rate within 5%, so a figure within the gap limit', mixed !== undefined && mixed.kept >= 8 && Math.abs(eff(mixed, OPUS) - RATE) / RATE < 0.05, mixed)

// The real data path: files through SPANS_AWK and WINDOW_AWK into sessionShare. Ten 20-minute spans, each a rise of 6
// points for US$ 3 of Opus (rate 2), sessions S and T taking turns; between spans 5 and 6, 4 points of outside use with no
// local row; a row of another account inside span 2. S's share is its own US$ 15 x 2 = 30, never the bar (64) split.
{
  const start = Date.parse('2026-12-11T08:00:00Z')
  const rows = [], beatsOut = [], reads = []
  let t = start, v = 0
  reads.push(readingLine('A', 'five_hour', '2026-12-11T13:00', t, 0))
  for (let i = 0; i < 10; i++) {
    if (i === 5) {
      t += 10 * 60_000; v += 4
      reads.push(readingLine('A', 'five_hour', '2026-12-11T13:00', t, v))
    }
    const sid = i % 2 ? 'T' : 'S', at = t + 10 * 60_000
    rows.push(`r${i} ${isoSec(at)} ${OPUS} ${sid} main 0 ${outFor(3)} 0 0`)
    beatsOut.push(`${sid} A ${isoSec(at - 30_000)}`)
    if (i === 2) {
      rows.push(`o${i} ${isoSec(at + 60_000)} ${OPUS} Z main 0 ${outFor(50)} 0 0`)
      beatsOut.push(`Z B ${isoSec(at + 50_000)}`)
    }
    t += 20 * 60_000; v += 6
    reads.push(readingLine('A', 'five_hour', '2026-12-11T13:00', t, v))
  }
  writeFileSync(join(SD, 'ledger'), rows.join('\n') + '\n')
  writeFileSync(join(SD, 'beats'), beatsOut.join('\n') + '\n')
  writeFileSync(join(SD, 'readings'), reads.join('\n') + '\n')
  const cal = spansOf('A', '2026-12-11T12:00:00')
  const out = execFileSync('env', ['LC_ALL=C', 'awk', ...SL, '-v', 'SID=S', '-v', 'ACC=A', '-v', 'UPTO=2026-12-11T12:00:00', '-v', `BEATS=${join(SD, 'beats')}`, '-v', `BEATS1=${join(SD, 'beats.1')}`, '-v', 'LIM=five_hour,2026-12-11T08:00:00,', WINDOW_AWK, join(SD, 'ledger')]).toString()
  const share = sessionShare(v, parseWindows(out, { five_hour: 'k' }), cal)
  check('real files: S\'s share is its own cost times the fitted rate (15 x 2 = 30)', cal?.kept === 10 && Math.abs(cal.rate - 2) < 1e-9 && share !== undefined && Math.abs(share.pct - 30) < 1e-9, { cal, share })
}

rmSync(work, { recursive: true })
