# Routine: flaky test fixer

Shared rules (preconditions, proof standard, gates, ship protocol, budget, STOPs, never-touch, owner table) are in [SKILL.md](SKILL.md). Read it first. This file adds only what is specific to intermittent failures.

## The defect

A test whose result depends on something other than the code under test: execution order, shared state, wall-clock time, hash or iteration order, a real race, how busy the machine is, or a resource another session is using.

**A retry is never the fix.** A retried flaky test hides a real race that will surface in production instead of in a local run, and a suite with retries stops being evidence. This routine has one job: find the cause.

## Input

`$ARGUMENTS` is either a failing local run's log or a test name. The expensive suites (full browser end-to-end, database-container integration) often run only locally or before a release, and that is where flakes surface. With no argument, STOP and ask (an unattended run writes a handoff saying it was given nothing to reproduce, and ends). A vague reference ("that cart test", "the one that failed in CI") is not a test name. When the user mentions a failed run but pastes no log, ask for that run's log or the exact test id before any local run: running the suite to work out which test they meant is a guess, not a reproduction. The unattended handoff path applies only when no human is in the conversation. Hunting for flakes by re-running suites at random burns hours and finds the one that failed today, not the one that fails most.

Read the failure log before reproducing. The assertion that failed, and the values, usually name the category before a single local run.

## Reproduce: the proof standard

**Reproduce it at least once**, locally, before changing anything. Ten varied runs are the minimum before you may give up, not the limit. Use the project's own test command (repeat flags where the runner has them, otherwise a shell loop):

```bash
for i in $(seq 10); do PYTHONHASHSEED=$i <the project's test command, varying order and workers per the checklist below> || echo "run $i failed"; done
```

A repeat flag (`pnpm exec playwright test --repeat-each 10`, `pytest --count 10` with pytest-repeat, `go test -count 10`) speeds the loop up, but a repeat flag or a plain loop alone does not satisfy the checklist below: vary seed, order and parallelism across the ten runs (for example `PYTHONHASHSEED=$i`, `--randomly-seed=$i` with pytest-randomly, `-n 2` versus `-n 0` with pytest-xdist). First check that one run with those flags starts: a wrong flag also counts as "failed" in the loop. For a suspect that depends on neighbours (for a backend, the whole solution or test project), run the whole suite rather than one test: order-dependence only shows when the neighbours run too. Also vary what the runner randomizes: hash seeds, test order, parallelism. Note the seed, the order and the machine load of the run that failed. That is the reproduction, and it is what proves the fix.

**Vary the machine load too.** Many timing flakes appear only on a busy machine, such as a CI runner or two suites side by side, and pass every time on a quiet one ([stress-load study](https://cin.ufpe.br/~damorim/publications/Silva_ETAL_ICSME20.pdf)). Run at least two of the ten under load: a second copy of the suite at the same time on its own port, database and output folder, or a CPU load for the length of one run. Keep the load to about half the cores and stop it after each run. When another session is working on this machine, add neither, and write `load=n/a (shared machine)`.

**Give each run its own output folder** (trace, screenshot, log). Most runners overwrite them, so the next green run destroys the only evidence of the failure.

**The minimum loop is this exact checklist, and the reply pastes it filled in before declaring a flake not reproduced.** Ten numbered runs, each line giving: run number, seed (where the runtime randomizes hashing, for example `PYTHONHASHSEED=n`; otherwise the runner's shuffle or random seed, or `seed=n/a` with the reason), test order (default, reversed or randomized with its seed), parallelism (serial, or the worker count), load (quiet, or what ran beside it), and the pasted result output. Across the ten, vary all four: at least three distinct seeds, at least one run in a different order, at least one serial and one parallel run, and at least two runs under load. Where the runner genuinely cannot vary a dimension (no parallel mode, one test, a shared machine), write `n/a` with the reason on that line instead of inventing a run. Fewer than ten filled lines, or lines without output, mean the loop was not run and the flake may not be called not reproduced.

```text
run 1  seed=<n>  order=<default|reversed|random:<n>>  parallel=<serial|N workers>  load=<quiet|suite x2|cpu xN>  -> <output>
...
run 10 seed=<n>  order=<...>  parallel=<...>  load=<...>  -> <output>
```

**Ten green runs, and a run takes seconds?** Keep going with new seeds and the settings the log or the code points at: up to 100 runs or 15 minutes, whichever comes first. A flake that fails 1 time in 10 passes the first ten runs 35% of the time. Any red run counts, whatever its number: note its settings and replay them. A green replay does not cancel the red run; keep its output.

**Then measure the rate**, because Verify needs it. The run that stopped the search says little about it. Run at least 20 more with the red run's order, workers and load, and new seeds. The rate is the red runs divided by those runs (`6 of 20`). If none of them is red, go on to 100 while a run takes seconds. Still none: call the rate "below 1 in 100", and do not claim a rate-based proof in Verify. Then only the replay of the exact failing run, or a cause shown by forcing it (a fixed clock, a forced order, a delay at the race), proves the fix. With neither, treat it as never red.

**Still never red?** Do not fix. Write the handoff, even when you believe you found the cause by reading. It holds: the failing log (assertion and values quoted), the filled checklist above, and what you would need (for example the CI runner's parallelism, load or seed). An unreproduced flake "fixed" by a plausible-looking change is a flake plus a diff.

## Categories, in the order worth checking

1. **Shared state.** A database, container, file or module-level global that one test leaves behind and the next asserts on. Fix: the test cleans up after itself, or asserts scoped to its own data, never by making it run first.
2. **Test ordering.** A test that passes alone and fails in the suite depends on a neighbour. Fix the dependency, not the order.
3. **Hash and iteration order.** Per-process hash randomization, unordered sets or maps, a bucket index derived from `hash()`. The same inputs collide in some runs and not others. Fix the code that derives behaviour from it.
4. **The clock.** Wall-clock time at a boundary (`DateTimeOffset.UtcNow`, `datetime.now()`, `Date.now()`), a token expiring mid-run, a date rolling over. Inject a fake clock through the seam the code already offers (a registered `TimeProvider`, a clock parameter, fake timers); a project that registers one did so precisely so tests can swap it, so use it.
5. **A real race.** Two requests on one row; a concurrency conflict that surfaces sometimes. This is not a test bug. It is a production bug the test caught. Fix the code, and say so loudly: a caught race is the most valuable finding this routine produces.
6. **UI timing.** A fixed sleep or wait-for-timeout, an assertion racing a re-render, a locator matching before the page is ready. It often fails only under load. "It passes alone" is a diagnosis, not a reason to close it. Fix with an assertion that waits on the real condition, never a longer sleep.
7. **Port and parallel-session collisions.** Another agent session's stack, or a second run, on a fixed port or a shared database. Services should start through the project's launch configuration or its isolated-run command and never assume a port; the project's instruction file has a section on parallel sessions. If the test assumes a port, that is the bug.

## Fix

- Fix the **cause**, in the category you proved.
- **Never** add: a retry decorator or attribute, a longer timeout to paper over a race, a sleep, or a serialising lock, test collection or `--workers 1` that just hides the symptom.
- A retry that already hides another test is a candidate for its own run: name it in the summary, and leave it.
- A retry that is **part of the product contract** (a client that documents a bounded retry on a transient error) is production behaviour, not a test retry. Leave it alone, and do not mistake it for the cause.
- If the cause is production code (category 3 or 5), it is a code fix with a test, and it must keep every documented constraint (a stated memory bound stays a bound). If it is outside this scope, it is a handoff with the reproduction attached.

## Verify

The project's full gate list, plus:

- **First, replay the exact run that failed**: the same seed, order, workers and load. When that made it fail every time, a pass here is the strongest proof you can get.
- **Then run enough times for the failure rate you saw**, with new seeds and the same order, worker and load settings, and never fewer than ten. The rate is the one you measured before the fix. Ten green runs prove little about a rare flake: a test that fails 1 time in 10 still passes ten in a row 35% of the time. For about 95% confidence, run `3 / rate` times, all green:

  | Failed before the fix | Green runs needed after it |
  | --- | --- |
  | 1 in 100 | 300 |
  | 1 in 20 | 60 |
  | 1 in 10 | 30 |
  | 2 in 10 | 15 |
  | 3 in 10 or more | 10 |

  When a run is too slow for that count, run what the time allows and state the number and the confidence it gives, instead of "fixed". The final reply holds the command, the count (`30 of 30 passed, seeds 11 to 40`), the last line of output and the log's path. Paste any red run in full.
- The full suite passes with zero failures on a full run, not only the one test.
- If the fix touched production code, a test pins the behaviour that was flaky.
- `git diff` contains no retry, no sleep, no widened timeout, no skip or expected-failure mark, and no assertion removed or loosened.
- **Name the check after the merge.** Green runs here do not prove green runs in CI: in [one production system](https://arxiv.org/abs/2612.14604), 18 of 220 merged fixes failed again. Write in the summary the test, the original error, and how many CI passes without a retry would confirm it (the count from the table). A later run that sees the same error reopens it.

## Specific STOPs

Beyond the universal list, each of these is a STOP: skip the finding and write its handoff (§ Universal STOPs in SKILL.md):

- **Never red**, after the ten-line checklist and the longer sweep above.
- **It fails every time.** That is a bug, not a flake: `logic-bugfixer`.
- **The cause is the machine or its network**, not the test: a full disk, an image pull timeout, a rate limit. Report it; it is not a code change.
- **The fix would serialise a suite** that is parallel on purpose. That trades minutes per run for a hidden race, a decision with a human in it.

## Summary

Per the budget block: shipped (PR and SHA, or branch and SHA, with the before ten-run evidence (failing seeds or runs and the assertion), the failure rate before, the green runs after it (command, count, log path), and the category), skipped (with what you could not reproduce), or nothing found.
