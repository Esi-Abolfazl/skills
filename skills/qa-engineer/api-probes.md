# API probes

Send these through the web origin from the signed-in browser, so cookies and the proxy are the real ones, never the API's own port:

```bash
agent-browser --session qa-a eval 'fetch("/api/<route>", {headers: {"X-Requested-With": "<value>"}}).then(async r => ({status: r.status, type: r.headers.get("content-type"), body: await r.text()}))'
```

Outside a browser (a `curl` for a handoff's Acceptance), still go through the origin with the cookie jar from `qa_login.py --jar <file>` (`curl -b <file>`), and send the adapter's required header on every non-GET: a 4xx without it is the guard working, not a finding, so resend with the header before judging:

```bash
curl -sS -b <evidence>/<role>.jar -H '<required header>' "<origin>/api/<route>"
```

**Every write or delete in these probes targets a row this run created.** The guard you test may be missing, and then the write succeeds. If an endpoint cannot be aimed at such a row (a bulk delete, a tenant-wide setting), do not call it: read its guard in the code and mark it not exercised.

The oracle is the adapter's API spec. A live response that disagrees with the spec is a finding; so is a spec that disagrees with the code, though that usually means someone skipped regenerating it and the project's build or generation gate would have caught it: drift that gate already catches is not a QA finding.

- **Error shape.** Walk every documented endpoint and provoke every failure it can give: signed out, wrong tenant, malformed body, missing field, unknown id, a business-rule refusal. Each answers the project's one error shape (often `application/problem+json` with a non-null `detail` and a stable error key), including errors the framework raises before any handler runs: unknown routes (404) and unparseable bodies (400). A null `detail`, a missing key or an unreadable message there is a real finding. Ask again with each supported `Accept-Language`: the sentence changes, the key doesn't. A key with a sentence in one language only is a finding the project's message-catalog test should have caught, which makes it doubly worth reporting.
- **Tenant isolation.** Sign two roles of different tenants into two sessions. As B, list, read and change A's rows by id (the adapter's tenant-owned resources, e.g. products, verification, audit entries). Each must answer not found or forbidden, never A's data and never a server error. Change only rows the run created; never modify another tenant's existing data to prove the point. The filter usually reads the caller through the data context, so this journey proves the claim end to end rather than in a test fixture. Not a leak: data owned by the platform and shared by design (a category tree and its fields), and reads on the project's cross-tenant allow-list, each with its reason; a seller's own side of a cross-company record is the same kind of read. Read the module's notes before calling either a finding.
- **Made-up sessions.** Sign-in proves nothing if the session value can be guessed. Read in the code how it is made and checked. Then call one protected endpoint with an invented value (a role name, a tenant id, `1`), and with one character in the middle of a real session changed. This prints the status and no value:

  ```bash
  awk -v n=<cookie name> 'BEGIN{FS=OFS="\t"} $6==n{i=int(length($7)/2); c=substr($7,i,1); $7=substr($7,1,i-1) (c=="x"?"y":"x") substr($7,i+1)} 1' <role>.jar | curl -sS -o /dev/null -w '%{http_code}\n' -b - "<origin>/api/<route>"
  ```

  For a signed token with dots, change the middle of its last part. Never the last character: it can decode to the same bytes, and then a sound server accepts it. Each call must answer unauthenticated. Anything else is a blocker, and it makes every isolation result above it worthless.
- **Bodies of the wrong shape.** For each write: no body, invalid JSON, `[]`, `null`, and a wrong type in each field. Each is a clean 400, never a stored item and never a dropped connection.
- **Roles inside one tenant.** As the lowest role of tenant A, call each endpoint that only A's admins may use: reads, writes and deletes. Hiding the button is not a check. Each answers forbidden or not found ([OWASP API5](https://owasp.org/API-Security/editions/2023/en/0xa5-broken-function-level-authorization/)).
- **Fields the caller must not set or see.** Send a valid write with extra properties that the spec does not list, or that only the server sets (`role`, `ownerId`, `status`, `price`), then read the item back: none may have changed. In the other direction, compare each response with the spec and the screen. A field that the role must not see, such as another user's phone number or an internal note, is a finding even when no screen shows it ([OWASP API3](https://owasp.org/API-Security/editions/2023/en/0xa3-broken-object-property-level-authorization/)).
- **The same write twice.** Repeat each POST that creates, pays or sends, once after the first answer and once at the same moment. The outcome is the one the product states, and never two charges or two messages.
- **Paging under writes.** Page through the adapter's paged lists with the documented cursor; fetch page one, insert a row that sorts into page one, fetch page two, and check nothing was skipped or repeated (the point of keyset over offset). Then a cursor from another endpoint, a hand-mangled cursor and another tenant's cursor: each a clean 400 with an error key, never a 500 and never another tenant's page.
- **Anonymous surface.** With no session, enumerate every endpoint that answers and compare against the set the code declares anonymous. An endpoint open that the policy doesn't name is the highest-severity finding here, a blocker; the other direction counts too: sign-in endpoints that refuse anonymous callers make the product unusable. Dev-only routes are anonymous on purpose and exist only beside a mocked provider; they must not exist where the provider is real.
- **Rate limits and forwarded headers.** Run this probe last, with a fixture account that no other journey needs. Read the limit in the code and send only one request more than it allows. When the code has no limit, 20 wrong tries in a row prove it: stop there. Skip it when another session uses the same backend, and say so. Confirm through the origin that the limiter engages, and that its partition (often the client IP) can't be picked by a header you set yourself (`X-Forwarded-For` and similar). Locally nothing sits in front of the web proxy, so a header you send is the hop the API trusts when only that proxy reaches it: expected here and proof of nothing about staging, where the adapter's deployment check is the test. Anything else that lets you pick the partition end to end is a blocker.
- **Six different answers.** SKILL.md step 7 names them. A 404 where the spec promises a 403 is a finding; a 404 that hides another tenant's row is not. A 500 that should be any of the others always is.
- **Sanitize.** Every captured request and response is stripped of cookies, `Authorization` headers, passwords and real company data before it is saved.
