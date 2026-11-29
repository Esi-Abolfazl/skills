# usage-band needs a test that reads the shared parity fixture

**Found:** 2026-11-29, Lydra plan Phase 2 (task 2.4). Retires agent-setup handoff `2026-11-26-launcher-band-parity.md`.

## Problem
- Lydra (`src-tauri/src/claude/limits.rs`, `frames.rs`) re-computes each limit row and frame the way usage-band does in `hooks/view.ts`, `pills.ts` and `account.ts`.
- Lydra's tests read `tests/fixtures/usage-band-parity.json`. The expected values come from running usage-band's own code on the inputs.
- Nothing on the usage-band side reads that file. A change to the rules here passes usage-band's tests and breaks Lydra, or the reverse.

## Proposed fix
- A byte-identical copy of the fixture sits at `mods/usage-band/tests/fixtures/usage-band-parity.json` (Lydra's copy is the source: `Lydra/tests/fixtures/usage-band-parity.json`).
- Add `mods/usage-band/tests/parity.test.ts`. It reads the fixture and checks:
  - `limits[]`: `buildView({lastLimits: file.limits, limitsAt: file.at}, usage, nowMs)` gives the rows in `expect.limits` (`kind`, `pct` as `Math.round`, `leftMs`, `mark`, `fullInMs`, `alert`, `ofWeekly`) and `windowLabel(kind, 'long', label)` gives `label`. Entries that fail `isRateLimit` are filtered first, as `readKeptLimits` does. `split` is `{shares:[{label,pct}], restPct}` from `v.shares` and the pane's rest formula (`register.tsx:698-704`, `max(0, week - sum of shares)`, each rounded). Skip `state` (a Lydra rule: `no_data`, `unreadable`, `ok`).
  - `round[]`: `Math.round(input) === expect`.
  - `frames.palette`, `frames.strip[]` (`mix(color, 80, '#000000')`) and `frames.files[]` (`parseFrameFile(text)` equals `parsed`, or is `undefined` when `parsed` is `null`).
- A rule change in `view.ts`, `pills.ts` or `account.ts` then fails this test until the fixture, and so Lydra, matches.
- Keep the two copies equal. If the test fails after an intended rule change, regenerate the fixture from the new code and copy it to Lydra in the same change.
- Add an update mode (for example `UPDATE_FIXTURE=1`) that regenerates the fixture from usage-band's code, so a rule change is one command plus a copy to Lydra.
  - Mechanism: `module.registerHooks` resolves an extensionless `./x` import to `./x.ts`, so `view.ts` loads under plain `node`.
  - Per case: Stats `{lastLimits: file.limits.filter(isRateLimit), limitsAt: file.at}` and usage `{rateLimits: []}`, then `buildView`.
  - Rows are `[v.limits[0], ...v.extras, v.limits[1]]`.

## Done when
The usage-band test run (the one that runs `tests/*.test.ts`) includes the parity test, and editing a threshold in `pills.ts` (`WARN` or `HOT`) fails it.
