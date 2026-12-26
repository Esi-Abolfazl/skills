---
name: afk-owner-rules
description: What the owner wants while AFK. Never stop on a question, log every decision so it can be switched, use QA more
metadata:
  type: feedback
---

The owner's words, 2026-12-26: when they are AFK, the agent goes on and never stops on a question.

- Possible answers come from QA or a maintainer. A close choice goes to a stronger model, up to 3 times. No agreement: take the likelier option and list it.
- The list shows what happened, the options, the pick, who decided and why. The owner can choose the other option later.
- Something critical waits for them, and the agent does another task.
- QA is used more, not only on request.

**Why:** the goal is to waste no time while they are away.
**How to apply:** the rules live in `skills/afk/SKILL.md`. Other skills point to it and do not repeat it.

Test runs on the same day: without the skill, agents were already careful with deletes and mail, but left no list and asked nobody. With one label for doubt, two models used it in opposite ways. FACT, AGREED and NOT SURE fixed that.
