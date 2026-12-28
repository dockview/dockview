# REVIEW.md

How to review a change to dockview. Project rules (code style, comments, docs,
theming) live in `AGENTS.md` and each package's `AGENTS.md`; a break of one of
those is a finding too.

## What dockview is

Dockview is a layout manager that applications build their whole interface on.
Panels live in groups, and groups live in one of several places: the main grid,
floating windows, popout browser windows, edge groups, or a maximised view. The
layout can be saved and restored, and apps drive it through an API and react to
it through events, from React, Vue, Angular or plain JavaScript. Apps run for
hours and open and close panels constantly.

## What a review protects

1. **A consistent layout.** After every operation, in every place a group can
   be, the model, the DOM and the events agree. Nothing is left half moved,
   shown when it should be hidden, or attached to the wrong window.
2. **The contract with apps.** The API, options, events (which fire, how
   often, in what order and with what state visible), CSS classes and
   variables, and the saved layout format are what apps build on. A change to
   any of them is deliberate, documented and tested, never a side effect.
3. **Clean lifecycles.** Every listener, timer, observer and renderer a change
   creates is disposed, and an operation that fails part way leaves nothing
   behind.
4. **Saved layouts.** A layout saved before the change still loads, and saving
   then restoring gives back the same layout, including through undo and redo.
5. **Every host.** The change works in every framework binding and in popout
   windows, which have their own `window` and `document`.
6. **Work the app pays for.** Renderers do real work when laid out, so a
   change doesn't add layout passes or lay content out at a wrong size on the
   way to the right one.
7. **Tests that mean something.** Each test fails without the code it covers.

## Where bugs hide in this codebase

Most bugs that reach review are not in the changed lines. Look for them here.

### Code the change moves or removes

For every line deleted, moved or reordered (a guard, an early return, a call,
a listener, a disposal, the order of two statements), name what it enforced
and find where the new code still enforces it, on every path. Typical traps:

- A call moved below an early return such as `if (event.defaultPrevented)
  return;`, so it no longer runs when the early return is taken.
- A call moved into a callback or a guarded helper that doesn't run on every
  path the old code did.
- A statement moved past a call that fires an event, so listeners see a
  different state.

### Listeners outside the change

Find every subscriber to an event the change fires, stops firing or fires in a
new order, and every guard that reads state the change moved. In
`DockviewComponent`, adding or removing a grid group fires the grid's
`onDidAdd` and `onDidRemove` even inside `movingLock`, which only suppresses
the public group events; services such as the empty-grid watermark listen to
those and read the group's `location` at that moment.

### What the code it calls also does

Existing code the change calls can do more than its name says, and those side
effects reach the change. Activating a group in another location ends a
maximise (`doSetGroupAndPanelActive`), and so does any change to the grid's
tree (adding, removing, moving or hiding a group, or changing the
orientation), except a group a blocked popout returns behind it. Moving a panel out of a group opens the group's next panel. Follow the
calls the change makes, or makes newly reachable, far enough to see these.

### Work that runs later

When the change defers work (a microtask, a timer, an event deferred until an
operation ends, a popout window loading), check what else can run before it:
another operation, a dispose, the same work requested again. Check that it
still applies when it runs, and that the tests wait for it instead of passing
before it happens.

### Paths the tests don't run

Check the change against each of these it can reach, and list what you
checked:

- **Where the group is:** grid, floating, popout, edge (collapsed, peeking,
  pinned), maximised. `instanceof` fails for a popout's document and events
  and for elements a framework creates there: check `nodeType` or
  `event.type`. A peeking edge group shows its active panel while
  `group.api.isVisible` is false.
- **How its header is laid out:** top, bottom, left and right; one strip,
  wrapped tabs and a separate pinned row; a spaced theme as well as the
  default. Tabs in a collapsed tab group or the separate pinned row are in the
  tab list but not shown, so code that counts, measures or focuses tabs leaves
  them out.
- **What is happening to it:** add, move between groups and places, remove,
  dispose, and failure part way (a renderer or `init` that throws). Panel
  location events are deferred until an enclosing operation ends, which for a
  popout is when its window has loaded.
- **Save and restore:** `toJSON` and `fromJSON`, and `fromJSON` with
  `reuseExistingPanels`, which undo and redo use and which stages reused
  panels in temporary groups.
- **What reports it:** a change to anything `toJSON` returns fires
  `onDidLayoutChange`. If it doesn't, an app that saves on the event loses the
  change, and undoing a later step reverts it. `geometry` and `structure` make
  an undo step; the other reasons don't.
- **When it can't be done:** a move or resize that isn't possible throws
  before it changes anything, with an error that says why.

Check these together, not only one at a time: the change in each state its
code can be in (maximised, peeking, popped out) through each operation that
can reach it (undo and redo, `fromJSON`, moving a group). Most bugs that
survive review here sit where two of these meet. Where a feature has many
such combinations, ask for one table-driven test that checks the same
invariants in every cell rather than one test per case.

These tables exist. A change that adds to one of their axes (a place for a
group, a kind of move, an action, a header arrangement, a renderer) adds it to
the table, and a bug in a combination they leave out adds the row that would
have caught it:

- `moveMatrix.spec.ts`: each kind of move, from and to every place and side.
- `layoutChangeMatrix.spec.ts` and `layoutRoundTripMatrix.spec.ts`: each layout
  change in every place fires the event, is restored, and is undone alone.
- `floatingSetSize.spec.ts`: `setSize` in each floating arrangement.
- `header-layout.spec.ts` (e2e): each header arrangement, position and theme.
- `visibilityMatrix.spec.ts`, `lazyRenderingMatrix.spec.ts` and
  `edgeAutoHideMatrix.spec.ts`: what is shown, rendered and peeked.

Mark a cell that fails for a known bug with `test.failing`, so that the fix has
to take the mark off. jsdom has no layout, no `ResizeObserver` and one window: a
rule about sizes, focus or popouts needs its cells in e2e.

A fix should hold for its whole class of bug across these, not only for the
case that was reported.

## Findings

- **Important:** a bug the change adds or makes reachable, a test that can't
  fail for what it claims or runs a different branch from the code it covers,
  or a change to the contract with apps that isn't documented. Give a file and
  line, and either a failing test or an exact trace from a concrete scenario.
  Without that, report it as a Nit and say what would confirm it.
- **Pre-existing:** a bug the change didn't introduce or make reachable.
- **Nit:** everything else. Report at most five, the most useful first.

Put refactor and simplification ideas in a short "after merge" list, not in
findings: applying them while a change is under review can drop behaviour that
no test pins.

Read the code before the PR description, then check that the description
matches it: every change to the contract with apps is described, and nothing
is described that isn't in the code. A change to what users see (styles,
themes, layout, or the DOM a theme targets) has screenshots of it inline in
the description, before and after or one per case it changes (each theme,
edge or position it affects), taken at the PR's head. Missing or out of date
screenshots are a description finding. To take them, see "Screenshots for PR
descriptions" in `AGENTS.md`.

## Do not report

- Formatting and lint: Biome runs in CI.
- Files under `__generated__/`: the `gen` check verifies them.
- `packages/docs/src/generated/api.output.json`, which is generated.
- SonarCloud smells, unless they hide a bug: the `sonar` check reports them.

## When review is done

Code added during review, whether a fix or a behaviour the maintainer asked
for, gets the same checks as the rest of the change: its own interactions,
not only the finding it answers. A reviewer who hasn't seen earlier rounds
reads the whole change, not only the commits since the last round. Review is done when that round finds nothing
Important.
