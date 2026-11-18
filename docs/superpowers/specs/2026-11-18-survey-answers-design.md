# Survey answers: the answer link — design

Owner request, 2026-11-18. Settles the main spec's §8 "Brand-lift answer destination"
(`docs/superpowers/specs/2026-11-14-cuelay-design.md`). Spans two repos: Cuelay (this one) and Endcapt (`~/endcapt`).

## Intent

Cuelay already has a question card (one question, 2–6 choices, optional Skip and thank-you), but an answer goes
nowhere: the runtime writes `answer <card> <choice>` to the player's log. The owner wants the answers to reach
the brand. For ads sold through Endcapt, the brand reads them in its booking report as totals per choice, next to
views. Outside Endcapt, a brand's own vendor can collect them through a link set on the tag.

## Goals

- A tag can carry an **answer link**: a URL template with `{card}` and `{choice}`. When a viewer answers a card, the
  ad loads that link once, filled in. This works in any SIMID player (IMA) and in `<cuelay-video>`.
- Endcapt fills in its own answer link for every booking it serves, counts answers per booking, card and choice,
  and counts page-slot **views** per booking.
- The brand's report shows, per booking: views, answers per choice (with the choice's text), skips, and the answer
  rate (answers ÷ views).

## Non-goals

- **Proving lift** (a comparison group asked the same question without seeing the ad). Later, inside Endcapt.
- Several questions in a row (a multi-page survey). One question per ad stays the norm; the editor does not add
  a flow between cards.
- Reading consent strings (TCF / GPP / US privacy). Added when a buyer asks for it.
- Answers on store screens. Nobody taps a screen. A card on a screen shows for its pause and goes, as today.
- `Creative:reportTracking` (letting the player load the link). IMA's support is unmeasured; approach B below.
- Making the counts tamper-proof. Anyone can load a pixel URL. Reports are informational (billing is per day), so
  this is accepted for now.

## Anti-goals

- Anything that identifies the viewer in what we send: no cookies, no IDs, no member token. Only the card, the
  choice and (for Endcapt) the booking. The receiving server still sees the browser's IP and user agent; that is
  true of every pixel and is stated, not hidden.
- An answer counted twice for one viewing.
- A broken or slow answer link that stops the ad, delays the thank-you, or shows an error to the viewer.

## Approaches (owner picked A)

- **A. The ad loads the answer link itself (picked).** The link travels in the tag's AdParameters; the runtime
  fills it in and requests it. One mechanism for every player; no player support needed.
- **B. The ad asks the player to load it (`Creative:reportTracking`).** SIMID's own route, but IMA's support is
  unmeasured and `<cuelay-video>`'s built-in player would have to implement it.
- **C. Endcapt only.** `<cuelay-video>` hands answers straight to Endcapt; the tag carries nothing. Smallest, but
  brands outside Endcapt get nothing.

## Design

### The answer link (Cuelay)

- `AdParameters` gains `answers?: string`: an `https` URL (http only for localhost, as the base URL rule) holding
  the placeholders `{card}` and `{choice}`. `parseAdParameters` keeps it only when it is such a URL; anything else
  is dropped, as the parser drops what it can't use.
- `{card}` is the card layer's id. `{choice}` is the chosen choice's number counted from 1, or `skip`. Both are
  URL-encoded when filled in. Only `{choice}` is required (parser and editor alike).
- A card left unanswered (its pause ends, or the ad is skipped while it shows) sends nothing (my call): those
  viewers show in the report as views without an answer.
- **Editor:** the tag panel gets an "Answer link" field, saved on the tag (`Tag.answers`, optional), validated on
  entry (an http(s) URL containing `{choice}`; `{card}` is optional, since one card per ad is the norm). Export
  writes it into the tag's AdParameters (`tagAdParameters`) and rejects a bad one like the other tag URLs. A hint
  under the field says what is sent: the card and the choice, nothing about the viewer.
- **Runtime:** `overlay.ts`'s default `onAnswer` keeps its log line and, when AdParameters carry `answers`, requests
  the filled link with `fetch(url, { mode: 'no-cors', credentials: 'omit', keepalive: true })`: no cookies, survives
  the ad ending, and a failure is swallowed (logged only). One request per card per play: a card answered once
  (the card already goes after an answer).
- The editor's preview logs the filled link rather than requesting it (no counts from designing).

### Endcapt

- **Answer link per booking:** when Endcapt serves a slot's ad (`bookings.py`, where `adParameters` is built), it
  sets `answers` to its own link for that booking, e.g. `https://<endcapt>/a/{booking}?card={card}&choice={choice}`
  with the booking filled in by Endcapt and `{card}`/`{choice}` left for the ad. It replaces any `answers` the tag
  had: a booking's answers belong to the booking.
- **`GET /a/{booking}`**: records one answer (booking, card, choice, time) and returns 204. Unknown booking or a
  malformed card/choice: 204 and nothing recorded (a pixel never errors at the viewer). CORS is not needed
  (`no-cors`).
- **Views:** `<cuelay-video>` already decides when a play counts as a view (its `view` beacon, today sent to the
  dev server's `px/` log). It sends that beacon to Endcapt instead, for page slots: `POST /v/{booking}` (via
  `navigator.sendBeacon`), recorded per booking. The Endcapt origin and booking come from the slot response
  `<cuelay-video>` already reads. Store screens keep counting plays and scans as now.
- **Report:** per booking, views, answers per choice with the choice's text (Endcapt has the creative, so it maps
  card id + number to the text), skips, and the answer rate. It joins the existing report on the `milestone-4`
  branch (CLI first, as the `scans` command).
  - **Answer rate = choices ÷ views** (my call): a skip is a viewer who declined, shown beside it, not counted in.
  - **One question, two cards** (my call): an ad may hold a landscape-only and a portrait-only card for the same
    question (`docs/superpowers/specs/2026-11-18-portrait-landscape-design.md`). The report merges cards with the
    same question text and the same choices, in order, into one row; anything else is its own row. No editor or
    format change.
  - **A replay is a new viewing** (my call): `<cuelay-video>`'s Replay remounts the ad, so it counts a view again
    and may send an answer again. Views and answers stay consistent, and no state outlives a play.
- **Access log:** `/a/` and `/v/` are kept out of uvicorn's access log, as `/q/` is (`app.py`'s filter) (my call):
  no IP is written next to an answer or a view.
- Storage: one table of answers and one of views (or counts per booking and day); a migration like the others.

### Order

Endcapt work builds on `milestone-4`, which waits on the owner's phone test. Cuelay's half (field, export, runtime
request) stands alone and can ship first: the answer link then works with any vendor.

## Left to the builder

- The editor field's exact wording and hint.
- Endcapt's table shape (raw rows vs daily counts) and the report's layout.
- How `<cuelay-video>` learns Endcapt's origin for the view beacon (the slot URL's origin is the obvious one).
- Whether the dev server's `px/` log keeps receiving beacons for local testing.
- Tests: `parseAdParameters` keeps/drops `answers`; export writes and rejects it; the runtime requests the filled
  link once, with no credentials, and survives a failed request; the preview doesn't request; Endcapt records an
  answer and a view, ignores junk, and the report shows the totals.
