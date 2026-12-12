// The window query (WINDOW_AWK), its figures on screen (parseWindows, sessionShare, the sentence), the heartbeat log and its
// rotation, on hand-made files: real awk and sh, which the plugin tests lack.
// Usage: node mods/usage-band/bench/window.mjs
import { execFileSync, spawn } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const work = mkdtempSync(join(tmpdir(), 'usage-band-window-'))
// Node's ESM wants file extensions; the hooks import without. Run a copy of the figures' modules with them added.
const hooks = join(work, 'hooks')
mkdirSync(hooks)
for (const f of ['models', 'prices', 'pills', 'view']) {
  const src = readFileSync(new URL(`../hooks/${f}.ts`, import.meta.url), 'utf8')
  writeFileSync(join(hooks, `${f}.ts`), src.replace(/from '(\.\/\w+)'/g, "from '$1.ts'"))
}
const { APPEND_SH, BEAT_MS, BEAT_SLACK_S, PRUNE_LOG_SH, PRUNE_TURNS_SH, WINDOW_AWK, beatLine, parseLocalStarts, parseWindows, readingLine } = await import(join(hooks, 'models.ts'))
const { sessionShare, shareSentence } = await import(join(hooks, 'view.ts'))
const SL = ['-v', `SLACK=${BEAT_SLACK_S}`, '-v', `BEAT_S=${BEAT_MS / 1000}`]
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
  const sums = { selfT: 0, selfU: 0, acctT: 0, otherU: 0 }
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
check('a moved session: in B\'s window only its B beats count', eq(query({ acc: 'B' }), { selfT: 6, selfU: 0, acctT: 14, otherU: 0 }), query({ acc: 'B' }))
check('a moved session: in A\'s window only its A beats count', eq(query({ acc: 'A' }), { selfT: 1, selfU: 0, acctT: 1, otherU: 0 }), query({ acc: 'A' }))
check('a subagent row is its parent session\'s', query({ acc: 'B' }).selfT === 6)
check('shared use: another session\'s tagged rows count for the account, not the session', query({ acc: 'B' }).acctT > query({ acc: 'B' }).selfT)

ledger([row('m1', '2026-12-11T10:05:00', 'S', 1)])
const alone = query({ acc: 'A' })
check('only this session in the window: tagged equal, nothing untagged (exact)', alone.selfT === alone.acctT && alone.selfU === 0 && alone.otherU === 0, alone)

ledger([
  row('m5', '2026-12-11T12:07:00', 'S', 1), // beats of both accounts within 90 s
  row('m6', '2026-12-11T10', 'S', 2), // an hour-only row from before 0.10.0
  row('m7', '2026-12-11T10:05:00', 'U', 4), // a session with no beats
  row('m8', '2026-12-11T10:11:31', 'S', 8), // 91 s after S's last A beat: outside the slack
])
check('beats of two accounts, an hour-only row, a session with no beats and a row past the slack are untagged', eq(query({ acc: 'A' }), { selfT: 0, selfU: 11, acctT: 0, otherU: 4 }), query({ acc: 'A' }))

const late = (o) => query({ end: '2026-12-11T17:00:00', ...o })
ledger([row('p1', '2026-12-11T14:02:00', 'P', 4, 'sub', 'claude-sonnet-5-5')])
check('a subagent row 2 minutes after the parent turn ended, with beats every 60 s, is tagged', eq(late({ acc: 'A', sid: 'P' }), { selfT: 4, selfU: 0, acctT: 4, otherU: 0 }), late({ acc: 'A', sid: 'P' }))
ledger([row('p2', '2026-12-11T14:06:31', 'P', 4, 'sub')])
check('a row with no beat within 90 s is untagged', eq(late({ acc: 'A', sid: 'P' }), { selfT: 0, selfU: 4, acctT: 0, otherU: 0 }), late({ acc: 'A', sid: 'P' }))
ledger([row('q1', '2026-12-11T16:00:00', 'Q', 2)])
check('beats of two accounts within 90 s of a row make it untagged', eq(late({ acc: 'A', sid: 'Q' }), { selfT: 0, selfU: 2, acctT: 0, otherU: 0 }) && eq(late({ acc: 'B', sid: 'Q' }), { selfT: 0, selfU: 2, acctT: 0, otherU: 0 }), late({ acc: 'A', sid: 'Q' }))
ledger([row('q2', '2026-12-11T15:58:00', 'Q', 2)])
check('one account\'s beat alone within 90 s tags the row', late({ acc: 'A', sid: 'Q' }).selfT === 2, late({ acc: 'A', sid: 'Q' }))

// The awk epoch function (no mktime on macOS awk) against JavaScript's, across month, year and leap-day edges
const secsFn = WINDOW_AWK.slice(0, WINDOW_AWK.indexOf('\nfunction add('))
for (const t of ['1970-01-01T00:00:00', '2000-02-28T23:59:59', '2000-02-29T00:00:00', '2000-03-01T00:00:00', '2024-02-29T12:34:56', '2025-01-01T00:00:00', '2024-12-31T23:59:59', '2026-12-11T10:05:00', '2100-03-01T00:00:00']) {
  const got = Number(execFileSync('awk', [...SL, '-v', `T=${t}`, `${secsFn}\nBEGIN { printf "%d\\n", secs(T) }`]).toString())
  check(`epoch: ${t}`, got === Date.parse(`${t}Z`) / 1000, got)
}

ledger([
  row('m1', '2026-12-11T10:05:00', 'S', 1),
  row('m9', '2026-12-11T12:30:00', 'S', 2), // after the scan started
  row('m10', '2026-12-11T07:59:59', 'S', 4), // before the window
])
check('rows after UPTO and before the window are left out', eq(query({ acc: 'A', end: '2026-12-11T12:00:00' }), { selfT: 1, selfU: 0, acctT: 1, otherU: 0 }), query({ acc: 'A', end: '2026-12-11T12:00:00' }))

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
const dflt = query({ acc: 'A' })
check('a "default" row against a real account is untagged (otherU), not that account\'s and not dropped', dflt.otherU === 2 && dflt.acctT === 1, dflt)
const dflt2 = query({ acc: 'default', sid: 'D' })
check('a real-account row against "default" is untagged too; the default row counts', dflt2.selfT === 2 && dflt2.otherU === 1, dflt2)
ledger([row('m13', '2026-12-11T10:25:00', 'V', 2)])
check('rows of another real account stay out of a real account\'s query', query({ acc: 'B' }).acctT === 0 && query({ acc: 'B' }).otherU === 0, query({ acc: 'B' }))

// The query's real output through the figures the screen uses
const shareOf = (acc, kind, pct, limit) => {
  const lim = 'five_hour,2026-12-11T08:00:00,;seven_day,2026-12-04T13:00:00,'
  const out = execFileSync('awk', [...SL, '-v', 'SID=S', '-v', `ACC=${acc}`, '-v', 'UPTO=2026-12-11T13:00:00', '-v', `BEATS=${BEATS}`, '-v', `BEATS1=${BEATS1}`, '-v', `LIM=${lim}`, WINDOW_AWK, join(work, 'ledger')]).toString()
  const rows = parseWindows(out, { five_hour: 'k', seven_day: 'k' }).filter(r => r.kind === kind)
  const share = sessionShare(pct, rows)
  return { share, text: share && shareSentence(share, limit) }
}
ledger([row('m1', '2026-12-11T10:05:00', 'S', 1)])
check('real output, S alone: exact', shareOf('A', 'five_hour', 14, '5-hour').text === 'This session used 14% of the 5-hour limit.', shareOf('A', 'five_hour', 14, '5-hour'))
ledger([row('m1', '2026-12-11T10:05:00', 'S', 1), row('m13', '2026-12-11T10:25:00', 'V', 2)])
check('real output, V shares the account: an estimate by price', shareOf('A', 'seven_day', 30, '7-day').text === 'This session used about 10% of the 7-day limit.', shareOf('A', 'seven_day', 30, '7-day'))
// a default-tagged session in the window is untagged use: low 14 x 1 / 4 = 3.5, high 14 x 1 / 3 = 4.67, under 5 points
ledger([row('m1', '2026-12-11T10:05:00', 'S', 1), row('m13', '2026-12-11T10:25:00', 'V', 2), row('m14', '2026-12-11T09:05:00', 'D', 1)])
check('real output, a little untagged use: the range\'s midpoint as an estimate', shareOf('A', 'five_hour', 14, '5-hour').text === 'This session used about 4% of the 5-hour limit.', shareOf('A', 'five_hour', 14, '5-hour'))
// low 30 x 1 / 13 = 2.3, high 30 x 1 / 3 = 10: 7.7 points wide
ledger([row('m1', '2026-12-11T10:05:00', 'S', 1), row('m13', '2026-12-11T10:25:00', 'V', 2), row('m14', '2026-12-11T09:05:00', 'D', 10)])
check('real output, untagged use leaving a range of 5 points or more: no share', shareOf('A', 'seven_day', 30, '7-day').share === undefined, shareOf('A', 'seven_day', 30, '7-day'))
ledger([row('m13', '2026-12-11T10:25:00', 'V', 2)])
check('real output, this session has no use in the window: no share', shareOf('A', 'five_hour', 14, '5-hour').share === undefined)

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

// Rule 6: a reading above 0 before the account's first local row in the window is outside use
const READS = join(work, 'readings'), READS1 = join(work, 'readings.1')
const LIMK = 'five_hour,2026-12-11T08:00:00,,2026-12-11T13:00;seven_day,2026-12-04T13:00:00,,2026-12-11T14:00'
const KEYS = { five_hour: '2026-12-11T13:00', seven_day: '2026-12-11T14:00' }
const at = (t) => Date.parse(`2026-12-11T${t}Z`)
const readings = (lines, file = READS) => writeFileSync(file, lines.join('\n') + '\n')
const outside = (acc = 'A') => {
  const out = execFileSync('awk', [...SL, '-v', 'SID=S', '-v', `ACC=${acc}`, '-v', 'UPTO=2026-12-11T13:00:00', '-v', `BEATS=${BEATS}`, '-v', `BEATS1=${BEATS1}`, '-v', `READS=${READS}`, '-v', `READS1=${READS1}`, '-v', `LIM=${LIMK}`, WINDOW_AWK, join(work, 'ledger')]).toString()
  const rows = parseWindows(out, KEYS)
  const starts = parseLocalStarts(out, KEYS)
  const shareFor = (kind, pct) => sessionShare(pct, rows.filter(r => r.kind === kind), starts.find(x => x.kind === kind)?.pctBefore)
  return { starts, five: shareFor('five_hour', 14), seven: shareFor('seven_day', 30) }
}
rmSync(READS1, { force: true })
ledger([row('m1', '2026-12-11T10:05:00', 'S', 1)]) // S alone on A, first local row at 10:05
check('a reading line is account kind windowKey time percent', readingLine('A', 'five_hour', '2026-12-11T13:00', at('09:30:00'), 3) === 'A five_hour 2026-12-11T13:00 2026-12-11T09:30:00 3', readingLine('A', 'five_hour', '2026-12-11T13:00', at('09:30:00'), 3))
// S's first beat on A (10:00:00) is the start of local use, before its first row
readings([readingLine('A', 'five_hour', KEYS.five_hour, at('09:30:00'), 0), readingLine('A', 'five_hour', KEYS.five_hour, at('09:59:00'), 3), readingLine('A', 'five_hour', KEYS.five_hour, at('10:00:00'), 9)])
let o = outside()
check('a reading above 0 before the first local use hides the share', o.five === undefined && eq(o.starts.find(x => x.kind === 'five_hour'), { kind: 'five_hour', key: KEYS.five_hour, firstLocal: '2026-12-11T10:00:00', pctBefore: 3 }), o)
check('a reading at the first local use\'s own second is not before it', o.starts.find(x => x.kind === 'five_hour')?.pctBefore === 3, o.starts)
check('another limit with no reading before its first local row keeps its share', o.seven?.exact === true && o.starts.find(x => x.kind === 'seven_day')?.pctBefore === undefined, o)
readings([readingLine('A', 'five_hour', KEYS.five_hour, at('09:30:00'), 0), readingLine('A', 'five_hour', KEYS.five_hour, at('10:10:00'), 14)])
o = outside()
check('a reading of 0 before the first local row shows the share', o.five?.exact === true && o.starts.find(x => x.kind === 'five_hour')?.pctBefore === 0, o)
// the turn.start beat comes 100 s before the window's start (08:00:00): still first local use, so a later reading does not hide
appendFileSync(BEATS, 'S A 2026-12-11T07:58:20\n')
readings([readingLine('A', 'five_hour', KEYS.five_hour, at('07:00:00'), 0), readingLine('A', 'five_hour', KEYS.five_hour, at('08:30:00'), 9)])
o = outside()
check('a beat 100 s before the window start is first local use: a reading above 0 after it does not hide', o.five?.exact === true && o.starts.find(x => x.kind === 'five_hour')?.firstLocal === '2026-12-11T07:58:20' && o.starts.find(x => x.kind === 'five_hour')?.pctBefore === 0, o)
writeFileSync(BEATS, readFileSync(BEATS, 'utf8').replace('S A 2026-12-11T07:58:20\n', ''))
readings([readingLine('A', 'five_hour', KEYS.five_hour, at('10:10:00'), 14)])
o = outside()
check('no reading before the first local row shows the share', o.five?.exact === true && o.starts.find(x => x.kind === 'five_hour')?.pctBefore === undefined, o)
readings([readingLine('B', 'five_hour', KEYS.five_hour, at('09:30:00'), 20), readingLine('A', 'five_hour', '2026-12-11T08:00', at('09:30:00'), 40), readingLine('A', 'seven_day', KEYS.seven_day, at('09:30:00'), 0)])
o = outside()
check('readings of another account or another windowKey are ignored', o.five?.exact === true && o.starts.find(x => x.kind === 'five_hour')?.pctBefore === undefined, o)
readings([readingLine('A', 'five_hour', KEYS.five_hour, at('09:00:00'), 2)], READS1)
readings([readingLine('A', 'five_hour', KEYS.five_hour, at('10:10:00'), 14)])
o = outside()
check('a reading in readings.1 counts', o.five === undefined && o.starts.find(x => x.kind === 'five_hour')?.pctBefore === 2, o)
rmSync(READS1)
// an untagged row of another session is local use too: its time is the first local row
ledger([row('m1', '2026-12-11T10:05:00', 'S', 1), row('m14', '2026-12-11T09:05:00', 'D', 1)])
readings([readingLine('A', 'five_hour', KEYS.five_hour, at('09:30:00'), 3)])
o = outside()
check('an untagged row starts local use: a reading after it proves nothing', o.starts.find(x => x.kind === 'five_hour')?.firstLocal === '2026-12-11T09:05:00' && o.starts.find(x => x.kind === 'five_hour')?.pctBefore === undefined, o.starts)
// a row of another real account is not local use of ACC
ledger([row('m1', '2026-12-11T10:05:00', 'S', 1), row('m2', '2026-12-11T11:05:00', 'S', 2)])
o = outside()
check('a row of another account does not start local use', o.starts.find(x => x.kind === 'five_hour')?.firstLocal === '2026-12-11T10:00:00', o.starts)
ledger([row('m2', '2026-12-11T11:05:00', 'S', 2)])
check('no local row of the account: no F line', outside().starts.length === 0, outside().starts)

// a beat of ACC starts local use before its first ledger row: the row's time is when the response ended
const BEATS_SAVED = readFileSync(BEATS, 'utf8')
appendFileSync(BEATS, 'X A 2026-12-11T09:50:00\n')
ledger([row('m1', '2026-12-11T10:05:00', 'S', 1)])
readings([readingLine('A', 'five_hour', KEYS.five_hour, at('09:55:00'), 3)])
o = outside()
check('a reading above 0 after the first beat but before the first ledger row does not hide', o.five?.exact === true && o.starts.find(x => x.kind === 'five_hour')?.firstLocal === '2026-12-11T09:50:00' && o.starts.find(x => x.kind === 'five_hour')?.pctBefore === undefined, o)
readings([readingLine('A', 'five_hour', KEYS.five_hour, at('09:45:00'), 3)])
o = outside()
check('a reading above 0 before both the first beat and the first ledger row hides', o.five === undefined && o.starts.find(x => x.kind === 'five_hour')?.pctBefore === 3, o)
appendFileSync(BEATS, 'Y B 2026-12-11T09:40:00\n')
o = outside()
check('a beat of another account does not start local use', o.starts.find(x => x.kind === 'five_hour')?.firstLocal === '2026-12-11T09:50:00', o.starts)
writeFileSync(BEATS, BEATS_SAVED)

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

rmSync(work, { recursive: true })
