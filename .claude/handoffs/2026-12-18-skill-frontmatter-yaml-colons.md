# Skill frontmatter fails strict YAML parsing

## Problem

`pnpm dlx skills update -g` (skills CLI 1.11.0) skips these skills with
"Nested mappings are not allowed in compact mappings":

- `skills/plan-review/SKILL.md`
- `skills/plan-execute/SKILL.md`
- `skills/youtube-video-review/SKILL.md`
- `skills/text-humanizer/SKILL.md`
- `~/.agents/skills/codebase-memory/SKILL.md` (installer-owned, not in this repo)

## Cause

The `description:` value is an unquoted plain scalar that contains `: `
(for example "the real codebase: checks"). Strict YAML reads that as a nested
mapping. Claude Code parses it leniently, so the skills still load there.
Other agents and tools with a strict parser (Codex, the skills CLI) can skip them.

## Fix

- Quote each `description:` value, or reword it to drop `: `.
- Add a check (for example in the pre-commit hook) that parses every
  SKILL.md frontmatter with a strict YAML parser.
- For codebase-memory: save the fix as a patch (`installed-file-patches`), or report it upstream.

## Done when

`pnpm dlx skills update -g` prints no `SKILLS_SKILL_SKIPPED` line.
