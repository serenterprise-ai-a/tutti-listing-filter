# tutti listing filter

Chrome extension (Manifest V3) that hides listings on [tutti.ch](https://www.tutti.ch) that are cross-posted Ricardo auctions, so only native tutti listings remain. On tutti result pages those cards carry an orange "auf Ricardo ↗" label next to the location/date line and a price block like "795.- Aktuelles Gebot / 980.- Sofortkauf" — this extension detects and hides them.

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

A listing card is hidden when it contains a **Ricardo marker**:

- an element whose whitespace-normalized text is exactly `auf Ricardo` (de), `sur Ricardo` (fr), `su Ricardo` (it) or `on Ricardo` (en) — checked case-insensitively on the element's full `textContent`, so the icon `<svg>` sitting in the same `<span>` doesn't matter; or
- an `<a>` whose `href` resolves to the host `ricardo.ch` or any `*.ricardo.ch` subdomain. Matching is done on the parsed host only, so lookalikes such as `notricardo.ch` or `ricardo.ch.example.com` never match.

The marker is then mapped to its **card**: walking up from the marker, the first ancestor that contains a listing link (a link whose path contains `/vi/`, or a ricardo.ch link — a Ricardo card may link out to Ricardo instead of to a tutti detail page) and whose parent looks like a results list (at least 3 children that each contain a listing link; ad/banner siblings without listing links are ignored). Safety guards ensure `html`, `body`, `main` or a whole list container can never be hidden — if nothing qualifies, nothing happens.

Dynamically loaded cards (infinite scroll, SPA navigation) are caught by a `MutationObserver` that re-scans only the added subtrees, debounced.

The hide/show toggle is a single CSS class on `<html>` gating one rule (`.tlf-enabled .tlf-hidden { display: none !important; }`), so toggling is instant and never requires a re-scan or reload.

## Reporting a missed listing

If a Ricardo cross-post is not hidden (or a native listing is hidden by mistake):

1. Open DevTools on the card (right-click the card → **Inspect**).
2. Right-click the card's element in the DOM tree → **Copy → Copy outerHTML**.
3. Open a GitHub issue in this repository and paste the outerHTML together with the page URL.

The pasted HTML can be turned into a test fixture under `test/fixtures/` so the detection logic can be adjusted and verified against the real markup.

## Permissions and privacy

- `storage` — remembers your on/off toggle (`chrome.storage.sync`, key `enabled`, default on).
- `host_permissions: https://www.tutti.ch/*` — the content script only runs on tutti.ch.

The extension makes **no network requests**, collects no analytics or telemetry, and loads no remote code. Everything runs locally in your browser.

## Development

```sh
npm ci          # install dev dependencies
npm run build   # type-check (tsc --noEmit) + bundle to dist/ with esbuild
npm test        # vitest + jsdom unit tests against fixture HTML
npm run zip     # build + write tutti-listing-filter.zip
```

Layout: `src/content/detect.ts` holds the pure, unit-tested detection logic; `src/content/index.ts` wires up storage, the `MutationObserver`, CSS injection and messaging; `src/popup/` is the toolbar popup (toggle + hidden-count). The listing-URL pattern and label texts live in exported constants at the top of `detect.ts` so they can be tweaked after live testing.
