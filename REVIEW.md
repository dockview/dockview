# REVIEW.md

Instructions for reviewing a change to dockview. Project rules (code style,
comments, docs, theming, error messages) live in `AGENTS.md` and each
package's `AGENTS.md`; a break of one of those is a finding too.

Most bugs that reach review in this codebase are not in the changed lines. They
are in code the change reorders, in listeners elsewhere that react to what it
changed, and in the group locations and lifecycle paths its tests don't run.
Review for those first.

## What Important means here

Report as **Important** only with evidence: a file and line, and either a test
that fails on the change or an exact trace of calls and values from a concrete
scenario. A suspicion you can't back that way is a Nit that says what would
confirm it.

Important covers:

- A behaviour bug the change adds or re-exposes, including on a path the
  change's own tests don't exercise.
- A test gap: a test that can't fail for what its name claims, a test that
  runs a different branch from the code it is meant to cover, or a behaviour
  the change adds that no test would catch being removed.
- A public API change the PR description doesn't list (a new export, or a new
  public member of an exported class or interface, including one marked
  `@internal`, since the build doesn't strip them), or a behaviour change with
  no migration note.

A bug that exists before the change is **Pre-existing**, unless the change
makes it reachable in a new way.

## Always check

### Removed and moved code

For every line the change deletes, moves or reorders (a guard, an early
return, a call, a listener, a disposal, the order of two statements), name the
behaviour it enforced and find where the new code still enforces it, on every
path the old code covered. Look hardest at:

- A call that moved below an early return such as `if (event.defaultPrevented)
  return;`, so it no longer runs when the early return is taken.
- A call that moved into a callback, a listener or a guarded helper that may
  not run on every path the old code did.
- A statement that moved past a call that fires an event, so listeners see a
  different state. In `DockviewComponent`, `doAddGroup` and `doRemoveGroup`
  fire the grid's `onDidAdd` and `onDidRemove` even inside `movingLock`, which
  only suppresses the public `onDidAddGroup`, `onDidRemoveGroup` and
  `onDidActiveGroupChange`. The empty-grid watermark and other services listen
  to the grid events and read the group's `location` at that moment.

### Every case the change can reach

List which of these you checked, and say why any don't apply:

- **Group locations:** grid, floating, popout, edge (collapsed, peeking,
  pinned), maximised. A popout has its own `window` and `document`, so
  `instanceof` checks fail for its nodes and document-level listeners must
  follow the panel's document. A peeking edge group shows its active panel
  while `group.api.isVisible` is false.
- **Lifecycle:** add, move between groups and between locations, remove,
  dispose, and a failure part way through (a renderer or `init` that throws).
  Moves run under `movingLock`; panel location events are deferred until an
  enclosing mutation ends, which for a popout is when its window has loaded.
- **Save and restore:** `toJSON` / `fromJSON`, `fromJSON` with
  `reuseExistingPanels` (undo and redo use it, and it stages reused panels in
  temporary groups), and a restore that throws part way.
- **Code outside the change:** every subscriber to an event the change fires,
  stops firing, or fires in a new order (the watermark, layout history, the
  edge group, floating group and popout services, the enterprise services,
  framework renderers), and every guard that reads state the change moved.

### Tests

- Each new test fails without the code it covers. Trace that it runs the
  branch the fix is on, not a neighbouring one.
- A fix is tested for its class of bug across the cases above, not only for
  the scenario that was reported.
- A test that pins behaviour another feature relies on isn't weakened to make
  the change pass.

### PR description

Read the code before the description, then check the description against the
code:

- **Public API** lists every exported or public change in the diff and
  nothing that isn't in it.
- **Migration (v9)** has a note for every behaviour change, described against
  `master`.

## Cap the nits

Report at most five Nits, the most useful first. Put refactor and
simplification ideas in a short "after merge" list rather than as findings:
applying them while a PR is under review can drop behaviour that no test pins.

## Do not report

- Formatting and lint: Biome runs in CI.
- Files under `__generated__/`: the `gen` check verifies them.
- `packages/docs/src/generated/api.output.json`, which is generated.
- New SonarCloud smells, unless they hide a bug: the `sonar` check reports
  them.

## When review is done

A reviewer who hasn't seen earlier rounds reads the whole change, not only
the commits since the last round. Review is done when that round finds no
Important issue.
