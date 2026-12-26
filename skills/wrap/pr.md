# Step 8b: PR mode (`pr` only)

Runs after step 8's commit, reusing steps 2 to 6: the review, the gates and the commit are not repeated here.

**Pre-check, before step 7 and before anything is committed** (like `--f` on `$DEF`): `flow: direct` → refuse (method step 0). On `$DEF` or a detached HEAD → ask for the branch name (`branch-naming` shapes the suggestion) and `git switch -c <name>` first, so no commit lands on the default branch; never create a branch behind the user's back.

**Gate freshness.** The gate requirement is **step 6's green result on the exact head** that gets pushed. Record `GATED=$(git rev-parse HEAD^{tree})` only from a gate run that was green on HEAD itself: when the working tree differs from HEAD, run the gates in `git worktree add --detach <tmp> HEAD` (then `git worktree remove --force <tmp>`), never record GATED from a dirty tree. Step 6 reruns unless `git rev-parse HEAD^{tree}` equals GATED (a commit after step 6, a rebase or a merge that changed the tree).

### Ship section (project settings)

The general flow lives here; only these settings are per project. Read the "Ship" section of the project's instruction file (AGENTS.md or CLAUDE.md). Keys and defaults:

| Key | Meaning | Default |
| --- | --- | --- |
| flow | `pr` or `direct`. `direct`: the project lands work on the default branch without PRs (commit on it, or `git merge --ff-only` a short local branch; from a worktree `git -C <main checkout> merge --ff-only <branch>`), full local gates before each commit, never a merge commit. `pr`: the PR is the only path to the default branch, so `m` into `$DEF` refuses. Only an explicit `flow: pr` in the section restricts `m` and `c --p`; with no section they keep their plain behaviour | `pr`, for `pr` mode only |
| push | `direct` only: `owner-word` (push only on the owner's explicit word, so `--p` only then) or `allowed` | `owner-word` |
| host | PR host CLI: `gh`, `glab` or `az` | `gh` |
| ci | `none` (local-only: step 6 green on the head is the only check; the merge must be fast-forward, or the branch already rebased on `$DEF` so the trees are equal, else the landed commit was never gated), `after-push` (CI runs after the push, reported not awaited), `on-pr` (the PR's checks on that SHA must be green to merge) | `on-pr` |
| merge-method | `fast-forward`, `rebase`, `merge-commit`, `squash` | the host's own setting (see host table) |
| may-merge | `yes` or `no`. `no` is a hard refusal that `--m` cannot override. `yes` still merges only with `--m` | `yes` |
| sync | how the branch takes the remote default: `rebase` or `merge` | `rebase` |
| batching | an MR is a batch: one commit per item, push once, fix red locally before pushing again; board or docs-only changes wait for the next code PR | off |
| generated | generated paths plus their regenerate command | none |
| pr_template | path of the PR template; the agent fills its sections into the description | the host's default template, if any |
| branch-naming | the branch name pattern the project wants | none (ask the user for the name) |
| commit-format | the commit format a hook enforces | read the hook, else step 8's format |

Host commands (`<n>` = the PR number, `<sha>` = local HEAD, `<f>` = the filled description file; checked against gh 2.101.0, glab 1.123.0, az 2.90.0):

| host | create | head SHA | checks (`ci: on-pr`) | merge | merged SHA (rebase, squash) |
| --- | --- | --- | --- | --- | --- |
| `gh` | `gh pr create --base $DEF --title <t> --body-file <f>` | `gh pr view <n> --json headRefOid -q .headRefOid` | `gh pr checks <n>` | `gh pr merge <n> --match-head-commit <sha>` plus `--merge`, `--rebase` or `--squash` per method; fast-forward is unsupported on gh: refuse, or use `--rebase` and check the trees match; no method set: read `gh repo view --json mergeCommitAllowed,rebaseMergeAllowed,squashMergeAllowed`, or ask | `gh pr view <n> --json mergeCommit -q .mergeCommit.oid` |
| `glab` | `glab mr create --target-branch $DEF --title <t> --description-file <f> --yes` | `glab mr view <n> -F json \| jq -r .sha` | `glab ci status --branch <b>` | `glab mr merge <n> --sha <sha> --auto-merge=false --yes` plus `--rebase` or `--squash` per method | `glab mr view <n> -F json \| jq -r '.merge_commit_sha // .squash_commit_sha'` |
| `az` | `az repos pr create --source-branch <b> --target-branch $DEF --title <t> -d "$(cat <f>)"` | `az repos pr show --id <n> --query lastMergeSourceCommit.commitId -o tsv` | `az repos pr policy list --id <n>` | `az repos pr update --id <n> --status completed` plus `--squash true\|false` only; any other method is the branch policy's. The head-SHA compare is the guard | `az repos pr show --id <n> --query lastMergeCommit.commitId -o tsv` |

The description is written to a temp file: the project's `pr_template` is only the outline, and the agent fills each section.

With no Ship section, use the defaults and list under Needs you which were assumed. Filled example (a made-up project, a self-hosted GitLab):

```
## Ship
- flow: pr
- host: glab
- ci: none (no pipeline; wrap's step 6 on the PR head is the check)
- merge-method: fast-forward (main is protected, nobody pushes it)
- may-merge: yes
- sync: rebase
- batching: on (one commit per item, push once; board and docs-only changes wait for the next code MR)
- generated: `web/src/gen/**` and `api/openapi/**`, regenerated with `pnpm gen`
- pr_template: .gitlab/merge_request_templates/Default.md
- branch-naming: feat/<slug>, fix/<slug>
- commit-format: Conventional Commits, enforced by commitlint in the commit-msg hook
```

### Method

Commits made inside 8b (conflict resolutions, regenerated output) follow step 8's staging rules.

0. **Flow.** `flow: direct` → refuse: report that this project lands work without PRs, and use `m` (fast-forward only, gates before each commit; `--p` per the Ship `push` key). Nothing else runs. `flow: pr` (or no section) continues.
1. **Branch and batch.** On `$DEF` (or detached) the pre-check above already moved to a named branch; never ship from or push the default branch. `batching: on` and every changed path is board or docs: commit, do not push, report "waiting for the next code PR". Nothing else runs in that case.
2. **Sync.** `git fetch $R $DEF`, then `git rebase $R/$DEF` (`sync: merge` → `git merge $R/$DEF`). Rebase keeps history linear: no merge commit, no `git pull` without `--rebase`. On conflict, resolve instead of escalating at once:
   1. Read `git status`, `git diff --name-only --diff-filter=U`, each combined diff, the surrounding code and the history. For a hard conflict read both index stages: `git show :2:<path>` and `git show :3:<path>`.
   2. Infer both sides' intent and make the smallest coherent resolution that keeps both; update dependent code, tests, generated output or docs when the combined result demands it.
   3. Resolve side by side when both sides carry intent. `--ours` or `--theirs` only when inspection shows one side is the complete intended result.
   4. Remove every conflict marker and review the resolved diff for accidental loss.
   5. Stage the resolved paths explicitly, then `git rebase --continue` (`git merge --continue` under `sync: merge`), repeating until done.

   Generated output is never resolved by hand, and it is regenerated inside the stopped step: resolve its source first, run the project's `generated` command, `git add` the regenerated path, then `--continue`, once per replayed commit that conflicts there. Escalate only when two resolutions would materially change behaviour and you cannot infer which was intended, or when credentials or external state block you: leave the worktree and the rebase state intact and ask one narrow question.
3. **Gates.** After a rebase or merge that changed the tree, step 6 runs again before the push (gate freshness above).
4. **Push and open.** `git push -u $R HEAD` (the feature branch only). When step 2 rebased a branch that was already pushed, use `git push --force-with-lease=<branch>:$REMOTE $R <branch>` instead, and only when `$REMOTE` was an ancestor of HEAD before the rebase; else stop. Then ask the host for an open PR of this branch. If there is one, the push updated it: correct its description when it is stale, and never create a second PR. Otherwise write the description to a temp file and open the PR with the host's create command: what changed, why, how it was verified (the gate output you already have) and the manual QA script when project-documents' Definition of Done produced one, following the sections of `pr_template` when it exists. Quoted text after `pr` is context for it.
5. **Merge** (only with `--m`). Any failure stops with the PR open and reported as not shipped:
   - `may-merge: no` → refuse, `--m` cannot override it;
   - `git rev-parse HEAD` equals the PR's head SHA from the host (an unpushed local commit, or a commit after the gates ran, is a commit no gate saw);
   - step 6's gates ran green on that exact head this session (`ci: on-pr` → the host's checks command is green on that SHA as well);
   - `ci: none` → the merge is a fast-forward, or the branch is already rebased on `$DEF` (equal trees), else the landed commit was never gated.

   Then merge with the host command and the project's `merge-method`. If the host says the default branch moved, go back to method step 2, rerun the gates on the rebased tree, push with `git push --force-with-lease $R HEAD` (your own PR branch only), then repeat the step 5 checks and merge. Never press the host's Rebase or Update button: it writes a commit no local gate ran.
6. **Report.** `git fetch $R $DEF`, then confirm by merge method, and only then print `Shipped: <URL> → <sha> <subject>`:
   - fast-forward: `$R/$DEF` equals the head;
   - merge-commit: `$R/$DEF^2` equals the head;
   - squash or rebase: `$R/$DEF` moved and its tree equals the head's tree (when the branch was up to date); otherwise the host's merged SHA (host table) must be an ancestor of `$R/$DEF`.

   Never report shipped before that, and never report a SHA you have not seen. An open PR is "not shipped": say exactly that and what it waits on (review, CI, `--m` not given, `may-merge: no`, a gate not green on the head).

### Never (pr mode)

- Push to the default branch, open a PR from it, or merge into it locally under an explicit `flow: pr` (the PR is the only path).
- `git add -A`, `--no-verify`, `--force` onto the default branch or a shared branch (`--force-with-lease` on your own PR branch after a rebase is the one exception).
- Merge a PR whose head you have not checked against local `HEAD`, or whose head the gates did not pass on.
- Hand-edit generated output to resolve a conflict: regenerate it.
- Report a shipped SHA you have not seen.

`tests/dry-run.sh` exercises the `flow: direct` refusals, the branch and `m` refusals (flow parsed from a fixture Ship section), the head-SHA check and the merge with a fake host CLI.

