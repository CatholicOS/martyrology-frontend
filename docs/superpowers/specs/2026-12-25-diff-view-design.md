# Comparison: "Differences only" (issue #219)

## Intent

While two editions are compared, let the reader narrow the day to the eulogies that differ by ID: the ones one
edition prints on this day and the other prints on another day or not at all. The point is to see those IDs
quickly, without reading past every eulogy the two editions share.

## Goals

- A "Differences only" switch beside the comparison picker, shown only when a second edition is picked and both
  editions are aligned to canonical IDs (`meta.aligned !== false`).
- With it on, the spread shows only the one-sided rows whose gap note is `absent` or `elsewhere`, with the
  existing note in the empty column, and every eulogy's ID.
- A short "no differences" message when nothing is left.
- The state in the address (`?with=X&diff=1`): kept across day navigation (previous/next, the day pickers,
  Today, swipes, the arrow keys), swapping ⇄, changing either edition, reloading, sharing, and the trip to the
  notes and index views and back. Clearing the comparison (×) drops it.

## Non-goals

- A month or year list of the differences (would need an API endpoint).
- Any API change.

## Approach

One sensible way: a pure filter over the rows `buildRows` already gives, using `gapNote`, applied in `Spread`.
A server-side or API diff was ruled out by the issue (all data is on the client); hiding rows with CSS would
keep paired rows in the DOM and in the reading order.

## Design

- **Filter** (`lib/parallel.ts`): `diffRows(rows, placements, a, b, day)` returns the indices of the rows kept,
  or `null` while any one-sided row's note is still `pending`. Kept: eulogy rows with exactly one side whose
  note is `absent` or `elsewhere`. Not kept: paired rows; `moved` rows; one-sided rows whose note is null (a
  "twin": the other edition prints the same eulogy on the same day under another ID; the spread already shows
  nothing there); titulus and conclusio rows. Original indices are kept, since curators' notes and printed
  footnotes are placed by row index.
  - Found while reading the code: `moved` comes from the rows themselves (`counterpart`), so a `pending` row
    can only resolve to `absent`, `elsewhere` or a twin.
- **Spread**, with `diff` on and rows ready:
  - Top: each sheet's date heading and caption (the titulus without its rubrics).
  - While the filter is `null`: a short "Checking the other edition…" line, so the list does not jump.
  - Then the kept rows, numbered consecutively on the grid but rendered with their original row index.
  - Bottom: the printed footnotes and curators' notes of the eulogies shown; the conclusio text is not shown.
  - None kept: "Both editions print the same eulogies on this day."
  - IDs shown whatever the IDs switch says.
  - Unaligned editions are unchanged (independent pages, no diff).
- **Reader bar:** the switch next to the comparison picker; while it is on, the IDs switch is drawn on and
  disabled.
- **Address:** `dayPath(edition, day, with, diff)` adds `&diff=1` only with a `with`. The day route reads
  `diff=1` (dropped without `with`) and passes it to `Reader`, whose key includes it. `ReaderReturn` gains
  `diff`; `returnQuery`, `parseReturn` and `readerHref` carry it.
- **Labels:** `Reader.diffOnly`, `Reader.diffOnlyTitle`, `Reader.diffChecking`, `Reader.diffNone`, in all six
  locales.
- **Tests:** unit tests for `diffRows`; `dayPath` and reader-return round trips; a `Spread` test (kept rows,
  absent and elsewhere notes, the no-differences message, the checking state); a `Reader`/`ReaderBar` test (the
  switch's availability, `diff=1` kept on navigation and swap, dropped on ×).

## Left to the builder

Exact copy of the labels in each language, styling of the checking and no-differences lines (like the
existing `unaligned` notice), and test fixtures.
