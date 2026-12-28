---
name: usage-band-entry-stays
description: The marketplace entry usage-band keeps its old name for good and points at tools/lydra-band in the Lydra repo
metadata:
  type: feedback
---

usage-band and retro moved to the Lydra repo on 2026-12-28 as Lydra Band and Retro. Do not rename or remove the `usage-band` entry in `.claude-plugin/marketplace.json`.

**Why:** in a scratch test, a renamed entry failed the update of an existing install, also with a `renames` map. An entry with the old name that points at the new place updated it and kept its options.

**How to apply:** change the tools in the Lydra repo. Here, only the entry stays.
