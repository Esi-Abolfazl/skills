# How the skills fit together

Each stage has one front door.

| Stage | Skills | Writes |
|---|---|---|
| Truth | the project's AGENTS.md or CLAUDE.md, product docs | nothing: the skills read them; their owner changes them, and [retro](https://github.com/Esi-Abolfazl/Lydra) proposes rule changes |
| Decide | product-manager (judge, break down) | a verdict or a proposal; writes nothing |
| Board | product-manager (board) | the project's board or tracker, else `.pm/`; anti-goals only on the owner's yes; promoting a handoff moves it into a brief |
| Docs | project-documents | the owning doc for each fact, and the Definition of Done before anything is called done |
| Plan | plan-draft → plan-review → plan-execute | `.claude/plans/`, then the code |
| Out of scope | plan-handoff | `.claude/handoffs/` |
| Away | afk | the decision list in `.claude/afk/` (untracked), one change per decision |
| Queue | handoff-queue | one commit per handoff, on a branch of its own |
| Cleanup | maintenance-routines | one commit per proven finding on its own branch, shipped by the project's ship command, else wrap's `pr` mode when authorized, otherwise never pushed |
| Live QA | qa-engineer | one handoff per finding, or the project's own sink |
| Close | wrap → retro | commits, pushes and PRs (`wrap pr`, the default ship flow); rule changes as proposals |

- Out-of-scope work found during any stage becomes a handoff, not a side fix, a task chip or a "want me to also...?" offer (a one-line fix on a line you're already editing is fine). Another session picks it up with `/plan-draft <handoff>` or a queue run. Its lifecycle is plan-handoff's.
- A QA run never fixes and never writes the board: it files. The board job promotes what should be planned.
- Any .md touch outside the board, and any claim that a feature is done to the user, goes through project-documents: plan-draft's docs-surface task and logic-bugfixer's doc fixes route there.
- Session commits and every push go through wrap; handoff-queue commits per item and, on a handoff queue, never pushes.

To make this the rule in your project, copy the table into its AGENTS.md or CLAUDE.md and add your own gate commands and a "Ship" section (the keys are in wrap's [pr.md](../skills/wrap/pr.md)).
