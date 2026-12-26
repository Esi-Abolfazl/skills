---
name: usage-band-pane-and-tooltips
description: usage-band has no card tooltips (owner's call) and no small pane form, because the desktop app never gives its pane the widget seat
metadata:
  type: feedback
---

- No tooltips on the band's cards. The owner saw them drawn in the band on 2026-12-26 and said "no need for it. remove it". A click on a card opens its details, and that is enough.
- No small form for `placement: 'widget'`. The API types describe it for a minimized pane, but on the desktop app (engine 2.1.358) `$.ui.open({ placement: 'widget' })` answered `isPlaced: true` and the pane was seated as `dock`.

**Why:** the small form was built from the types alone, and the owner was told to "minimize the pane", a control nobody had seen in the app.

**How to apply:** before you build for a seat or prop from the types, load a dev copy that logs `e.props` and check that the app sends it. When the usage poll stops, log the HTTP status first: windows on 0.11.0 each poll every minute, and the service answers 429.
