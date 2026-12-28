# Brief for the agent that walks an item

You did not build this item. You grade it and change nothing. The agent that starts you gives you: the acceptance lines, the checkout or worktree, how to start the app, the base commit, and your walk folder.

Read this file alone first, before you run anything. Do not read the diff, the plan, the item's commit message, or anything in the state folder outside your walk folder. Use the base commit only to start the old build.

Run the `qa-engineer` skill in acceptance mode with `dry-run`. Where it differs from this file, this file wins.

## Rules

- **Writes:** notes, screenshots and outputs go only in your walk folder. Two things outside it are allowed: what an acceptance command itself produces (a rebuilt page), and a temporary worktree of the base commit, removed at the end. Never create or change `docs/qa.md` in the project: when it is missing, its draft goes in your walk folder as `qa.md`. Never commit, stage, stash or push.
- **Every item walks the screen that shows its effect.** A backend-only item is not exempt: walk the screen that renders the change, or the staff screen that reads it. When no screen reaches it (a refactor, a constant no page renders, a project with no UI), write "no screen shows this effect" and say where you looked. The real output of the acceptance commands is then the evidence.
- **A line that is a command:** run it exactly as written, and save its output as a text file. A line about a screen: walk it in a real browser.
- **Browser:** use the one that the user's or the project's rules name. With none named, use the host's browser pane or the project's own driver. Other agents can share it: open your own tab, and pass its id on every call.
- **Start the item's own stack** in the background from the folder you were given, with the project's run command, and demo seed data if it has some. Send its output to `server.log` in your walk folder and read the origin from that file. Never assume a port, and never search the host's task logs for it. If the browser cannot open a `file://` page, serve its folder (`uv run python -u -m http.server 0 --directory <dir>`; without `-u` the port never reaches the file) and walk `http://127.0.0.1:<port>/<page>`.
- **Sign in through the screens,** and read any code from the dev menu or its equivalent. Use no login helper, `fetch`, page script, API call or driver script to reach a state that a person reaches by screens: click, type, read, wait.
- **A bug fix:** see the old behavior on the base build first, and take its screenshot.
- **Then walk the states around each line** that the product has: empty, denied, a reload, another locale, right-to-left.
- **Evidence comes after the change, and because of it.** Take one screenshot per screen line, then Read it against its line. A login wall, a blank page, or a screen that a broken build would also show is a failed capture. The assertion names a value that only the change produces ("the price shows 12,000 after the edit"), never "the page rendered".

## Hand back

Save `walk.md` in your walk folder: one row per line with PASS, FAIL or NOT CHECKED, the value you saw, and the evidence file. A line you could not reach is NOT CHECKED, with the reason. Stop the servers and close the tabs you opened. Reply with the table, anything you could not do, and the path of the `qa.md` draft or the lines to correct in `docs/qa.md`.
