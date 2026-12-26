# Retro

Ask for a retro at the end of a session (`/retro` in Claude Code). The agent looks back for corrections you had to give twice and for friction. On the same pass, with no extra command, it checks the instruction files it loaded for rules that repeat each other, conflict, or name something that is gone. It proposes up to three changes to your rules, skills, commands or memory notes, session findings first:

```
Summary:  what changes and why, in plain words
Proposal: the exact edit, in one line
Where:    the file it goes in
Because:  the moment in this session that showed the need
Apply?    yes / edit / no
```

Answer each one with `yes`, `no` or your edit. Nothing is written until you say yes to a specific proposal, and a yes to one is not a yes to the others. A quiet session ends with "Retro: nothing worth changing."

## Run it without asking

Add this to your global instructions (`~/.claude/CLAUDE.md`, `~/.codex/AGENTS.md`, or your agent's equivalent):

```markdown
When the session wraps up (I confirm the task is done, say thanks or bye, or ask for a retro), run the `retro` skill and follow it. Never touch rule files, skills or commands without my "yes" to a specific proposal.
```

## Say where your rules live

Retro changes the file you maintain, never a generated copy. If your instruction files are generated, symlinked or `@`-imported from a repo, say so at the top of each ("generated from ~/dotfiles/AGENTS.md, edit that"); retro follows the pointer and proposes the change there.

## The reviewer

Before you see anything, a fresh subagent checks each proposal against the target file and drops the ones that repeat an existing rule, rest on a one-off, or contradict another rule. It turns a new rule into a change to an existing rule, skill text or memory note on the same topic, and it checks that a merge keeps every requirement of both rules. It also applies the ones you approve. Its instructions are [reviewer.md](../skills/retro/reviewer.md). With no setup, the skill reviews with any fresh subagent and applies the approved change itself; an agent without subagents also runs the review checklist itself. In Claude Code, a dedicated agent pins the model and keeps your private notes out of the shared skill. Save it as `~/.claude/agents/retro-reviewer.md`:

```markdown
---
name: retro-reviewer
description: Reviews retro proposals before they are shown, and applies the approved ones. Use only from the retro skill.
model: opus
---

Follow ~/.claude/skills/retro/reviewer.md, in review or apply mode as the caller says.

Where my rules live: ~/dotfiles/AGENTS.md (the copy in ~/.claude is generated, never edit it).
```

Replace the last line with your own setup. Installed as the `skills` plugin, the skill sits under the plugin's `installPath` (`claude plugin list --json`) instead of `~/.claude/skills`; use that path in the agent.
