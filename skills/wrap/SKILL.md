---
name: wrap
description: "Use when the user asks to wrap up, finish or close out the session, or to commit, push, squash/regroup commits, or merge the branch, and before any git commit or push, which go through wrap. Also use to open a pull or merge request, ship or land the branch. Not for reviewing a pull request someone else opened (that is a code review)."
argument-hint: "[c|commit [--p]] [s|squash [--p|--f]] [m|merge [branch] [--p|--f]] [pr [--m]] [help]"
---

# Wrap the session

Leave the repo clean, reviewed, green and committed as far as the arguments allow. Run the steps in order. Steps 7, 7b and 8b live in their own files: read one only when it runs.

## Arguments

| Argument | Runs | Read first |
| --- | --- | --- |
| none | steps 1 to 6, step 7 when its trigger fires, step 8 as a draft, step 9 | |
| `c`, `commit` | the same, and step 8 commits | |
| `s`, `squash` | step 7 regroups the commits no remote has | [squash.md](squash.md) |
| `m`, `merge [target]` | `c` and `s`, then step 7b merges into `target` (default: the default branch) and deletes the local feature branch | [squash.md](squash.md), [merge.md](merge.md) |
| `pr` | `c`, then step 8b syncs, pushes the branch and opens the PR | [pr.md](pr.md) |
| `help` | print the help block and stop | |

Modifiers:

- `--p` (with `c`, `s`, `m`; implies `c`): after the commit, a fast-forward `git push <remote> <branch>`. Never bare `--force`. The remote is the upstream's. With no upstream, use `-u` to the sole remote, and ask if there are several. With `m`, the branch pushed is `target`. A rejected push stops the run.
- `--f` (with `s`, `m`): regroup the whole branch, pushed commits included, then `--force-with-lease`. It asks once, and never runs on the default branch.
- `--m` (with `pr`): also merge the PR. The project's `may-merge: no` overrules it.

Pick the arguments from the user's words: "commit" is `c`, "push" is `--p`, "squash" or "regroup" is `s`, "merge" is `m`, "ship", "land" or "open a PR" is `pr`, "merge the PR" is `pr --m`. Run the skill yourself. Never tell the user to type it, and never ask permission for a plain commit or fast-forward push they asked for.

**A stopped step stops everything after it.** When `c`, `s`, `m` or `pr` stops for any reason (a guard, a failed check, a question answered with stop), no push, PR or merge follows. Report instead.

**The project's "Ship" section wins** (in its AGENTS.md or CLAUDE.md; keys in [pr.md](pr.md)). `flow: pr`: a push to the default branch refuses and names `pr`, and `m` into it refuses and names `pr --m`. `flow: direct`: `pr` refuses and names `m`, and a push needs the owner's word unless `push: allowed`.

## 1. Sweep

Read `git status` and the whole diff, untracked files included. Delete the scratch files, debug output, commented-out code and stubs this session made, or turn them into real work. Stop every process, container or simulator this session started. Leave the user's own running, and name them in the report.

## 2. Review

Refs (step 7 reuses them):
- `UP=$(git rev-parse --abbrev-ref @{u} 2>/dev/null)` (`<remote>/<branch>`); `R=${UP%%/*}`, or the sole remote when no upstream, never assume `origin`.
- `DEF=$(git symbolic-ref --short refs/remotes/$R/HEAD 2>/dev/null)`, strip `$R/`; empty → the remote's own answer, `git ls-remote --symref $R HEAD` (`ref: refs/heads/<b>`); still empty → the one of `main`/`master` that exists locally; neither or both → stop and ask. Never go on with an empty `DEF`: the empty `$SCOPE` it leads to makes `git diff --quiet $SCOPE $TREE` pass and skips the review in silence.
- `REMOTE=$(git rev-parse @{u} 2>/dev/null)`, else the same-name `refs/remotes/$R/<branch>` when it exists, a push without `-u` is still a push.
- `BASE=$(git merge-base HEAD $DEF $R/$DEF)`, naming only those of the two that exist: the newest commit HEAD shares with either copy of the default branch, so a local `$DEF` behind or ahead of its remote never brings default-branch commits into range. On `$DEF` itself it is HEAD.
- `SCOPE`: `--f` → `$BASE` (off `$DEF` only; step 7 refuses it there). Otherwise the parent of the oldest commit no remote has: `U=$(git rev-list HEAD --not --remotes $DEF | tail -1)` (`$DEF` only off it and when it exists locally), `SCOPE=$U^`, a plain run never reaches a pushed commit, upstream or not, nor, off `$DEF`, a local default-branch commit. `U` empty, or a root commit (no remote has any of it) → HEAD's sha; in the root case step 7 skips, as nothing marks where the unpushed work begins.
- `TREE=$(GIT_INDEX_FILE=$(mktemp -u) sh -c 'git read-tree HEAD && git add -A && git write-tree; rm -f "$GIT_INDEX_FILE"')`, a tree object of the working tree, untracked included, ignored excluded; the real index and tree stay untouched.

`git diff --quiet $SCOPE $TREE` succeeds: nothing to review, go to step 3. This session already reviewed this exact `$SCOPE` and `$TREE`: reuse the verdict.

Otherwise choose the review by risk:

- **Light:** at most 30 changed lines, or docs only, and nothing on auth, money, stored data, a schema, a public contract, concurrency or a security check. Read `git diff $SCOPE $TREE` once yourself. Does it do what was asked? Does it break a caller? Does it repeat something that exists?
- **Full:** everything else. Run the `reviewing-changes` skill with base `$SCOPE` and head `$TREE`. `$TREE` is not a commit, so use two-argument forms only (`git diff $SCOPE $TREE`, `git grep … $TREE --`). The commit list is `git log --oneline $SCOPE..HEAD`. The claims to check are the session's goal and those commit messages. If the skill is missing, do the light review and put `npx skills add vanenshi/skills --skill reviewing-changes -g -y` under Needs you.

Fix what the review finds instead of reporting it. BLOCK and HIGH findings block every commit. Fix MED and LOW too, unless the fix outgrows the change: then it is declared debt (step 3). Review again only after a BLOCK or HIGH fix, on a fresh `$TREE`, once. Then report what remains.

## 3 and 4. Debt and comments

- A shortcut that stays is named in the report and in a code comment at its place, with its ceiling and the follow-up that retires it. If the repo tracks work, it goes there too. Where a repo gate bans comments, give `file:line` in the report.
- A comment survives only when it carries what code cannot: an outside fact, a cross-module invariant, a non-obvious why, or a shortcut's ceiling.

## 5. Docs

Update each doc the change made stale: the ones the review named, and each README that covers the change. Read that README as its user would, for a missing setup step, file, dependency or secret. Say why when none apply. A `docs/qa.md` that a QA run of this session wrote or corrected is part of the change: commit it too.

## 6. Go green

Run the project's own gates: tests, types, lint, whatever the repo defines. When this session ran them green on this exact tree, quote that run instead.

Compare a red gate before you fix it. Run the same command in a clean copy of the default branch (`git worktree add --detach <tmp> $R/$DEF`, then `git worktree remove --force <tmp>`; never stash). Red there in the same way: it predates the change, so name it under Needs you and go on. Green there: the change broke it, so fix it.

## 7 and 7b. Regroup and merge

Step 7 runs with `s` or `m`, or when unpushed commits do not match the style of the default branch's recent `git log`. Read [squash.md](squash.md) first. Step 7b runs with `m` only. Read [merge.md](merge.md) first.

## 8. Commit

- Message: `type(scope): subject`, at most 72 characters, in the style of the recent `git log`. The body says in a few lines what changed and why. Details belong in the docs. A format that a commit hook enforces wins.
- One concern per commit. Generated code goes with its source.
- Stage by name: `git add <paths>`, then `git commit -m`. Stage the files this session edited. When the user asks for everything or for the working tree, or a standing rule includes leftovers, stage every changed file. Never `git add -A` or `--no-verify`. Never pass paths to `git commit`: that ships hunks held out of the index.
- Read the full diff of a file this session did not edit before you stage it. Name each changed file you leave out in the report.
- `git commit` is its own shell call, so a commit gate that asks for a rerun repeats only the commit.
- Without `c`, only show the message. With `--p`, push after the commit.

## 8b. PR mode

`pr` only. Read [pr.md](pr.md) before step 7 and before any commit: its pre-check can refuse the run or need a branch first.

## 9. Report

**Write it STE-style.** Questions, proposals, findings, steps and handoffs this skill writes follow the checkable subset of ASD-STE100 (Simplified Technical English): one topic per sentence, at most 20 words per sentence in instructions and 25 in descriptions, active voice, present tense, plain words with one meaning, no private shorthand. A question offers concrete options to pick from. Pages, persuasive text and text in the user's voice are out of scope.

End with two sections:

- **Landed:** one line per meaningful change, the review kind (light or full) and verdict, the gate commands and results, the commits or the draft message, and the count of unpushed commits. After a commit-only request, never ask about the push. Add the merge, or the PR's URL and shipped SHA ("not shipped" and what it waits on).
- **Needs you:** what only the user can do or decide: migrations, env vars, settings, debt follow-ups, Ship settings you assumed. "Nothing" is a valid answer.

## Help

Print this only for `/wrap help`.

```
/wrap            sweep · review · docs · gates · regroup unpushed if messy · draft only
/wrap c|commit   + commit
/wrap c --p      + commit and fast-forward push
/wrap s|squash   regroup local commits by concern
/wrap s --p      regroup, commit, fast-forward push
/wrap s --f      whole branch, then --force-with-lease (asks first)
/wrap m [branch] regroup, then merge into branch (an explicit flow: pr: never the default branch)
/wrap m --f      whole-branch regroup + --force-with-lease, then merge
/wrap pr         + commit, sync with the default branch, push, open the PR
/wrap pr --m     + merge it (may-merge, head SHA and gates must hold)
```
