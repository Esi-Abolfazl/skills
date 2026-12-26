# Change or add a skill

## Adding a skill

1. Create `skills/<skill-name>/SKILL.md`. Start from [TEMPLATE.md](TEMPLATE.md).
2. `name` matches the directory. `description` says only when to use the skill: the triggers, never the workflow.
3. Extra files (templates, scripts, references) sit next to the SKILL.md.
4. Spec: [agentskills.io/specification](https://agentskills.io/specification).

## Developing locally

Skills in this repo are symlinked into `~/.claude/skills/` and `~/.agents/skills/` (the cross-runtime path Codex, Copilot CLI, and Gemini CLI also read), so edits go live in every agent immediately. `npx skills add .` installs a copy instead, so it is not a substitute:

```bash
ln -s "$(pwd)/skills/<skill-name>" ~/.claude/skills/<skill-name>
ln -s "$(pwd)/skills/<skill-name>" ~/.agents/skills/<skill-name>
```

Run the checks for what you changed, from the repo root:

```bash
bash tests/template-parity.sh                 # pr-summary and task-summary share one CSS block and one image-host rule, copied by hand
bash tests/mod-version.sh selftest              # a mod's shipped change needs a plugin.json version bump; this runs the check against a fixture repo
bash tests/mod-version.sh <base-rev>          # the same check on your branch (default HEAD~1)
bash skills/wrap/tests/dry-run.sh             # wrap's git mechanics, plus parity with SKILL.md's commands
bash skills/wrap/tests/gate.sh                # wrap's commit-gate hook
uv run skills/pr-summary/abridge.py selftest
uv run skills/task-summary/sanitize.py selftest
uv run skills/iran-stores/iran_stores.py selftest   # every store module, offline
uv run skills/youtube-video-review/quotes.py selftest
uv run skills/qa-engineer/scripts/qa_login.py selftest   # the sign-in helper against a fake origin and a fake agent-browser
uv run tests/skill-lint.py                  # every SKILL.md: strict YAML frontmatter, name equals its folder, a description, valid evals (fail); trigger and "not for" clause (warn)
claude plugin validate . && claude plugin test mods/usage-band   # the marketplace and the usage-band mod
node mods/usage-band/bench/parity.mjs         # usage-band's resumed scan equals a whole-file scan, on your largest transcripts
node --experimental-strip-types mods/usage-band/bench/lydra.mjs   # the limit and frame rules Lydra repeats match the shared fixture
```

Mods run from this checkout once the folder is added as a marketplace; edits then go live with `/reload-plugins`, no reinstall:

```bash
claude plugin marketplace add "$(pwd)"
claude plugin install usage-band@esi-abolfazl
```

Any change under `mods/<mod>/` outside `tests/` and `bench/` bumps `version` in `mods/<mod>/.claude-plugin/plugin.json` in the same commit: an install from the GitHub marketplace lives in `~/.claude/plugins/cache/esi-abolfazl/<mod>/<version>/`, and `claude plugin update <mod>@esi-abolfazl` only picks up a new version.
