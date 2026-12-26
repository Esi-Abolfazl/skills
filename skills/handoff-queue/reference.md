# handoff-queue reference

Detail for the steps in SKILL.md. Read the part a step points at, not all of it.

## Baseline (step 4)

Before the first item, gate the clean starting commit once in a throwaway worktree (`git worktree add --detach <tmp> <base>`, removed after). Run the project's own gates (the end-to-end gate included when the project has one), record each gate's exit code in the state file. That is the **environmental baseline**.

- A gate red in the baseline and red the same way after an item is environmental: note it, keep going, list it under Machine in the report.
- Any other red is the item's until the same gate, run on the base, fails the same way.
- Without a baseline, one pre-existing red gate parks every item.

## State on disk (steps 4 and 6)

Keep these under `.claude/handoff-queue/<date>/` in the main checkout, for a handoff queue and a milestone queue alike (untracked, never committed: add `.claude/handoff-queue/` to `.git/info/exclude` in step 4, so item commits never touch it), updated as you go, so a run killed midway still leaves a true report:

- `queue.md`: four setup lines, then one line per handoff with its verdict (ready, in progress with the worker's name, built, parked, not reached):

  ```markdown
  Branch: <name>, base <sha>
  Baseline: <each gate>: exit <code>
  Keep-awake: app setting on | caffeinate pid <n> | none: <the call that failed, with its error>
  Resume: <schedule id> | none: <the call that failed, or the tool this host does not have>
  ```

  Both are set up for a short queue too: nobody knows at the start how long it takes. A "none" goes in the report under Machine.
- `decisions.md`: every decision you took in place of asking, in the format of the `afk` skill's decision list (options, pick, who decided, why, how to switch). A parked item's question goes under its "Waits for you". In a milestone run each worker numbers its entries with its item: `D<iid>.1`, `W<iid>.1`.
- `found/`: handoff files written for Found, not fixed, kept here during the run so a resume or the final-tip gate never mistakes them for queue items.
- `wi-<iid>.md` and `wi-<iid>/`: a milestone worker's status file and evidence (night-run.md).
- `<item>/`: one folder per item, named after its handoff file without the date and extension. `build/` holds the builder's outputs, `walk/` the walker's evidence and `walk.md`.
- `report.md`: the whole report, every section of step 7 with its evidence, rewritten after every item. Never a short version of the final message.

**Resume.** At setup, schedule an hourly prompt "resume the queue from `<state folder>`" (`CronCreate`, when the host offers it): a run that already hit its limit cannot schedule one. Put its id in `queue.md` and delete it at the end. It fires only while the app is open and idle, so after a crash the user restarts the run. When it fires while this run is still working or waits for a worker, do nothing. On resume, read `queue.md` first, then `git log` on the branch, and restart at the first item not marked built or parked. Never re-gate or redo a finished item.

## Decide, don't ask (step 5)

An acceptance line that is ambiguous gets built in the reading the item's own sources support (its plan, the product doc, the issue it links). Log it in `decisions.md`. When no source answers, follow the `afk` skill, "Every question, in this order". Only what that skill says must wait parks the item, never the run.

## Fix rounds (step 5)

A failing acceptance line or gate gets fix, re-gate, re-check. Two failed rounds park the item: revert it and keep the output.

## Browser walk (step 5)

SKILL.md, Human QA, is the whole rule. Evidence goes under `<state folder>/<item>/`, which the git exclude below keeps out of every commit.

## Report additions (step 7)

- Headline first line: `<date>: <n> done, <n> parked, <n> not reached`. Within each section, red items come first.
- **Decisions I took for you**: the table from `decisions.md`, NOT SURE rows first.
- **Machine**: what broke in the environment and how it was handled, plus the baseline's red gates.
- Each parked item: its output and the last green check.
- **Found, not fixed**: write each as a handoff file (plan-handoff's format) and list its path. Write it into `found/` in the state folder, then move it to `.claude/handoffs/` after the last item commit, uncommitted. Never in an item's commit.
