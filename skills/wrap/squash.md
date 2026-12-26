# Step 7: squash (careful)

Trigger: local per-task commits that don't match the default branch's pattern (read its `git log` for the last comparable body of work), on any run; `s` runs it regardless. The guard is pushed commits, not the branch's name: plain `s` stops at `$SCOPE`, touching only commits no remote has seen, so it runs on the default branch too. `--f` reaches through pushed commits, so it is for side branches only (pre-checks).

Pre-checks (refs from step 2):
- Detached HEAD (`git symbolic-ref -q HEAD` fails) → stop.
- `$REMOTE` set but not an ancestor of HEAD → stop; sync first.
- `git rev-list --merges $SCOPE..HEAD` non-empty → stop; a soft reset flattens merges silently.
- `pr` → its pre-check (step 8b) runs first, before any commit.
- `--f` on `$DEF` → stop; `$BASE` is HEAD there, and the default branch's published history is not `--f`'s to rewrite. Report that plain `s` regroups its unpushed commits.

Scope: `$SCOPE` from step 2. `--f` = `$BASE`, after ONE AskUserQuestion, proceed with force push / local-only instead / stop; auto-continues with no answer → stop, never force push without an explicit choice. With `c` (so also `--p` and `m`), step 8's commit runs now, its push not yet: those commits join the regroup, and 7b finds a clean tree. Then nothing committed above scope → skip.

A soft reset regroups at file granularity, true per-concern commits come from committing per concern during the session; wrap only tidies.

Method (no interactive rebase):
1. Without `c`, park uncommitted wrap edits: `S0=$(git rev-parse -q --verify refs/stash)`, then `git stash push -q` (tracked only, untracked files don't affect a soft reset and may be large tool output). Parked only when `refs/stash` moved off `$S0`: a clean tree stashes nothing, and a blind pop would apply the user's own stash. Pop only what was parked, after method step 6 (after any `--f` verify and push), also on abort, method step 6's checkouts need a clean tree, and its `reset --hard $OLD` would wipe popped edits.
2. `OLD=$(git rev-parse HEAD)`; `git reset --soft <scope> && git reset`.
3. One `git add <explicit paths>` + commit per concern, mirroring the default branch's grouping and order, dependencies first (schema → api → ui → e2e/docs) so the branch bisects. Each commit is one united change that stands alone and typechecks, merge a group that can't into the one it needs; never squash merely for fewer commits. Files that don't partition without hunk splits → ask: merge groups / keep separate / stop. Each `git commit` is its own Bash call, never the tail of a chain, so the commit gate's "rerun the exact command" replays only the commit.
4. Messages per step 8.
5. `git diff --quiet $OLD HEAD` must pass, else `git reset --hard $OLD`, report, stop.
6. `--f` only: verify each intermediate commit, `git checkout <sha> && <typecheck command>` per commit, then `git checkout <branch>`; a failure → merge that group into the one it needs and redo from 2, or `git reset --hard $OLD` and stop. Then, with `$REMOTE` set: `git push --force-with-lease=<branch>:$REMOTE $R <branch>`. Rejected → stop; never `--force`.

Mechanics of this step and the step 2 refs/`$TREE` snapshot are exercised by `tests/dry-run.sh` (throwaway repo, bare remote, both scopes, every guard); run it after editing step 2's refs, this step or 7b. Its replay is a copy: a parity FAIL names a command reworded here, whose replay helper changes with it. `tests/gate.sh` exercises the commit-gate hook; run it after editing the hook.

Report: old hashes gone; `git reset --hard <OLD>` (print the hash) undoes the regroup until garbage collection; whether intermediate commits were typecheck-verified (local runs: ordered for bisectability, unverified unless you ran them). After `--f`: other checkouts recover with `git fetch && git reset --hard $R/<branch>`. Plain `s` with pushed commits above `$BASE`: mention `s --f` can regroup those too.

