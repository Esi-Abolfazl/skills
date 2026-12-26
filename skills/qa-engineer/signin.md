# Signing in on the web and the API

Read this before the first sign-in, and again at any 401 or 429.

## Give the run its own host name

Browsers match cookies by host name and ignore the port. Two apps on `localhost:3000` and `localhost:4000` share one cookie store, so parallel sessions in one browser sign each other out. The symptom is a 401 a minute or two after a clean sign-in.

When another session may be running, walk on `http://<run-name>.localhost:<port>` and give the helper the same origin. `*.localhost` reaches this machine in current browsers with no setup. First check that the page still works there (it loads, and one button reacts), because some dev servers refuse an unknown host. If it does not work, use a separate `agent-browser --session`, which has its own cookies.

## The helper

One session per role:

```bash
uv run <this skill>/scripts/qa_login.py --origin <origin> --recipe <adapter's recipe> --role <role> --session qa-<role>
```

It runs the recipe through the origin, loads the cookies with their HttpOnly flag and prints no value. Pick the output by what drives the page; they can be combined.

| Flag | Use when | Notes |
| --- | --- | --- |
| `--session <name>` | `agent-browser` drives the page | Cookies keep HttpOnly. |
| `--jar <evidence folder>/<role>.jar` | a `curl` probe or Acceptance command | A 0600 cookie file. Use it only as `curl -b <file>`, or through the altered-session command in `api-probes.md`. Delete it at cleanup. |
| `--handover` | any other browser drives the page (a browser pane, a preview tool) | Prints one loopback URL, valid 60 s, good once. Needs a loopback origin (exit 2 otherwise). |

**Handover:** start it in the background, read the URL from its output, and open the URL in that browser within 60 s. It sets the session as HttpOnly cookies and redirects to the origin. A second fetch answers 410 and a wrong token 404. Exit 7 means it expired unused, also when `--session` or `--jar` worked: run it again. Never fetch the URL by script.

To test the sign-in and sign-up screens themselves, use the screens, with the code from the place the adapter's "Dev sign-in code" line names.

## Never let a secret reach the transcript

- Never `cat`, echo, paste or grep a jar or a cookie value. Never run `cookies get`, or read `document.cookie` or storage.
- Never show `network request <id>` without cutting its Cookie and Authorization headers.
- Never type a password that the adapter does not route through an env var.
- No real SMS or email goes out. The code comes from the dev inbox or dev route the adapter names, which exists only beside a mocked sender. If that read answers 401 or 404, the sender is real: stop and say so. Never offer or use a real number to get past it.

## A 429 is read, not retried blind

First find the cooldown in the live code: the limiter's window, the resend wait, the attempt cap. Do not use memory or a guess. Report only the status, never the response body.

- **429 on the step that sends the code** is a resend wait. The code sent a moment ago is still live, so read that one. List 429 in that step's `ok`, but only when the inbox step can still read the code. If the 429 set no pending-sign-in cookie, the verify step has nothing to continue from: use another fixture account.
- **429 anywhere else** (verify, or a limiter you tripped): keep it out of `ok`. Wait out the cooldown you read, then retry once. Never loop. If the cooldown is long, use another fixture account (`--var mobile=...`).

## The recipe

JSON, beside the adapter. `{name}` is a role var or an earlier extract. `{env:NAME}` reads an env var, so a password never sits in the file. Each step's `ok` lists the statuses that count as success (default 2xx). `extract` takes a regex's first group from the body. A step with an `extract` is asked again up to `retries` times (default 5, `retry_delay` 0.5 s) while the status is ok and the pattern has not matched, since a dev inbox can lag the step that sent the message. `"dev_read": true` on the inbox step turns a 401 or 404 into exit 5: the sender looks real, stop.

```json
{
  "headers": { "X-Requested-With": "app-web" },
  "flows": {
    "sms": [
      { "method": "POST", "path": "/api/auth/start", "json": { "mobile": "{mobile}" }, "ok": [200, 202, 429] },
      { "method": "GET", "path": "/api/dev/sent-sms?mobile={mobile}", "dev_read": true, "extract": { "code": "\\b(\\d{6})\\b" } },
      { "method": "POST", "path": "/api/auth/verify", "json": { "code": "{code}" } }
    ],
    "password": [
      { "method": "POST", "path": "/api/auth/admin", "json": { "user": "{user}", "password": "{env:QA_ADMIN_PASSWORD}" } }
    ]
  },
  "roles": {
    "company-a": { "flow": "sms", "vars": { "mobile": "+15550000001" } },
    "admin": { "flow": "password", "vars": { "user": "qa-admin" } }
  }
}
```
