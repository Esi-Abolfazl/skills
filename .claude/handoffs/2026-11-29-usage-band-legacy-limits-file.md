# usage-band still reads and writes the shared legacy limits.json

**Found:** 2026-11-29, Lydra plan Phase 2 review.

## Problem
- `limitsFile` (`register.tsx:80-84`) returns `<config>/usage-band/limits.json` when `CLAUDE_CODE_ACCOUNT_UUID` is unset, and `writeKept` (`:108-109`) writes it.
- The comment at `:93` says the old file is "read only, never written". That is false.
- A session with no account uuid (a terminal `claude`) writes the shared file, and any account without its own file reads it. One account can show another account's limits.

## Proposed fix
- Stop the unattributed write, or stop the fallback read. Fix the comment to match.
- Lydra does not read `limits.json` for this reason.

## Done when
A test with no account uuid writes no `limits.json`, or an account without a file shows no reading; the comment matches the code.
