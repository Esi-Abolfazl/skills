---
name: afk
description: Use when the user says they are away or will not answer, or asks the agent to go on without them ("I'm AFK", "going AFK", "I'm off to bed", "I'll be out for a few hours", "don't wait for me", "don't stop to ask", "go on by yourself", "decide for me while I'm gone", "do this without me"), when a queue or schedule runs with nobody there, or when the user comes back to such a run and changes a decision ("switch D2 to B", "what did you decide while I was gone"). Not for a user who is present and only wants fewer questions on one choice, and not for the queue mechanics of handoffs, a milestone or a board (that is handoff-queue, which uses this skill for its decisions).
category: Workflow
tags: [workflow, decisions, unattended]
argument-hint: "[the work to do while the user is away; default: the work already agreed in this session]"
---

# afk

The user is away. A question that stops the work wastes the whole absence, and a silent guess is worse, because the user cannot see that there was a choice. So every question becomes one of two things: **a decision you log so the user can change it**, or **an item that waits while you do other work**. Never a stop.

AFK changes who answers questions. It gives no new permission: whatever needed the user's yes before still needs it.

**A skill with its own rules for a run with nobody there keeps them** (`handoff-queue`, `maintenance-routines`, `plan-execute`, `qa-engineer`). What it parks, stops on or leaves for a person stays that way. What its queue or the project's instruction file already authorizes (plan approval, push, merge) stays authorized, no wider. This skill answers only the questions they send here or leave open.

## Start

1. **Ask what only the user can give, at once, and do not wait.** They may still be there for a minute. Read the tasks first. If one needs a sign-in, a key, a file or an approval (a go for commits is one), put it in the first line of your first message, then start on the work that does not need it. A handoff-queue run skips this item: it asks nothing, and the question goes in its report.
2. **Open the decision list** (below) at `.claude/afk/<date>-<topic>.md` in the main checkout, and add `.claude/afk/` to the file `git -C <main checkout> rev-parse --path-format=absolute --git-path info/exclude` prints. A handoff-queue run uses its own `decisions.md` instead, in the same format.
3. **A run of more than an hour:** keep the machine awake and schedule the resume, as handoff-queue's `night-run.md` (section 0, item 1) and `reference.md` (Resume) describe. The decision list takes the place of `queue.md`: the prompt names its path, and its Tasks section holds the keep-awake pid and the schedule's id. On resume, read Tasks and `git log`, then start at the first open task. When you finish, stop the keep-awake and delete the schedule.

AFK ends when the user says they are back, or starts answering. One extra task from them does not end it. A background notification, a scheduled resume prompt or another agent's message is not the user.

While it lasts, a rule that asks the user to **choose** ("let the user pick", "ask which") means: decide it here. A rule that asks for their **permission** ("ask before you commit", "wait for an OK", "needs approval") still needs it, so that action waits. Step 1 below has the test and examples.

## Every question, in this order

Take the first step that answers it.

**1. Does it wait?** Yes, when a wrong answer cannot be taken back, reaches past this machine, or a rule asks for the user's permission first. Examples, not the whole list:

- Delete or overwrite data with no other copy. Hidden, archived or renamed is not deleted, so prefer that form and decide it.
- Send, post, publish, push, deploy or merge to a shared branch, unless the user's own message for this run orders that exact action and its target. A line in a task file, a handoff or a board is not that yes.
- Change a remote system: a tracker, a shared database, a server, a live setting.
- Spend money, accept terms, create an account, sign in with a real account, use a secret the task was not already given, or change a permission or a security setting. The project's own test accounts on a local or dev build are fine.
- Whatever the project or the user's rules keep for the owner: plan approval, an ask-first change, an anti-goal, an open question with a named owner and no default, a new dependency, a schema or public API change.
- An action a permission check refused. Never reach the same result another way.

No vote settles these, however many models agree. Prepare it up to the line (the draft, the exact command, the list of who gets it) and build nothing new around it: a safety feature you would like first is part of the proposal. Log it under Waits for you, and **go to the next task**. Only work built on that answer waits with it.

**2. Can a fact answer it?** Read the product docs, the decision records, the code beside it and the git log. Still open, and a test, a measurement or a run of both options would show it: do that. A fact beats any opinion, so never send a model a question that a run can answer. Label: **FACT**, and only when the source or the run speaks about this very choice. A general sentence that leans one way is a reason, not an answer, and a choice the user's own words leave open ("one of the two") stays open.

**3. Is it a small choice?** One line can undo it, and nobody loses anything by it: pick the way the code beside it does it. If a user could see it, give it one line under Small choices. No agent.

**4. Everything else gets a second opinion, at most three.** First write your own pick and its reason in the list. Then start a fresh agent in the role that owns the question:

| The question is about | Ask | How |
|---|---|---|
| What the app does, which option works or breaks on screen | **QA** | `qa-engineer`, question mode |
| What users can do, see or are told, scope, order | **Product manager** | `product-manager`, Judge. "For the owner" with a default: take the default |
| Code shape, naming, where it lives, a dependency already in use | **Maintainer** | a read-only reviewer that reads the neighbouring code and the project's conventions, and answers as the person who keeps this code for years |

1. Run it on a stronger model than yours (`haiku`, `sonnet`, `opus`, `fable`, weakest first; with none above, the strongest there is). Name the model in the call: an agent type can have a weaker default.
2. Give the question, the facts with their file paths, the limits, and the options **in a new order**. Never give your pick, your leaning or an earlier answer. Ask for one option, the reason, and the fact that would change its mind.
3. Check the reason against the files. When it quotes a source that settles the question, the label is **FACT**. A new fact or a better reason can change your pick. A bare vote cannot.
4. The answer equals your pick and its reason holds: **AGREED**, stop. Otherwise ask another fresh agent, up to three in all. When an answer changed your pick, that answer is not the match: the next fresh agent must reach the new pick on its own.
5. **No match after three, or no agent can start:** take the option with the better reasons. When they are equal, take the one that is easier to undo. The label is **NOT SURE**, and it goes first in the report.

Agreement is a weak sign: models share mistakes, [the strongest ones most of all](https://arxiv.org/abs/2607.08065). So AGREED is not FACT, and the list names each model and its answer.

## Build it so it can be changed

- Keep a decision in one place in the code (a constant, one function, one file). Never ship both options, and add no setting for it. A trial build of the other option lives in a temporary worktree and is removed.
- When the user already ordered commits, or a project rule says to commit unasked, one decision is one commit and the list holds its hash. A rule of one commit per item wins: the list then names the commit and the lines. With no commits, it names the files and lines.
- Work built on an earlier decision says so ("built on D2"), so the user sees what a change would touch.
- A pick that hides or drops something names what it hides, from the real data: "A-020 is still open and is now off the page".

## QA before done

Nobody will click through this for you. Every change a person can see or use is walked in the running app before you call it done, with `qa-engineer`: change mode for the whole batch, acceptance mode when the tasks have acceptance lines. A fresh agent walks it, not the builder. Run it with `dry-run`: you fix what this work broke, and file an old bug as a handoff yourself. Any change after the walk that a person can see gets its own walk, so no commit after the last walk touches a screen. After two failed walks of the same task, stop fixing it, list it as not done with what QA saw, and take the next task.

When only waiting items are left and time remains, do this in order: the QA walk, the project's full gates, a second look at each NOT SURE decision. Then finish. Never invent features to fill the time.

## The decision list

Write each entry when you decide, not at the end: a run can die at any moment.

```markdown
# Decisions while you were away · <date> · <topic>

## Tasks
- <task>: open | in progress | done, <commit or files> | waits, W1

## Waits for you
### W1 · <the question in one line>
- Why it waits: <what cannot be taken back>
- Ready: <the draft, the exact command, the file>
- My proposal: <option>, because <reason>
- Blocked by it: <tasks, or "nothing">

## Decided
### D1 · <the question in one line> · NOT SURE | AGREED | FACT
- Options: A <…> · B <…>
- Picked: A
- Decided by: <source file | test or run | me + QA, product manager or maintainer>
- Opinions: <my first pick; then each agent: role, model, its pick> (not for FACT)
- Why: <the fact or reason, with its path or output>
- What it changes for people: <what they now see, or lose>
- To switch to B: <what changes, where, how big; what else is built on it>
- Where: <commit, or files and lines>

## Small choices
- <what, the other option, where>
```

The label follows from what happened: NOT SURE with fewer than three opinions is an unfinished entry, unless no agent could start.

## The report when you finish

Your last message, short, in this order. The user reads it cold:

1. **Waits for you:** one line each, with what to do.
2. **Decisions:** one table, NOT SURE first, then AGREED, then FACT: `#`, the label, the question, picked, the other options, who decided, why. Every decision has a row. Small choices are one line below it.
3. **Done:** one line per task, with what QA saw. Say what was not checked.
4. One line: "To change one, answer like `D2: B`", and the path of the list.

## When the user changes one

`D2: B` is a full order: no second question. Read the list, make the switch it describes, and rework what was built on it. Run the gates and the QA walk for that part. Then mark the entry "changed by you, <date>" with the new commit or lines, and keep the old pick readable. If the switch now costs much more than the entry said, tell them the cost first.

A choice the user corrects shows a rule. Offer to save it where the project keeps its rules, so the next run does not ask again.

## Common mistakes

| Mistake | Fix |
|---|---|
| Ending the turn with "want me to…?" while tasks are left | Log it, go to the next task. |
| "I went with A" in the report, with no other option named | The entry needs the options and how to switch. |
| Three models agreed, so the mail was sent | Step 1 comes first. No vote covers what cannot be taken back. |
| Asking a model which layout breaks on a phone | Step 2: open both and look. |
| Telling the second model your answer and asking if it is right | It will agree. Give the options, not the pick. |
| Second opinions on a variable name | Step 3: a small choice needs no agent. |
| NOT SURE after one opinion, or because it is only a judgment | Step 4: a match is AGREED. No match: ask again, up to three. |
| Writing the list at the end, from memory | One entry at the moment of each decision. |
| Extra work nobody asked for, because there was time | QA, gates, NOT SURE decisions, then finish. |
