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
   shown when it should be hidden, or attached to the wrong window. Minimum
   and maximum sizes still hold: adding, removing, hiding or splitting a panel
   can change the limits of everything around it.
2. **The contract with apps.** The API, options, events (which fire, how
   often, in what order and with what state visible), CSS classes and
   variables, and the saved layout format are what apps build on. A change to
   any of them is deliberate, documented and tested, never a side effect.
   Objects that public API methods take or return have named, exported types.
   Whenever what `toJSON()` returns changes, `onDidLayoutChange` fires, and
   only once the change is complete.
3. **Clean lifecycles.** Every listener, timer, observer and renderer a change
   creates is disposed, and an operation that fails part way leaves nothing
   behind.
4. **Saved layouts.** A layout saved before the change still loads, and saving
   then restoring gives back the same layout, including through undo and redo:
   the same sizes, active panels and visibility, even when it is saved straight
   after a change. Undo reverts only its own step, so settings changed since
   then stay as they are.
5. **Every host.** The change works in every framework binding, on every
   framework version it supports, and in popout windows, which have their own
   `window` and `document`.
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

### State kept in two places

A copy of state that the browser or another object owns goes stale when the
owner changes it: a stored scroll offset is wrong as soon as the browser clamps
or scrolls the element itself. Read the value from its owner. Where a copy is
unavoidable, check that every way the original can change updates it.

### Paths the tests don't run

Check the change against each of these it can reach, and list what you
checked:

- **Where the group is:** grid, floating, popout, edge (collapsed, peeking,
  pinned), maximised. `instanceof` fails for a popout's nodes. A peeking edge
  group shows its active panel while `group.api.isVisible` is false.
- **What is happening to it:** add, move between groups and places, remove,
  dispose, and failure part way (a renderer or `init` that throws). Panel
  location events are deferred until an enclosing operation ends, which for a
  popout is when its window has loaded.
- **How a drag ends:** a drop, Escape, the browser cancelling the pointer, or
  what is being dragged going away. Both drag backends end it the same way.
- **Save and restore:** `toJSON` and `fromJSON`, and `fromJSON` with
  `reuseExistingPanels`, which undo and redo use and which stages reused
  panels in temporary groups.
- **Options changed later:** `updateOptions` reaches what is already open
  (tabs, groups, floating windows and popouts), not only what is created
  afterwards.

Check these together, not only one at a time: the change in each state its
code can be in (maximised, peeking, popped out) through each operation that
can reach it (undo and redo, `fromJSON`, moving a group). Most bugs that
survive review here sit where two of these meet. Where a feature has many
such combinations, ask for one table-driven test that checks the same
invariants in every cell rather than one test per case.

The tables below exist. A change that adds to one of their axes (a place for a
group, a kind of move, an operation, an option, a header arrangement) adds it
to the table, and a fix for a combination they leave out adds the case that
would have caught it:

- `moveMatrix.spec.ts`: each kind of move, from and to every place.
- `moveActivationMatrix.spec.ts`: what is active after each move made with
  `skipSetActive`.
- `relocationEventMatrix.spec.ts`: the events each way of moving a panel
  reports.
- `layoutChangeMatrix.spec.ts`, `viewLayoutChangeMatrix.spec.ts` and
  `layoutRoundTripMatrix.spec.ts`: each layout change fires the event, is
  restored, and is undone alone.
- `eventReactionMatrix.<n>.spec.ts` (enterprise): a listener that changes the
  layout inside each event of each operation. A new operation or event goes in
  `eventReactions.ts`.
- `popoutCloseActivationMatrix.spec.ts`: what is active after a popout window
  closes.
- `floatingSetSize.spec.ts`: `setSize` in each floating arrangement.
- `runtimeOptionsMatrix.spec.ts`: each option changed after panels are open.
- `dragSourceRemoved.spec.ts`: what is being dragged is closed, moved or
  replaced before the drop.
- `visibilityMatrix.spec.ts`, `lazyRenderingMatrix.spec.ts` and
  `edgeAutoHideMatrix.spec.ts`: what is shown, rendered and peeked.
- `header-layout.spec.ts` (e2e): each header arrangement, position and theme.
- `tab-overflow-dropdown.spec.ts` (e2e): the hidden tab count after each change
  that moves tabs along the strip.

Mark a case that fails for a known bug with `test.failing`, so that the fix has
to take the mark off. jsdom has no layout and no `ResizeObserver`: a rule about
measured sizes or real popout windows needs its cases in e2e.

A fix should hold for its whole class of bug across these, not only for the
case that was reported.

### Fixes that patch the symptom

Ask why the bug could happen, and whether the change removes that reason. A
fix that adds a special case where the bug was seen, a flag to work around bad
state, a timeout or a swallowed error leaves the cause in place, and it comes
back by another route. Say where the fix belongs instead. If the author
explains why a patch is the best that can be done now, it is not a finding.

### Home-grown versions of a standard pattern

Flags, depth counters and arrays that together track when work may run are
often a well-known pattern written by hand, with its edge cases missed: a
listener that throws, a nested call, a dispose part way. Look for an existing
class that does the job, or a standard pattern that names it, and check that a
class named after a pattern behaves as the name promises or says where it
doesn't. A pattern that adds more than the plain code it replaces is a finding
too.

### Framework behaviour that unit tests don't show

A framework's test tools can hide a bug that every real app has. They run
change detection for the test, load zone.js, or render outside a production
build. For a change to a binding, or to when core creates, updates or disposes
what a binding renders, check that the PR says which real apps it was run in
and on which framework versions (see "Making and Reviewing Changes" in
`AGENTS.md`). If it doesn't, that is an Important finding.

### Guards that only some callers reach

The same action often has several ways in: the dockview, group and panel APIs,
a drag, a menu, a keyboard shortcut. A guard (a check that refuses, ignores or
limits the action) in one of them leaves the others open. Put it in the shared
code they all end in, and test it through every call that reaches it.

Test a guard with a real component, not a mock. A mocked group or accessor
returns what the test tells it to, so the test passes even when the real one
never gets into that state or the call goes round the guard.

## Findings

- **Important:** a bug the change adds or makes reachable, a bug fix that
  leaves the cause in place without saying so, a test that can't fail for what
  it claims or runs a different branch from the code it covers, or a change to
  the contract with apps that isn't documented. Give a file and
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
- Individual SonarCloud smells, unless they hide a bug: the `sonar` check
  reports them. That any are open is reported once, see below.

## When review is done

Code added during review, whether a fix or a behaviour the maintainer asked
for, gets the same checks as the rest of the change: its own interactions,
not only the finding it answers. A reviewer who hasn't seen earlier rounds
reads the whole change, not only the commits since the last round.

Review is done when that round finds nothing Important and SonarCloud lists no
open issues for the PR. A green `sonar` check or a passed Quality Gate doesn't
show that: both pass with issues open, so read the list itself, using the query
in `AGENTS.md`. An open issue of any severity is Important until it is fixed,
or accepted in SonarCloud with a reason.
