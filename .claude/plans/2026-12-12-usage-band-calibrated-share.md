---
status: done
date: 2026-12-12
adr: none
skills: [plugin-authoring]
execution_model: opus
execution_effort: medium
handoffs: []
from_handoff:
from_brief:
from_item:
---

# usage-band: calibrated session share

> **Run with:** `opus` / `medium` effort: a small numeric fit on noisy whole-percent data with outside use mixed in, shared awk that two queries must use the same way, and a figure the owner reads as truth. A wrong weight shows a wrong number in silence.

## 1. Goal & scope

Today the share divides the bar among this Mac's sessions by API price. Use from another Mac, the phone or claude.ai lands in the bar but not in the ledger, so every local share is too high. Owner evidence: on 2026-12-12, 13:30 to 13:50 UTC, the 5-hour bar rose from 26% to 46% with no row in this Mac's ledger. The owner confirms another Mac ran then. The live readings show the same on 2026-12-11, 21:01 to 21:44 (about 15 points).

The new share does not divide the bar. It learns how many percent of a limit one US$ of API-priced use costs. Then **share = this session's own rows × learned weight**. Other local sessions no longer change it. Outside use only changes it through a bias in the weight (see §5).

| Term | Meaning |
|---|---|
| Rate | Percent of one limit (account, kind) per US$ of API-priced use. One per limit kind. Token types and families keep their API price ratio. |
| Family factor | A learned correction of the rate for one model family (opus, sonnet, fable, haiku). 1 until the family has enough data of its own. |
| Pair | Two consecutive readings of one limit window where the second is a strict rise. |
| Span | Consecutive pairs merged until the rise is ≥ 5 points and ≥ 15 minutes. |
| Outside use | Use in the bar that this Mac's ledger does not hold (another Mac, phone, web). |

**Rate, then family factors (owner picked per family; the data forces the order).** The ledger since 2026-12-11T15 holds 19 Fable rows against 749 Opus and 397 Sonnet. A pure per-family fit would never trust Fable, so any session with one Fable row would stay hidden. One rate per kind needs about 8 spans in total; the live Opus-heavy spans already agree at about 1.6 to 1.7% per US$. A family gets its own factor once it has its own support, so the owner's per-family model grows in as data allows.

```mermaid
flowchart LR
  R[(readings)] --> S[spans query awk]
  L[(ledger)] --> S
  B[(beats)] --> S
  S -- local use per pair and model --> F[fit: rate + family factors, time-split check]
  L --> W[window query awk: this session's rows]
  B --> W
  F --> V[sessionShare]
  W --> V
  V --> P[band segment, legend, pane line]
```

| Case | Shown |
|---|---|
| Rate confident; the two time halves give figures within the gap limit; no own untagged use | `≈N%` / "about N%" (full-fit figure) |
| Own untagged rows: low (tagged only) and high (tagged + untagged) within the gap limit | `≈midpoint` |
| Rate not confident, halves too far apart, figure above the bar + 1, a family above 5% of the session's cost with a factor of 0, or no own use in the window | nothing |

Gap limit: max(1 point, 15% of the figure), capped at the owner's 5 points (`SHARE_RANGE_MAX`).

**In scope:**
- One shared tagging awk for both queries (beats, ±90 s, the `default` rule).
- A spans query and a fit per account and limit kind, held in memory per window (Stats is in memory, `register.tsx` `atom`).
- `sessionShare` on the rate; the price split, the `exact` flag and the outside-use check (F lines, `pctBefore`, header rule 6) removed.
- Benches, tests, README row, version 0.11.0 in both files.

**Out of scope:**
- Rows of this session written on another device: this Mac's ledger never holds them (cross-device ledgers are a separate feature).
- A pane line for outside use: owner chose "not now".
- An exact (no ≈) figure: no local check proves the bar holds no outside use.

## 2. Assumptions & open questions

**Safe assumptions:**
- Readings are whole percents (all integers in the live file), logged on change by several windows, so the file holds duplicates and out-of-order lines.
- Limit rates are stable for days; a plan change shows as drift. The fit uses pairs of the last 7 days only, and the time-split check catches drift.
- The owner already chose to hide the share until it is confident. The 5-hour share needs a few working sessions; the 7-day share needs several days, since 5 points of 7-day use take about an hour.

**Residual risks / unknowns for reviewer:**
- Whether the limit weighs cache reads and writes at the API price ratio. Not provable from local data; family factors absorb part of it.
- Whether the poll rounds or truncates: a ±1 bias per span, averaged over spans.
- SPANS_AWK run time with beat tagging: a bare awk pass over the 17 MB ledger takes 0.36 s; C1 measures the real query.

**Bookkeeping:** no `CONTEXT.md` or `docs/adr/` in the repo; the terms live in §1 and in the `models.ts` header rules. `kb/mod-version-both-files.md` constrains Z3. The 2026-12-11 plan (`.claude/plans/2026-12-11-usage-band-session-share.md`) ruled out splitting one rise; this plan fits a rate over many spans instead.

## 3. Implementation tasks

### Phase A: Learn the rate

- [x] **A1. Extract the tagging awk**
  - Files: `mods/usage-band/hooks/models.ts`
  - Change: move `secs()`, the beats loading and the row tag into a `TAG_AWK` prefix. Its inputs: `LO` and `HI` (seconds bounds for beats), `SLACK`, `BEATS`, `BEATS1`, `ACC`. `WINDOW_AWK` sets `LO`/`HI` from its LIM and UPTO as today and keeps its own BF logic.
  - Verify: `node mods/usage-band/bench/window.mjs` passes unchanged.

- [x] **A2. Add the spans query**
  - Files: `mods/usage-band/hooks/models.ts`
  - Change: `SPANS_AWK` = `TAG_AWK` + a block that reads ACC's readings (`readings.1`, then `readings`) of the last 7 days per kind and key, sorted by time. A pair forms only on a strict rise; an equal or lower value is skipped. Each ledger row (prefix filter as in `windowSpec`) goes to the pair whose time range holds it.
  - Output: `P kind key t0 t1 dpct` per pair, `U kind key t0 class model in out cacheRead cacheWrite` with class `T` (ACC-tagged) or `X` (untagged). Rows of another account count nowhere.
  - Add `parseSpans(stdout)` next to `parseWindows`.

- [x] **A3. Write the fit**
  - Files: `mods/usage-band/hooks/calibrate.ts` (new)
  - Spans: merge consecutive pairs of one key until the rise is ≥ 5 points and ≥ 15 minutes. A pair with no local use is never merged: it is outside use and is left out. Drop a span whose untagged cost is above 10% of its local cost. Price per family with `costOf`; `familyOf(model)` reads `claude-<family>-…`.
  - Rate: least squares through the origin of rise on priced cost. Then drop spans whose residual (rise minus prediction) is above max(2, 25% of the rise) and refit, at most 3 rounds. Only positive residuals drop: outside use only adds.
  - Family factors: after the rate, a family with ≥ 8 kept spans where it holds ≥ 20% of the span cost gets a factor from a non-negative fit of the residuals. Every other family keeps factor 1.
  - Confidence: ≥ 8 kept spans. Time-split: fit the first and the second half of the kept spans by time, apart, and return both.
  - Output: `Calibration = { kind, rate, factors, halves: [cal, cal], kept, dropped }` per kind.

- [x] **A4. Run the fit in the window**
  - Files: `mods/usage-band/hooks/register.tsx` (`scanModels`, its `update(` call; `sessionWindows`), `mods/usage-band/types/index.d.ts` (Stats)
  - Change: after a clean scan, at most every 10 minutes, run `SPANS_AWK` the way `sessionWindows` runs `WINDOW_AWK` (`$.process.run` with `env LC_ALL=C awk`). Store `calibration` in Stats. A failed run keeps the last one.

### Phase B: Use the rate (one task: the build stays green)

- [x] **B1. Replace the price split with the rate**
  - Files: `hooks/models.ts`, `hooks/view.ts` (`sessionShare`, `shareFigure`, `withShare` in `buildView`), `hooks/register.tsx` (import line, `scanModels` `update(` call, `sessionWindows`, the `logReadings` comment that cites rule 6), `types/index.d.ts`, `bench/window.mjs`, `tests/view.test.ts`, `tests/live.test.tsx`
  - Change: `WINDOW_AWK` emits only `selfT` and `selfU`. Remove the F lines, `parseLocalStarts`, `LocalStart`, `localStarts`, `pctBefore`, `acctT`, `otherU` and header rule 6; rewrite header rule 4 for the rate.
  - `sessionShare(pct, rows, cal)`: figure = Σ own tagged cost × rate × family factor, also under each half. Hide per the §1 table. `Share` loses `exact`; `shareFigure` always writes `≈N%` / "about N%" (`<1%` stays).
  - Comment at `sessionShare`: the share is never the bar divided among local sessions, because outside use is in the bar.
  - Rewrite the bench and test cases that use the removed names or `exact`.
  - Verify: `grep -rn "localStarts\|pctBefore\|otherU\|acctT" mods/usage-band` is empty; `claude plugin test` passes.

### Phase C: Prove it

- [ ] **C1. Replay on the owner's real files**
  - Files: none (scratch script)
  - Change: run `SPANS_AWK` and the fit on `~/.claude/usage-band/models`. Report per kind: rate, factors, kept and dropped spans, time-split figures, run time.
  - Gate: every span inside 13:30:09 to 13:50:43 UTC on 2026-12-12 is left out or dropped; report the spans that cross that boundary.
  - Gate: recompute today's three sessions (2fdf07ca, 53354d10, be7d936e) and show old against new figures to the owner.

### Phase Z: Standing

- [ ] **Z1. Simplify**: one pass for reuse, simplification, efficiency, altitude; then fix
  - Up to 200 changed lines: the session itself. Above: one `opus-reviewer`, all four angles
- [x] **Z2. Test coverage**: risks to cover, extending existing tests first
  - The fit recovers a known rate from hand-made spans with ±1 rounding and lag (`bench/window.mjs`).
  - A pair of pure outside use and a span with outside use mixed in do not raise the rate above the hand-made one by more than the gap limit.
  - Too few spans or a wide time-split gap hides the share (`tests/view.test.ts`).
  - Real data path: a bench case writes readings, ledger and beats files, runs the real `SPANS_AWK` and `WINDOW_AWK`, and checks the figure `sessionShare` returns against a hand-computed one. (`tests/live.test.tsx` fakes awk output, so it covers only the render.)
- [x] **Z3. Docs surface** (`project-documents`)
  - README usage-band row: rate wording, hide cases, the 5-hour share appearing before the 7-day share.
  - `models.ts` header rules.
  - Version 0.11.0 in `mods/usage-band/.claude-plugin/plugin.json` and `hooks/version.ts`; run `bash tests/mod-version.sh HEAD` from the repo root.

## 4. Definition of done

- [ ] The fit recovers a hand-made rate within 5% under rounding and lag: verify: `node mods/usage-band/bench/window.mjs`
- [ ] Outside use is left out: verify: bench cases plus the C1 gate on 13:30 to 13:50
- [ ] No share shows without a confident rate: verify: `tests/view.test.ts`
- [ ] The real files give the figure the fit predicts: verify: the Z2 bench case
- [ ] Old names are gone: verify: the B1 grep is empty
- [ ] Gates green: verify: `claude plugin test`, `node bench/window.mjs` and `node bench/models.mjs`, `bash tests/mod-version.sh HEAD`, TS warnings not above the base count
- [ ] The dev copy draws in this desktop session: verify: the owner sees the version string and a share (or none while the rate is not confident)

## 5. Risk & rollback

| Risk | Severity | Mitigation |
|---|---|---|
| Outside use that runs at the same time as local use raises the rate in every span; the time split cannot see it | high | Drop positive residuals only; never merge outside-use pairs; C1 compares against the owner's real sessions. Remaining bias is stated in README: the share can read high on days with heavy parallel use elsewhere |
| Spans too short for the poll lag (60 s) and response length | med | ≥ 5 points and ≥ 15 minutes per span; Z2 bench adds lag |
| Wrong rate shows a wrong share in silence | high | ≥ 8 kept spans, time-split gap limit, figure ≤ bar + 1, C1 before release |
| Share hidden for days | med | Owner chose this; README says the 7-day share comes later |
| Fit cost on a big ledger | low | 7-day reading range, refit at most every 10 minutes, C1 measures it |

- **Rollback:** reinstall 0.10.1. No stored file changes format (Stats is in memory).

## 6. Skills Needed

- `plugin-authoring` (global): for A4, B1, the dev copy in §4, why: mod hooks, the band and pane render rules, hot reload.

## 7. ADR

No ADR needed. The rule (a share is own rows × rate, never the bar divided among local sessions) lives in the comment at `sessionShare` (B1) and in the `models.ts` header rules.

## Execution log

- A1: `TAG_AWK` in `hooks/models.ts` holds `secs()`, `loadBeats()` and `rowTag()`; `WINDOW_AWK` = `TAG_AWK` + its own program. `bench/window.mjs` passed unchanged (62 ok). During A1 a beat hook kept BF; B1 removed it with BF.
- A2: `SPANS_AWK` (inputs ACC SLACK BEATS BEATS1 READS READS1 FROM UPTO KINDS, KINDS built from `view.ts` `LIMIT_MODELS`, now exported) and `parseSpans`; types `SpanPair`, `SpanUse`. Smoke run on the real files: 126 pairs, 0.4 s.
- A3: `hooks/calibrate.ts` (`calibrate`, `familyOf`, `factorOf`, `CONFIDENT_SPANS`); types `Fit`, `Calibration`. The fit uses tagged cost alone (spans with untagged above 10% are dropped). Family factors: a joint least-squares fit of the factor deviations on the residuals, a negative factor held at 0 and the rest refit. A pair with an unpriced model ends a span like an outside pair. Halves: the same fit with no residual drop. Smoke on real files: five_hour 2 kept, 4 dropped; seven_day 2 kept (not confident yet; C1 owns the real figures).
- A4: `register.tsx` `fitRates` runs after a clean scan, at most every 10 minutes and at once on an account change; a failed run keeps the last fit, except after an account change, where it clears it. Stats `calibration`.
- B1: `WINDOW_AWK` reads this session's rows only and emits selfT/selfU; F lines, `parseLocalStarts`, `LocalStart`, `localStarts`, BF, READS in the window query, BEAT_S, header rule 6 removed; rule 4 rewritten. `sessionShare(pct, rows, cal)` with `gapLimit`; `Share = { pct }`. Grep gate empty.
- Z2: bench cases (real SPANS_AWK + fit): rate recovery under rounding and a 37 s lag; outside use alone and mixed; the real-files path through SPANS_AWK and WINDOW_AWK into `sessionShare` (figure 30 = US$ 15 x 2). Mutation checks on a scratch copy: no residual drop fails the outside case; merging outside pairs fails the real-files case; counting another account's rows fails the real-files case; no span merging fails the recovery case. view.test.ts and live.test.tsx cases of the price split rewritten on the rate.
- Z3: README row, models.ts header rules, version 0.11.0 in plugin.json and version.ts.
- Gates: `claude plugin test` 103 pass 0 fail; `node bench/window.mjs` 44 ok; `node bench/models.mjs` 16 ok; `tests/mod-version.sh HEAD` exit 0 (run with ROOT set to the repo path, no cd); tsc 48 errors, base 48 (clean worktree of HEAD), same files; `claude plugin validate` passes with the existing warning.


- Controller replay (C1) on real files, 2026-12-12: the 13:30 to 13:50 UTC outside-use run is left out. Two fixes followed: a no-use run under LAG_PCT=3 points is poll lag inside a span; the rate is a cost-weighted median with a one-sided drop above 1.5x rate + 2. Result: five_hour 6 kept spans (halves 1.87 and 0.56 %/$), seven_day 2; no share shows yet (correct: below 8 spans).
- Z1: one opus-reviewer pass; fixes applied (factors normalised so the median anchors the rate; halves use the full fit factors; zr and last reset per key; tail lag kept; redraw dedupe; dead code; 3 duplicate test checks deleted). Gates: plugin test 102 pass, window and models benches 0 FAIL, tsc 48 (base 48).
- Open: the late 5-hour span at 0.56 %/$ (Opus, long cached contexts) against 1.4 to 2.5 elsewhere. If later replays keep that spread, learn a weight per token type.
