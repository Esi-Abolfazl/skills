---
name: qa-and-routines-real-use
description: How the skills in this repo are really used and what broke, from a review of past runs in 2026-12
metadata:
  type: reference
---

- Every recorded qa-engineer run was on a phone or desktop app, not on the web. Keep the skill neutral between surfaces.
- The recorded pruner run was a request for far fewer tests, not for tests that cannot fail. That is why slim mode exists.
- Before you write that an outside tool is archived or replaced, open its page again. A tool noted as archived was maintained again when the skill was edited.
- Test a skill edit with fresh agents on two copies of the same fixture: one with the old skill, one with the new.
- The iran-stores selftest runs offline, so it cannot see a dead store address. Digikala search was dead from at least 2026-11-18 to 2026-12-26 while it passed, and so were parts of Technolife and 30book. When a store fails twice, run the command live and fix its module.
- When an agent passes instructions to another agent, give the second one its own brief file. A section that mixes both roles gets shortened by hand each time.
