# Step 7b: merge (`m` only)

Runs after step 7's parity check (`git diff --quiet $OLD HEAD`) and after any `--f` push. `target` = the argument, else `$DEF`.

Pre-checks, any failure → stop, report, nothing merged:
- The Ship section explicitly declares `flow: pr` and `target` equals `$DEF` → refuse and point to `pr --m` (the PR is the only path to the default branch). With no Ship section, or a non-default `target`, this check does not apply.
- `target` is checked out in another worktree (`git worktree list`) → not a failure. Set `FEATURE` and `FEATURE_UP` here, in the feature's checkout. Then run the sync, `TARGET_OLD`, the merge, the gates and any `git reset --hard $TARGET_OLD` in that checkout with `git -C <that checkout>`, without the `git checkout` commands. It must pass the clean-tree check below. Git cannot delete a branch that a worktree holds: keep the feature branch, and name it and its worktree under Needs you. The undo command in the report needs the same `-C`.
- Current branch is not `target`; `target` exists locally (`git rev-parse --verify refs/heads/<target>`).
- `TU=$(git rev-parse --abbrev-ref <target>@{u} 2>/dev/null)`; when set: `git fetch ${TU%%/*}` and `git merge-base --is-ancestor <target> $TU || git merge-base --is-ancestor $TU <target>`. Both fail: the two diverged, so stop. When `target` has unpushed commits, name them in the report. With `--p`, name them and ask before the push, because it sends them too. No answer: merge locally and do not push.
- `git status --porcelain --untracked-files=no` empty, wrap edits are committed by now; untracked wrap output is fine.

Method:
1. `FEATURE=$(git rev-parse --abbrev-ref HEAD)`; `FEATURE_UP=$(git rev-parse --abbrev-ref $FEATURE@{u} 2>/dev/null)` (recorded now: deleting the branch drops its upstream config, and the report needs it); `git checkout <target>`; with upstream `git merge --ff-only @{u}` (sync first); `TARGET_OLD=$(git rev-parse HEAD)`.
2. `git merge --ff-only $FEATURE`, else `git merge --no-ff --no-edit $FEATURE`. Never squash-merge. Under `flow: direct` only the `--ff-only` form runs: when it fails, stop and say to rebase the feature onto target and rerun step 6; never a merge commit.
3. Step 6's gate commands on the merged result. Failure → `git reset --hard $TARGET_OLD && git checkout $FEATURE`, report, stop. Nothing is deleted or pushed.
4. `FEATURE_SHA=$(git rev-parse $FEATURE)`; `git merge-base --is-ancestor $FEATURE HEAD && git branch -D $FEATURE`, the check is the real question, is it in `target`; `-d` asks the feature's upstream instead and refuses a pushed branch with local commits. Check fails → stop, report. Stay on `target`. `--p` → push `target` per the `--p` rules (fast-forward only).

`tests/dry-run.sh` exercises this step too (ff merge, merge commit, gate-failure rollback, `m` with only uncommitted work, a pushed feature).

Report: target and merge kind (fast-forward or merge commit); `git reset --hard <TARGET_OLD>` (print the hash) undoes the merge; `git branch <FEATURE> <FEATURE_SHA>` restores the deleted branch until garbage collection; whether `target` was pushed. `FEATURE_UP` set → the remote feature branch still exists, stale unless `--f` pushed it, deleting it is the user's call (Needs you).

