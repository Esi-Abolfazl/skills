# The project's QA adapter

One file per project, `docs/qa.md` by default, plus its sign-in recipe for a web app or API (`signin.md` has the format). The skill is generic; the adapter holds everything specific to this app. Draft it from the repo when it's missing; SKILL.md step 1 says who confirms it.

Keep the sections that fit the surfaces the project has, and delete the rest. Write "none" for a slot that has no answer, so the next run does not search for it again.

## Template

```markdown
# QA adapter

Surfaces: <web, API, phone, desktop: the ones this project has>. Status: <confirmed by <who>, <date> | draft, unconfirmed>.

## Start the app
<command, e.g. the launch config entry>; the web origin is <where to read it: a log line, a dashboard, a fixed port>.
Ports: <fixed, or "random per run (isolated mode): read the origin from the output, never assume a default; another agent session may hold the usual ports">.
Seed: <env flag or command that loads test data, how it must be passed to the launcher (e.g. only forwarded when the shell already set it), what it creates (e.g. two tenants with one admin each, and a platform staff account if the product has staff-only areas), and whether it is idempotent>, or "none".
Parallel sessions: <the host name a run uses, e.g. http://<run-name>.localhost:<port>, and whether the page works there>.
Stop only what you started: <how>.

## Phone or desktop build
Build and install: <command, build variant>. Is it this checkout: <how to tell, e.g. a version screen>. Its bundler or backend: <command, port, how the device reaches it>.
Device: <the simulator, emulator or machine this project tests on, with its id>. Driver: <Maestro flows in <folder> | adb | simctl | the project's UI-test tool>, with the selectors it uses (test ids, labels).
Switch account or start clean: <command, e.g. `adb shell pm clear <package>`, and what else it resets>.
Evidence beside the screen: <device log command and filter, the API log, crash reports>.

## Read first (preflight)
- Instruction file: <AGENTS.md / CLAUDE.md / README>; per-area cards: <path pattern, e.g. api/src/Modules/<M>/AGENTS.md, web/src/features/<f>/AGENTS.md>. Their "rules a compiler will not catch" sections list what looks like a bug and is not.
- Do-not-do / anti-goals: <path>. Deliberate gaps ("what we deliberately don't have yet"): <path>. Never enable a feature to manufacture a finding.
- Decision records: <folder, e.g. docs/adr/>, with the ones that govern origin, proxy, tenancy, locale, errors, paging.

## Roles
| Role | What it can do | Sign-in recipe role |
|---|---|---|
| <company-a> | <files requests in company A> | company-a |
| <company-b> | <a second tenant: makes isolation journeys possible> | company-b |
| <staff> | <platform staff, if any> | staff |

Recipe: `docs/qa/signin.json` (web and API), or <the steps on screen> for an app. Test accounts come only from <the fixture range, e.g. mobiles starting +1555000, the seed's constants file>; they are not secret and have no real person behind them.
Dev sign-in code: <where a dev OTP or magic link is read, or none>. How the code is read: <dev inbox or dev route, the route itself, and "exists only beside a mocked sender">. A 401 or 404 there means a real sender: stop.
Secrets the recipe reads from env: <QA_ADMIN_PASSWORD, where it is set>, or none.
Sign-in rate limits: <the limiter's window, resend wait and attempt cap, with the file:line that defines them; whether a 429 on the request step means "the code sent earlier is still live">. Recipe steps that may answer 429 and still be read: <which, listed in that step's `ok`>.
Anonymous-looking sign-in: <anti-enumeration rule: a number with and without an account get the same step>.

## Oracles
API spec: <path to the committed OpenAPI file, or none>; how it is generated and the command that would regenerate it (a spec that disagrees with the code usually means the regeneration was skipped; the project's gate may already catch it).
Product rules: <PRODUCT.md, acceptance flows>.
Required request headers: <e.g. X-Requested-With: app-web on every non-GET; a 4xx without it is the guard working, not a finding>.
Proxy: <file that forwards /api/*, the redirect status it must use for signed-out pages (302 or 303, never 307 or 308, which replay a form post), the landing URL pattern such as /auth?next=...>.
Error shape: <e.g. application/problem+json with a non-null detail and a stable error key, including framework-raised errors (unknown route, unparseable body); where the message catalogs live per language; which test should catch a key missing in one language>.
Paging: <keyset or offset, cursor documentation, ordering collation the client must not re-sort>.
Tenant-owned resources: <the resources one tenant must never see of another's, e.g. products, verification, audit entries>.
Active context: <how a user switches account, workspace or company, and the rule that a save lands in the context its tab shows (decision record)>.

## Isn't a bug
- <deliberate behavior that looks wrong, and the doc that says so>
- Shared on purpose across tenants: <e.g. a platform-owned category tree>; allow-listed cross-tenant reads: <the allow-list file or test, each with its reason>; a cross-company view that is the product: <where documented>.
- Actor-less audit entries: <which events are written with no actor, and why>.
- Dev-only anonymous routes: <which, and the mocked provider they sit beside>.

## Journeys
Run in this order; each leaves state the next one uses. The argument may narrow to one.
1. <name>: <steps a user takes>; watch for <the high-value failure>; not a bug: <what looks wrong and is not>.
(Typical slots: auth and the active context; the main list-and-create flow with validation and mixed-script text; a privileged area as staff and as a plain member; the audit log and its action labels, timestamps and numerals; locale and direction (cookie name, whether the address ever changes, soft switch keeps a half-filled form); a narrow viewport (<width, default 375>), or a small device with large text, re-run of <journeys>.)

## API journeys
<Every 4xx carries the error shape and key; tenant isolation between the two roles (own rows, verification, audit); paging stability under writes with cursors from another endpoint, mangled, and another tenant's; the anonymous surface against the declared allow-list (<where declared>); rate limiting and the forwarded-header trust (<where the trust is documented, and what is expected locally vs staging, e.g. the deploy checklist step>).>

## Tools
Web driver: <the browser this project or its owner prefers>. New tools or MCP servers need <the approval path>; do not add one.

## Findings go to
<a handoff file per finding at .claude/handoffs/YYYY-MM-DD-<slug>.md (Environment and Repro to Context, Expected/Actual and Root cause to Problem, Fix to Contract, rerun commands to Acceptance) | an issue via task-summary | one report>.
Never the board or roadmap directly: <the project's promote command is the only writer>.
Dedupe sources: <issues, handoffs open and done, board folders including done, briefs, `git log -S`>.
Evidence folder: <an ignored path, e.g. web/tmp/qa-<date>/>.
Dry-run switch: <e.g. DRY_RUN=1 suppresses the filing: evidence and a report only>, or none.
Secret check: <the project's secret scanner run over the checkout (it must cover the evidence folder and the handoffs or reports the run wrote), exit 0, or a scanner that takes a folder>. Where there is none, a value-matching grep that prints nothing, e.g. `grep -rliE '(cookie|authorization)"?:[[:space:]]*"?[^"<[:space:]]|"name":[[:space:]]*"(set-)?(cookie|authorization)",[[:space:]]*"value":[[:space:]]*"[^"<]|bearer [A-Za-z0-9._-]{12,}|[[:space:]](TRUE|FALSE)[[:space:]]+/[^[:space:]]*[[:space:]]+(TRUE|FALSE)[[:space:]]+[0-9]+[[:space:]]' <evidence folder> .claude/handoffs`, which matches values and not the words. Add the app's own session cookie, as `<name>=[^<[:space:]]`. Avoid a bare keyword grep: it flags every finding that is about cookies. Write a removed value as `<redacted>`. No pattern reads a screenshot, so look at those yourself.
Cleanup: <resource prefix qa-<yyyymmdd>-, and anything that must never be touched: pre-existing rows, other tenants, .env>.
```

## Drafting it from the repo

- **Surfaces:** a web server, an API project, `ios/` and `android/` folders or an Expo, Flutter or React Native config, an Electron or Tauri config.
- **Start:** the launch config (`.claude/launch.json`, `docker-compose`, `package.json` scripts, the README's run section); whether it randomizes ports.
- **Sign-in:** the auth module's routes and its dev or mock routes (a mock SMS inbox, an email catcher, a mock identity provider), the limiter's settings, and the test fixtures' accounts (`tests/e2e/fixtures*`, the seed's constants). Confirm the recipe with one real sign-in before you rely on it: on the screens when the app has them, else with the helper (`signin.md`).
- **Oracles:** a committed OpenAPI or schema file; the proxy file and its redirect status; the error-shape decision record; the product spec and acceptance flows.
- **Journeys:** the product's acceptance path first, then each role's main jobs; staff-only areas; the audit log; locale and direction; narrow viewport.
- **Isn't a bug:** "rules a compiler will not catch" sections, anti-goals, documented deliberate gaps, the cross-tenant allow-list, dev-only anonymous routes.
- **Sink:** where the project keeps handoffs or issues; never its board or roadmap directly.
