# usage-band

usage-band replaces the band above the Claude Code prompt with small cards. It works in the desktop app and in the terminal. To install it, see the [README](../README.md#usage-band).

## The cards

- **5h and 7d** are your account's limits. The bar shows what you've used, and the tick shows how far through the window you are. After the first 10% of a window, the card warns you if you're on pace to run out before the reset.
- **in and out** are the tokens this session sent and received, with the share that came from the cache.
- **ctx** is how full the context is, and how many times it was compacted.
- **agent** is how long Claude worked, and in how many turns.
- **The cost card** has this session's cost, the last turn and the average turn.
- **tests** is the result of the last test run. It says "stale" when code changed after that run.

The band uses two lines when they fit and four in a narrow window.

The limits come from your account every minute, so use in other sessions and on claude.ai counts too. All open windows of an account share one request. If the request fails, you see the last known reading, faded.

## The details pane

Click a card, or type `/usage-band`. The pane adds what the band has no room for:

- what fills the context, and where auto-compact starts
- weekly limits for a single model, such as Fable
- every model you used on this machine, subagents included, with tokens, sessions and an estimated cost. You can filter it by day, week or month. It keeps its history after Claude Code deletes old transcripts, and it can be up to 5 minutes behind. A "+" after the total means a model has no known price yet.

### This session's share of a limit

After a while, a brighter part of the 5-hour and 7-day bars shows how much of the limit this session used, for example `■≈12%`. It's an estimate. Claude doesn't report this number, so usage-band learns it from how your limits rose against your use on this machine over the last 7 days.

- It stays hidden until there's enough to go on: a few working sessions for the 5-hour limit, and a bit longer for the 7-day one, which is worked out from how the two bars rise together.
- The two figures are shares of different limits. The 7-day limit is several times bigger, so the same work is a smaller share of it. In a session that runs through several 5-hour windows, the 7-day figure keeps growing while the 5-hour one starts over.
- An early limit reset starts the count over, and use during a Claude promotion counts at the promotion's rate.
- It can read high on days when you also use Claude a lot somewhere else.
- It's hidden when a model has no known price (the card then says "no price"), or when the same session ran in two accounts and the split isn't clear.
- What this session used on another device isn't counted.

## Tell your accounts apart

Run this once in each account's window. usage-band remembers it for that account:

```
/usage-band frame blue WORK
/usage-band frame green HOME left
```

- The color is blue, green, orange, red, purple, pink, teal, yellow, gray or a code like `#2563eb`.
- The label can have up to 16 characters, without `:` or `,`. Leave it out and you get a plain border.
- The label sits on the right. Add `left` to move it, or `off` to hide it.
- `/usage-band frame` shows the current frame, and `/usage-band frame off` removes it.

In a narrow window the label hides first, so the cards keep their room. The terminal shows a colored edge without the text.

### Set frames in the plugin options

This helps if you sync your settings between machines. A frame you set with the command wins over these.

| Option | Values |
|---|---|
| `accountFrames` | `accountId=LABEL:#color`, separated by commas. Add `:#solid` for a different border color. Empty by default |
| `accountLabel` | `off` (default), `left` or `right` |
| `accountLabelWhenWrapped` | `hide` (default) or `show`: keep the label even when it pushes the band to four lines. This one also applies to frames set with the command |

For example: `00000000-0000-0000-0000-000000000000=WORK:#3b82f6:#2563eb`. The account id is in `CLAUDE_CODE_ACCOUNT_UUID`, which the desktop app sets in each session.

## Files other tools can use

Everything is in `~/.claude/usage-band` (or under `$CLAUDE_CONFIG_DIR` if you set it).

| File | What's in it |
|---|---|
| `limits/<account id>.json` | The account's last limits and plan name. A session without an account id, such as one on an API key, has none |
| `frames/<account id>.json` | The account's frame. You can edit it, and the band picks it up within a minute. A file it can't read is ignored |
| `models/` | The model history, and the readings behind the session share |

A frame file looks like this. `side` is `left`, `right` or `off`:

```json
{"label": "WORK", "color": "#2563eb", "side": "right", "at": 1760000000000}
```
