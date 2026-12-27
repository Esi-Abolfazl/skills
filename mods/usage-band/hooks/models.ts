import type { ModelRow, SpanPair, SpanUse, WindowUse } from '../types'

// Per-model usage across every session on the machine, read from every transcript under <config>/projects
// (subagent transcripts included: they are most of the files and most of the other models).
// State, in <config>/usage-band/models/:
//   offsets.2  one line per transcript: path TAB bytes already read. A shrunk file starts over.
//   ledger.2   one line per API message: id time model session main|sub in out cacheRead cacheWrite cacheWrite1h (the
//            1 hour part of cacheWrite). The time is YYYY-MM-DDTHH:MM:SS (UTC); rows written before 0.10.0 keep the hour alone.
//            Seeded once from the 9-column ledger of 0.11.0, then every transcript still on disk is read again for the
//            split. A file of its own, since a 0.11.0 window still open rewrites its ledger without the last column.
//            shortcut: the old ledger and offsets stay on disk (about 20 MB); delete them once no 0.11.0 install is left.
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
//   4. A session's share of a limit is its own tagged rows priced at API rates times the learned rate (hooks/calibrate.ts),
//      never the bar divided among local sessions: use the ledger cannot see (claude.ai, the phone, another machine) is in
//      the bar. The rate comes from many spans of the bar's rise against this Mac's use, with outside-use pairs left out
//      and spans that rose more than this Mac's use explains dropped. Own untagged rows leave a range (view.ts
//      sessionShare): within the gap limit it shows as one estimate, its midpoint; wider, the share is hidden. Never a
//      range on screen, and never a figure without the ≈: no local check proves the bar holds no outside use.
//      The 7-day rate is the 5-hour rate times how much the two bars rise together (hooks/calibrate.ts), never a fit of
//      its own while that is known. A bar reset early starts over: use from before the reset is not in it.
//   5. "default" is the tag of a window with no account id: a stand-in, not an account. It is never the same account as
//      a real id, so a row tagged one way against a query for the other counts as untagged.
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
led="$sd/ledger.2" offs="$sd/offsets.2"
if [ ! -f "$led" ]; then
  if [ -f "$sd/ledger" ]; then cp "$sd/ledger" "$tmp.seed" && mv "$tmp.seed" "$led" || exit 1; else : > "$led"; fi
fi
[ -f "$offs" ] || : > "$offs"
find "$proj" -name '*.jsonl' -exec stat -f '%z %N' {} + 2>/dev/null | LC_ALL=C awk -v OFFS="$offs" -v BUDGET="$budget" '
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
  done < "$tmp.todo" | LC_ALL=C awk -v LED="$led" -v OFFS="$offs" -v NEW="$tmp.new" -v OFFNEW="$tmp.off" "$prog" || exit 1
  mv "$tmp.new" "$led" && mv "$tmp.off" "$offs"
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
  lh[id] = substr(ts, 1, 19); lm[id] = m; li[id] = i; lo[id] = o; lr[id] = r; lw[id] = w; lh1[id] = num(u, "ephemeral_1h_input_tokens")
}
function endfile() { if (have && cmpl) { proc(prev); used += length(prev) + 1 } have = 0; if (path != "") off[path] = base + used }
BEGIN {
  while ((getline rec < LED) > 0) { split(rec, f, " "); id = f[1]; lh[id] = f[2]; lm[id] = f[3]; ls[id] = f[4] SUBSEP f[5]; li[id] = f[6]; lo[id] = f[7]; lr[id] = f[8]; lw[id] = f[9]; lh1[id] = f[10] + 0 }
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
  for (id in lh) { split(ls[id], a, SUBSEP); print id, lh[id], lm[id], a[1], a[2], li[id], lo[id], lr[id], lw[id], lh1[id] > NEW }
  for (p in off) print p "\t" off[p] > OFFNEW
  close(NEW); close(OFFNEW)
}`

// Reads the ledger once: sums per period, source and model, with distinct sessions. -v D, W, M are the hour
// (YYYY-MM-DDTHH, UTC) each window starts at. Output is a few hundred lines at most. Model * is the total of all
// models: its sessions are distinct across them, which the per-model counts cannot be added to give.
export const MODELS_QUERY_AWK = String.raw`BEGIN { cut["day"] = D; cut["week"] = W; cut["month"] = M; cut["all"] = "" }
function add(p, src, m, s,   k, q) {
  k = p SUBSEP src SUBSEP m
  I[k] += $6; O[k] += $7; R[k] += $8; Wr[k] += $9; H1[k] += $10
  q = k SUBSEP s
  if (!(q in S)) { S[q] = 1; C[k]++ }
}
{
  for (p in cut) if (p == "all" || $2 >= cut[p]) { add(p, "all", $3, $4); add(p, $5, $3, $4); add(p, "all", "*", $4); add(p, $5, "*", $4) }
}
END { for (k in I) { split(k, a, SUBSEP); print "S", a[1], a[2], a[3], I[k], O[k], R[k], Wr[k], C[k], H1[k] } }`

// The query above through a file every window shares: a summary younger than $2 minutes is printed as it is, else the
// ledger is read and the result kept. $1 summary, $2 minutes, $3 ledger ("" to read a young summary only), $4 the query
// program, $5 to $7 D, W and M. Exit 4: no young summary and no ledger given.
export const SUMMARY_SH = String.raw`if [ -n "$(find "$1" -mmin -"$2" 2>/dev/null)" ]; then cat "$1"; exit; fi
[ -n "$3" ] || exit 4
trap 'rm -f "$1.$$"' EXIT HUP INT TERM
LC_ALL=C awk -v D="$5" -v W="$6" -v M="$7" "$4" "$3" > "$1.$$" && mv "$1.$$" "$1" && cat "$1"`

// This session's own sums per model, all time (-v SID the session id), for main transcripts alone and for everything
// with its subagents: the parity check's input. It is not known whether the engine's cost counts subagents, so both are priced.
export const MODELS_SESSION_AWK = String.raw`$4 == SID { k = $3; A[k] += $6; B[k] += $7; C[k] += $8; D[k] += $9; E[k] += $10; if ($5 == "main") { a[k] += $6; b[k] += $7; c[k] += $8; d[k] += $9; e[k] += $10 } }
END { for (k in A) { print "S all all " k, A[k], B[k], C[k], D[k], 1, E[k]; if (k in a) print "S all main " k, a[k], b[k], c[k], d[k], 1, e[k] } }`

// $1 file, $2 one line. A single short write with O_APPEND (>>) lands whole, so windows sharing the file never interleave.
export const APPEND_SH = 'mkdir -p "$(dirname "$1")" && printf \'%s\\n\' "$2" >> "$1"'
export const BEAT_MS = 60_000
export const BEAT_SLACK_S = 90
export const isoSec = (ms: number) => new Date(ms).toISOString().slice(0, 19)
export const beatLine = (session: string, account: string, at: number) => `${session} ${account} ${isoSec(at)}`
export const readingLine = (account: string, kind: string, key: string, at: number, pct: number) => `${account} ${kind} ${key} ${isoSec(at)} ${pct}`

// Shared by WINDOW_AWK and SPANS_AWK, so both tag a row the same way (rules 3 and 5). Inputs: LO and HI (seconds; beats
// outside them are not loaded), SLACK, BEATS, BEATS1, ACC. A consumer sets LO and HI, then calls loadBeats() in BEGIN.
// Beats are indexed by session and minute, so a row looks at the few minutes around it, never at every beat.
// rowTag() reads the current ledger row: ACC, "" (untagged) or another account. A tag of "default" against a real ACC
// (or the reverse) is not a match and not another account: the row is untagged.
// secs(): macOS awk has no mktime.
export const TAG_AWK = String.raw`function secs(t,   y, m, mp, era, yoe, doe) {
  y = substr(t, 1, 4) + 0; m = substr(t, 6, 2) + 0
  if (m <= 2) y--
  era = int(y / 400); yoe = y - era * 400; mp = (m + 9) % 12
  doe = yoe * 365 + int(yoe / 4) - int(yoe / 100) + int((153 * mp + 2) / 5) + substr(t, 9, 2) - 1
  return (era * 146097 + doe - 719468) * 86400 + substr(t, 12, 2) * 3600 + substr(t, 15, 2) * 60 + substr(t, 18, 2)
}
function loadBeats(   fl, j, rec, f, t, k) {
  fl[1] = BEATS1; fl[2] = BEATS
  for (j = 1; j <= 2; j++) {
    while ((getline rec < fl[j]) > 0) {
      if (split(rec, f, " ") < 3 || length(f[3]) < 19) continue
      t = secs(f[3])
      if (t < LO || t > HI) continue
      k = f[1] SUBSEP int(t / 60); B[k] = B[k] t " " f[2] " "
    }
    close(fl[j])
  }
}
function rowTag(   tag, x, b, k, n, e, i) {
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
  return tag
}
# ACC's readings from FROM0 to UPTO of the kinds in PFX, per kind and key, sorted by time: RN count, RT times, RV percents.
function loadReads(from0,   rf, j, rec, f, g, n, i, t, v, m) {
  rf[1] = READS1; rf[2] = READS
  for (j = 1; j <= 2; j++) {
    if (rf[j] == "") continue
    while ((getline rec < rf[j]) > 0) {
      if (split(rec, f, " ") < 5 || f[1] != ACC || !(f[2] in PFX) || f[4] < from0 || f[4] > UPTO) continue
      g = f[2] SUBSEP f[3]; n = ++RN[g]; RT[g, n] = f[4]; RV[g, n] = f[5] + 0
    }
    close(rf[j])
  }
  for (g in RN) for (i = 2; i <= RN[g]; i++) {
    t = RT[g, i]; v = RV[g, i]
    for (m = i - 1; m >= 1 && (RT[g, m] > t || (RT[g, m] == t && RV[g, m] > v)); m--) { RT[g, m + 1] = RT[g, m]; RV[g, m + 1] = RV[g, m] }
    RT[g, m + 1] = t; RV[g, m + 1] = v
  }
}
# A bar that falls inside its window was reset early (Claude hands out resets; resetsAt stays). A point or two is reading order.
function isReset(high, v) { return v <= high - 3 }
# How much of a row's use the limits count: PROMOS is "from,to,weight" joined by ";" (hooks/prices.ts).
function weight(t,   n, p, f, i) {
  n = split(PROMOS, p, ";")
  for (i = 1; i <= n; i++) { split(p[i], f, ","); if (t >= f[1] && t < f[2]) return f[3] + 0 }
  return 1
}
`

// This session's use in each limit window, by class and model (rules 3 to 5 above). -v SID ACC UPTO SLACK BEATS BEATS1
// (beats and beats.1), and LIM: per limit "kind,start,prefix,key" joined by ";", start the window's first second, prefix
// the model ids it counts ("" for all), key its windowKey. READS READS1 (readings and readings.1): a window that was reset
// early starts at that reset. PROMOS: tokens in the output are weighted by what the limits count, here and in SPANS_AWK.
// Classes: selfT (tagged ACC), selfU (untagged). Rows of another account or another session count nowhere. Rows after
// UPTO (the scan's start) are left out: files read after it may not be in the ledger yet.
// Output: W kind class model in out cacheRead cacheWrite cacheWrite1h.
export const WINDOW_AWK = TAG_AWK + String.raw`function add(k, c,   key, x) { key = LK[k] SUBSEP c SUBSEP $3; x = weight($2); I[key] += x * $6; O[key] += x * $7; R[key] += x * $8; Wr[key] += x * $9; H1[key] += x * $10 }
BEGIN {
  nl = split(LIM, ls, ";")
  for (k = 1; k <= nl; k++) { split(ls[k], f, ","); LK[k] = f[1]; LS[k] = f[2]; LP[k] = f[3]; LG[k] = f[1] SUBSEP f[4]; PFX[f[1]] = f[3]; if (k == 1 || f[2] < MIN) MIN = f[2] }
  if (nl > 0) loadReads(MIN)
  for (k = 1; k <= nl; k++) {
    g = LG[k]; top = RV[g, 1]
    for (i = 2; i <= RN[g]; i++) { if (isReset(top, RV[g, i])) { LS[k] = RT[g, i]; top = RV[g, i] } else if (RV[g, i] > top) top = RV[g, i] }
  }
  if (nl > 0) { LO = secs(MIN) - SLACK; HI = secs(UPTO) + SLACK; loadBeats() }
}
nl > 0 && $4 == SID && $2 >= MIN && $2 <= UPTO {
  tag = rowTag()
  if (tag != "" && tag != ACC) next
  for (k = 1; k <= nl; k++) if ($2 >= LS[k] && (LP[k] == "" || index($3, LP[k]) == 1)) add(k, tag == ACC ? "selfT" : "selfU")
}
END { for (key in I) { split(key, a, SUBSEP); print "W", a[1], a[2], a[3], I[key], O[key], R[key], Wr[key], H1[key] } }`

// The rise of each limit against this Mac's use, for the fit (hooks/calibrate.ts). -v ACC SLACK BEATS BEATS1 READS READS1
// (readings and readings.1), FROM and UPTO (the 7 days the fit reads, UPTO the scan's start), KINDS: per limit kind
// "kind,prefix" joined by ";", prefix as in WINDOW_AWK's LIM.
// Readings hold duplicates and lines out of order (several windows log the same limit), so each kind and key is sorted by
// time first. A pair is two readings where the second is a strict rise over the last one kept: an equal or lower value is
// skipped, and the pair starts at the time its lower value was first seen (readings are logged on change). An early reset
// starts over from its own value.
// A ledger row goes to the pair whose (t0, t1] holds its time. Hour-only rows predate the readings log and go nowhere.
// Output: P kind key t0 t1 dpct per pair (with or without local use); U kind key t0 class model in out cacheRead
// cacheWrite cacheWrite1h, class T (tagged ACC) or X (untagged). Rows of another account count nowhere.
export const SPANS_AWK = TAG_AWK + String.raw`BEGIN {
  LO = secs(FROM) - SLACK; HI = secs(UPTO) + SLACK; loadBeats()
  nk = split(KINDS, ks, ";")
  for (i = 1; i <= nk; i++) { split(ks[i], f, ","); PFX[f[1]] = f[2] }
  loadReads(FROM)
  for (g in RN) {
    split(g, kk, SUBSEP)
    pt = RT[g, 1]; pv = RV[g, 1]
    for (i = 2; i <= RN[g]; i++) if (isReset(pv, RV[g, i])) { pt = RT[g, i]; pv = RV[g, i] } else if (RV[g, i] > pv) {
      n = ++NP[kk[1]]; P0[kk[1], n] = pt; P1[kk[1], n] = RT[g, i]; PK[kk[1], n] = kk[2]; PD[kk[1], n] = RV[g, i] - pv
      pt = RT[g, i]; pv = RV[g, i]
    }
  }
  for (k in NP) {
    for (i = 2; i <= NP[k]; i++) {
      a0 = P0[k, i]; a1 = P1[k, i]; ak = PK[k, i]; ad = PD[k, i]
      for (m = i - 1; m >= 1 && P0[k, m] > a0; m--) { P0[k, m + 1] = P0[k, m]; P1[k, m + 1] = P1[k, m]; PK[k, m + 1] = PK[k, m]; PD[k, m + 1] = PD[k, m] }
      P0[k, m + 1] = a0; P1[k, m + 1] = a1; PK[k, m + 1] = ak; PD[k, m + 1] = ad
    }
    for (i = 1; i <= NP[k]; i++) print "P", k, PK[k, i], P0[k, i], P1[k, i], PD[k, i]
  }
}
length($2) >= 19 && $2 > FROM && $2 <= UPTO {
  tag = rowTag()
  if (tag != "" && tag != ACC) next
  c = tag == ACC ? "T" : "X"
  for (k in NP) {
    if (PFX[k] != "" && index($3, PFX[k]) != 1) continue
    lo = 1; hi = NP[k]; p = 0
    while (lo <= hi) { m = int((lo + hi) / 2); if (P0[k, m] < $2) { p = m; lo = m + 1 } else hi = m - 1 }
    if (p == 0 || $2 > P1[k, p]) continue
    key = k SUBSEP p SUBSEP c SUBSEP $3; x = weight($2); I[key] += x * $6; O[key] += x * $7; R[key] += x * $8; Wr[key] += x * $9; H1[key] += x * $10
  }
}
END { for (key in I) { split(key, a, SUBSEP); print "U", a[1], PK[a[1], a[2]], P0[a[1], a[2]], a[3], a[4], I[key], O[key], R[key], Wr[key], H1[key] } }`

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

const tokensOf = (i?: string, o?: string, r?: string, w?: string, h?: string) => ({ input: Number(i) || 0, output: Number(o) || 0, cacheRead: Number(r) || 0, cacheWrite: Number(w) || 0, ...(Number(h) > 0 ? { cacheWrite1h: Number(h) } : {}) })

const CLASSES = ['selfT', 'selfU'] as const
// keys: each kind's window key, so a kept result is never read against a later window.
export function parseWindows(stdout: string, keys: Record<string, string>): WindowUse[] {
  const rows: WindowUse[] = []
  for (const line of stdout.split('\n')) {
    const [tag, kind, cls, model, i, o, r, w, h] = line.trim().split(' ')
    if (tag !== 'W' || kind === undefined || model === undefined || keys[kind] === undefined || !(CLASSES as readonly string[]).includes(cls ?? '')) continue
    rows.push({ kind, key: keys[kind]!, cls: cls as WindowUse['cls'], model, ...tokensOf(i, o, r, w, h) })
  }
  return rows
}

// The spans query's output (SPANS_AWK) for the fit.
export function parseSpans(stdout: string): { pairs: SpanPair[]; uses: SpanUse[] } {
  const pairs: SpanPair[] = []
  const uses: SpanUse[] = []
  for (const line of stdout.split('\n')) {
    const f = line.trim().split(' ')
    if (f[0] === 'P' && f.length === 6 && Number(f[5]) > 0) pairs.push({ kind: f[1]!, key: f[2]!, t0: f[3]!, t1: f[4]!, dpct: Number(f[5]) })
    else if (f[0] === 'U' && f.length === 11 && (f[4] === 'T' || f[4] === 'X'))
      uses.push({ kind: f[1]!, key: f[2]!, t0: f[3]!, cls: f[4], model: f[5]!, ...tokensOf(f[6], f[7], f[8], f[9], f[10]) })
  }
  return { pairs, uses }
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
    const [tag, period, source, model, i, o, r, w, n, h] = line.trim().split(' ')
    if (tag !== 'S' || period === undefined || source === undefined || model === undefined) continue
    if (!(PERIODS as readonly string[]).includes(period) || !(SOURCES as readonly string[]).includes(source)) continue
    rows.push({ period: period as ModelRow['period'], source: source as ModelRow['source'], model, ...tokensOf(i, o, r, w, h), sessions: Number(n) || 0 })
  }
  return rows
}
