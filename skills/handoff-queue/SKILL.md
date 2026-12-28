---
name: handoff-queue
description: Use when the user leaves a queue of handoffs, tasks, or a tracker milestone, a board iteration or a board of work items to work through while they are away and can't answer ("work through the handoffs while I sleep", "clear the queue overnight", "work this milestone down tonight", "drain the iteration", "work the board down", "loop worker", "do these while I'm out, don't ask me", "do these without me", or /handoff-queue). Not for one item the user is present for (that is plan-draft then plan-execute, or plain work), for a timed poll (that is /loop), for a single board item (plan-draft then plan-execute), for issues outside the queue given, or for writing a handoff (that is plan-handoff).
category: Workflow
tags: [workflow, handoff, board]
argument-hint: "[milestone, board filter or handoff folder; default .claude/handoffs/ when it has open items, else the open milestone with the most ready items]"
allowed-tools: "*"
---

# handoff-queue

The user is away, so every question they would have answered becomes a decision you make or an item you park. The queue is a list of claims, not orders: a handoff can contradict the product, depend on another, belong to another repo, or already be fixed. You leave the repo with one verified commit per finished item, on a branch of its own, and a report the user can act on in two minutes.

## The owner's standing brief

Every item in the queue is already approved as product, unless a product rule contradicts it (Steps, 2). Take each item that is not blocked through a plan and its cold review (a handoff that fits one verified pass needs neither), build, human QA and ship, without asking anyone. In a handoff queue, "ship" means one commit on the queue's local branch, even when the user says "just ship it": the report then gives the merge command. Work in parallel wherever the dependency graph allows in a milestone queue, and in dependency order in a handoff queue. Keep questions for the morning. Never run two end-to-end runs at once. Do as much as the night allows; never stop early.

Anything below that conflicts with this brief is a bug in this file.

## Three kinds of queue

| | Handoff queue | Milestone or tracker queue | Board iteration |
|---|---|---|---|
| Items | files in `.claude/handoffs/` | work items in a tracker, with blockers | the open items of one iteration of the project's board (`.pm/` by default, as product-manager resolves it) |
| Pipeline | Steps below, serial, one branch | [night-run.md](night-run.md) sections 0 to 6 replace Steps 3 to 7: up to three workers, a worktree each, a merge queue, a decisions log, a morning report | [board-run.md](board-run.md): lowest open item first, plan-draft, plan-execute, commit, next; serial, owner present or not |
| Push, PR, merge | never | the standing brief authorizes pushing item branches and shipping through the project's ship command, else wrap's `pr` mode | per wrap's Ship section: `flow: direct` lands each item with wrap `m` and pushes only per the `push` key; `flow: pr` uses wrap `pr` |

A board iteration is chosen by "drain the iteration", "work the board down" or "loop worker" with an iteration id (default: the lowest open iteration). Read board-run.md and follow it instead of Steps 1 to 7; its plan approval, landing and push rules replace the standing brief's where they differ.

The brief, Never, Human QA, Parking and Common mistakes apply to all three (a board run overrides them where board-run.md says so); Steps 1 and 2 apply to the handoff and milestone queues only. A board run also keeps the state folder and, with the owner away, the keep-awake (set up in board-run.md preconditions). With no argument, use `.claude/handoffs/` when it has open items, otherwise the open milestone with the most ready items. State on disk lives under `.claude/handoff-queue/<date>/` in the main checkout for all three kinds (see [reference.md](reference.md)).

## What stands in for the owner

- **Plan approval** is the cold plan-review APPROVE, recorded on the plan as `approved_by: handoff-queue (plan-review APPROVE, <date>)`. When the project says plans need the owner's approval, it is not: park the item under Decide with the plan path.
- **Merge approval** (milestone queue only) is the item's Definition of Done, observed: every acceptance line holds (walked per Human QA), gates are green on the exact head, and the merge queue's end-to-end run passed. Then the project's own ship command merges it: one item, one MR or commit, so the items that wait on it build on `main`. A project with no ship command stops at READY-TO-SHIP on the item's pushed branch, with the SHA.
- **Decide, don't ask.** An ambiguous acceptance line: build the reading that matches the item's sources (its plan, PRD, decision issues), and log it in `decisions.md` and the commit or MR. A question no source answers goes through the `afk` skill's steps (a test or a run first, then second opinions from QA, the product manager or a maintainer). Park the item only when `afk` says it waits for the owner, never the run.

## Never

- Ask the user a question, write a "should I...?", or wait for a person (no AskUserQuestion).
- Run two end-to-end runs at once. A milestone queue runs e2e only in its merge queue; a handoff queue is serial, so its runs never overlap.
- Push, open a PR or merge in a **handoff queue**. In a **milestone queue** push only item branches and merge only through the project's ship command.
- Close an item whose acceptance lines were not each seen holding (Human QA).
- Do ask-first work the item does not itself name: a new dependency, module, route-constant change or error-class rename, or an ADR the item does not cite.
- Build an item whose change lands where an ADR or the instruction file (AGENTS.md or CLAUDE.md) says ask first, unless the item cites the owner's approval for it: park it under Decide. A milestone work item is approved product, so one that names the ADR or change approves it; a handoff that only names it does not.
- Fix out-of-scope findings inline: each is a handoff (plan-handoff), listed in the report.
- Write the project's own board files (for example `.pm/`) when this run's queue lives in a tracker: use the tracker.
- Report green that a gate, the e2e run or the browser walk did not show. Claims (an agent's report, an issue body, a label) are not evidence; a measurement at the SHA is.

## Steps

1. **Read the rules before the queue.** The project's AGENTS.md or CLAUDE.md, and every product doc it names (PRODUCT.md, anti-goals, a board, ADRs). These outrank any handoff.

2. **Gate each handoff** in `.claude/handoffs/` (or the list the user gave). This list, recorded in `queue.md`, is the queue for the whole run: handoffs written later are not in it. Gate before touching code, using the frontmatter (plan-handoff's format):
   - `status: done` or `superseded`: never build it. List it under Not reached as already closed.
   - No `target:`: it is this repo's.
   - `target:` names another repo (plan-handoff step 1 defines the name): not yours to build. List it under Not reached with its target.
   - Park it, unbuilt, when its contract contradicts a product rule or anti-goal, whatever the handoff or an approved plan says the user wants. A contradiction is a rule that speaks about this case and says otherwise. A case the rule never considered (a price rule that does not mention an empty cart) is an ambiguity: decide it, log it, and list it in the report.
   - `status: planned` with a `plan:`: run that plan with plan-execute when it is approved. A draft gets a cold plan-review first, and APPROVE approves it. Park it under Decide when the project says plans need the owner's approval. Where plan-execute would pause or ask, take its question through `afk`. When it waits for the owner, revert the item and park it under Decide with its options.
   - Park it when it needs a decision only the owner can make (a new dependency, a schema or public API change, spend, a wording the user signs), or when it lands under an ask-first rule (see Never).
   - Park it when it states a problem that doesn't reproduce on the current code.
   - Park it when it must change a file that already had uncommitted edits when the run started (`git status --short`, recorded in `queue.md`; the item's own handoff file does not count): those are the user's, and they would end up in the item's commit or stash.

   Parking is the answer here, not a gap: a contradiction is never resolved by building the handoff and noting it, and never by editing the product doc.

   A milestone queue continues with night-run.md section 0 instead of the steps below.

3. **Order what is left.** By the project's priority if the handoffs carry one, then by how many other handoffs each unblocks, then by name. A handoff that names another as a prerequisite goes after it, and if that prerequisite is parked or fails, the dependent stays unbuilt (list it under Not reached, never build on a missing prerequisite). Two that edit the same function go one after the other, the later one starting from the earlier one's commit.

4. **Branch once, then baseline.** Commit on the branch the user named; otherwise create `handoff-queue/<date>` from the current HEAD and commit there. Never commit on the default branch unless a project rule says to. Then, as [reference.md](reference.md) describes: open the state files and exclude the state folder from git, gate the clean starting commit once and record the baseline, keep the machine awake (night-run.md section 0, item 1), and schedule the resume. Before the first item, `queue.md` has its four setup lines filled in.

5. **Work each item, one at a time, in the checkout:**
   - Too big for one verified pass: plan-draft, its cold review, then plan-execute. On REVISE, apply the findings and get one more fresh review. A second REVISE parks it, and so does a project rule that plans need the owner's approval.
   - Reproduce the stated problem first, if it states one, and keep the output in the item's `build/` folder.
   - Ambiguous line: decide, don't ask (see What stands in for the owner).
   - Make the contract's change and nothing beyond it. A defect you notice on the way goes in the report, not in this commit.
   - Run every Acceptance line exactly as written and compare with its expected output. Then the project's own gates, the end-to-end gate included (items are serial, so runs never overlap).
   - A gate red that the baseline also shows is environmental: note it and keep going. Anything else is the item's until the same gate, run on the base, fails the same way.
   - **Human QA**: a fresh agent walks the item per the Human QA section.
   - Any other red: fix, re-gate, re-check. Two failed rounds, or a red you can't fix within the contract: revert the item, park it with the output.
   - One commit per handoff, through the project's commit rules (or the user's commit skill, such as wrap: its cleanup leaves this run's keep-awake alone, and its report is not printed), with `git rm` of the handoff file in that commit (plain `rm` when git does not track it): a missing handoff means done. Evidence and state files never go in it. A file the item's own command regenerates (a built page, a snapshot) is committed with the item when the project tracks it.

6. **Never push, merge, or open a PR** in a handoff queue, and never ask a question and wait. A local branch is the user's to keep or drop. Never stop early: no hour at which you give up. Bounded is scope (park the item), never effort. Keep the state files current so a crash or usage limit resumes from disk.

   When the queue is empty, run the project's full gates once on the final tip. A failure becomes a handoff under Found, not fixed. Only now move the found handoffs from the state folder into `.claude/handoffs/` (create it again when the last `git rm` removed it), uncommitted.

7. **Leave the report**, in this order. Write all of it to `report.md` in the state folder first, then send the same text as your final message: the file is what survives a crash or a closed window. Open with a headline count (done, parked, not reached); within each section, red items first; details in [reference.md](reference.md):
   - **Decide**: one line per parked item that needs the user: the question, the rule or evidence it hit (`PRODUCT.md:4`, copied from `grep -n` output, never counted by eye), your proposed default.
   - **Done**: per item, the commit, each Acceptance command with its real output, the gate result, and the Human QA evidence or the line recording that no screen shows the effect.
   - **Decisions I took for you**: the `afk` skill's decision table, the NOT SURE rows first, with the line that says how to change one.
   - **Parked**: items parked for a failing gate or no repro, with the output and the last green check.
   - **Found, not fixed**: defects seen on the way, each with `file:line` and a handoff file written for it.
   - **Not reached**: other repos' handoffs with their target, anything left, and why (blocked by which item, or no slot before morning).
   - **Machine**: what broke in the environment, and the baseline's red gates.
   - **State**: read from commands run now, never from memory: `git status -sb`, the commits this run added (`git log --oneline <base>..HEAD`) and `git remote -v`. Then: nothing pushed (a milestone run lists the branches it pushed and what it merged), no process left running (stop the keep-awake, delete the scheduled resume). Then send a push notification with the headline (the `PushNotification` tool, when the host offers it).

   A milestone queue uses night-run.md section 6's template, which keeps the same sections.

## Human QA

**Whoever built the item does not grade it.** Agents [reliably judge their own work too kindly](https://www.anthropic.com/engineering/harness-design-long-running-apps). Start a fresh agent for each walk and tell it to follow [walker.md](walker.md) (give its absolute path). Say in the prompt itself: "Read that file alone, before you run anything. Never read the diff, the plan or the commit message." Then add only: the acceptance lines, the checkout or worktree, how to start the app, the base commit, an empty walk folder (`<state folder>/<item>/walk/`, then `walk-2/`), and the user's limits and rules files that apply to it. Do not give it the plan, the diff or your own results. Your own before and after outputs go in `<state folder>/<item>/build/`.

- Every item is walked, a backend-only one too: the walker looks for the screen that shows the effect. When there is none, the report says "no screen shows this effect" and quotes the acceptance outputs.
- Only a `walk.md` with every acceptance line PASS makes the item Done. Rows the walker added for the states around a line do not block it: a defect there is a finding. Read its screenshots yourself before you accept it.
- A FAIL goes back to the builder: fix, re-gate, then a new fresh agent walks again. Two failed walks: park the item.
- A walk that broke the brief (the walker saw the diff, or graded an old build) does not count, either way: get a new one.
- An acceptance line that is NOT CHECKED: the item is not Done. List it under a "Walk blocked" line in the report with the reason, and count it separately in the headline.
- **No fresh agent can start:** follow walker.md yourself, and write "walked by its builder" in `walk.md` and in the report. In a milestone queue that item does not merge: it stops on its pushed branch, listed under Decide.
- **Keep what the walker learned about the app.** Save its `qa.md` draft as `docs/qa.md`, or make its corrections there, in a commit of its own. The next walk then starts from it.
- Screenshots and other state files never appear in a commit.

## Parking

A parked item gets the tracker's blocked label (for example `glab issue update <iid> --label "<blocked label>"`) or, for a handoff, a Decide line with the file left open. One comment on the issue ("<date>: parked, <the question, the options, a recommendation>"), its work kept, and a line in the report. A milestone run pushes the branch for the morning. In a handoff queue and a board run the branch is shared, so "revert the item" means: unstage first (`git reset -q -- <the item's paths>`, or git saves the stash and then leaves the changes in place), then `git stash push -u -m "parked: <item>" -- <the item's paths>`. After it, `git status --short -- <the item's paths>` must print nothing: if it does not, stop the run and report. Put the stash message in `queue.md` and in the item's report line. Never use `git clean` or a whole-tree reset: the checkout can hold untracked handoffs and the user's own files. Every item it blocks stays unready.

## Common mistakes

| Mistake | Fix |
|---|---|
| "The handoff asks for it, so the user wants it" | Step 2: a product doc outranks the handoff. Park it under Decide. |
| Building it anyway and flagging the conflict in the report | The commit is already in the user's history. Park instead. |
| Building a handoff whose `target:` is another repo | Step 2: list it under Not reached. |
| Committing on the default branch | Step 4: a branch of its own. |
| "Acceptance passes" without running it | Step 5: quote each command's real output. |
| Fixing a defect you found on the way | Step 5: report it under Found, not fixed. |
| A pre-existing red gate parks every item | Step 4: baseline first; a red the baseline shows is environmental. |
| Looping on a failing line | Step 5: two fix rounds, then park. |
| Building on top of a parked prerequisite | Step 3: the dependent stays unbuilt. |
| Stopping after the first park | Step 6: never stop early; park the item, keep the queue. |
| Pushing a handoff queue's branch so the user "sees it in the morning" | Step 6: local commits only. Only a milestone run pushes, and only item branches. |
| Asking the user, or waiting for an answer | Never: decide as `afk` describes and log it, or park the item. |
| Two e2e runs at once | Only one e2e run at a time: the merge queue's in a milestone run, the serial item loop's in a handoff queue. |
| Skipping the walk because the item "looks backend only" | Human QA: find the screen that shows the effect first; skip only when none does, and say so. |
| Moving an item to Done with a "walk limit" note | Serve the page over http first; a walk that never happened is never green. |
| A screenshot of a login wall or blank page as evidence | Capture failure: the assertion names a value only the change produces. |
| Building an item that lands where an ADR or AGENTS.md says ask first | Park it under Decide unless the item cites the owner's approval. |
| Reporting green from an agent's say-so | Read the exit codes and evidence in its status file. |
| Screenshots or state files in an item commit | State lives in the excluded `.claude/handoff-queue/` folder; `git status` before every commit. |

## Arguments

$ARGUMENTS
