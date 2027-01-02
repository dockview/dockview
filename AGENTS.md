# AGENTS.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Dockview is a zero-dependency layout manager supporting tabs, groups, grids and splitviews. It provides framework support for React, Vue, Angular, and JavaScript. The project is organized as an NX monorepo (package-based approach) with Yarn v1 workspaces.

See per-package `AGENTS.md` files under `packages/` for package-specific guidance.

## Development Commands

> **Use Yarn, not npm.** This repo is a **Yarn v1** workspaces monorepo. Install
> dependencies with `yarn install` (or just `yarn`) and run every script through
> `yarn <script>`. Do **not** run `npm install`/`npm ci`/`pnpm install` at the
> repo root — they ignore the workspace protocol and `yarn.lock`, and will
> corrupt the linked local packages. The `npm install dockview`/`dockview-react`
> lines elsewhere in this file are end-user consumer instructions for the
> published packages, not commands for developing in this repo.

### Build

-   `yarn build` - Build all publishable packages via NX (dockview-core, dockview, dockview-enterprise, dockview-vue, dockview-react, dockview-angular)
-   `yarn build:bundle` - Build the JS bundles of the same packages
-   `yarn clean` - Clean all packages
-   `npx nx run <package>:<script>` - Run a specific script for a single package (e.g. `npx nx run dockview-core:build`)

### Build Order

NX handles build ordering automatically via `dependsOn: ["^build"]`. The dependency chain is:

    dockview-core → dockview → dockview-react
    dockview-core → dockview → dockview-vue
    dockview-core → dockview → dockview-angular
    dockview-core → dockview → dockview-enterprise

### CSS Flow

-   `dockview-core` compiles SCSS to CSS with `sass-embedded` (`scripts/build-css.js`)
-   All other packages copy CSS from `dockview-core` using `scripts/copy-css.js`
    (`scripts/copy-css.cjs` in `dockview-vue`)

### Testing

-   `yarn test` - Run tests across all packages via NX (Jest, except `dockview-vue` which uses Vitest)
-   `yarn test:cov` - Run tests with coverage
-   CI runs the matrix tests (`*Matrix*.spec.ts`) and the fuzz tests (`*fuzz*.spec.ts`) in shards, apart from all the others. When a shard takes over about 3 minutes, split its slowest spec (like `eventReactionMatrix.1.spec.ts`), or add a shard to the job's list in `.github/workflows/main.yml`

### Linting & Formatting

-   `yarn lint` - Run Biome's linter across all packages via NX
-   `yarn lint:fix` - Run Biome's linter with automatic fixing
-   `yarn format` - Run Biome's formatter across all packages
-   `yarn format:check` - Check Biome formatting

> **Biome, not ESLint or Prettier.** Linting and formatting are both
> [Biome](https://biomejs.dev), configured in the root `biome.json` (4-space
> indent, single quotes, 80 columns). Running `npx prettier` reformats files
> to a different style, so always format through `yarn format` or
> `npx nx run <package>:format`.

### Generated Files

-   `yarn gen` - Regenerate `__generated__/`, the lists of what the packages
    export. Run it after adding, renaming or removing an export and commit the
    result: CI's `gen` check fails when the files are out of date

### Documentation

-   `yarn docs` - Generate TypeDoc documentation, writing the docs site's API
    reference to `packages/docs/src/generated/api.output.json`
-   **Build first.** Run `yarn build` before `yarn docs`: typedoc resolves
    cross-package types through each package's built `dist/cjs/*.d.ts`, so on an
    unbuilt tree the generator quietly degrades - references collapse to
    `unknown` / `any` and some declarations drop out of the reference entirely.

### Release

-   `yarn release` - NX release (fixed versioning, all packages share same version)
-   `yarn release:version` - Bump version
-   `yarn release:publish` - Publish to npm

## Architecture

### Monorepo Structure

-   **packages/dockview-core** - Internal core layout engine (TypeScript, framework-agnostic, zero dependencies). Not a documented install target — consumers use `dockview` or a framework binding.
-   **packages/dockview** - Canonical JavaScript package (`npm install dockview`). Batteries-included: re-exports the core API and registers the separable feature modules. No `react` peer dependency.
-   **packages/dockview-react** - Canonical React bindings package — what docs, READMEs, and examples point users at (`npm install dockview-react`). Holds the actual React source and depends on `dockview`.
-   **packages/dockview-vue** - Vue 3 bindings and components
-   **packages/dockview-angular** - Angular bindings and components
-   **packages/dockview-enterprise** - Commercial package (`npm install dockview-enterprise`). Re-exports `dockview` and adds the enterprise features and the licence check.
-   **packages/dockview-tauri-demo** - Private Tauri desktop shell hosting dockview. A testbed for host-environment behaviour (popouts in a native webview, native window isolation, cross-process layout sync); not published, and not built by CI.
-   **packages/docs** - Documentation website (Docusaurus v3)

### Key Components

#### Core Architecture (dockview-core)

-   **DockviewComponent** - Main container managing panels and groups
-   **DockviewGroupPanel** - Container for related panels with tabs
-   **DockviewPanel** - Individual content panels
-   **Gridview/Splitview/Paneview** - Different layout strategies
-   **API Layer** - Programmatic interfaces for each component type

#### Framework Integration

-   Framework-specific packages provide thin wrappers around core components
-   React package uses HOCs and hooks for component lifecycle management
-   Vue package provides Vue 3 composition API integration
-   All frameworks share the same core serialization/deserialization logic

#### Key Features

-   Drag and drop with customizable drop zones
-   Floating groups and popout windows
-   Edge groups (pinned to layout edges with collapse/expand)
-   Tab groups (colored chip-based visual tab organization)
-   Serialization/deserialization for state persistence
-   Theming system with CSS custom properties
-   Comprehensive API for programmatic control

### Build System

-   **NX** for monorepo orchestration (package-based, `useInferencePlugins: false`)
-   **Yarn v1** for package management and workspaces
-   **TypeScript** (`tsc`) for the `.d.ts` declarations; rolldown builds the JS bundles
-   **sass-embedded** for SCSS processing (dockview-core only)
-   **rolldown** for the package and UMD bundles (dockview-core, dockview, dockview-react, dockview-enterprise)
-   **Vite** for Vue package builds
-   **ng-packagr** for Angular Package Format builds

### Testing Strategy

-   Jest with `@swc/jest` for TypeScript (Vitest for `dockview-vue`)
-   Testing Library for React component testing
-   The random action tester (the `*.fuzz.*` specs) runs API methods in
    random sequences. Add an action for each new method that changes the
    layout. For the dockview, panel, group and tab group APIs a test fails
    when one is missing
-   Coverage reporting with SonarCloud integration
-   Each Jest package has its own jest.config.ts extending root configuration
-   Browser tests (`e2e/`) wait for the layout to settle before they scroll,
    measure or drag: poll for the expected state instead of sleeping for a
    fixed time. One that drags runs on both drag backends, and an action that
    could blank a panel for a frame is checked in every painted frame (see
    `e2e/README.md`)

### Code Quality

-   **Bug fixes must not change expected behaviour.** A fix corrects the
    defect and nothing else — it must not alter behaviours that are working as
    intended, even when a broader "improvement" is tempting and tests still
    pass. If the only way to fix a bug is to change a long-standing, relied-upon
    behaviour (e.g. the even size redistribution when a panel/group closes), do
    **not** silently change the default: stop and raise it with the maintainer,
    and prefer gating any behavioural change behind an opt-in option. Passing
    tests are necessary but not sufficient here — the absence of a test
    asserting the old behaviour is not permission to change it.
-   **Bug fixes must fix the cause, not patch the symptom.** Find why the bug
    happens and correct it where the responsibility lies, so every way of
    reaching it is fixed. A special case at the reported call site, a flag that
    works around the state, a timeout or a swallowed error is a patch. If the
    right fix is too large or too risky for the change, or you can't find a
    clean one, say so and raise it with the maintainer before settling for a
    patch.
-   Biome handles both linting and formatting; its configuration lives in the
    root `biome.json` and extends the recommended rules
-   Linting targets packages/\*/src/\*\*, tests included (excludes docs, `__mocks__` and dist)
-   Current rules focus on TypeScript best practices while allowing some flexibility
-   **Prefer a standard design pattern to a home-grown one.** Reuse what the
    codebase has first (`Emitter`, `AsapEvent`, `Transaction`,
    `RunOnceScheduler`, `CompositeDisposable`, `MutableDisposable`). Otherwise use a well-known pattern, name the class
    and its methods in that pattern's usual words, and say in its comment
    where it differs. Don't add a pattern where a plain function or field is
    enough. Flags and arrays that together track when work may run usually
    mean a pattern is missing.
-   **SonarCloud must introduce no new issues.** Every PR runs a SonarCloud
    analysis (the `sonar` check). A PR is not ready to merge while it reports
    any new issues, even if the Quality Gate still passes — treat "New issues:
    0" as the bar, not just a green gate. Before pushing, self-review the diff
    for the smells Sonar flags (redundant `?? {}` / `|| {}` in a spread,
    unused code, needless casts, cognitive-complexity spikes) and fix them in
    the same PR. If Sonar reports a new issue, fix it (or, if genuinely a false
    positive, mark it Won't Fix / Accepted in SonarCloud with a justification)
    before merging. Fetch the exact findings from
    `https://sonarcloud.io/api/issues/search?componentKeys=dockview_dockview&pullRequest=<PR>&issueStatuses=OPEN,CONFIRMED&resolved=false`
    rather than trusting the summary comment, which can lag a commit behind.

## Development Notes

### Working with Packages

-   Use NX commands for cross-package operations (`npx nx run-many -t <target>`)
-   Each package can be built independently via `npx nx run <package>:build`
-   Core package must be built before framework packages (NX handles this automatically)

### Adding New Features

-   Start with core package implementation
-   Add corresponding API methods in api/ directory
-   Create framework-specific wrappers as needed
-   Update TypeDoc documentation
-   Add tests in \_\_tests\_\_ directories
-   Run `yarn lint` to check code quality before committing

### State Management

-   Components use internal state with event-driven updates
-   Serialization provides snapshot-based state persistence
-   APIs provide reactive interfaces with event subscriptions

### Coding Conventions

-   When fixing a bug, write a failing test that reproduces it first, then make it pass.
-   Code comments describe the current state of the code, not its history. Don't reference the fix, PR, or what changed unless that context is critical to understanding the code as it stands.
-   Keep comments brief and concise.
-   The message of a new error starts with `dockview: `, e.g.
    `throw new Error('dockview: group not found')`. Leave existing messages as
    they are: tests and apps may match their text.
-   An object that a public API method takes or returns has a named, exported
    type, not one written inline in the signature. Reuse a type that already
    has the shape before adding one.

### Supported framework versions

The `peerDependencies` of each binding set the oldest supported version, as
`>=`. Don't set a maximum: it would stop people from installing Dockview the day
a new major of their framework comes out. The table in
`packages/docs/docs/overview/installation.mdx`, the root README and the
package's README and `AGENTS.md` repeat them, so change them together.

-   Raising a minimum is a breaking change: it needs a major release and an
    entry in the migration guide.
-   Don't use a framework API newer than the minimum without raising it.
-   When a new major of a framework comes out, run the app check below on it.

### Making and Reviewing Changes

-   **Revert-check every fix.** With the new test in place, revert the fix and
    see the test fail, then restore it. A test that passes either way covers a
    different branch from the fix.
-   **Fix the class of bug, not only the reported case.** Test the fix in every
    group location (grid, floating, popout, edge collapsed, peeking and pinned,
    maximised), lifecycle step and save/restore path the changed code can reach.
-   **Test combinations, not only cases.** A feature that interacts with
    group locations, maximise, edge groups or save and restore gets a
    table-driven test: each state against each operation, checking the same
    invariants in every cell.
-   **Run every package's tests.** `dockview-vue` runs on Vitest
    (`npx vitest run` in `packages/dockview-vue`), so
    `npx jest --selectProjects ...` doesn't run its specs.
-   **Check framework behaviour in a running app.** A change to
    `dockview-react`, `dockview-vue` or `dockview-angular`, or to when core
    creates, updates or disposes what they render, is checked in a real app as
    well as in unit tests: build and `npm pack` the changed packages, install
    them in an app made with the framework's own tool (`ng new`, Vite), build
    it for production and use it in a browser. Cover each kind of component
    the change reaches (panel, tab, watermark, header actions, tab group chip,
    drag ghost), first render, updates, panels added later, floating, popout,
    and save and restore. Run it on the minimum version and the newest release
    of the framework, and for Angular with and without zone.js. Say in the PR
    what was run and on which versions.
-   **When you move or reorder code** (a guard, an early return, a call, a
    listener), name what it enforced and check the new code still does on
    every path. Watch for calls that move below an early return or past a call
    that fires an event.
-   **One fix or feature per PR.** Keep refactors and simplifications in their
    own commits or PRs, after tests pin the behaviour they touch, and don't
    apply them while a PR is under review.
-   **Reviews follow `REVIEW.md`** at the repository root: what counts as an
    Important finding, the cases to check and when review is done.

### Screenshots for PR descriptions

`REVIEW.md` asks for inline before and after screenshots of any change to what
users see, taken at the PR's head. `scripts/screenshot.mjs` takes them in one
command.

1.  **Build each tree**: the branch, and master in a separate worktree (e.g.
    `git worktree add --detach ../dockview-master origin/master`, with
    `node_modules` symlinked from the main checkout). In each, run
    `yarn nx run-many -t build:bundle -p dockview-core dockview-enterprise`.
2.  **Write a setup module** that builds the layout: an ES module whose
    default export receives `(dock, dockview)` and may be async; an
    `options` export is merged into the constructor options. Its folder is
    served too, so it can import sibling files (shared helpers, say). See
    `scripts/screenshot.example.mjs`.
3.  **Run it** without `--base-url`:

        node scripts/screenshot.mjs --setup my-setup.mjs \
          --before ../dockview-master --after . \
          --themes abyss,light --out /tmp/shots --name edge-left

    It prints a checksum and size for each tree's `dockview-core.js` and
    warns if before and after are the same (a stale build or the wrong
    tree). Then it writes `<name>-<theme>-<before|after>.png` (2x) and prints
    a markdown table with a `BASE_URL` placeholder. The first column, Case,
    holds `--name` (and the theme when there are several), so tables from
    several runs can go under one header. `--help` lists every flag. It
    uses the repo's Playwright: run `yarn playwright install chromium` once,
    or set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to a Chromium binary.
4.  **Commit and push the PNGs** to an orphan branch
    `claude/<ticket>-screenshots`, under `<ticket>/`. Never commit them to
    the PR branch. From the branch's worktree, with `dv-162` as the ticket:

        git worktree add --detach ../dv-162-shots
        cd ../dv-162-shots
        git checkout --orphan claude/dv-162-screenshots
        git rm -rfq .
        mkdir dv-162 && cp /tmp/shots/*.png dv-162/
        echo "Screenshots for DV-162 PR descriptions." > README.md
        git add dv-162 README.md
        git commit -m "chore(DV-162): screenshots"
        git push -u origin claude/dv-162-screenshots
        git rev-parse HEAD
        cd - && git worktree remove ../dv-162-shots

    Removing a worktree whose `node_modules` is a symlink removes only the
    link, not the main checkout's packages.
5.  **Fill in the image URLs** with the SHA that `git rev-parse` printed:
    replace `BASE_URL` in the table with
    `https://raw.githubusercontent.com/dockview/dockview/<sha>/dv-162`, or
    re-run step 3 with that as `--base-url`.

Take one shot per theme, edge and position the change affects.

> **The worktree trap.** In a worktree, `packages/dockview`'s bundle takes
> `dockview-core` from the main checkout through the `node_modules` symlink,
> so a "branch" shot built from it silently shows other code. The page
> (`e2e/fixtures/screenshot.html`) avoids this by loading each tree's own
> `dockview-core` bundle.

### Public Documentation

-   **Refrain from mentioning `dockview-core` in public-facing documentation.** It is
    an internal module, not a supported install target. This covers the root README,
    the docs site, blog posts, release notes, and the published package READMEs.
-   Point consumers at `dockview` or a framework binding (`dockview-react`,
    `dockview-vue`, `dockview-angular`) instead. Where a dependency graph or build
    order would otherwise name it, describe the chain from `dockview` onwards.
-   Only refer to `dockview-core` where its internal nature is itself the point (for
    example, contributor-facing notes in this file), and say that it is internal when
    you do.
-   **The module system is an internal concept — don't mention it in public-facing
    documentation.** Avoid "modules", "feature modules" and `registerModules` in the
    surfaces listed above. Describe what the user gets and what they do ("importing
    the package enables the enterprise features"), not how registration works
    internally. Angular's `DockviewAngularModule` is an unrelated Angular NgModule
    and is fine to name.
-   **Don't enumerate the enterprise features** in READMEs or package docs. The
    canonical list lives on <https://dockview.dev/enterprise>; link to it instead.
    An inline list duplicates that page and drifts out of date as the feature set
    changes.
-   **Don't document the unlicensed behaviour.** Public docs should not say that
    dockview keeps working without a valid licence key, or describe the watermark.
    State that enterprise features are governed by a licence key and link to the
    enterprise page; don't present the key as optional.

## Linear issue workflow

When the work maps to a Linear issue (the user names an issue identifier such as
`ABC-123`, or the task/branch references one), keep the issue's state in sync via
the Linear MCP tools. Linear's native GitHub integration is the source of truth
for status transitions; these steps make Claude's updates align with it and cover
the in-session gaps.

1.  **Starting work** — set the issue to **In Progress** (the Linear MCP
    server's tool for updating an issue) before making changes. Skip if it's already
    In Progress / Done.
2.  **Opening a PR — link the issue(s).** How to link depends on how many
    issues the PR resolves:
    -   **Exactly one issue** — put the identifier in the **branch name** and
        the **PR title** (e.g. branch `matthew/dv-52-maximum-width`, title
        `fix(DV-52): maximumWidth axis swap`). Prefer the branch name Linear
        generates for the issue ("Copy git branch name") so linking is
        automatic on push. If the branch name can't carry the identifier — most
        often an agent branch assigned as `claude/...`, which Linear does not
        auto-link — fall back to a `Fixes <ID>` magic word in the description.
    -   **More than one issue** — a branch name/title can only carry one
        identifier, so instead add a Linear magic word for **every** issue in
        the PR **description**, one per line: `Fixes <ID>` / `Closes <ID>`
        (e.g. `Fixes ABC-123`).

    Magic words (`Fixes` / `Closes` / `Resolves`) are what auto-complete the
    issue on merge; a bare identifier in the title/branch links the PR but
    relies on the integration's PR-merged→Done status mapping to close it. When
    in doubt, include the magic word.
3.  **On merge** — when a watched PR merges (the merge webhook arrives during a
    session), set each resolved issue to **Done** (the same tool) as a backup in case the native integration's status
    mapping isn't configured. Idempotent — skip if already Done.

Do not change Linear state for issues the user hasn't asked you to work on, and
don't reopen or duplicate issues.
