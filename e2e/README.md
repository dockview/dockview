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
- `fixtures/a11y.html` — one fixed layout with every part of the chrome an
  accessibility check needs (see "Accessibility checks" below).
- `fixtures/popout.html` — the served target a popout window navigates to
  before dockview injects the group (avoids an `about:blank` 404).
- `fixtures/screenshot.html` — not a test fixture: the page
  `scripts/screenshot.mjs` drives for PR screenshots (see `AGENTS.md`).
- `tests/` — the specs.

## Running

The fixtures load the UMD bundles from `dist/`, so build them first. The
`index.html` fixture pulls in `dockview` (which bundles `dockview-core`) and
`dockview-enterprise`; the `vue.html` fixture additionally pulls in the
`dockview-vue` UMD bundle (produced by its `build:js`/vite target, not
`build:bundle`):

```bash
yarn nx run-many -t build:bundle -p dockview-core dockview dockview-enterprise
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

## Accessibility checks

`tests/a11y-axe.spec.ts` runs [axe](https://github.com/dequelabs/axe-core)
against WCAG 2.2 A and AA over `fixtures/a11y.html`, in the light and dark
themes, with and without `dockview-enterprise`. It also measures the contrast of
tab text itself, because axe can't decide it next to a pseudo-element.

What fails today is listed in `KNOWN_VIOLATIONS` and `KNOWN_LOW_CONTRAST`, as an
axe rule and the class of the element. Both are checked in each direction: a
violation that isn't listed fails the test, and so does an entry that has been
fixed. Another element with a listed rule and class is not noticed. When you fix
one, remove its entry. Don't add an entry to get a change through.
