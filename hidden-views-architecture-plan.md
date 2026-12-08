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
| 6 | Orthogonal split of a hidden view inside a hidden branch | hidden view's new cached size is 0 (its `orthogonalSize` is 0 while the branch is hidden) | fixed on this branch |
| 7 | Resize the container while a view is hidden, then show it | cached size is not rescaled; showing takes it all from the last sibling, down to 0 or its minimum | rescaling fixed on this branch (4a); sharing the room out is behind `visibilityDistribution: 'proportional'` (4b) |
| 8 | Remove the view beside a hidden one when their branch is itself hidden | the hidden view moved up at size 0 (the branch's `orthogonalSize`), then squeezed to 0 by the size restore | fixed on this branch |
| 9 | Remove a view so that a hidden branch becomes the root | the new root kept the size it had as a hidden child, 0, and was never laid out | fixed on this branch |
| 10 | Split a view, or a hidden view, that is 1px wide | half of 1 is 0: a visible view at 0, or a hidden one with nothing to come back to | fixed on this branch |
| 11 | Scale a hidden view's kept size (flip, deserialize) when it is tiny | rounding to 0 | fixed on this branch |
| 12 | Split inside a branch squeezed to its minimum | the split raises the branch's minimum, but no ancestor is laid out again, so the branch is left smaller than its children and their gap need | fixed on this branch |

Variations 8 to 12 were found by the randomised test of step 1 (below) in
its first hour; each is now a deterministic test. 7 without proportional
layout, and 12, are pinned as expected failures in
`gridview.invariants.spec.ts`. Both are the squeeze family: cached sizes
that outlive the layout they were measured in, and a redistribution that
takes everything from one sibling.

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
- Under proportional layout (the default), a hidden view's kept size follows
  the container (step 4a). `saveProportions` records a hidden view's share of
  the content beside the shown views' proportions, and `layoutProportionally`
  sets the kept size from that share on every layout, rounded on the extent
  it would persist with, so that a layout saved under one gap loads the same
  under another and repeated small resizes do not round it away. Without
  proportional layout nothing changes: the shown views are not rescaled
  there either. One gap fixture's `shown` and `resized` stages were
  re-recorded: its saved extents fall short of the grid width, so loading
  scales the shown views and now scales the hidden one with them.
- A branch asks its parent for room when a child change leaves it needing
  more than it has on either axis (variation 12). `BranchNode` fires its
  `onDidChange` after `addChild`, `replaceChildWith` and showing a child when its
  minimum along the parent's axis exceeds its extent there, or its own
  splitview's minimum exceeds its length. The parent's splitview clamps the
  branch to that minimum and lays the siblings out around it, and each
  ancestor does the same in turn, which is how VS Code's gridview behaves on
  every children change. A branch that fits is left alone, so nothing else
  changes; a branch without room on an axis is hidden, or not laid out yet,
  and is left alone too.

## 3. Plan

Ordered so each step pays for itself and none changes documented behaviour
without an option.

### Step 1: an invariant checker and a randomised test (done on this branch)

`__test_utils__/gridviewInvariants.ts` walks the live tree and asserts:

- a branch is hidden in its parent iff it has no visible child;
- every leaf visible along its whole path has size on both axes, and at
  least its minimum;
- per branch, visible child sizes sum to the splitview's layout size;
- every hidden leaf has a cached size > 0;
- a serialize, deserialize, serialize round trip reproduces the tree.

`gridview.invariants.spec.ts` runs the twelve scenarios above against it and
then 400 seeded sequences of 40 random operations (add on either axis with
split, distribute and fixed sizing, remove, hide, show, flip, resize,
maximize). Views there keep a 1px minimum, so the squeeze policy shows up as
"at minimum", not as "no size". Every invariant, the round trip through
`serialize`/`deserialize` included, is checked after every operation. A
failure prints the seed, the operations and the tree before and after;
`GRIDVIEW_FUZZ_SEED=n` replays one seed. 1000 seeds pass; 400 run in about 7
seconds.

### Step 2: one re-parenting primitive (done on this branch)

`Gridview.addView` and `removeView` used to remove a node and re-add it,
computing `Sizing.Invisible(...)` themselves, with 1811's technique of adding
a hidden view visible and hiding it again. That is now in `BranchNode`:

- `getChildShownSize(i)`: the room a child takes along the branch's axis
  when shown, its size or the size kept while hidden. The one translation
  of "cached size on the parent's axis" lives here.
- `adoptChild(node, index, shownSize, visible, skipLayout?)`: add a node
  at its shown size, hidden or not; used by `cloneNode`, `flipNode` and the
  orthogonal wrap in `addView`.
- `replaceChildWith(index, nodes)`: replace one child with several, each at its
  shown size, hidden or not, with one layout at the end
  (`Splitview.layoutAdoptedViews`, which shares the room per
  `visibilityDistribution` when every adopted node is hidden) and one
  visibility event if the branch's own hidden state changed. Nodes that are
  all hidden are scaled to fit, together, the room the replaced child had:
  the rooms kept by the hidden children of one branch overlap, as each took
  the room of those hidden before it. `addView` (wrapping a leaf in a new
  branch) and `removeView` (flattening a single-child parent) call it.

A test pins the two details that motivated the step: flattening a hidden
branch no longer calls `setVisible(false)` on views that are hidden already
(1811 did, firing duplicate visibility events), and never lays a hidden view
out with room on both axes. `gridview.ts` lost about 120 lines; the fuzz
and the gap fixtures are unchanged. One of 1811's assertions changed: the
two hidden views that move up out of a hidden branch now split the slot in
proportion to the room each kept rather than in halves, which 1811's
resize-everything loop produced by accident.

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
`layoutProportionally` never rescaled cached sizes. That is why variation 7
squeezes a sibling to 0 (or to a group's 100px minimum in dockview). Two
independent changes:

- 4a, done on this branch: scale cached sizes with the container under
  proportional layout (section 2). This changes the default, as agreed: a
  hidden view that comes back at its share of the current container is the
  behaviour proportional layout promises for shown views, and a layout
  loaded at the size it was saved at is unchanged.
- 4b, done on this branch behind an option, per the behaviour rule in
  AGENTS.md, since the greedy semantics come from VS Code and may be relied
  on: `visibilityDistribution: 'last' | 'proportional'` on the splitview,
  gridview and dockview options (and the React, Vue and Angular wrappers).
  Under `'proportional'`, `Splitview.setViewVisible` first shares the room
  the view frees or needs among the other visible views in proportion to
  their sizes (`distributeProportionally`), and the greedy
  `distributeEmptySpace` places only what their minimum and maximum sizes
  and rounding leave over. The default `'last'` is unchanged, so the
  variation 7 scenario without proportional layout stays pinned as an
  expected failure under the default. The option is plumbed like `margin`:
  a positional `BranchNode` constructor argument and a cascading setter.

## 4. Suggested order and size

1. Step 1 is done; merge it with 1810, 1811 and the fixes on this branch.
2. Step 4 is done on this branch: 4a's rescaling by default, 4b behind
   `visibilityDistribution`.
3. Step 2 is done on this branch.
4. Variation 12 is fixed on this branch: a branch whose children come to
   need more room than it has asks its ancestors for it.
5. Step 3 when a case needs it; variation 6 is the only one so far.
