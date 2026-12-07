# Hidden views in the gridview tree: findings and a plan

Written during the review of dockview/dockview pull requests 1810 and 1811.
Not part of the repository; a working document for the maintainer.

## 1. What the bugs have in common

A hidden view's state lives in two places, and nothing owns the rule that
ties them together:

- `ViewItem.cachedVisibleSize` (splitview): one number, meaningful only along
  the parent branch's axis and only at the parent's size when the view was
  hidden. Visible/hidden is derived from it being set or not.
- A branch is "hidden" when every child is hidden. That is derived, not
  stored, and until now it was only re-evaluated in `setChildVisible`.

Every operation that re-parents a node has to translate that one number into
the new parent's frame by hand: `addView` (same axis and orthogonal wrap),
`removeView` (flatten), `insertOrthogonalSplitviewAtRoot`/`flipNode`,
`cloneNode`/`normalize`, `maximizeView`, `deserialize`. Six sites, six
translations, and each bug so far is one site getting it wrong.

### Variations found

| # | Operation on or next to a hidden view | Before | Now |
|---|---|---|---|
| 1 | Orthogonal split (add above/below in a row) | new group 0 wide | PR 1810 |
| 2 | Remove the view beside it, flatten | space to first sibling, show squeezes a sibling | PR 1811 |
| 3 | Same-axis split (add right of it in a row, default `dropSizing`) | new group 0 wide, never recovers | fixed on this branch |
| 4 | Add a visible view into a branch whose views are all hidden | branch stays hidden, new view invisible | fixed on this branch |
| 5 | Remove the only visible view of a branch with 2+ hidden views | branch stays visible and empty | fixed on this branch |
| 6 | Orthogonal split of a hidden view inside a hidden branch | hidden view's new cached size is 0 (its `orthogonalSize` is 0 while the branch is hidden) | open; in 1810's code |
| 7 | Resize the container while a view is hidden, then show it | cached size is not rescaled; showing takes it all from the last sibling, down to 0 or its minimum | open; policy |

Reproductions for 6 and 7 are in the session transcript (probes P6 and P7);
all seven fail on master and 1 to 5 pass with 1810, 1811 and this branch.

## 2. What this branch changes

- `BranchNode` has one predicate, `hasVisibleChild()`, used by
  `setChildVisible`, `addChild` and `removeChild`. Adding a visible child to
  an all-hidden branch fires `visible: true`; removing the last visible child
  of a branch that keeps 2+ children fires `visible: false`. A branch left
  with one child is flattened by `Gridview.removeView`, and a `skipLayout`
  removal is one step of a move, so neither fires.
- `Splitview.addView` with `Sizing.Split(i)` on a hidden view splits the size
  the view keeps for when it is shown: the new view takes half now, the hidden
  view keeps the other half (`ViewItem.setCachedVisibleSize`).

## 3. Plan

Ordered so each step pays for itself and none changes documented behaviour
without an option.

### Step 1: an invariant checker and a randomised test (small, do first)

Add a test helper that walks the tree after every operation and asserts:

- a branch is hidden in its parent iff it has no visible child;
- every leaf visible along its whole path has size > 0 on both axes;
- per branch, visible child sizes sum to the splitview's layout size;
- every hidden leaf has a cached size > 0.

Then a randomised sequence test over add (same axis, orthogonal, split and
distribute sizing), remove, hide, show, flip, container resize, serialize and
deserialize, with `MockGridview`, seeded so failures replay. All seven
variations above violate one of these invariants, so this catches the class,
not the instance. Cost: one test file, no production change.

### Step 2: one re-parenting primitive

Today `Gridview.addView` and `removeView` each remove a node and re-add it,
computing `Sizing.Invisible(...)` themselves. Replace that with one method,
for example `BranchNode.adoptChild(node, index, { size, visible })`, that
adds the node at the size it would have when shown and, when `visible` is
false, hides it inside the splitview in the same call. That is the technique
1811 introduces, moved to the one place it belongs. Two details to get right
there and nowhere else:

- do not call `view.setVisible(false)` on a view that was already hidden
  (1811 currently fires a duplicate `onDidVisibilityChange` and several
  full-size layouts on hidden panels);
- apply the hide redistribution to the sizes before layout, so hidden panels
  are never laid out at a visible size.

`Gridview.addView`, `removeView`, `flipNode` and `cloneNode` then call it.
This closes variations 1, 2, 4 and 5 structurally.

### Step 3: keep a hidden leaf's size on both axes

Keep on `LeafNode` (or `ViewItem`) the width and height the view had when it
was hidden, scaled with its branch when the container resizes. A node moved
to a parent of the other orientation reads the extent it needs directly,
instead of 1810's "half the branch less the gap" or an `orthogonalSize` that
is 0 while an ancestor is hidden (variation 6). Serialization keeps `size`
as today and may add the cross extent for hidden leaves; old layouts still
load. Until then, 1810 can at least compute its half after the new branch is
laid out (`newParent.size`), which fixes 6 whenever the enclosing branch
becomes visible, as it now does.

### Step 4: make showing a view a policy, not a greedy grab

`distributeEmptySpace(index)` hands all space freed by hiding to the last
visible sibling and takes it all back from the last sibling on show, and
`layoutProportionally` never rescales cached sizes. That is why variation 7
squeezes a sibling to 0 (or to a group's 100px minimum in dockview). Two
independent changes, both behind options per the behaviour rule in
AGENTS.md, since the current semantics come from VS Code and may be relied
on:

- scale cached sizes in `layoutProportionally` / `rescaleViews`
  (`ViewItem.scale` already exists for this);
- on show, take the space proportionally from the visible siblings, or from
  the sibling that received it when the view was hidden.

## 4. Suggested order and size

1. Step 1 now, alongside merging 1810, 1811 and this branch (a day).
2. Step 4's rescaling, which is a contained splitview change (half a day).
3. Step 2, which deletes code in `gridview.ts` and removes the duplicate
   events 1811 introduces (one to two days with the fuzz test as the net).
4. Step 3 when a case needs it; variation 6 is the only one so far.
