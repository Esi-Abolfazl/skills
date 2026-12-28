# Recording and filing a finding

## The record

```text
Title · Severity (blocker | major | minor)
Environment: the run header (surface, web origin or build, branch, HEAD, browser or device, role or tenant, seed state)
Repro: exact route or screen and numbered actions; result on repeat ("3 of 3")
Expected / Actual: observable values and states
Breaks: the spec, decision, product claim, own behavior elsewhere or platform rule that sets the expectation
Evidence: verified artifact paths; sanitized request/response or console line
Root cause: file:line and mechanism, or "cause unverified"
Fix: the target behavior and the owning module or feature (not the patch)
Blast radius: callers searched, routes affected, the working control
Adjacent states: only those you checked, with the result (loading, empty, denied, expired session, network failure, right-to-left, other locale)
Dedupe: what was searched, and the result (an existing item, or deployment lag)
Unverified: journeys and causes not exercised
```

**Severity** is what the bug does to a user, never how hard the fix is.

| Severity | Meaning |
| --- | --- |
| blocker | Would stop a release tonight: someone gets data or rights that are not theirs, stored data is lost or damaged, a wrong amount is charged, or a main journey cannot be finished at all |
| major | A journey fails, misleads or shows a wrong value, and the user can get through or notice it |
| minor | The journey works; something is wrong to look at, read or reach |

Between two levels, take the lower one, unless access, stored data or a charge is involved. A blocker needs a normal use or an attacker to reach it: one that needs a rare moment (two people in the same second) is a major. When more than a third of the findings are blockers, read them again against the first row: a list of blockers has no order. File everything that reproduces, minor ones too. A bug seen once that you could not repeat is not filed: list it in the report as "seen once", with its evidence.

Evidence goes in the adapter's ignored folder, dated. If git does not ignore it (`git check-ignore <folder>`) or none is named, keep the evidence outside the repo and give its absolute path. Verify every cited artifact exists before referencing it. Screenshots may be resized: keep their real dimensions and never infer device coordinates from an assumed pixel ratio. Nothing in a finding, report or screenshot may hold a cookie, an `Authorization` header, a password or a real company's data.

## Filing

Send each proven finding to the adapter's sink when the walk ends (a handoff file, an issue through task-summary, or a report). With none named: in a git repo, one handoff per finding through plan-handoff (`.claude/handoffs/`). Every handoff, whoever named the sink, is mapped like this: Environment and Repro become Context; Expected/Actual and Root cause become Problem (with the `file:line` evidence); Fix becomes Contract (the target behavior and owning module, never a fix design); Breaks, Evidence, Blast radius, Dedupe and Unverified stay as lines under Problem; Severity goes in the title; the rerun commands become Acceptance, each a command with checkable output (a runnable `curl` or test for an API finding). A bug that only a screen shows gets a line to walk instead: the numbered steps and the exact value to see. Start from fresh seed data, and say how to get it. Run each command once before you file, and check that it shows the bug. A command that needs a session signs in first and writes its jar to a temporary folder outside the repo, because the evidence folder can be deleted. For the same reason, write the values seen in the text itself: the screenshot path is only an extra. Its last command deletes the jar. Name the helper once, as `QA_LOGIN=<path to qa_login.py>` at the top, since the path differs per machine. A human promotes it onto the board later (the project's promote command), or a queue run picks it up; QA never writes the board. Outside a git repo, one dated report in `./tmp/`. In a dry run nothing is filed: local evidence and a report only.

## Cleanup

- Remove only data you created: prefix it `qa-<yyyymmdd>-` and note ids as you go. Where a probe cannot carry the prefix (a blank or two-letter name), the noted id is enough. Where the product cannot delete, say what stays.
- Never modify a pre-existing row, another tenant's data or anything under `.env`. When a probe must change existing state to prove a bug (a setting, an invite code), do it only on seeded data in a local build, and name the old value's fate in the report.
- Close every browser session you opened (`agent-browser --session <s> close`).
- Put back every device setting you changed (`app-probes.md`, Before you finish).
- Delete any `--jar` cookie file.
- Stop only processes you started.
- Run the adapter's secret check over the evidence folder and every handoff or report the run wrote.
- Say precisely what you left behind.

## When the owner rejects a finding

Add the behavior and the reason to the adapter's "Isn't a bug" list, so the next run does not report it again. When the owner finds a bug that a run missed, add its journey or probe to the adapter.

## The report

In this order, after two or three plain sentences with the result:

1. The run header.
2. Findings by severity, each with where it was filed. In acceptance mode, the PASS, FAIL and NOT CHECKED table comes first.
3. Journeys: covered, partial (what is missing) or not reached (why), one line each.
4. Bugs seen once, and questions for the product owner.
5. The preflight and "isn't a bug" sources read, and each expected one that was missing. A missing source raises the risk of a false finding, and so does a draft adapter.
6. Dedupe outcome, filing status ("dry run" when nothing was filed), secret-check result, and cleanup with anything left behind.
7. A plain statement that no fix was made and nothing was shipped.
8. The adapter, when the run could not save it: "Save `<evidence folder>/qa.md` as `docs/qa.md`", or the exact lines to correct in it. Whoever started the run does this before the evidence folder goes, and leaves the file uncommitted for the next commit of the project.
