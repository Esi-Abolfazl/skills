# usage-band: the details pane is drawn wider than the desktop pane

Found 2026-11-30 on usage-band 0.9.1 in Claude desktop, from the owner's screenshots.

## Fixed in 0.9.2 (commit 4ef77de), check pending

- The pane drew no bars in any card (Context, Limits). Each `Svg` had `alt=""` and a fixed `width` of `(bodyColumns - 6) * 8.6` px, wider than the pane.
- 0.9.2 gives each bar `alt` text and no `width`. A test in `tests/live.test.tsx` holds both.
- Not checked: that the bars now show in Claude desktop. Done when the Limits card shows three bars and the 7-day bar shows the Fable segment in `#8a5cff`.

## Still open: rows run past the pane's right edge

Seen in the Context card and the Limits header on the same screenshots:

- A row's label and figure run together: "Autocompact buffer33k", "System prompt11.3k", "MCP server instructions125".
- The share column is cut off at the right edge ("6.6" for 6.6%).
- The figure column does not line up from row to row.
- The closed Limits card puts its summary ("5h 7% · Fable 7d 35% · 7d 81%") above the title "Limits".

Likely cause, not checked: `item()` in `mods/usage-band/hooks/register.tsx` lays out each row as a fixed-width share box (`width={6}`) beside text that does not shrink, in a pane narrower than `bodyColumns` suggests.

## Done when

- At the narrowest desktop pane, every row keeps a space between label and figure, no column is cut off, and the closed card keeps its title first.
- A test mounts the pane at a narrow width and checks those rows.
