# usage-band keeps pace on stale per-model rows

**Found:** 2026-11-29, Lydra plan Phase 2 review.

## Problem
- `buildView` (`view.ts:156-159`) strips `fullIn` and the pace alert from `limits[0]` and `limits[1]` when the reading is stale.
- The per-model rows in `extras` keep both, so the details pane shows pace for a stale Fable row while the 5-hour and 7-day rows show none.

## Proposed fix
- Apply the same stale rule to `extras` (`{...l, stale: true, fullIn: undefined, alert: level(l.pct)}`).

## Done when
A `view.test.ts` case with a stale reading and a `seven_day_fable` row shows no `fullIn` on that row.
