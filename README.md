# tutti listing filter

Chrome extension (Manifest V3) that hides listings on [tutti.ch](https://www.tutti.ch) that are cross-posted from other sites, so only native tutti listings remain. Two sources are supported, each with its own popup checkbox:

- **Ricardo** auctions, shown with an orange "auf Ricardo ↗" label next to the location/date line and a price block like "795.- Aktuelles Gebot / 980.- Sofortkauf".
- **homegate.ch** real estate, shown with the plain text ", auf homegate.ch" at the end of the location/date line.

<!-- TODO: screenshot -->

## Install

```sh
npm ci
npm run build
```

Then in Chrome:

1. Open `chrome://extensions`
2. Enable **Developer mode** (top right)
3. Click **Load unpacked** and select the `dist/` directory

To produce a shareable archive, run `npm run zip` — it writes `tutti-listing-filter.zip` with `manifest.json` at the archive root.

## How detection works

Detection is purely text- and link-based. It never uses tutti's CSS class names or `data-*` test ids (those are hashed and change on every deploy).

Sources live in the `SOURCES` list in `src/content/detect.ts`; adding one is a one-entry change:

| source | id | host | label names |
| --- | --- | --- | --- |
| ricardo.ch | `ricardo` | `ricardo.ch` | `ricardo`, `ricardo.ch` |
| homegate.ch | `homegate` | `homegate.ch` | `homegate`, `homegate.ch` |

A listing card is hidden when it contains a **marker** for a source:

- **Whole-element label**: an element whose whitespace-normalized text is exactly `<preposition> <name>`, with the preposition `auf` (de), `sur` (fr), `su` (it) or `on` (en). Case-insensitive, checked on the element's full `textContent` (so an icon `<svg>` in the same `<span>` does not matter), trailing arrow/icon characters (`↗ → ›`) are ignored.
- **Line-suffix label**: a short text node (at most ~120 characters) that *ends with* such a label, preceded by the start of the text or a separator (`,` `·` `|` `-` `–`), e.g. `Pregassona, 6963, Gestern 13:31, auf homegate.ch`. A mention in the middle of a sentence or at the end of a long description does not match.
- **Link**: an `<a>` whose `href` resolves to the source host or any subdomain. Only the parsed host is compared, so lookalikes such as `notricardo.ch`, `nothomegate.ch` or `homegate.ch.example.com` never match; lookalike label text such as `auf nothomegate.ch` does not match either.

The marker is mapped to its **card**: walking up from the marker, the first ancestor that contains a listing link (a link whose path contains `/vi/`, or a link to a source host) and whose parent looks like a results list (at least 3 children that each contain a listing link; ad/banner siblings without listing links are ignored). Safety guards ensure `html`, `body`, `main` or a whole list container can never be hidden; if nothing qualifies, nothing happens. The card gets `data-tlf-source="<id>"`; if it matches several sources, the first in `SOURCES` order wins.

tutti renders client-side and may reuse card nodes when you search again or change page. A `MutationObserver` on `<html>` (child list, text, and `href` changes; our own attribute writes are not watched, so there is no feedback loop) triggers a debounced (150 ms) **reconciling** scan of the whole page: new cross-posts are marked, changed sources updated, and marks are removed from cards that no longer contain a marker, so a native listing is never hidden by a stale mark.

Hiding is one CSS rule per source (`.tlf-hide-ricardo [data-tlf-source="ricardo"], .tlf-hide-homegate [data-tlf-source="homegate"] { display: none !important; }`), switched by a class on `<html>`. Toggling is instant and never rescans or reloads.

The content script runs on both `https://tutti.ch/*` and `https://www.tutti.ch/*`. Its popup message listener is registered first, so the popup gets an answer even if the scan fails. If the popup shows "Reload this tutti.ch tab to activate the filter", the tab was opened before the extension was installed or reloaded: reload the tab.

## Reporting a missed listing

If a Ricardo cross-post is not hidden (or a native listing is hidden by mistake):

1. Open DevTools on the card (right-click the card → **Inspect**).
2. Right-click the card's element in the DOM tree → **Copy → Copy outerHTML**.
3. Open a GitHub issue in this repository and paste the outerHTML together with the page URL.

The pasted HTML can be turned into a test fixture under `test/fixtures/` so the detection logic can be adjusted and verified against the real markup.

## Permissions and privacy

- `storage`: remembers your toggles (`chrome.storage.sync`): `enabled` hides Ricardo listings (key kept from 0.1.0) and `hideHomegate` hides homegate listings. Both default to on; only an explicit `false` turns one off.
- `host_permissions: https://tutti.ch/*, https://www.tutti.ch/*`: the content script only runs on tutti.ch. The popup reads the active tab's URL through this permission (no `tabs` permission).

The extension makes **no network requests**, collects no analytics or telemetry, and loads no remote code. Everything runs locally in your browser.

## Development

```sh
npm ci          # install dev dependencies
npm run build   # type-check (tsc --noEmit) + bundle to dist/ with esbuild
npm test        # vitest + jsdom unit tests against fixture HTML
npm run zip     # build + write tutti-listing-filter.zip
```

Layout: `src/content/detect.ts` holds the pure, unit-tested detection logic; `src/content/index.ts` wires up storage, the `MutationObserver`, CSS injection and messaging; `src/popup/` is the toolbar popup (two toggles + hidden-count). The listing-URL pattern and label texts live in exported constants at the top of `detect.ts` so they can be tweaked after live testing.

## Fixtures

`test/fixtures/results.html` is a small synthetic page. `test/fixtures/results-2026-12.html` is a real tutti results page ("garderobe"), captured on 2026-12-10 from the Swiss host sr-aya (tutti 403s other regions) with headless Chromium via Playwright (`document.documentElement.outerHTML` after the client-side render), then reduced to the results list and its ancestor chain, with scripts, styles, classes, inline styles, SVG contents and image sources stripped. Link `href`s and visible text are kept. Note that headless Chromium has been served pages without cross-post labels before (2026-12-04); the 2026-12-10 capture did contain one "auf Ricardo" card but no homegate card, so the homegate tests derive a card from the real one, clearly marked as reconstructed in the test.
