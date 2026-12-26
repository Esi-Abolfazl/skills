# Routine: useless test pruner

Shared rules (preconditions, scope, proof standard, gates, ship protocol, budget, STOPs, never-touch, owner table) are in [SKILL.md](SKILL.md). Read it first. This file adds only what is specific to tests that cannot fail, and to a suite the user wants smaller.

## The defect

A useless test **stays green when the code it covers is wrong**. It costs a run on every commit and, worse, it reports coverage that does not exist, so the next session believes the behaviour is pinned when nothing holds it. Reading the test finds a suspect; **only sabotage proves one**.

Suspect shapes. When you list a suspect, name the code it claims to cover:

- **Tautology:** asserts on a value the test built itself.
- **Over-mocked:** every collaborator is a mock, or the code under test itself is, so the test asserts the mocks were called in the order the test wired them. It tests the wiring, not the behaviour.
- **Not-null only:** proves the code ran, not that it was right.
- **Snapshot of everything:** a snapshot so broad that any change updates it, so it never objects to anything; the update is reflexive.
- **Structure only:** asserts a DTO has three fields, or checks anything else the type system already guarantees.

## Two modes

- **Prune** (the default): find tests that cannot fail, and repair or delete them. Everything below applies as written, with the shared budget of 3.
- **Slim**: the user asks for fewer tests ("too many tests", "slim the suite", "delete the ones not worth keeping"). Slim adds two reasons to delete a test that *can* fail. A project's test rule helps to classify tests, but it never starts a slim pass, and neither does a suite that looks large.

| Class (slim only) | Meaning | Proof |
| --- | --- | --- |
| Redundant | The tests that stay already fail for every bug this one catches | Name the input or outcome that only this test names. Make at least two different breaks that each turn this test red (a constant result, one input ignored, a limit moved by one), one of them aimed at that input or outcome. Each must also turn red a test that stays. Name that test. A break that leaves this test green does not count. One shared break is not enough: two tests can both fail for "returns 0" while only one notices an ignored input. |
| Not worth keeping | It fails only for something harmless that anyone would see at once (a wording, a color, a field order), or the project's test rule excludes it | The sabotage that turns it red, and one sentence: "It fails if someone changes X, and then Y goes wrong for Z." Nobody is harmed in Z. |

**Slim never deletes** the last test on: money, data loss or stored state, access to someone else's data, security or injected input, a bug that was once reported, or a contract that another application reads. The Never prune list below still holds.

### Run a slim pass

1. Count the tests, and list the behaviours they protect: one row per outcome that a user, a caller or another system can notice. That list is the floor. A smaller suite still covers every row.
2. Put every test in the scope in **one table**: test, behaviour, class (keep, cannot fail, redundant, not worth keeping), the test that stays in its place. This table comes from reading; step 4 proves it. Prefer to keep the test that enters where a user or caller enters, because it survives a refactor.
3. Get the go. Someone is there: show the table with the count before and after, and wait for an OK. Nobody is there: do the redundant and cannot-fail classes and the merges below, and leave the table with the "not worth keeping" rows for a person.
4. Prove each deletion as its class says. Work by behaviour and not by test: each break of a behaviour gives a verdict on every test of that row at once. A cannot-fail test is deleted when a test that stays covers its behaviour, and repaired when none does.
5. Commit by behaviour or file, not by test: one group per commit, so one revert brings one group back. **The budget of 3 does not apply.** With an approved table, the table is the budget. Unattended, the budget is one scope and only the classes step 3 allows.
6. When all deletions are in, repeat every break from step 4 against the slimmed suite. Each one must turn a named test red. When the project already has a mutation testing tool, run it on the scope before and after too: no mutant that died before may survive. A green one means the last test on it is gone: restore that test.

For a smaller suite that keeps its strength, merge before you delete: refusals that share a setup and differ only in input become one table-driven test with one row each, and a success path becomes one test that checks all its effects.

## Preconditions specific to this routine

The shared preconditions apply. One more reason `git status` matters here: sabotage is undone with `git checkout -- <file>`, which would **wipe someone else's uncommitted edits in that file**. If any file you would sabotage carries uncommitted work you did not do, surface it and ask (an unattended run skips that file and writes a handoff). A cleanup must never sweep unrelated changes in either.

Read the project's rules on tests before listing suspects: its `AGENTS.md` or `CLAUDE.md`, testing guide and gate scripts.

## Never prune

These stay, however trivial or tautological they look (some are tautological on purpose); at most, repair them:

- A test the project names as a **gate**, a **coverage check** or an **architecture test**: a per-slice coverage assertion, a catalog test asserting that names match resources, a layering test.
- A test that a **repo check requires to exist**, such as a check demanding one end-to-end spec per feature folder. Deleting the spec fails the gate, and the gate is right. Find such checks in the project's check scripts, not only in its prose.
- A test that pins behaviour an **ADR requires**, even if it currently cannot fail. Repair it: that it cannot fail is the bug.
- The **only test on a path**: deleting it leaves a behaviour with no test. It gets repaired, never removed. A behaviour with no test is worse than a weak one. The one exception is a slim pass whose approved table marks it "not worth keeping".

## Prove by sabotage

**Sabotage is mandatory for every suspect, without exception.** Reading is how you find one; only a run proves it.

For each suspect:

1. Break the covered behaviour for real: invert a condition, return a constant, skip a write. A compile error proves nothing: a test that fails because the code no longer builds says nothing about the test. Never sabotage or edit generated code, applied migrations, lockfiles, env or secret files (see Never touch in [SKILL.md](SKILL.md)): it proves nothing, or regeneration masks the change.
2. Run that test and keep the pasted output. **Green under sabotage is a finding**, once you show that the sabotage was real: the test ran the broken line (a print or a coverage run), and the break changes a result for the input the test uses. Red means the test is good: keep it, say so, and move on (a slim pass can still find it redundant). A test reported good must be shown red under a sabotage of the case it pins. If it stays green because your sabotage misses its input (for example a 0% discount under a sign flip), run a second sabotage that breaks that case (return a constant such as 0) and paste it red before calling the test good; otherwise report it unverified, never good. That is a successful check, not a wasted one.
3. Restore the file (`git checkout -- <file>`, only on a file that was clean before the sabotage) before the next sabotage. Then paste a `git diff --stat` that does not list it. A sabotage that survives into the next one is a failure.

**A tautology is sabotaged too.** Sabotage the code its name or comments say it covers and show it stay green. That it imports or calls nothing is supporting evidence, not the proof, because reading is what this routine distrusts.

A test that names no covered code at all (`def test_x(): assert True`) has nothing to sabotage. Show from a run that it exercises no project code (for example a coverage run of that test alone that lists no project file), and it is deleted as a tautology. If it does touch project code but you cannot tell which, report it as skipped for that reason.

## Fix with repair before delete

A useless test marks a behaviour someone meant to pin. Deleting it throws away the intent along with the file.

- Assert the real result and its failure case (`== 900`, and the no-discount case), not `is not None`.
- Call the real code; mock only the outermost I/O (mail, network, clock), then assert what the code sent it. Before mocking a collaborator such as a database, check whether the project's test infrastructure already provides the real one (a database test container, an in-memory fake, a fixture). "It needs a database" is rarely a reason to mock.
- Narrow a snapshot to the fields the behaviour owns.
- Delete only when another test that went red under the same sabotage already pins that behaviour, or the behaviour is not worth pinning; say which, in the commit message and the report.
- Never leave a behaviour with no test because its only test was useless. That test gets repaired.

**Prove each repair.** Rerun the same sabotage: the repaired test must now go red. Restore, and it must pass. Keep both outputs.

## Verify

The project's full gate list, not only the tests (a repaired test can break lint, types or format; name any gate you skipped and why), plus:

- `git status` and `git diff` show no sabotage left in source files. Check twice, before and after the gates, and paste both `git diff --stat` outputs (and `git status --short`) into the reply, not only the summary; a left-behind inverted condition is the worst possible outcome of this job.
- The test count moved by exactly what you deleted and added. A count that dropped further means you broke test discovery, or a test went missing, not that you pruned well.
- The repaired test fails under sabotage and passes restored: both runs pasted.

## Specific STOPs

Beyond the universal list. **Hand off** (write to `.claude/handoffs/` through `plan-handoff` and name it in the report):

- **The covered code is unreachable.** That is dead code ([dead-code-removal.md](dead-code-removal.md)); the test travels with it.
- **The test fails sometimes.** That is flaky, not useless ([flaky-test-fixer.md](flaky-test-fixer.md)).
- **A repaired assertion fails against the current code.** The code has a bug ([logic-bugfixer.md](logic-bugfixer.md) owns it). Do not fix production code in this pass. Keep the original test unchanged (or add the repaired one marked a known failure per the project's rules) and put the repaired assertion in the handoff.

**Report as skipped** (no handoff needed: the finding is fully described in the summary):

- **Sabotage turns the whole suite red**, so this test's verdict cannot be isolated (a module every test imports, a shared fixture or config is the usual cause): report it as skipped, with the file restored exactly. Its summary row still carries the pasted result line of that run (for example `7 errors`).
- **The only test on a path is the useless one and no real assertion can be written** (the behaviour needs a live service): report it, do not delete it.

**Anything else outside this defect class or this scope** (provably wrong code, duplicated or convoluted logic): note it in the summary and defer it to its row in the owner table in [SKILL.md](SKILL.md), never fix it here, and write no handoff for it.

## Common mistakes

| Mistake | Fix |
| --- | --- |
| "I read it and it can't fail" | Sabotage it and show it staying green. |
| Skipping sabotage for a tautology | Sabotage the code it claims to cover; the run is the proof. |
| Deleting the only test on a path | Repair it; a behaviour with no test is worse than a weak one. |
| Slimming a suite three tests at a time | A slim pass has its own budget (step 5). |
| Deleting good tests in a prune run because the suite is big | Slim only on the user's request. |
| Calling two tests redundant because they look alike, or because one break turned both red | Two different breaks that each turn this test red, one aimed at what only it checks, and a test that stays is red for each. |
| Keeping a not-null test because "it catches a missing return" | It stays green when the value is wrong; repair it to assert the value. |
| A repaired test never seen failing | Rerun the sabotage. |
| Sabotage left in the source | `git diff` on every file you touched. |
| Restoring with `git checkout` over someone's uncommitted edits | Check `git status` first; stop and ask. |
| Fixing the production code a repaired assertion exposed | Handoff with the assertion; keep the original test. |

## Summary

A slim pass reports the count before and after (test functions, and collected cases when they differ), the table with its final verdicts, and a second table with one row per break: the failed tests before and after. That second table replaces the per-test output. A prune run reports per the budget block: shipped (PR and SHA, or branch and SHAs, with the red-then-green evidence per repair), skipped (with the missing proof), or nothing found. Report as a table, one row per suspect, in the reply itself: verdict (good, repaired, deleted, skipped), the sabotage used, and the pasted test output under sabotage, red or green, under that row (the result line at minimum) (for example `1 failed, 1 passed` or `3 passed`); for a repair, both the red and the green result lines. A prose "it went red" is not the proof. A candidate you could not prove is skipped, stating which proof was missing, and its row still carries the pasted result line of the run that stopped it (for example `7 errors`, the whole-suite-red case included).
