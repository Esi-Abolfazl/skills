# usage-band limits file `at` is often older than the stale cutoff

**Found:** 2026-11-29, Lydra plan Phase 2 review.

## Problem
- `register.tsx:76` sets `KEEP_FRESH_MS = 300000` and `keepLimits` (`:120`) rewrites the file only when the reading changed or the file is older than that.
- A reader of the file (Lydra, the launcher) treats `at` older than `POLLED_FRESH_MS` (180000, `view.ts`) as stale and drops pace.
- An unchanged reading keeps an `at` between 180000 and 300000 ms old for 120 s of every 300 s, so a file reader sees no pace about 40% of the time.

## Proposed fix
- Rewrite `at` on every successful poll, or set `KEEP_FRESH_MS` below `POLLED_FRESH_MS`.
- Prefer the first: `at` then means "last polled", which is what readers assume.

## Done when
A test polls twice with an unchanged reading 60 s apart and sees `at` move; a file reader never sees `at` older than 2 poll periods while polling runs.
