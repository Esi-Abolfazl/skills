# Commit gate

Agents like to run `git commit` on their own. This hook catches the first direct `git commit` or `git push` in a turn and tells the agent to go through the `wrap` skill, so the change gets reviewed and tested first.

It's a soft gate. The first try is denied once, and the next one passes, so it never blocks your work. If you type `/wrap` yourself, or the agent already loaded `wrap`, nothing is denied. Every new prompt starts over. The agent never asks you about it.

## Turn it on

You need `jq` on your PATH. Without it the hook prints an error and the gate is off.

Add this under `"hooks"` in `~/.claude/settings.json`:

```json
"PreToolUse":       [{ "matcher": "Bash",  "hooks": [{ "type": "command", "command": "~/.claude/skills/wrap/hooks/wrap-gate.sh", "timeout": 5 }] }],
"PostToolUse":      [{ "matcher": "Skill", "hooks": [{ "type": "command", "command": "~/.claude/skills/wrap/hooks/wrap-gate.sh", "timeout": 5 }] }],
"UserPromptSubmit": [{                    "hooks": [{ "type": "command", "command": "~/.claude/skills/wrap/hooks/wrap-gate.sh", "timeout": 5 }] }]
```

If you installed the `skills` plugin, the script is not in `~/.claude/skills`. Run `claude plugin list --json`, take the plugin's `installPath`, and use that path in the three commands.
