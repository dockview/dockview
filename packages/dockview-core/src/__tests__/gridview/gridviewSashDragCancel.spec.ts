import { fireEvent } from '@testing-library/dom';
import type { BranchNode } from '../../gridview/branchNode';
import { Sizing } from '../../splitview/splitview';
import { mockAnimationFrames } from '../__test_utils__/animationFrames';
import { MockGridview, createGridview } from '../__test_utils__/gridviewFuzz';
import {
    checkGridviewInvariants,
    rootOf,
} from '../__test_utils__/gridviewInvariants';

function sashesOf(branch: BranchNode): HTMLElement[] {
    return (
        branch as unknown as {
            splitview: { sashes: { container: HTMLElement }[] };
        }
    ).splitview.sashes.map((sash) => sash.container);
}

/** `[a | (b / (c | d | e))]` in a 1000x1000 grid. */
function nestedRow(
    margin: number,
    proportionalLayout: boolean,
    minimumSize = 0
) {
    const gridview = createGridview(margin, proportionalLayout);
    for (const [id, location] of [
        ['a', [0]],
        ['b', [1]],
        ['c', [1, 1]],
        ['d', [1, 1, 1]],
        ['e', [1, 1, 2]],
    ] as const) {
        gridview.addView(new MockGridview(id, minimumSize), Sizing.Distribute, [
            ...location,
        ]);
    }
    return gridview;
}

/** Starts a drag on the root's sash; `move` moves it over one frame. */
function startDrag(gridview: ReturnType<typeof createGridview>) {
    const frames = mockAnimationFrames();
    const sash = sashesOf(rootOf(gridview))[0];
    fireEvent(sash, new MouseEvent('pointerdown', { clientX: 0 }));
    return {
        move: (delta: number) => {
            fireEvent(
                document,
                new MouseEvent('pointermove', { clientX: delta })
            );
            frames.flush();
        },
        escape: () => fireEvent.keyDown(document, { key: 'Escape' }),
    };
}

/** Drags the root's sash by `delta` over one frame, then presses Escape. */
function dragThenEscape(
    gridview: ReturnType<typeof createGridview>,
    delta: number
): void {
    const frames = mockAnimationFrames();
    const sash = sashesOf(rootOf(gridview))[0];
    fireEvent(sash, new MouseEvent('pointerdown', { clientX: 0 }));
    fireEvent(document, new MouseEvent('pointermove', { clientX: delta }));
    frames.flush();
    fireEvent.keyDown(document, { key: 'Escape' });
}

afterEach(() => {
    jest.restoreAllMocks();
});

describe('a cancelled sash drag puts back the views inside the views it resized', () => {
    test('without proportional layout', () => {
        const gridview = nestedRow(0, false);
        const before = JSON.stringify(gridview.serialize());

        // squeezes the row inside the column, then gives the room back
        dragThenEscape(gridview, 400);

        expect(JSON.stringify(gridview.serialize())).toBe(before);
        gridview.dispose();
    });

    test('a hidden view keeps the exact size it keeps for being shown', () => {
        // a margin gives the hidden view a fractional kept size
        const gridview = nestedRow(4, true);
        gridview.setViewVisible([1, 1, 1], false);
        const before = JSON.stringify(gridview.serialize());
        expect(before).toContain('.6666');

        dragThenEscape(gridview, 100);

        expect(JSON.stringify(gridview.serialize())).toBe(before);
        gridview.dispose();
    });
});

describe.each([
    true,
    false,
])('a view shown or hidden mid-drag (proportional layout %s)', (proportionalLayout) => {
    test.each([
        ['shown', true],
        ['hidden', false],
    ])('a view %s mid-drag ends as if shown or hidden without the drag after Escape', (_, visible) => {
        const gridview = nestedRow(0, proportionalLayout, 10);
        if (visible) {
            gridview.setViewVisible([1, 1, 1], false);
        }
        const rootSizes = rootOf(gridview).children.map((_, i) =>
            rootOf(gridview).getChildSize(i)
        );
        const drag = startDrag(gridview);

        drag.move(100);
        // e.g. an app reacting to the layout change
        gridview.setViewVisible([1, 1, 1], visible);
        drag.escape();

        const reference = nestedRow(0, proportionalLayout, 10);
        if (visible) {
            reference.setViewVisible([1, 1, 1], false);
        }
        reference.setViewVisible([1, 1, 1], visible);
        expect(gridview.isViewVisible([1, 1, 1])).toBe(visible);
        expect(checkGridviewInvariants(gridview)).toEqual([]);
        expect(
            rootOf(gridview).children.map((_, i) =>
                rootOf(gridview).getChildSize(i)
            )
        ).toEqual(rootSizes);
        // as if the app had made the change without the drag
        expect(JSON.stringify(gridview.serialize())).toBe(
            JSON.stringify(reference.serialize())
        );
        gridview.dispose();
        reference.dispose();
    });
});

describe.each([
    true,
    false,
])('a drag whose last frame puts the sash back where it started (proportional layout %s)', (proportionalLayout) => {
    test.each([
        ['back to the start', [400, 0]],
        ['clamped at the start', [400, -2000, 0]],
    ])('Escape puts back the nested row: %s', (_, deltas) => {
        const gridview = nestedRow(0, proportionalLayout, 10);
        const before = JSON.stringify(gridview.serialize());
        const a = gridview.getView([0]).view as MockGridview;
        const drag = startDrag(gridview);

        for (const delta of deltas) {
            drag.move(delta);
        }
        const aLayouts = a.layoutCount;
        drag.escape();

        expect(JSON.stringify(gridview.serialize())).toBe(before);
        // a holds no views to put back
        expect(a.layoutCount).toBe(aLayouts);
        gridview.dispose();
    });
});

/** `[a | (b / c)]`, minimums 120, laid out too short for b and c, with a height held for b. */
function heldInColumn(proportionalLayout: boolean) {
    const gridview = createGridview(0, proportionalLayout);
    const b = new MockGridview('b', 120);
    gridview.addView(new MockGridview('a', 120), Sizing.Distribute, [0]);
    gridview.addView(b, Sizing.Distribute, [1]);
    gridview.addView(new MockGridview('c', 120), Sizing.Distribute, [1, 1]);
    // too short for the column's minimums, so the size asked for is held
    gridview.layout(1000, 200);
    b.requestSize({ height: 150 });
    expect(
        (rootOf(gridview).children[1] as BranchNode).getChildPendingSize(0)
    ).toBe(150);
    return { gridview, b };
}

function rowOf(gridview: ReturnType<typeof createGridview>): BranchNode {
    return (rootOf(gridview).children[1] as BranchNode)
        .children[1] as BranchNode;
}

describe.each([
    true,
    false,
])('a cancelled drag keeps what else changed the nested views mid-drag (proportional layout %s)', (proportionalLayout) => {
    test('a container resize that applies a held size keeps it', () => {
        const reference = heldInColumn(proportionalLayout);
        reference.gridview.layout(1000, 400);
        expect(reference.b.height).toBe(150);

        const { gridview, b } = heldInColumn(proportionalLayout);
        const drag = startDrag(gridview);
        drag.move(100);
        // e.g. the window grows mid-drag
        gridview.layout(1000, 400);
        expect(b.height).toBe(150);
        drag.escape();

        expect(b.height).toBe(150);
        expect(JSON.stringify(gridview.serialize())).toBe(
            JSON.stringify(reference.gridview.serialize())
        );
        gridview.dispose();
        reference.gridview.dispose();
    });

    test('a container resize without a held size lays out as without the drag', () => {
        const gridview = nestedRow(0, proportionalLayout, 10);
        const reference = nestedRow(0, proportionalLayout, 10);
        reference.layout(1000, 700);

        const drag = startDrag(gridview);
        drag.move(300);
        gridview.layout(1000, 700);
        drag.escape();

        expect(JSON.stringify(gridview.serialize())).toBe(
            JSON.stringify(reference.serialize())
        );
        gridview.dispose();
        reference.dispose();
    });

    test('a size a nested view asks for mid-drag is kept', () => {
        const gridview = nestedRow(0, proportionalLayout, 10);
        const reference = nestedRow(0, proportionalLayout, 10);
        const b = gridview.getView([1, 0]).view as MockGridview;
        (reference.getView([1, 0]).view as MockGridview).requestSize({
            height: 300,
        });

        const drag = startDrag(gridview);
        drag.move(100);
        // e.g. an app calling `api.setSize` as the layout changes
        b.requestSize({ height: 300 });
        drag.escape();

        expect(b.height).toBe(300);
        expect(JSON.stringify(gridview.serialize())).toBe(
            JSON.stringify(reference.serialize())
        );
        gridview.dispose();
        reference.dispose();
    });
});

test('a size a view in a resized nested row asks for mid-drag keeps its share of the row', () => {
    const gridview = nestedRow(0, true, 10);
    const d = gridview.getView([1, 1, 1]).view as MockGridview;
    const drag = startDrag(gridview);
    drag.move(300);
    d.requestSize({ width: 300 });
    const share = d.width / rowOf(gridview).size;
    drag.escape();

    expect(d.width / rowOf(gridview).size).toBeCloseTo(share, 2);
    gridview.dispose();
});

/**
 * The places where two serialized layouts differ, sizes within a pixel
 * (scaling the row back to its width rounds differently).
 */
function layoutDifferences(a: unknown, b: unknown, path = ''): string[] {
    if (typeof a === 'number' && typeof b === 'number') {
        return Math.abs(a - b) <= 1 ? [] : [`${path}: ${a} != ${b}`];
    }
    if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) {
        return a === b ? [] : [`${path}: ${a} != ${b}`];
    }
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...keys].flatMap((key) =>
        layoutDifferences(
            (a as Record<string, unknown>)[key],
            (b as Record<string, unknown>)[key],
            `${path}.${key}`
        )
    );
}

describe.each([
    true,
    false,
])('a view added, removed or moved in a nested branch mid-drag (proportional layout %s)', (proportionalLayout) => {
    /** {@link nestedRow} with c twice as wide as d and e. */
    function unevenRow() {
        const gridview = nestedRow(0, proportionalLayout, 10);
        (gridview.getView([1, 1, 0]).view as MockGridview).requestSize({
            width: 250,
        });
        return gridview;
    }

    test.each([
        [
            'added',
            (gridview: ReturnType<typeof createGridview>) =>
                gridview.addView(
                    new MockGridview('f', 10),
                    Sizing.Distribute,
                    [1, 1, 3]
                ),
        ],
        [
            'removed',
            (gridview: ReturnType<typeof createGridview>) =>
                gridview.removeView([1, 1, 0]),
        ],
        [
            'moved',
            (gridview: ReturnType<typeof createGridview>) =>
                gridview.moveView([1, 1], 0, 2),
        ],
    ])('a view %s ends as if changed without the drag after Escape', (_, change) => {
        const gridview = unevenRow();
        const reference = unevenRow();
        if (proportionalLayout) {
            change(reference);
        } else {
            // without proportions the views changed have no start sizes:
            // the branch is laid out from the sizes the change gave them,
            // as if the sash had been dragged back
            const there = startDrag(reference);
            there.move(100);
            fireEvent(document, new MouseEvent('pointerup', { clientX: 100 }));
            change(reference);
            const back = startDrag(reference);
            back.move(-100);
            fireEvent(document, new MouseEvent('pointerup', { clientX: -100 }));
        }

        const drag = startDrag(gridview);
        drag.move(100);
        change(gridview);
        drag.escape();

        expect(checkGridviewInvariants(gridview)).toEqual([]);
        expect(
            layoutDifferences(gridview.serialize(), reference.serialize())
        ).toEqual([]);
        gridview.dispose();
        reference.dispose();
    });
});

describe.each([
    [true, false],
    [false, true],
])('proportionalLayout %s changed to %s mid-drag', (from, to) => {
    test.each([
        0, 10,
    ])('the nested views follow the new option after Escape (margin %s)', (margin) => {
        const gridview = nestedRow(margin, from);
        const drag = startDrag(gridview);
        drag.move(400);
        gridview.proportionalLayout = to;
        drag.escape();
        gridview.layout(1400, 1000);

        const reference = nestedRow(margin, from);
        reference.proportionalLayout = to;
        reference.layout(1400, 1000);

        expect(checkGridviewInvariants(gridview)).toEqual([]);
        expect(
            layoutDifferences(gridview.serialize(), reference.serialize())
        ).toEqual([]);
        gridview.dispose();
        reference.dispose();
    });
});
