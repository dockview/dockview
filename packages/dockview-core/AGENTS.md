# AGENTS.md - dockview-core

Framework-agnostic core layout engine with zero runtime dependencies. All other packages depend on this one.

## Source Structure

- `src/api/` - Public API interfaces for each component type
- `src/dockview/` - Main dockview component (panels, groups, tabs)
- `src/gridview/` - Grid layout strategy
- `src/splitview/` - Split layout strategy
- `src/paneview/` - Pane/accordion layout strategy
- `src/dnd/` - Drag and drop system
- `src/overlay/` - Overlay/floating group support
- `src/panel/` - Base panel abstractions
- `src/theme/` - Theme partials: the token registry, theme roots, each theme and the layout parts (see Theming below)

## Build

- `build:cjs` - Type declarations via `tsc` (`emitDeclarationOnly`, `tsconfig.json` → `dist/cjs/**/*.d.ts`). The runtime JS ships as the rolldown bundles (`build:bundle`), so this pass emits only the `.d.ts`.
- `build:css` - SCSS to CSS compilation (`node scripts/build-css.js`, using `sass-embedded`)
- `build` - `build:cjs` + `build:css`
- `build:bundle` - rolldown bundles: the CJS/ESM package entries (`dist/package`) and the UMD/CDN bundles (`rolldown -c rolldown.config.mjs`)
- `clean` - Remove `dist/`, `.build/`, `.rollup.cache/`

## Testing

- `test` - Jest with `@swc/jest`, jsdom environment (not type-checked at run time; types are checked in the build via `tsc`)
- `src/__tests__/gridview/gridview.fuzz.<n>.spec.ts` - Seeded random gridview operations checked against the tree invariants (`__test_utils__/gridviewFuzz.ts`), split across files so jest runs them in parallel. Replay a failing seed with `GRIDVIEW_FUZZ_SEED=<seed>`.
- `src/__tests__/gridview/gridview.sizingFuzz.<n>.spec.ts` - The same operations plus sash drags (across animation frames, released or cancelled, some cancelled after a container resize and compared with the resize alone) and sash double-clicks, checked against the sizing contracts in `__test_utils__/sizingContract.ts`. Replay with `GRIDVIEW_FUZZ_SEED=<seed>` too.
- `src/__tests__/dockview/dockview.sizingFuzz.<n>.spec.ts` - Seeded sizing operations through `DockviewComponent` (`__test_utils__/dockviewSizingFuzz.ts`): adds with `initialWidth` / `initialHeight`, `group.api.setSize`, and changes before the first layout or while laid out at 0x0, compared with a dock laid out from the start. Replay with `DOCKVIEW_SIZING_FUZZ_SEED=<seed>`.
- Config: `jest.config.ts` (project name: `dockview-core`)

## Config Files

- `tsconfig.json` - CJS build config
- `jest.config.ts` - Jest configuration
- `rolldown.config.mjs` - rolldown bundle configuration
- `scripts/build-css.js` - Compiles + concatenates SCSS to `dist/styles/dockview.css` (`sass-embedded`)

## Important Notes

- Must be built before all other packages (NX handles this via dependency graph)
- SCSS source files are compiled here; other packages copy the resulting CSS via `scripts/copy-css.js`

## Theming

Themes are `--dv-*` custom properties and nothing else; dockview's own stylesheets do all the rendering from them. Follow the rules below when touching theme or component styles; they keep app overrides working.

### Layout

- `src/theme.scss` is an index of partials. Its `@use` order is the cascade order. `dockview-base-colors` and `dockview-spaced` come after every theme, so either added next to a theme overrides it. `dockview-tabs-connected` comes after every other theme, so it overrides any theme it is added to, except Slate and Dark Rounded: they build on it and tune their own tabs, so they come after it and keep their values. A new theme goes before the parts, or after the part it builds on.
- `theme/_tokens.scss` is the token registry: the default of every derived token, as an expression of the five base tokens (`--dv-background-color`, `--dv-foreground-color`, `--dv-accent-color`, `--dv-spacing`, `--dv-border-radius`).
- `theme/_roots.scss` re-declares the registry at each theme root. `theme/themes/` holds each theme family with its spaced variant; `theme/parts/` holds the layout parts.
- Only partials (`_*.scss`) belong under `theme/`. The CSS build compiles every non-partial `.scss` under `src/` into `dockview.css`.

### Specificity rules

- **Theme and layout-part rules are a single class and declare only custom properties** (plus `color-scheme`). No descendant selectors, no element styling. An app overrides a theme with one class loaded after `dockview.css`; a heavier theme selector would beat it. `themeStylesheet.spec.ts` enforces this for `theme.scss`.
- **Defaults have zero specificity.** Registry declarations at theme roots stay inside `:where(...)`, so any theme class wins over them.
- **Component styles read tokens; they don't set theme tokens.** In component stylesheets (`dockview/*.scss`, `overlay/*.scss` and so on), read a token with `dv.ref('token-name')`, which expands the registry fallback chain. Declare a `--dv-*` value there only when it is scoped to that element (such as `--dv-transition-duration` on a drop target) or is a zero-specificity reset (`:where(...)`), never to restyle a theme's token. Don't key component rules off a theme class (`.dockview-theme-x .dv-tab { ... }`): add a token for what varies and let the theme set it. The guard test doesn't cover component stylesheets, so review has to catch this one.
- **Don't add weight under a theme class.** A rule in core that matches only inside a theme (or ties its specificity to one) can silently stop app overrides from applying.

### Theme roots

- A theme root is any element with a class starting `dockview-theme-`, and any dock's `.dv-shell` nested inside another dock, a popout or a themed wrapper. A top-level dock with an unprefixed custom theme class is deliberately not a root, so values an app sets on `:root` or a wrapper still reach it.
- The tests in `themeStylesheet.spec.ts` (`theme root selectors`) pin these cases. Change them together with the selector.

### Layout switches

- Private `--_dv-layout-*` variables are switches that tell a layout part about a theme or layout: the spaced and sheet layouts and themes set them on their own class, and `dockview-base-colors` and `dockview-tabs-connected` read them. A part never names a theme: no `.dockview-theme-x:where(.dockview-part)` rules, so removing a theme leaves nothing behind in the parts. Theme roots reset the switches to `initial` so they don't reach a nested dock; add a new switch to that reset.
- A theme must be reproducible from its public tokens: a `--dv-*` value in a theme may read a switch only with a fallback (`var(--_dv-layout-x, transparent)`), and a value it means as its own goes in the public token, with the switch set beside it. `themeStylesheet.spec.ts` enforces both rules.
- Tab margins are separate tokens by side relative to the content: `--dv-tab-margin-outer`, `--dv-tab-margin-inner` and `--dv-tab-margin-inline`, and the `--dv-vertical-tab-margin-*` trio for rails. Core mirrors outer and inner for a bottom header or a right rail, and the wrap rules subtract outer plus inner, so a wrapped row or column stays one strip tall. Set these rather than a margin shorthand: `--dv-tab-margin` still overrides them for apps that set it, but the wrap rules cannot read a shorthand.

### Adding or changing a token

1. Add its default to the registry in `theme/_tokens.scss`, and read it with `dv.ref(...)` where it is used.
2. Document it in `packages/docs/src/config/cssVariable.config.ts`. If the theme builder should edit it, add it to `packages/docs/src/components/themeBuilder/tokens.ts` (mark it `derived` when the registry derives it).
3. `themeReference.spec.ts` fails if the reference misses a public variable or lists one the stylesheet no longer has, or if the builder's tokens disagree with the registry. A variable dockview writes on single elements belongs in that test's `INTERNAL` list instead.

### Theme settings

- Settings that JavaScript reads (`gap`, `edgeGroupCollapsedSize`, the `dnd*` settings, `tabGroupIndicator`, `tabAnimation`) live on the `DockviewTheme` object, never in CSS. Read them through `themeSettings` on the component, or `themeSettingsOf(accessor.options.theme)` where only the options are at hand (test mocks often lack `themeSettings`), so the defaults and the Abyss fallback apply. Never read `options.theme?.<setting>` directly.
- Inline custom properties the dock writes from the theme object (`--dv-group-gap`, the deprecated `--dv-drag-over-border`) go through `themeStyleProperties()`, which applies them to the shell and to every popout window.

