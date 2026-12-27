---
name: usage-band-share-check
description: Check the session share against the bars alone; the 5-hour bar rises about 6 points per 7-day point
metadata:
  type: feedback
---
Compare the learned 5-hour and 7-day rates with how the two bars rise together in `readings`. On the owner's Team account it is about 6.2 to 1 (2026-12-27). A rate pair far from that ratio is wrong.

**Why:** 0.14.0 showed 6% on both limits. Its rates implied 2.4 to 1. The 7-day fit skipped four days after an early limit reset (96% to 0% on 2026-12-22, same resetsAt), and nearly every 7-day span held use from other devices. The benches passed, because their hand-made data had neither.

**How to apply:** after a change to the fit, replay it on the real files in `~/.claude/usage-band/models`. Add each Claude promotion to `PROMOS` in `hooks/prices.ts`.
