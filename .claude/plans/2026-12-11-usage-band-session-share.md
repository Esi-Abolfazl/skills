---
status: done
date: 2026-12-11
adr: none
skills: [plugin-authoring]
execution_model: opus
execution_effort: medium
handoffs: []
from_handoff:
from_brief:
from_item:
---

# usage-band: this session's share of each limit

> **Run with:** `opus` / `medium` effort: attribution across processes (several Claude windows append to one shared file), awk over a shared ledger, two engine facts to probe first, and two rules that must hold: untagged use is never guessed, and a figure is called exact only when the whole window proves it.

## 1. Goal & scope

Under each bar in the pane's Limits card, show how many points of that limit the current session used. A session that moved between accounts (Lydra) counts toward each account only for the turns that account ran.

| Use in the limit window (this account) | Line shown |
|---|---|
| All of it is this session's, and nothing in the window is untagged | `This session used 14% of the 5-hour limit.` (exact: the bar's own percent) |
| Other sessions of the account also used it | `This session used about 9% of the 5-hour limit.` (split by price) |
| Some use has no account tag, or this session has no priced use in the window | no line, no segment |

```mermaid
flowchart LR
  W1[usage-band, account A window] -- turn spans --> T[(models/turns)]
  W2[usage-band, account B window] -- turn spans --> T
  X[transcripts] -- scan --> L[(models/ledger, seconds)]
  T --> Q[window query awk]
  L --> Q
  Q -- tokens per class and model --> V[view: pts]
  V --> P[Limits card line]
```

**Why exact is judged per window, not per rise:** the poll returns whole percents (every live reading is an integer; `register.tsx:183` only rounds to 0.1). A 1-point rise holds use built up across earlier spans, so splitting by rise credits one session with another's use. A whole window with no other use is the one case the data proves.

**In scope:**
- A turn log: each window appends `session account start end` for every turn it runs, main and subagent.
- Ledger time column at second precision for new rows.
- A window query: token sums per model in four classes for each limit window.
- One line per limit in the Limits card (desktop and terminal pane).

**Out of scope:**
- The session's share of another account's limits: the pane shows only the current account's limits.
- A readings log and per-rise splitting: unsound at whole-percent resolution (see above).
- Rewriting old ledger rows: they keep the hour and stay untagged.
- ~~The band above the prompt~~: now in scope (owner, see the log): a brighter segment in the 5h and 7d bars and a `■N%` legend.

## 2. Assumptions & open questions

**Safe assumptions:**
- One Claude config folder per machine: all accounts write to one `~/.claude/projects`, and so to one ledger.
- Ledger column 4 is `$.session.id()` (`models.ts:50-52`, `register.tsx:67`, `register.tsx:270`).
- No API message id reaches a mod in the turn events (`index.d.ts` `TurnStepInput`, `TurnStepResult`, `TurnCompleteFields` carry none), so turn time spans are the join.
- A turn's start is its `turn.complete` time minus `durationMs` (`index.d.ts:14869`). No `turn.start` is needed: hooks that wrap the spawn never hear a subagent's start (`index.d.ts:14881`, `:14986`).
- Without `CLAUDE_CODE_ACCOUNT_UUID` (terminal sessions, users without a launcher) the tag is `default`, as `limitsFile` does (`register.tsx:83`).
- A limit window's key is its `resetsAt` rounded to the minute: the live value moves by microseconds between readings.
- Owner's answers (2026-12-11): with complete data the figure is exact. ("Untagged use shows as a range" was dropped later: see the log.)

**Blocking (probe in A0 before building on them):**
- `$.session.id()` stays the same when Lydra moves a session to another account. If a move mints a new id, the moved-session case joins on the transcript file instead.
- `turn.complete` fires in usage-band for subagent turns with a usable `durationMs`.

**Residual risks / unknowns for reviewer:**
- "Exact" assumes no use outside this Mac in the window (claude.ai web, the phone app, another machine): such use raises the percent unseen.
- Window start: `resetsAt - 5 h` and `- 7 d`. Live 5-hour resets fall off the hour (`13:20:00.82`), so the server's own start may differ by a little. Rows near the edge can be in or out.
- Fable 7-day counts model ids starting `claude-fable-`; `claude-mythos-*` (priced like Fable in `prices.ts`) is left out until known.
- Price stands in for how each model weighs on a limit (estimated lines only).
- A running turn has no span until it completes: its rows are untagged, so the line shows a range during long turns and settles after.
- Another account's window without the mod adds untagged rows, which rules out "exact" for that window.
- Trade-off not taken: tagging main-transcript `msg_` ids during the per-session rescan (`register.tsx:287`) is an exact join for main rows, but misses subagent files and doubles the mechanism. Spans cover both.

## 3. Implementation tasks

### Phase A: data

- [x] **A0. Probe the two blocking facts**
  - Files: none changed; a throwaway dev copy per the user's mod rules
  - Change: on the desktop, log `$.session.id()` before and after a Lydra move, and `turn.complete`'s `agentId` and `durationMs` for one subagent turn. Record the result in §2 before A1.
- [x] **A1. Log each turn's span with its account**
  - Files: `mods/usage-band/hooks/register.tsx` (the `turn.complete` hook, `:392`), `mods/usage-band/hooks/models.ts`
  - Change: append `session account startISO endISO` to `<config>/usage-band/models/turns`, start = now minus `durationMs`, through `$.process.run` with a shell `>>` (one short line per append: an O_APPEND write is whole). Main and subagent turns.
  - The append sits **before** `if (e.agentId !== undefined) return done` (`:394`), or subagent spans are lost. `$.fs` has no append (`index.d.ts:3427`): never read-modify-write this shared file.
- [x] **A2. Store seconds in the ledger's time column**
  - Files: `mods/usage-band/hooks/models.ts:71`
  - Change: `substr(ts, 1, 13)` becomes `substr(ts, 1, 19)`. `MODELS_QUERY_AWK` (`:103`) compares strings against hour cuts and stays correct; old rows keep the hour.
- [x] **A3. Add the window query**
  - Files: `mods/usage-band/hooks/models.ts` (new `WINDOW_AWK`)
  - Change: inputs: ledger, turns, `-v SID ACC END`, and per limit its kind, window start and model filter. A row's account is the one account whose spans of that session contain its time (2 s slack); no span, two accounts, or an hour-only time: untagged. Rows after `END` (the scan's start time) are left out.
  - Output per limit and model, tokens in four classes: `selfT` (SID, tagged ACC), `selfU` (SID, untagged), `acctT` (tagged ACC, any session), `otherU` (other sessions, untagged).
  - Subagent rows already carry the parent session (`sess()`, `models.ts:50`).
- [x] **A4. Record the rules in the file's rule list**
  - Files: header of `mods/usage-band/hooks/models.ts` ("Rules an agent would break")
  - Change: rule 3: an untagged message is never given an account (no "last account", no nearest-turn guess); a window that holds one shows no share. Rule 4: the share shows only when no untagged class holds use; it is exact when `selfT` equals `acctT`, else one priced estimate, never a range.

### Phase B: view

- [x] **B1. Work out the points**
  - Files: `mods/usage-band/hooks/view.ts`, `mods/usage-band/types/index.d.ts` (Stats field for the query result)
  - Change: any `selfU` or `otherU` use: no share. Exact (rule 4): `pct`. Else price classes with `costOf` (`prices.ts:50`): `pct x selfT / acctT`. Add `session?: { pct: number; exact: boolean }` to `Limit` (`view.ts:13`). Fable 7-day uses `claude-fable-*` rows only.
  - No `resetsAt`, `acctT` of 0, this session's priced use of 0, or the scan still behind (`modelsMore`, `register.tsx:251`): no share.
- [x] **B2. Run the query after each scan**
  - Files: `mods/usage-band/hooks/register.tsx` (models scan timer, `:329`)
  - Change: run `WINDOW_AWK` once the scan has caught up, with `END` = that scan's start time; keep the result in state so the pane redraws. Never inside a hook's dispatch.
- [x] **B3. Draw the line**
  - Files: `mods/usage-band/hooks/register.tsx` (Limits card, near `:698`)
  - Change: after each limit's bar (and the Fable note), one `note()`: `This session used N% of the <limit> limit.`; an estimate: `about N%`; under 0.5: `less than 1%`. The pane bars draw the share as a brighter segment at the fill's right end. The band's 5h and 7d bars draw the same segment, with a `■N%` legend (`■≈N%`, `■<1%`). Whole points: the poll gives whole percents.
- [x] **B4. Bump the version**
  - Files: `mods/usage-band/.claude-plugin/plugin.json`, `mods/usage-band/hooks/version.ts`
  - Change: 0.10.0. `tests/mod-version.sh` checks both match.

### Phase Z: Standing

- [x] **Z1. Simplify**: one pass for reuse, simplification, efficiency, altitude; then fix
  - Up to 200 changed lines: the session itself. Above: one reviewer subagent, all four angles
- [x] **Z2. Test coverage**: tests for real behavior and failure modes, not lines
  - `WINDOW_AWK` on fake logs: a session moved from A to B (A's rows count for A only); a window with only this session (exact); one shared with another session (`≈`); overlapping spans of two accounts (untagged); hour-only rows (untagged); a subagent row (the session's); rows after `END` (left out); a `resetsAt` that moves by microseconds (one window).
  - `MODELS_QUERY_AWK` with hour rows and second rows on both sides of a cut.
  - View: the three line forms; no line cases.
  - Turn log: two appends at once keep both lines; no account id writes `default`.
- [x] **Z3. Docs surface**: every doc the change touches or makes stale (`project-documents`)
  - The usage-band row in `README.md` and the mod's env notes (`README.md:146`).

## 4. Definition of done

- [ ] A session moved from account A to B shows, in B's window, points from its B turns only: verify: Z2 moved-session test, and on the desktop by moving a session with Lydra and reading both windows' Limits cards.
- [ ] A window where only this session used the account shows `This session used N% of the <limit> limit.` with N equal to the bar's percent: verify: Z2 test, and on the desktop with one session running alone.
- [ ] Shared use shows `about N%`; untagged use hides the share: verify: view tests (Z2) and `tests/live.test.tsx`.
- [ ] The Models card sums mixed hour and second rows the same as before: verify: the new `MODELS_QUERY_AWK` test (Z2).
- [ ] All gates green: verify: `claude plugin validate mods/usage-band`, `claude plugin test mods/usage-band`, `bash tests/mod-version.sh`.
- [ ] Desktop render: verify: the owner's screenshot of the Limits card shows the line under each bar (after the 0.9.2 bar check).

## 5. Risk & rollback

| Risk | Severity | Mitigation |
|---|---|---|
| A wrong join shows a confident wrong number | high | untagged never guessed; exact only by rule 4 (A4); Z2 cases |
| Use outside this Mac counted as this session's in an "exact" window | med | §2 residual |
| Session id changes on a Lydra move | high | A0 probe before A1 |
| Turns log growth: 80 B × about 200 turns a day = 16 KB a day, about 6 MB a year | low | the scan timer prunes spans that ended over 8 days ago once the file passes 1 MB (`PRUNE_TURNS_SH`, temp file and `mv` only if the size is unchanged) |
| Fable limit counts other models | med | §2 residual; one constant |

- **Rollback:** revert and install 0.9.x. New second-precision ledger rows stay readable by the old query; the turns log is ignored.
- **Irreversible:** none.

## 6. Skills Needed

- `plugin-authoring` (global, built in): for: A0, A1, B2, B3, Z2; why: hook rules (no unawaited work, `$.process`, timers), the dev-copy probe, the pane tree, `claude plugin test`.

## 7. ADR (invariant bullets: /plan-execute commits the file)

No ADR needed: both invariants (never give an untagged message an account; exact only by rule 4) go in the "Rules an agent would break" list at the head of `mods/usage-band/hooks/models.ts` (A4), beside the ledger's other rules.

## Execution log

### 2026-12-11 run (owner's changes to the brief applied)

- **A0: pending the owner's run.** The desktop probe was skipped by the owner's choice. Instead this build appends one line per `turn.complete` (main and subagent) to `<config>/usage-band/models/probe`: ISO time, `$.session.id()`, `agentId` or `-`, `durationMs`, account id or `default` (`hooks/register.tsx`, marked `// TEMP probe (plan A0): remove before commit`). The owner's live check (a Lydra move plus one subagent turn) answers both blocking facts; record the result in section 2, then remove the probe.
- A1 to A4, B1 to B4 done. The awk variable for the cut-off is `UPTO`, not `END` (`END` is an awk keyword).
- Owner addition: a TEMP third band row (`session 5h ≈ 3 pts · 7d ≈ 1 pt`), shown only with data, as a one-row grid under every layout. This needed one-row grids in `pills.ts` (`bandSvg`) and `cells.ts` (`layCells`); all marked `// TEMP session row: owner reviews before commit`. It contradicts the plan's out-of-scope line for the band until the owner decides.
- B1 detail not in the plan: a split with an unpriced model in the window shows no line (exact needs no prices).
- Z1: one pass by the executing agent (hooks diff about 240 changed lines, so the 200-line rule asked for a reviewer; not run, see report).
- Z2: `bench/window.mjs` (new, real awk and sh: moved session, exact, shared, overlapping spans, hour-only, subagent, after UPTO, Fable filter, concurrent appends), `bench/models.mjs` (second precision, mixed hour and second rows on both sides of a cut), `tests/view.test.ts` (line forms, no-line cases, microsecond resetsAt, view wiring, TEMP band row), `tests/models.test.ts` (turn log: main and subagent spans, `default` account). Two existing tests changed: `tests/pills.test.ts` (a grid with no bottom cell is now one row tall) and `tests/kept.test.tsx` (its write filter now names the limits folder, since turns and probe lines are writes too).
- Z3: not done (owner: docs later). Stale: the usage-band row in `README.md`.
- Gates: `claude plugin validate` passed (only the existing icon warning); `claude plugin test` 88 pass, 0 fail; `tsc -p` no new errors (39 existing, 38 in tests and 1 in register.tsx); `tests/mod-version.sh` exit 0; benches all ok.
- Status stays `approved`: A0 and Z3 are open, and the definition-of-done desktop checks need the owner.


- A0 probe, 2026-12-11 (owner's desktop, dev copy 0.10.0): session 4a459f53 kept its id after a Lydra move from account a13c1e45 to ebe8c837; turns after the move logged ebe8c837. A subagent turn fired `turn.complete` with `agentId` a44fe239dab9e5be0 and `durationMs` 7903, logged as a span 12:43:27 to 12:43:35. Both blocking assumptions hold.

- Cleanup, 2026-12-11: removed the TEMP test share (`TEMP_TEST_SHARE`, `bandShare`, the `test` flag of `limitPill`), the TEMP probe (`models/probe` writes, unused `agentId` of `logTurn`) and the TEMP-only tests. Z3 done: the README usage-band row now describes the session share and the `models/turns` file.

### 2026-12-11, owner's later decisions

- One value only: no ranges (`Share` is `{ pct, exact }`). Untagged use hides the share instead of widening it. A session with no priced use in the window shows nothing.
- Wording is a percent: `This session used N% of the <limit> limit.` (`about N%`, `less than 1%`). One formatter (`shareFigure`) serves the band legend, the tooltip and the sentence.
- The band's 5h and 7d bars show a brighter segment for this session, with a `■N%` legend. The pane bars get the same segment. The account label yields to width first.
- Section 1's table, tasks A4, B1 and B3, and the section 4 and 5 rows are amended to match.
- Review fixes: the window query runs only after a scan that exits 0 with no `more`, and a failed query stores no windows. `default` (no account id) is a stand-in, not an account: against a real id a row tagged the other way is untagged. The turns file is pruned from the scan timer.
