import type { LocalStart, ModelRow, WindowUse } from '../types'

// Per-model usage across every session on the machine, read from every transcript under <config>/projects
// (subagent transcripts included: they are most of the files and most of the other models).
// State, in <config>/usage-band/models/:
//   offsets  one line per transcript: path TAB bytes already read. A shrunk file starts over.
//   ledger   one line per API message: id time model session main|sub in out cacheRead cacheWrite. The time is
//            YYYY-MM-DDTHH:MM:SS (UTC); rows written before 0.10.0 keep the hour alone.
//   beats    one line per heartbeat: session account time (same time form). Each window appends one every minute
//            while it works (main or subagent activity in the last 2 minutes), at each turn's start and at each turn's
//            end. It is the only link from a ledger row to an account. The scan timer rotates it (PRUNE_LOG_SH) to
//            beats.1, both kept while a beat in beats.1 is within the last 8 days.
//   readings one line per polled limit reading that changed: account kind windowKey time percent (time as in beats;
//            windowKey the limit's resetsAt to the minute, view.ts windowKey). Each window writes the first reading of
//            a window and then only a changed percent. Rotated like beats.
// Rules an agent would break:
//   1. A message counts ONCE, by its id, across all files. Streaming repeats a message over several lines and a resumed
//      or copied session repeats it in another file: the ledger is keyed by id and the last line of an id wins.
//      Never sum per file.
//   2. Ledger rows are never deleted or rewritten because a transcript left the disk. Claude Code removes old
//      transcripts after cleanupPeriodDays; the ledger is what keeps "All" longer than that.
//   3. A ledger row of session S at time t gets account A only when S has a beat by A within 90 s of t and no beat by
//      any other account in that range. A row with no beat there, beats of two accounts, or an hour-only time is
//      untagged, and untagged is never given an account (no "last account", no nearest-beat guess).
//   4. A session's share of a limit is exact when the window holds no untagged row and its tagged use equals the
//      account's tagged use; with no untagged row and other sessions, one priced estimate. Untagged rows leave a priced
//      range (view.ts sessionShare): below SHARE_RANGE_MAX points wide it shows as one estimate, its midpoint;
//      wider, the share is hidden. Never a range on screen.
//   5. "default" is the tag of a window with no account id: a stand-in, not an account. It is never the same account as
//      a real id, so a row tagged one way against a query for the other counts as untagged.
//   6. Use the ledger cannot see (claude.ai, the phone, another machine) raises the percent too, and the split would credit it
//      to local sessions. Local use of a window starts at the earlier of its first local row of the account (tagged or
//      untagged) and the account's first beat in it: a row's time is when its response ended, but the limit counts the
//      request from its start, and a beat is written at turn start, before any request. A reading above 0 taken strictly
//      before that start proves outside use: the share is hidden. No reading before it proves nothing (the share stays).
//      Outside use after local use started is not seen.
// shortcut: no pruning (about 100 bytes a message, 13 MB at 130k messages); prune rows older than a year when the ledger passes 100 MB.
// shortcut: macOS stat (-f); the mod is built and tested on macOS only.

// $1 projects dir, $2 state dir, $3 the awk program, $4 bytes to read this run (at least one file is always read).
// Exit 3: another run holds the lock (a lock older than 10 minutes is a dead run's). Prints "more" when files are left.
export const MODELS_SH = String.raw`proj=$1 sd=$2 prog=$3 budget=$4
mkdir -p "$sd"
lock="$sd/lock"
if ! mkdir "$lock" 2>/dev/null; then
  if [ -n "$(find "$lock" -maxdepth 0 -mmin +10 2>/dev/null)" ]; then rm -rf "$lock"; mkdir "$lock" 2>/dev/null || exit 3; else exit 3; fi
fi
tmp="$sd/tmp.$$"
trap 'rm -rf "$lock" "$tmp".*' EXIT HUP INT TERM
[ -f "$sd/offsets" ] || : > "$sd/offsets"
[ -f "$sd/ledger" ] || : > "$sd/ledger"
find "$proj" -name '*.jsonl' -exec stat -f '%z %N' {} + 2>/dev/null | LC_ALL=C awk -v OFFS="$sd/offsets" -v BUDGET="$budget" '
BEGIN { while ((getline l < OFFS) > 0) { i = index(l, "\t"); o[substr(l, 1, i - 1)] = substr(l, i + 1) + 0 } }
{ sz = $1 + 0; p = $0; sub(/^[0-9]+ /, "", p); off = (p in o) ? o[p] : 0; if (off > sz) off = 0
  if (sz > off) { if (got >= BUDGET) { more = 1; next } print sz "\t" off "\t" p; got += sz - off } }
END { if (more) print "more" > "/dev/stderr" }' > "$tmp.todo" 2> "$tmp.more"
if [ -s "$tmp.todo" ]; then
  tab=$(printf '\t')
  while IFS="$tab" read -r sz off p; do
    c=0; [ -z "$(tail -c 1 "$p")" ] && c=1
    [ "$c" -eq 1 ] || printf '\n'
    printf '@@F\t%s\t%s\t%s\n' "$p" "$off" "$c"
    { [ "$off" -gt 0 ] && dd bs=1 skip="$off" count=0 2>/dev/null; head -c $((sz - off)); } < "$p"
  done < "$tmp.todo" | LC_ALL=C awk -v LED="$sd/ledger" -v OFFS="$sd/offsets" -v NEW="$tmp.new" -v OFFNEW="$tmp.off" "$prog" || exit 1
  mv "$tmp.new" "$sd/ledger" && mv "$tmp.off" "$sd/offsets"
fi
[ -s "$tmp.more" ] && echo more
exit 0`

// stdin: for each file "@@F TAB path TAB offset TAB complete" and then its bytes from that offset.
// A last line with no newline yet (complete 0) is left for the next run: the offset stops before it.
export const MODELS_AWK = String.raw`function num(s, k) { if (match(s, "\"" k "\":[0-9]+")) return substr(s, RSTART + length(k) + 3, RLENGTH - length(k) - 3) + 0; return 0 }
function sess(p,   b) {
  if (match(p, /[^\/]+\/subagents\//)) return substr(p, RSTART, RLENGTH - 11)
  b = p; sub(/^.*\//, "", b); sub(/\.jsonl$/, "", b); return b
}
function proc(line,   pre, s, ts, id, m, u, i, o, r, w) {
  pre = substr(line, 1, 800)
  if (!index(pre, "\"role\":\"assistant\"")) return
  if (!match(pre, /"id":"msg_[A-Za-z0-9]+"/)) return
  id = substr(pre, RSTART + 6, RLENGTH - 7)
  if (!match(pre, /"model":"[^"]+"/)) return
  m = substr(pre, RSTART + 9, RLENGTH - 10)
  if (m == "<synthetic>") return
  s = line; ts = ""
  while (match(s, /"timestamp":"[^"]*"/)) { ts = substr(s, RSTART + 13, RLENGTH - 14); s = substr(s, RSTART + RLENGTH) }
  if (ts == "") return
  u = line
  while (match(u, /"usage":\{/)) u = substr(u, RSTART + RLENGTH)
  i = num(u, "input_tokens"); o = num(u, "output_tokens"); r = num(u, "cache_read_input_tokens"); w = num(u, "cache_creation_input_tokens")
  if (i + o + r + w == 0) return
  # The last line of an id wins (rule 1 above): streaming repeats a message with a growing output count.
  if (!(id in lh)) ls[id] = sess(path) SUBSEP (path ~ /\/subagents\// ? "sub" : "main")
  lh[id] = substr(ts, 1, 19); lm[id] = m; li[id] = i; lo[id] = o; lr[id] = r; lw[id] = w
}
function endfile() { if (have && cmpl) { proc(prev); used += length(prev) + 1 } have = 0; if (path != "") off[path] = base + used }
BEGIN {
  while ((getline rec < LED) > 0) { split(rec, f, " "); id = f[1]; lh[id] = f[2]; lm[id] = f[3]; ls[id] = f[4] SUBSEP f[5]; li[id] = f[6]; lo[id] = f[7]; lr[id] = f[8]; lw[id] = f[9] }
  close(LED)
  while ((getline rec < OFFS) > 0) { j = index(rec, "\t"); off[substr(rec, 1, j - 1)] = substr(rec, j + 1) + 0 }
  close(OFFS)
}
{
  if (substr($0, 1, 3) == "@@F") { endfile(); split($0, h, "\t"); path = h[2]; base = h[3] + 0; cmpl = h[4] + 0; used = 0; next }
  if (have) { proc(prev); used += length(prev) + 1 }
  prev = $0; have = 1
}
END {
  endfile()
  for (id in lh) { split(ls[id], a, SUBSEP); print id, lh[id], lm[id], a[1], a[2], li[id], lo[id], lr[id], lw[id] > NEW }
  for (p in off) print p "\t" off[p] > OFFNEW
  close(NEW); close(OFFNEW)
}`

// Reads the ledger once: sums per period, source and model, with distinct sessions. -v D, W, M are the hour
// (YYYY-MM-DDTHH, UTC) each window starts at. Output is a few hundred lines at most. Model * is the total of all
// models: its sessions are distinct across them, which the per-model counts cannot be added to give.
export const MODELS_QUERY_AWK = String.raw`BEGIN { cut["day"] = D; cut["week"] = W; cut["month"] = M; cut["all"] = "" }
function add(p, src, m, s,   k, q) {
  k = p SUBSEP src SUBSEP m
  I[k] += $6; O[k] += $7; R[k] += $8; Wr[k] += $9
  q = k SUBSEP s
  if (!(q in S)) { S[q] = 1; C[k]++ }
}
{
  for (p in cut) if (p == "all" || $2 >= cut[p]) { add(p, "all", $3, $4); add(p, $5, $3, $4); add(p, "all", "*", $4); add(p, $5, "*", $4) }
}
END { for (k in I) { split(k, a, SUBSEP); print "S", a[1], a[2], a[3], I[k], O[k], R[k], Wr[k], C[k] } }`

// This session's own sums per model, all time (-v SID the session id), for main transcripts alone and for everything
// with its subagents: the parity check's input. It is not known whether the engine's cost counts subagents, so both are priced.
export const MODELS_SESSION_AWK = String.raw`$4 == SID { k = $3; A[k] += $6; B[k] += $7; C[k] += $8; D[k] += $9; if ($5 == "main") { a[k] += $6; b[k] += $7; c[k] += $8; d[k] += $9 } }
END { for (k in A) { print "S all all " k, A[k], B[k], C[k], D[k], 1; if (k in a) print "S all main " k, a[k], b[k], c[k], d[k], 1 } }`

// $1 file, $2 one line. A single short write with O_APPEND (>>) lands whole, so windows sharing the file never interleave.
export const APPEND_SH = 'mkdir -p "$(dirname "$1")" && printf \'%s\\n\' "$2" >> "$1"'
export const BEAT_MS = 60_000
export const BEAT_SLACK_S = 90
export const isoSec = (ms: number) => new Date(ms).toISOString().slice(0, 19)
export const beatLine = (session: string, account: string, at: number) => `${session} ${account} ${isoSec(at)}`
export const readingLine = (account: string, kind: string, key: string, at: number, pct: number) => `${account} ${kind} ${key} ${isoSec(at)} ${pct}`

// One limit window's use by class and model (rules 3, 4 and 6 above). -v SID ACC UPTO SLACK BEAT_S (BEAT_SLACK_S, BEAT_MS / 1000) BEATS BEATS1 (beats and beats.1), READS READS1
// (readings and readings.1), and LIM: per limit "kind,start,prefix,key" joined by ";", start the window's first second, prefix
// the model ids it counts ("" for all), key its windowKey.
// A row's account: the one account with beats of the row's session within SLACK s of its time. Beats are indexed by
// session and minute, so a row looks at the few minutes around it, never at every beat. A tag of
// "default" against a real ACC (or the reverse) is not a match and not another account: the row is untagged.
// Classes: selfT (this session, ACC), selfU (this session, untagged), acctT (ACC, any session), otherU (other
// sessions, untagged). Rows of another account count nowhere. Rows after UPTO (the scan's start) are left out:
// files read after it may not be in the ledger yet.
// BF (ACC's first beat in the window) counts from BEAT_S + SLACK before it: the turn.start beat precedes the request that
// opens a window, and the window's start is rounded to the minute.
// Output: W kind class model in out cacheRead cacheWrite. Per limit with a local row (ACC's or untagged, any session):
// F kind firstLocalTime pctBefore. firstLocalTime is the earlier of that row and ACC's first beat in the window (rule 6);
// pctBefore the highest reading of ACC for that kind and key taken strictly before it, "-" when there is none.
export const WINDOW_AWK = String.raw`function secs(t,   y, m, mp, era, yoe, doe) {
  y = substr(t, 1, 4) + 0; m = substr(t, 6, 2) + 0
  if (m <= 2) y--
  era = int(y / 400); yoe = y - era * 400; mp = (m + 9) % 12
  doe = yoe * 365 + int(yoe / 4) - int(yoe / 100) + int((153 * mp + 2) / 5) + substr(t, 9, 2) - 1
  return (era * 146097 + doe - 719468) * 86400 + substr(t, 12, 2) * 3600 + substr(t, 15, 2) * 60 + substr(t, 18, 2)
}
function add(k, c,   key) { key = LK[k] SUBSEP c SUBSEP $3; I[key] += $6; O[key] += $7; R[key] += $8; Wr[key] += $9 }
BEGIN {
  nl = split(LIM, ls, ";")
  for (k = 1; k <= nl; k++) { split(ls[k], f, ","); LK[k] = f[1]; LS[k] = f[2]; LP[k] = f[3]; KEY[k] = f[4]; if (k == 1 || f[2] < MIN) MIN = f[2] }
  if (nl > 0) { lo = secs(MIN) - BEAT_S - SLACK; hi = secs(UPTO) + SLACK }
  nf = 2; fl[1] = BEATS1; fl[2] = BEATS
  for (j = 1; nl > 0 && j <= nf; j++) {
    while ((getline rec < fl[j]) > 0) {
      if (split(rec, f, " ") < 3 || length(f[3]) < 19) continue
      t = secs(f[3])
      if (t < lo || t > hi) continue
      k = f[1] SUBSEP int(t / 60); B[k] = B[k] t " " f[2] " "
      if (f[2] == ACC) for (k = 1; k <= nl; k++) if (t >= secs(LS[k]) - BEAT_S - SLACK && (!(k in BF) || t < BT[k])) { BF[k] = f[3]; BT[k] = t }
    }
    close(fl[j])
  }
}
nl > 0 && $2 >= MIN && $2 <= UPTO {
  tag = ""
  if (length($2) >= 19) {
    x = secs($2)
    for (b = int((x - SLACK) / 60); b <= int((x + SLACK) / 60) && tag != "?"; b++) {
      k = $4 SUBSEP b
      if (!(k in B)) continue
      n = split(B[k], e, " ")
      for (i = 1; i < n; i += 2) if (e[i] >= x - SLACK && e[i] <= x + SLACK) { if (tag == "") tag = e[i + 1]; else if (tag != e[i + 1]) { tag = "?"; break } }
    }
    if (tag == "?") tag = ""
  }
  if (tag != "" && (tag == "default") != (ACC == "default")) tag = ""
  if (tag != "" && tag != ACC) next
  for (k = 1; k <= nl; k++) {
    if ($2 < LS[k] || (LP[k] != "" && index($3, LP[k]) != 1)) continue
    if (!(k in FIRST) || $2 < FIRST[k]) FIRST[k] = $2
    if (tag == ACC) { add(k, "acctT"); if ($4 == SID) add(k, "selfT") }
    else add(k, $4 == SID ? "selfU" : "otherU")
  }
}
END {
  for (key in I) { split(key, a, SUBSEP); print "W", a[1], a[2], a[3], I[key], O[key], R[key], Wr[key] }
  for (k = 1; k <= nl; k++) if ((k in FIRST) && (k in BF) && BF[k] < FIRST[k]) FIRST[k] = BF[k]
  rf[1] = READS1; rf[2] = READS
  for (j = 1; j <= 2; j++) {
    if (rf[j] == "") continue
    while ((getline rec < rf[j]) > 0) {
      if (split(rec, f, " ") < 5 || f[1] != ACC) continue
      for (k = 1; k <= nl; k++) if ((k in FIRST) && f[2] == LK[k] && f[3] == KEY[k] && f[4] < FIRST[k] && (!(k in PB) || f[5] + 0 > PB[k])) PB[k] = f[5] + 0
    }
    close(rf[j])
  }
  for (k = 1; k <= nl; k++) if (k in FIRST) print "F", LK[k], FIRST[k], (k in PB) ? PB[k] : "-"
}`

// $1 log file (beats, readings), $2 cutoff (YYYY-MM-DDTHH:MM:SS), $3 size in bytes below which nothing is done, $4 the field
// holding a line's time. Rotation, never a rewrite: windows append to the file by name without a lock, so the file is only
// ever hard-linked to $1.1 (ln fails if it exists, so racing rotations never overwrite) and unlinked; the next append creates a fresh one. $1.1 is deleted once no line in it is at or after the cutoff;
// the rotation waits while it holds one.
export const PRUNE_LOG_SH = String.raw`f=$1 cut=$2 min=$3 col=$4
[ -f "$f" ] || exit 0
[ "$(stat -f %z "$f")" -gt "$min" ] || exit 0
if [ -f "$f.1" ]; then LC_ALL=C awk -v C="$cut" -v N="$col" '$N >= C { k = 1 } END { exit k }' "$f.1" && rm -f "$f.1"; fi
ln "$f" "$f.1" 2>/dev/null && rm -f "$f"
exit 0`
// $1 models dir, $2 minutes. Installed 0.10.0 windows write and read turns until they update, so a file goes only once
// nothing has written it for that long.
// shortcut: deletes the turn spans 0.10.0 wrote; drop it once no 0.10.0 install is left.
export const PRUNE_TURNS_SH = String.raw`find "$1" -maxdepth 1 -type f \( -name turns -o -name turns.1 \) -mmin +"$2" -exec rm -f {} +`
export const LOG_PRUNE_BYTES = 1_000_000
export const LOG_KEEP_MS = 8 * 86_400_000

const CLASSES = ['selfT', 'selfU', 'acctT', 'otherU'] as const
// keys: each kind's window key, so a kept result is never read against a later window.
export function parseWindows(stdout: string, keys: Record<string, string>): WindowUse[] {
  const rows: WindowUse[] = []
  for (const line of stdout.split('\n')) {
    const [tag, kind, cls, model, i, o, r, w] = line.trim().split(' ')
    if (tag !== 'W' || kind === undefined || model === undefined || keys[kind] === undefined || !(CLASSES as readonly string[]).includes(cls ?? '')) continue
    rows.push({ kind, key: keys[kind]!, cls: cls as WindowUse['cls'], model, input: Number(i) || 0, output: Number(o) || 0, cacheRead: Number(r) || 0, cacheWrite: Number(w) || 0 })
  }
  return rows
}

export function parseLocalStarts(stdout: string, keys: Record<string, string>): LocalStart[] {
  const out: LocalStart[] = []
  for (const line of stdout.split('\n')) {
    const [tag, kind, first, pb] = line.trim().split(' ')
    if (tag !== 'F' || kind === undefined || first === undefined || keys[kind] === undefined) continue
    const pct = Number(pb)
    out.push({ kind, key: keys[kind]!, firstLocal: first, ...(pb !== '-' && Number.isFinite(pct) ? { pctBefore: pct } : {}) })
  }
  return out
}

export const PERIODS = ['day', 'week', 'month', 'all'] as const
export const SOURCES = ['all', 'main', 'sub'] as const
const SPAN_MS = { day: 86_400_000, week: 7 * 86_400_000, month: 30 * 86_400_000 }

// The hour a window starts at: the hour holding now minus the span, so a window's edge is off by up to an hour.
export const hourOf = (ms: number) => new Date(ms).toISOString().slice(0, 13)
export const windowStarts = (now: number) => ({ D: hourOf(now - SPAN_MS.day), W: hourOf(now - SPAN_MS.week), M: hourOf(now - SPAN_MS.month) })

export function parseQuery(stdout: string): ModelRow[] {
  const rows: ModelRow[] = []
  for (const line of stdout.split('\n')) {
    const [tag, period, source, model, i, o, r, w, n] = line.trim().split(' ')
    if (tag !== 'S' || period === undefined || source === undefined || model === undefined) continue
    if (!(PERIODS as readonly string[]).includes(period) || !(SOURCES as readonly string[]).includes(source)) continue
    rows.push({ period: period as ModelRow['period'], source: source as ModelRow['source'], model, input: Number(i) || 0, output: Number(o) || 0, cacheRead: Number(r) || 0, cacheWrite: Number(w) || 0, sessions: Number(n) || 0 })
  }
  return rows
}
