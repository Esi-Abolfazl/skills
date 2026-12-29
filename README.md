# skills

> **[usage-band](mods/usage-band/README.md) and [retro](skills/retro/README.md) moved.** They live in [Lydra](https://github.com/Esi-Abolfazl/Lydra#lydra-band-and-retro) now, as Lydra Band and Retro. Go there for new versions.

These are the skills I use with coding agents every day. A skill is a folder of instructions your agent reads when a job calls for it: how to plan a change, test a running app, close a session, or check a price before you buy something.

They work in Claude Code, Cursor, Codex and any other agent the [skills CLI](https://github.com/vercel-labs/skills) supports.

## Install

For any agent, in a terminal:

```bash
npx skills add Esi-Abolfazl/skills
```

It asks which skills you want and where to put them. To skip the questions and take one skill for Claude Code:

```bash
npx skills add Esi-Abolfazl/skills --skill pr-summary -g -a claude-code -y
```

In Claude Code you can also take all of them as one plugin:

```bash
claude plugin install skills --marketplace Esi-Abolfazl/skills
```

No terminal? In the Claude desktop app, click **+** next to the prompt box and open the plugin browser (**Add plugins**, or **Plugins** and then **Browse plugins**). Add `Esi-Abolfazl/skills` as a marketplace, then pick `skills`.

If you use `wrap`, install the review skill it calls as well:

```bash
npx skills add vanenshi/skills --skill reviewing-changes -g -y
```

You don't have to learn any commands. Ask for what you want in your own words, and the agent picks the skill.

## What's inside

**Plan and build**

| Skill | What it's for |
|---|---|
| [product-manager](skills/product-manager/SKILL.md) | "Should we build this?" It answers from your project's own decisions first, and keeps the board |
| [plan-draft](skills/plan-draft/SKILL.md) | Writes a plan for a change that's too big to just start |
| [plan-review](skills/plan-review/SKILL.md) | Checks that plan against the real code before anyone builds it |
| [plan-execute](skills/plan-execute/SKILL.md) | Builds an approved plan, one checked task at a time |
| [plan-handoff](skills/plan-handoff/SKILL.md) | Saves a problem found along the way as a file, so another session can pick it up |
| [project-documents](skills/project-documents/SKILL.md) | Keeps each fact in one document, and checks that "done" is really done |

**Keep going while you're away**

| Skill | What it's for |
|---|---|
| [afk](skills/afk/SKILL.md) | Say "I'm AFK" and the work goes on. You come back to a list of what was decided, and you can switch any of it |
| [handoff-queue](skills/handoff-queue/SKILL.md) | Works through a pile of tasks overnight and leaves a report |
| [maintenance-routines](skills/maintenance-routines/SKILL.md) | Removes dead code, merges duplicates, fixes flaky tests. Each change comes with proof |

**Check and close**

| Skill | What it's for |
|---|---|
| [qa-engineer](skills/qa-engineer/SKILL.md) | Uses your running app the way a tester would and reports the bugs. It never fixes them itself |
| [wrap](skills/wrap/SKILL.md) | Cleans up, reviews, runs the tests, then commits, pushes or opens a PR if you asked for that |

**Read and write**

| Skill | What it's for |
|---|---|
| [pr-summary](skills/pr-summary/SKILL.md) | Turns a pull request into one page you can take in quickly |
| [task-summary](skills/task-summary/SKILL.md) | Does the same for an issue or work item, comments and screenshots included. It can create and edit them too |
| [text-humanizer](skills/text-humanizer/SKILL.md) | Makes a draft sound like you and not like a chatbot |
| [youtube-video-review](skills/youtube-video-review/SKILL.md) | Reviews a video from its real transcript, with quotes you can check |

**Everything else**

| Skill | What it's for |
|---|---|
| [brand-identity](skills/brand-identity/SKILL.md) | Designs a logo, from the first ideas to the final files |
| [product-purchase-research](skills/product-purchase-research/SKILL.md) | Finds what to buy, in the countries you can buy from, with shipping in the price |
| [iran-stores](skills/iran-stores/SKILL.md) | Reads prices, sellers and reviews from 17 Iranian stores |
| [mac-disk-cleanup](skills/mac-disk-cleanup/SKILL.md) | Finds what's filling your Mac and deletes only what you approve |

Many of these hand work to each other. A bug found by `qa-engineer` becomes a handoff, `plan-draft` turns it into a plan, and `wrap` commits the result. [How they fit together](docs/workflow.md) has the whole picture.

## Updates

If you used the skills CLI:

```bash
npx skills update
```

If you used the plugins:

```bash
claude plugin update skills@esi-abolfazl
claude plugin update usage-band@esi-abolfazl
```

Plugins can also update themselves, but Claude Code leaves that off for marketplaces like this one. To turn it on, type `/plugin` in a Claude Code terminal session, open the **Marketplaces** tab, select `esi-abolfazl` and turn on auto-update.

## Good to know

- `pr-summary` and `task-summary` use the access you already have: a connected MCP server, or a signed-in `gh`, `az` or `glab`. If nothing works, they say what's missing. I use them with GitHub and Azure DevOps every day, and other hosts much less.
- Some skills run small Python scripts, and those need [uv](https://docs.astral.sh/uv/).
- `wrap` comes with an optional hook that catches a plain `git commit` and sends it through the review first. [How to turn it on](docs/commit-gate.md).

## Change or add a skill

[CONTRIBUTING.md](CONTRIBUTING.md) has the template, the local setup and the checks.

## Credits

The four plan skills are forks from [vanenshi/skills](https://github.com/vanenshi/skills), and so are the tools `pr-summary` uses to shorten a diff. Those started as a port of [boldsoftware/meat](https://github.com/boldsoftware/meat). The licenses sit next to the files.

MIT licensed. See [LICENSE](LICENSE).
