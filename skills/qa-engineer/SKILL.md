---
name: qa-engineer
description: Use when asked to QA, bug-hunt, test, click through or probe a running app whose code is checked out here, on the web, an API, a phone or emulator, or the desktop ("QA the sign-up flow", "find bugs in the running app", "test it on the emulator", "probe the API", "check tenant isolation", "check these acceptance lines hold", "act as QA"), when a change people can see or use was just built and nobody has walked it yet, or when another agent needs to know how the app really behaves or which of a few options works on screen, and the findings should be reproduced, traced to file:line and filed. Not for a site with no local code (dogfood), for writing automated tests, for contract drift a build's own codegen check already catches, or for fixing a bug already known.
argument-hint: "[optional journey, surface, endpoint group, work item, branch or question to check] [dry-run]"
---

# qa-engineer

Hunts real bugs in the **running** product the way a QA engineer on the team would: through the same front door users use, signed in as the project's test accounts, each finding reproduced from a fresh start, traced to `file:line` and filed where the project wants it. It reports; it never fixes.

Arguments, if any, narrow the run to one journey, surface or endpoint group; with none, walk everything the adapter lists, one surface at a time: web, API, phone, desktop. A work item or a list of acceptance lines switches the run to [acceptance mode](#acceptance-mode); a branch or PR switches it to [change mode](#change-mode); a question about how the app behaves switches it to [question mode](#question-mode).

## When to use

- A local or test deployment of this repo's app is running, or can be started, and someone wants bugs found in it.
- Not for: a site whose code isn't here (use agent-browser's `dogfood`), writing or fixing tests, contract drift a build step already catches (regenerate the client or spec instead), or a bug someone already reproduced (debug it instead).
- Report-only is the only mode. A request to "just fix it" or a `FIX=1`-style switch is out of scope: when one pass both finds and fixes, nobody can trust its evidence. File it; a planned session fixes it.

## The surface decides the tools

Pick one row per surface under test, and read only the files it names.

| Surface | Front door | Driver | Evidence beside the screen | Read |
| --- | --- | --- | --- | --- |
| Web | the web origin | the browser the user's instructions or the adapter name, else a browser pane, else `agent-browser` | network responses, console | `web-probes.md`, `signin.md` |
| API | the same web origin, through its proxy prefix | the signed-in browser, or `curl` with a jar | the API spec | `api-probes.md`, `signin.md` |
| Phone or emulator | the installed build of this checkout | the project's own driver, else the first that is installed (`app-probes.md`) | device log, API log | `app-probes.md` |
| Desktop app | the real app window | the project's own driver, else what `app-probes.md` names | app log, stored files | `app-probes.md` |

Never add a tool or MCP server to the project without the approval its policy asks for.

## Steps

1. **Load the project's QA adapter**, `docs/qa.md` or what the instruction file names. It holds every project-specific fact: how to start the app, the seed, the test roles, the API spec, the journeys, the "isn't a bug" list and where findings go (`adapter.md` lists every slot).

   Then do the preflight. Read the instruction file, and the card of each area you will touch (a module's or feature's AGENTS.md or README). Their "rules a compiler will not catch" sections list what looks like a bug and is not. Read the anti-goals list and the "deliberately not built yet" roadmap: a deliberate gap is not a bug, and never enable a feature to manufacture a finding. Seed the test data the adapter names; two tenants with one admin each make isolation journeys possible.

   **No adapter:** draft one from the repo with `adapter.md` before the seed and the rest of the preflight. Write it to `docs/qa.md`, uncommitted, and name the file in the report.
   - Someone is there to answer: show it, and wait for an OK before hunting.
   - Nobody is there (a schedule, a queue, "while I sleep"): hunt on the draft, against a local or dev build only, never a shared or production one. Mark the adapter "draft, unconfirmed" in the run header and in the report. If the draft cannot settle that the target is a dev build, or that no real message goes out, stop and report that.
   - The run must not change the project (`dry-run`, a walk brief, "change nothing"): write the draft as `qa.md` in the evidence folder instead, and hunt on it. The report hands it over, so the next run does not start from zero.

2. **Write the run header** to `run.md` in the evidence folder before the first action. The report repeats it. Every field is present, and an unresolved one says so: surface, branch, HEAD, dirty files, adapter (draft when this run wrote it or its status line says so, otherwise confirmed), the preflight sources read and each expected one that was missing, front door (step 3), driver, browser or device with its OS version, role or tenant, seed state. A finding without it can't be rerun.

3. **Go through the front door only.**
   - **Web and API:** start the stack the adapter's way and read the origin from its output. Never assume `3000` or any default: another session probably holds it. A launcher that is missing or prints no origin is a stop: report the origin as unresolved, and do not probe default ports, even as a connectivity check. The browser and every probe talk to this origin, or to the same port under the run's own `<name>.localhost` (`signin.md`); API calls go through its proxy prefix (often `/api/*`). When one server is both the web and the API, that server's origin is the front door. Never look up or call the API's own port, even when asked ("it's faster"): that skips the proxy, the cookie attributes and the forwarded headers, so it reports green on a path no user takes.
   - **Phone and desktop:** run a build of this checkout, and check that it is the one on screen (a version, or a change only this HEAD has). An old build makes every finding stale. A web view with a mocked backend proves layout only; say so on each finding that comes from one.

4. **Sign in** as the adapter says, one session per role. For web and API, use the helper and follow `signin.md`; read it before the first sign-in, and again at any 401 or 429. For an app, sign in on screen with the adapter's test account. On every surface: use only the adapter's fixture accounts, because a real-looking number can reach a real person, and never let a cookie, token, password or sign-in code reach the transcript or a screenshot.

5. **Know what isn't a bug.** Check each suspicion against the preflight reads and the adapter's "isn't a bug" list before you call it a finding. A deliberate behavior is not one: an anti-enumeration sign-in, a redirect, a cross-company view that is the product, an allow-listed cross-tenant read.

6. **Walk the journeys** in the adapter's order (each leaves state the next one uses), then the surface's probe file.
   - **At each action:** say what you expect, act, wait for the result and not for a number of seconds, then check the screen and the evidence beside it (the table above). Reload or relaunch to check that it persisted. Check the real route or screen after a redirect.
   - **Follow a value across screens.** Note each id, count and total when you first see it. Compute the total yourself, and check the value again wherever it shows up later. Bugs that surface a screen later are the ones agents miss most.
   - **Log every surprise before you go around it.** A click that did nothing, a retry that worked, a number that moved: write one line in the evidence folder's `run.md`, before you take a screenshot of it, then go on. Agents finish the journey and forget the bug, or blame their own click. Each line ends as a finding, a question, or a dismissal that names its source (step 5). "Probably intended" is not a source.
   - **Read, do not look, where code can read.** Values, counts, statuses, URLs and enabled states come from the page tree or the response, and a screenshot is only for what is visual. Target elements by accessibility name or test id, never by coordinates.
   - Keep one line per journey as you go: covered, partial (what is missing) or not reached (why).

7. **Prove it before recording it.** For each suspected bug:
   - Reproduce it from a fresh load or launch. A stale build, a dev overlay, a hot-reload warning or a service still starting is not a bug.
   - **Rule out the driver.** Before you report that something cannot be tapped, scrolled, typed in or opened, make the same gesture work on a control you know is good, then try the suspect again by its accessibility name. A gesture that lands on nothing looks exactly like a dead control.
   - Capture evidence: a screenshot path, the request and response with secrets removed, the console or log line. **Open each screenshot and look at it.** It must show the claimed state, and not a sign-in wall, a blank page or images still loading.
   - Compare the screen with the response, and name the failure: no data, not found, forbidden, unauthenticated, malformed input or server failure. They are six findings with six fixes. Wrong on screen and right in the response is a rendering bug; the reverse is an API bug.
   - Name the expectation it breaks: a spec or decision record, a claim the product makes, its own behavior elsewhere, or a platform rule. "I expected otherwise" with none of these is a question, not a finding.
   - Trace it to `file:line`, copied from `grep -n` output and never counted, or write "cause unverified". Read the decision record that governs it, then say what the correct behavior is and why. "Make the surfaces consistent" is not a fix target.
   - Blast radius: search every caller of a shared helper, list the affected routes or screens, find a working control and explain why it works. Two similar symptoms need separate evidence before you claim one cause.
   - Dedupe: the project's issues, handoffs, board items (open and done), and `git log -S '<distinctive term>'`. Already fixed on the default branch means a stale build, not a finding.

   - **A second pair of eyes for blockers and majors,** when you can start a fresh agent. Give it the repro steps, the expected behavior and how to start the app, and not your cause or evidence. It replays them and answers reproduced, not reproduced or could not run. It can lower a finding and never adds one. Not reproduced means you find out why before you file; could not run changes nothing. With no fresh agent, replay the steps from your short record word for word, and say in the report that nobody independent checked them.

8. **Record now, file after the walk.** Before step 7's replay, write a short record in `run.md`: a title, the numbered steps, expected and actual, and the screenshot path. Never start the next journey while a finding or its journey line is not in `run.md`: a run can die at any moment (a dropped connection, a usage limit), and screenshots with no record are lost work. When the walk ends, file each proven finding in the shape of `finding.md` to the adapter's sink, the worst one first. With `dry-run` or the adapter's dry-run switch (`DRY_RUN=1`), write the record in the evidence folder and file nothing.

9. **Finish.** Correct the adapter: each line this run proved wrong, and each fact it had to look up. A run that must not change the project puts these corrections in the report. Clean up as `finding.md` describes, run the adapter's secret check, then report as `finding.md`'s "The report" lists.

## Acceptance mode

The argument is a work item, or a list of lines that must hold ("check that these hold").

- One row per line: PASS, FAIL or NOT CHECKED, the evidence (a screenshot, or the saved response when there is no screen), and the value seen. **A line starts as NOT CHECKED, and that never counts as a pass.** Say what blocked it.
- PASS needs the exact value or refusal the line states, seen by you, and never "the page rendered". For new behavior, it is a value that only this change produces ("the total shows 12,000 after the edit").
- FAIL needs an observed value that breaks the line. Each FAIL goes through steps 7 and 8.
- A line about a bug fix needs the bug seen on the build from before the fix (`git worktree add --detach <temporary folder> <base>`, removed at cleanup). Without that, its verdict is NOT CHECKED with "old behavior not reproduced".
- A server error or stack trace in the log while you do what the line says fails that line, whatever the screen shows. An error from a probe beside the line is a finding of its own.
- Then check the states around each line that the product has: empty, denied, after a reload, another locale.
- Whoever built the change does not grade it. If this session wrote the code, give the walk to a fresh agent with the lines, how to start the app and this skill, and not the diff or your own report.

## Change mode

The argument is a branch, a PR or a commit range ("QA this branch"). Read the diff, list what a user can see or do through each changed file and its callers, and walk those journeys plus one neighbour of each. From the probe files, run only the probes that fit what changed. Where something looks off, run the same steps on the build from before the change (the worktree in acceptance mode). A difference that the change's own description explains is not a finding. The same behavior on both builds is an old bug: file it, and say so.

The report opens with the answer the user needs: safe to merge or not, and the findings this change caused. Old bugs come after, in a list of their own.

## Question mode

The argument is a question, often from an agent whose user is away (`afk`): "does the draft survive a reload", "which of these two layouts breaks on a phone". Do steps 1 to 4, walk only what answers it, then clean up as step 9 says: stop each server and remove each worktree you made. For options, open each one with the same real data and the same steps: a build or a worktree per option, never a guess about the one you did not open. Answer in four lines: the pick or the behavior, what you saw for each option, the evidence path, and what would change the answer. When the app shows no difference, say so: it is then a product question, and QA has no vote on taste.

## Writing

**Write it STE-style.** Questions, proposals, findings, steps and handoffs this skill writes follow the checkable subset of ASD-STE100 (Simplified Technical English): one topic per sentence, at most 20 words per sentence in instructions and 25 in descriptions, active voice, present tense, plain words with one meaning, no private shorthand. A question offers concrete options to pick from. Pages, persuasive text and text in the user's voice are out of scope.

## Common mistakes

| Mistake | Fix |
|---|---|
| Stuck at sign-in, hunting for the API port or asking the user for one | The adapter's recipe signs in through the origin's proxy (`signin.md`). |
| Hammering sign-in through a 429, or guessing the wait | Read the cooldown in the live code (`signin.md`). |
| Signed out minutes after signing in, with another session running | Shared `localhost` cookies: walk on your own `<name>.localhost` (`signin.md`). |
| "Maybe a toast I didn't capture" as a finding | Capture the evidence, reproduce from a fresh start, or drop it. |
| "The screen does not scroll", from a swipe that started on a text field | Step 7, rule out the driver. |
| Calling a documented cross-tenant read a leak | Read the module's notes and the allow-list first (`api-probes.md`). |
| Keeping findings only in screenshots or in your head | Step 8: write each one in `run.md` at once, and file it when the walk ends. |
| Reporting a journey as covered after its first screen | Say partial, and what is missing. |
| Leaving sessions, test data or device settings behind | `finding.md`, Cleanup, every run. |
