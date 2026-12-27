# Project knowledge base

What this repo has learned: the owner's answers, rules they set, and mistakes not to repeat. Read it at the start of any work in this repo and before asking the owner anything. When an answer, a correction or a repeated problem comes up, add one file here (Claude memory format) and a line below.

## Owner's answers
- [AFK rules](afk-owner-rules.md) · never stop on a question, log decisions so they can be switched, use QA more

## Rules and choices
- [No unasked mod changes](no-unasked-mod-changes.md) · change a mod only when asked for that mod

## Mistakes not to repeat
- [Mod version in both files](mod-version-both-files.md) · plugin.json and hooks/version.ts, run tests/mod-version.sh
- [usage-band share check](usage-band-share-check.md) · test the rates against the bars alone (about 6 to 1); add promotions to PROMOS

## Reference
- [macOS runner queue timeout](macos-runner-queue-timeout.md) · 15m "not acquired by Runner" is GitHub, not code
- [Dev mod gets default options](dev-mod-gets-default-options.md) · use /usage-band frame to test frames
- [usage-band pane and tooltips](usage-band-pane-and-tooltips.md) · no card tooltips, no small pane form; log what the app sends before building for it
- [Run mod tests](run-mod-tests.md) · claude plugin test <mod path>
- [QA and routines, real use](qa-and-routines-real-use.md) · QA runs are phone and desktop; pruner requests mean fewer tests; offline selftests miss dead store addresses
