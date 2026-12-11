// The window query (WINDOW_AWK), its figures on screen (parseWindows, sessionShare, the sentence), the turn log and its
// rotation, on hand-made files: real awk and sh, which the plugin tests lack.
// Usage: node mods/usage-band/bench/window.mjs
import { execFileSync, spawn } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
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
const { APPEND_SH, PRUNE_TURNS_SH, WINDOW_AWK, parseWindows, turnLine } = await import(join(hooks, 'models.ts'))
const { sessionShare, shareSentence } = await import(join(hooks, 'view.ts'))
const check = (name, ok, got) => {
  if (!ok) {
    console.error(`FAIL ${name}`, got === undefined ? '' : JSON.stringify(got))
    process.exitCode = 1
  } else console.log(`ok   ${name}`)
}

// Session S ran on account A, then was moved to B. Session T ran on B alone. Session U ran on B with no turn log.
writeFileSync(join(work, 'turns'), [
  'S A 2026-12-11T10:00:00 2026-12-11T10:10:00',
  'S B 2026-12-11T11:00:00 2026-12-11T11:10:00',
  'S B 2026-12-11T11:02:00 2026-12-11T11:04:00', // a subagent turn inside the main one, same account
  'T B 2026-12-11T11:20:00 2026-12-11T11:30:00',
  // two windows claim S at once: its rows in the overlap have no account
  'S A 2026-12-11T12:00:00 2026-12-11T12:10:00',
  'S B 2026-12-11T12:05:00 2026-12-11T12:15:00',
  'V A 2026-12-11T10:20:00 2026-12-11T10:30:00', // another session on A
  'D default 2026-12-11T09:00:00 2026-12-11T09:10:00', // a window with no account id
].join('\n') + '\n')
const row = (id, ts, session, input, src = 'main', model = 'claude-opus-5-5') => `${id} ${ts} ${model} ${session} ${src} ${input} 0 0 0`
const ledger = (rows) => {
  writeFileSync(join(work, 'ledger'), rows.join('\n') + '\n')
}
const query = (o) => {
  const lim = o.lim ?? 'five_hour,2026-12-11T08:00:00,'
  const keys = Object.fromEntries(lim.split(';').map(p => [p.split(',')[0], 'key']))
  const out = execFileSync('awk', ['-v', `SID=${o.sid ?? 'S'}`, '-v', `ACC=${o.acc}`, '-v', `UPTO=${o.end ?? '2026-12-11T13:00:00'}`, '-v', `TURNS=${join(work, 'turns')}`, '-v', `OLD=${join(work, 'turns.1')}`, '-v', `LIM=${lim}`, WINDOW_AWK, join(work, 'ledger')]).toString()
  const sums = { selfT: 0, selfU: 0, acctT: 0, otherU: 0 }
  for (const r of parseWindows(out, keys)) if (!o.kind || r.kind === o.kind) sums[r.cls] += r.input
  return sums
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b)

ledger([
  row('m1', '2026-12-11T10:05:00', 'S', 1), // S on A
  row('m2', '2026-12-11T11:05:00', 'S', 2), // S on B
  row('m3', '2026-12-11T11:09:59', 'S', 4, 'sub', 'claude-sonnet-5-5'), // S's subagent on B
  row('m4', '2026-12-11T11:30:01', 'T', 8), // T on B, 1 s after its span ends: inside the slack
])
check('a moved session: in B\'s window only its B turns count', eq(query({ acc: 'B' }), { selfT: 6, selfU: 0, acctT: 14, otherU: 0 }), query({ acc: 'B' }))
check('a moved session: in A\'s window only its A turns count', eq(query({ acc: 'A' }), { selfT: 1, selfU: 0, acctT: 1, otherU: 0 }), query({ acc: 'A' }))
check('a subagent row is its parent session\'s', query({ acc: 'B' }).selfT === 6)
check('shared use: another session\'s tagged rows count for the account, not the session', query({ acc: 'B' }).acctT > query({ acc: 'B' }).selfT)

ledger([row('m1', '2026-12-11T10:05:00', 'S', 1)])
const alone = query({ acc: 'A' })
check('only this session in the window: tagged equal, nothing untagged (exact)', alone.selfT === alone.acctT && alone.selfU === 0 && alone.otherU === 0, alone)

ledger([
  row('m5', '2026-12-11T12:07:00', 'S', 1), // in both of S's overlapping spans
  row('m6', '2026-12-11T10', 'S', 2), // an hour-only row from before 0.10.0
  row('m7', '2026-12-11T10:05:00', 'U', 4), // a session with no turn log
  row('m8', '2026-12-11T10:12:03', 'S', 8), // 3 s after S's A span: outside the slack
])
check('overlapping spans of two accounts, an hour-only row and a row past the slack are untagged', eq(query({ acc: 'A' }), { selfT: 0, selfU: 11, acctT: 0, otherU: 4 }), query({ acc: 'A' }))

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
check('no limits: no output', execFileSync('awk', ['-v', 'LIM=', '-v', `TURNS=${join(work, 'turns')}`, '-v', `OLD=${join(work, 'turns.1')}`, WINDOW_AWK, join(work, 'ledger')]).toString() === '')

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
  const out = execFileSync('awk', ['-v', 'SID=S', '-v', `ACC=${acc}`, '-v', 'UPTO=2026-12-11T13:00:00', '-v', `TURNS=${join(work, 'turns')}`, '-v', `OLD=${join(work, 'turns.1')}`, '-v', `LIM=${lim}`, WINDOW_AWK, join(work, 'ledger')]).toString()
  const rows = parseWindows(out, { five_hour: 'k', seven_day: 'k' }).filter(r => r.kind === kind)
  const share = sessionShare(pct, rows)
  return { share, text: share && shareSentence(share, limit) }
}
ledger([row('m1', '2026-12-11T10:05:00', 'S', 1)])
check('real output, S alone: exact', shareOf('A', 'five_hour', 14, '5-hour').text === 'This session used 14% of the 5-hour limit.', shareOf('A', 'five_hour', 14, '5-hour'))
ledger([row('m1', '2026-12-11T10:05:00', 'S', 1), row('m13', '2026-12-11T10:25:00', 'V', 2)])
check('real output, V shares the account: an estimate by price', shareOf('A', 'seven_day', 30, '7-day').text === 'This session used about 10% of the 7-day limit.', shareOf('A', 'seven_day', 30, '7-day'))
ledger([row('m1', '2026-12-11T10:05:00', 'S', 1), row('m13', '2026-12-11T10:25:00', 'V', 2), row('m14', '2026-12-11T09:05:00', 'D', 1)])
check('real output, a default-tagged session in the window: no share', shareOf('A', 'five_hour', 14, '5-hour').share === undefined)
ledger([row('m13', '2026-12-11T10:25:00', 'V', 2)])
check('real output, this session has no use in the window: no share', shareOf('A', 'five_hour', 14, '5-hour').share === undefined)

// The turns file rotation: renamed to turns.1, never rewritten
const dir = join(work, 'rot'); mkdirSync(dir)
const T = join(dir, 'turns'), T1 = `${T}.1`
const rot = (min = '1000') => execFileSync('/bin/sh', ['-c', PRUNE_TURNS_SH, 'sh', T, '2026-12-03T00:00:00', min])
const mk = (tag, day, n) => Array.from({ length: n }, (_, i) => `${tag}${i} A 2026-${day}T10:00:00 2026-${day}T10:05:00`).join('\n') + '\n'
writeFileSync(T, mk('a', '12-10', 50))
rot('100000')
check('rotation: below the limit nothing happens', existsSync(T) && !existsSync(T1))
rot()
check('rotation: over the limit with no turns.1 it rotates', !existsSync(T) && readFileSync(T1, 'utf8') === mk('a', '12-10', 50))
writeFileSync(T, mk('b', '12-11', 50))
rot()
check('rotation: a recent turns.1 means nothing happens', readFileSync(T, 'utf8') === mk('b', '12-11', 50) && readFileSync(T1, 'utf8') === mk('a', '12-10', 50))
writeFileSync(T1, mk('o', '11-01', 50))
rot()
check('rotation: an old turns.1 is deleted, then the file rotates', !existsSync(T) && readFileSync(T1, 'utf8') === mk('b', '12-11', 50))
// a span in turns.1 still tags rows: S ran on account X there, and nowhere in turns
writeFileSync(T1, 'S X 2026-12-11T10:00:00 2026-12-11T10:10:00\n')
writeFileSync(join(work, 'ledger'), row('r1', '2026-12-11T10:05:00', 'S', 3) + '\n')
const q1 = (turnsFile) => parseWindows(execFileSync('awk', ['-v', 'SID=S', '-v', 'ACC=X', '-v', 'UPTO=2026-12-11T13:00:00', '-v', `TURNS=${turnsFile}`, '-v', `OLD=${T1}`, '-v', 'LIM=five_hour,2026-12-11T08:00:00,', WINDOW_AWK, join(work, 'ledger')]).toString(), { five_hour: 'k' })
check('rotation: a span in turns.1 tags rows in the window query', q1(T).some(r => r.cls === 'selfT' && r.input === 3), q1(T))
// an append racing the rotation: after the rename it lands in a new file, and is read
writeFileSync(T, mk('c', '12-11', 50))
rmSync(T1)
rot()
appendFileSync(T, 'S X 2026-12-11T10:00:00 2026-12-11T10:10:00\n')
check('rotation: an append after the rename lands in the new file', existsSync(T1) && readFileSync(T, 'utf8') === 'S X 2026-12-11T10:00:00 2026-12-11T10:10:00\n')
check('rotation: that append is read', q1(T).some(r => r.cls === 'selfT' && r.input === 3), q1(T))

// The turn log: many windows append at once, every line lands whole
const log = join(work, 'log', 'turns')
const lines = Array.from({ length: 40 }, (_, i) => turnLine(`sess-${i}`, i % 2 ? 'acc-1' : 'default', Date.parse('2026-12-11T10:00:00Z') + i * 1000, 5000))
await Promise.all(lines.map(l => new Promise(res => spawn('/bin/sh', ['-c', APPEND_SH, 'sh', log, l]).on('close', res))))
const got = readFileSync(log, 'utf8').trim().split('\n')
check('appends at once keep every line whole', got.length === 40 && lines.every(l => got.includes(l)), got.length)
check('a turn line is session account start end, to the second', lines[0] === 'sess-0 default 2026-12-11T09:59:55 2026-12-11T10:00:00', lines[0])

rmSync(work, { recursive: true })
