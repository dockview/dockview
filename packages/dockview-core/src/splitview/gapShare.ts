/**
 * A splitview lays its visible views out with a fixed gap (`margin`) between
 * each pair, so `n` visible views leave `n - 1` gaps of free space. Inside
 * the splitview every size is a view's rendered size and the gaps are not
 * attributed to any view.
 *
 * The persisted formats predate that and store each view's *extent*: its
 * rendered size plus an even share of the gaps, `margin * (n - 1) / n`. An
 * extent has two properties worth keeping: a parent's children sum to the
 * parent's size, and the value does not depend on the theme's gap, so a
 * layout saved under one theme loads the same under another. These helpers
 * convert at the persistence boundary and nowhere else.
 */

/** The share of the gaps each of `visibleCount` visible views carries. */
export function gapShare(margin: number, visibleCount: number): number {
    if (visibleCount <= 0) {
        return 0;
    }
    return (margin * Math.max(0, visibleCount - 1)) / visibleCount;
}

/** The extent to persist for a view rendered at `size` among `visibleCount`
 *  visible views. For a hidden view pass the count it would make visible. */
export function toExtent(
    size: number,
    margin: number,
    visibleCount: number
): number {
    return size + gapShare(margin, visibleCount);
}

/** The rendered size a persisted `extent` gives among `visibleCount` visible
 *  views. For a hidden view pass the count it would make visible. */
export function fromExtent(
    extent: number,
    margin: number,
    visibleCount: number
): number {
    return Math.max(0, extent - gapShare(margin, visibleCount));
}
