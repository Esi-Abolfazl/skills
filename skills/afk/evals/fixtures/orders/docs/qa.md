# QA adapter

Status: confirmed.

- Start: `python3 server.py 8123` (dev only, any free port). No sign-in.
- Front door: `http://localhost:<port>/`. Data: `data/orders.json`, the shop's real export.
- Journeys: open the page, read each row against the data file, reload.
- Findings go to `.claude/handoffs/`.
