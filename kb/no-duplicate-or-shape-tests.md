---
name: no-duplicate-or-shape-tests
description: Search the suite for a test on the same code path before you add a test; never add a shape-only or cannot-fail test
metadata:
  type: feedback
---

Before you add a test, search the suite for a test on the same code path. When one exists, extend it or add nothing. Never add a test that checks only a JSON shape, or one that cannot fail.

**Why:** every usage-band change added new tests until the suite reached 81, and the owner asked for a cleanup of those tests.

**How to apply:** before you write a test, grep the tests folder for the function, hook or file the change touches. Extend a match. Add a new test only for a code path no test covers, and check that it fails when the code is wrong.
