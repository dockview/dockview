# End-to-end (cross-window) tests

Playwright tests that run dockview in a **real browser**. They exist for the
behaviour the jsdom unit tests cannot reach: anything spanning more than one
`document` — popout windows, cross-window focus routing, per-window listeners
and per-window live regions. (The unit-test `setupMockWindow` mock reuses the
main document, so a popout there is not a genuine second window.)

## Layout

- `fixtures/index.html` — loads the built UMD bundles, creates a
  `DockviewComponent` with `keyboardNavigation` enabled, and exposes a small
  `window.__dv` handle (`addPanel`, `popoutActiveGroup`, `groupCount`).
- `fixtures/popout.html` — the served target a popout window navigates to
  before dockview injects the group (avoids an `about:blank` 404).
- `fixtures/screenshot.html` — not a test fixture: the page
  `scripts/screenshot.mjs` drives for PR screenshots (see `AGENTS.md`).
- `fixtures/react.html` — the same for `dockview-react`. `globalSetup.ts`
  bundles its `react.tsx` before the tests, as React has no browser global.
- `tests/` — the specs.

## Drag backends

The fixture uses the library's default backend, HTML5 for a mouse, as an app
would. A spec that drags should run on both: import `test` from
`tests/dragModes.ts` and add the spec to `DRAG_SPECS` in
`playwright.config.ts`, so the `chromium-pointer` project runs it again on the
pointer backend. A spec about one backend names it with `?dnd=html5` or
`?dnd=pointer` instead. Grab a tab with `tabGrip`: the centre of a short tab is
its close button, which HTML5 does not drag from.

## Checking every painted frame

A check of the settled layout misses anything wrong for one frame. Wrap the
action in `expectPaintedInEveryFrame` (`tests/paintedFrames.ts`), which fails
if a frame is painted with a group empty or its panel out of place.

## Running

The fixtures load the UMD bundles from `dist/`, so build them first. The
`index.html` fixture pulls in `dockview` (which bundles `dockview-core`) and
`dockview-enterprise`; the `react.html` fixture needs `dockview-react`; the `vue.html` fixture additionally pulls in the
`dockview-vue` UMD bundle (produced by its `build:js`/vite target, not
`build:bundle`):

```bash
yarn nx run-many -t build:bundle -p dockview-core dockview dockview-enterprise dockview-react
yarn nx run dockview-vue:build:js   # the dockview-vue.umd.js the vue fixture loads
yarn playwright install chromium    # first time only
yarn test:e2e
```

The Playwright config starts a zero-dependency static server
(`python3 -m http.server 4321`) over the repo root; no extra tooling needed.

## Adding cross-window tests

Drive the layout through `window.__dv` (or add to it), capture the popout with
`context.waitForEvent('page')`, and assert against the popout `Page`. This is
the harness the popout focus / live-region work builds on.
