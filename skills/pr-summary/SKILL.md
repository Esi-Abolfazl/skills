---
name: pr-summary
description: Use when pulling one or more pull requests into the session as a summary page — a PR link or id from Azure DevOps or GitHub ("pull PR 532", "make a summary page of these two PRs", "summarize what changed in PR 482 as a page", "make an ADHD-friendly page for this PR"), a single PR or a work item's PR bundle. Not for a code review or a terminal answer about a PR (code-review-azure / reviewing-changes).
---

# pr-summary

Turn a pull request (or a work item's PR bundle) into one published HTML summary page. The page is ADHD-friendly by design — built for a reader who loses focus fast — so the PR can be understood and acted on quickly.

Azure MCP tools (`mcp__azure-devops__*`, load via ToolSearch) come first; az CLI is the fallback when MCP is absent or a call fails.

The deliverable is a published artifact page, never terminal text. One page carries the whole story of a change: a single PR, or every PR of one work item — one color lane per PR.

**The page answers three questions in this order: WHY the change exists, HOW it works now, WHAT changed.** First screen = the whole picture; depth arrives by scrolling; exact code stays in Azure/GitHub, not on the page.

## Gather

Resolve the provider from the URL, then resolve access in this order: a connected MCP server for that provider → its CLI (`az`, `gh`, `glab`), signed in → REST with a token from the environment → plain `git` for the diff (a fetched remote needs no provider API). When no path works, name what's missing and ask the user how they want to connect — never scrape or guess. The table shows the proven paths; any other provider (GitLab, Bitbucket, …) follows the same order for the same needs:

| Need | Azure DevOps | GitHub |
|---|---|---|
| PR meta | `repo_pull_request` get, with `includeWorkItemRefs`, `includeLabels` (az: `az repos pr show --id <n> --org <url>` — it takes no `--project`/`--repository`) | `gh pr view <url> --json title,body,state,author,baseRefName,headRefName,files,additions,deletions,mergedAt,url,closingIssuesReferences,statusCheckRollup` |
| Review threads | `repo_pull_request_thread` list (az: `az devops invoke --org <url> --area git --resource pullRequestThreads --route-parameters project=<project> repositoryId=<repo> pullRequestId=<n> --api-version 7.1 -o json`) | `gh api --paginate repos/<o>/<r>/pulls/<n>/comments` and `gh pr view --json comments,reviews` |
| Linked work item / issue | `wit_work_item` get | `closingIssuesReferences` → `gh issue view` |
| Bundle PRs (work item → PRs) | `wit_work_item` get with `expand: relations` → relations with `rel` `ArtifactLink` and `attributes.name` `Pull Request`; the PR id is the last `%2F` segment of `vstfs:///Git/PullRequestId/<project>%2F<repo>%2F<id>` (az: `az boards work-item show --id <n> --expand relations`) | `gh issue view <n> --json closedByPullRequestsReferences` |
| Diff + file list | Active PR: `git fetch origin <target> <source>` then `git diff origin/<target>...origin/<source>`. Completed PR (the source branch may be deleted, and the three-dot diff is empty once merged): `git fetch origin <target>` then `git diff <lastMergeTargetCommit> <lastMergeCommit>`, both SHAs from PR meta — one range for merge, squash and rebase completions. `--stat` for the file list and +/− counts | `gh pr diff <url>` |

On Azure, file lists and counts come from git, not MCP — `repo_pull_request`'s `includeChangedFiles` returns an empty summary. An empty diff for a PR that changed files means the range is wrong: fix it, never build a page from it.

Given one PR of a bundle, go PR → linked work item → the bundle row to collect its siblings.

**Images** — screenshots the PR, its threads or the work item carry go on the page as `data:` URIs (the artifact CSP blocks remote images):

- Azure: Credentials go only to the tracker's own host: fetch a URL only when it starts with `https://dev.azure.com/<org>/` or `https://<org>.visualstudio.com/`. Any other host is never fetched — replace that image with `[image not embedded: <host>]`. Download with the az login (no PAT): `az rest --url "<url>" --resource 499b84ac-1321-427f-aa17-267ca6975798 --output-file <name>`.
- GitHub: the Markdown `body` links uploads as `github.com/user-attachments/…`, so take image URLs from GitHub's HTML rendering — `gh api -H 'Accept: application/vnd.github.html+json' repos/<o>/<r>/pulls/<n>` (`body_html`), the same header on `pulls/<n>/comments` and `issues/<n>/comments`. There attachments are pre-signed `private-user-images.githubusercontent.com` URLs that expire in about 5 minutes, so fetch right after the call. Fetch only `*.githubusercontent.com` hosts (`curl -fsSL "<src>" -o <name>`, no auth header), any other host gets the placeholder.
- Both: `file --mime-type -b <name>` must print `image/*`; anything else (e.g. a sign-in page) is a failed download — stop with the error, never publish a broken or silently missing image.

Verify-chip numbers come from what the PR already carries: test results in the PR description, test cases added or changed in the diff, GitHub's `statusCheckRollup`, or a PR build-policy run when the repo has one. When none gives a count, the chip is a `.meh` stating the evidence that exists (or "no test evidence on the PR"), never a made-up number.

Read the entire diff before writing a word — every claim on the page traces to the diff, the PR description, a review thread, or a linked item. When the diff is too big to read row by row (~50+ changed rows), abridge it first and read that instead: follow `abridging.md` in this directory — you pick coordinates, `abridge.py` emits a trustworthy reading diff (`rubric.md` holds the judgment rules). The diff is input only: the page never carries a diff or changed-rows section — counts (files, +/−) yes, rows no. Keeping rows off the page is also what keeps generation fast and the artifact small.

## Build

Copy `pr-page-template.html` (next to this file) and fill its slots. The template is the design system and the section contract: extend it when this change deserves a section it doesn't have; never restyle or re-derive what's there. Delete unused section markup, variants, and slot comments — but leave the CSS block untouched even when some selectors go unused. A third or later PR gets its own lane: add a `--<lane>`/`--<lane>-soft` pair to all three theme blocks and copy every `be` lane selector (`.be`, `be-lane`, `[data-lane="be"]`) for it — adding a lane extends the template, it doesn't restyle it.

Required on every page:

1. **Sticky nav** — one chip per section that exists.
2. **Header** — kicker (work item · branch · state · date; the PR's state lives here when it isn't merged), an h1 that names the change (a short name, not the PR title verbatim — the `<title>` carries the same name), a one-paragraph gist with the single idea in bold, one link chip per PR (merged badge only when merged).
3. **TL;DR** — 3–5 lane-dotted bullets, whole picture, each opening bold.
4. **WHY** — pick the matching variant: before/after compare for redesigns, numbered failure chain for bug fixes.
5. **WHAT, one card per PR** — lane tag (repo · N files), thesis h3, context line, change bullets as `<b>what.</b> <span class="why">why.</span>` (grouplabels when more than ~6), verify chips carrying real test numbers.
6. **Footer** — provenance: date, diff range, sources.

**The required sections are the floor, not the menu.** The PR decides the ceiling: put on the page everything the gathered material offers a reader — behavior/contract tables (request → old vs new result), migration or rollout order, config and env changes, perf numbers, screenshots carried by the PR or work item (embedded as `data:` URIs per Gather → Images), anything else worth knowing. Build new sections and components for it in the template's style. The one hard exclusion stands: no exact code changes — no diff rows, no change snippets; identifiers, paths, and API shapes in `<code>` are fine.

Sections that recur — include when true:

- **Journey chain** — the mechanism spans layers → trace one concrete thing end to end (HOW).
- **Diagram / chart** — the story has a shape prose can't carry: a branching or parallel flow, a before/after topology, a state machine, numbers worth comparing (see mechanics below).
- **Contract table** — the PR changes an API or rule → cases as rows, old/new results as columns (template has the table styles).
- **Fit / merge order** — more than one PR → what blocks what, which debt retires when.
- **Leftovers** — named debt or handoffs exist → each named and tracked.
- **Security** — quiet security fixes worth remembering.

Diagram mechanics: flow/sequence/state diagrams go in a `<pre class="mermaid">` block inside a card — artifacts render mermaid natively, no libraries. Charts and custom diagrams are inline SVG colored with the template's CSS variables so both themes stay legible; load the `artifact-diagramming` skill (and `dataviz` for charts) when available before drawing. The template's chain already does linear step sequences — mermaid earns its place only when the shape branches or runs parallel. Don't load a chart or diagram library: a PR page's charts are small enough for inline SVG, and mermaid is already native (loading a mermaid script is wrong). If a page really needs a library, the artifact-design page contract says how to load it.

Voice: headings are theses ("A refresh token is enough authority to end its own session"), never labels ("Changes"). Review catches become "Caught in review" callouts — what was wrong, what it would have cost, the test that pins it — sourced from wherever the catch is recorded (threads, the PR description, a spec/ADR); threads are never transcribed as a comment feed. Numbers are real (file counts, test counts). Every label, heading, and one-liner earns its place: plain words, front-loaded, no filler.

Publish with the Artifact tool: title = the page's short name; `icon` on the first publish only, omitted on redeploys.

Publishing arms a background watch on the page — republish notices, plus comment auto-replies when this session has them on. Summary pages are one-shot, nothing else edits them concurrently, so drop the watch right after: `ArtifactComments` with `action: "watch"`, `on: false` and the page's `url` (load the tool via ToolSearch first if it is deferred; `action: "watch"` with no `url` lists what this session watches). Every republish arms it again, so stop it again after each one, and never republish just to move the watch.

## Common mistakes

| Mistake | Fix |
|---|---|
| Presenting a PR as terminal markdown | The deliverable is the published artifact page. |
| Fresh CSS / restyled page per PR | `pr-page-template.html` is the design system — fill and extend it, never re-derive it. |
| Any diff / changed-rows section on the page | Never include one — the reader has Azure/GitHub for exact changes; rows blow up size and generation time. |
| Treating the section lists as a cap | They are the floor. The PR's material decides what else the page carries — everything except code rows. |
| A comments section transcribing threads | Distill catches into `Caught in review` callouts. |
| Writing the page before reading the diff | Every claim traces to diff/description/threads; read (or abridge) first. |
| Remote image URLs in the page | CSP blocks them — download per Gather → Images (tracker's own host only) and embed as `data:` URIs. |
| Chart.js / D3 / any CDN script for a chart | Not needed: inline SVG covers a PR page's charts and mermaid renders natively. Load a library only per the artifact-design page contract, never a mermaid library. |
| Mermaid for a straight line of steps | The template's chain does linear better; mermaid is for branching/parallel shapes. |
| `az boards` 401s while `az repos` works | PAT lacks the Work Items scope — extend it, `az devops login` again. |
| Refusing a link because the "right" tool is missing | Walk the access ladder (MCP → CLI → REST token → git); ask the user only when every path fails. |
