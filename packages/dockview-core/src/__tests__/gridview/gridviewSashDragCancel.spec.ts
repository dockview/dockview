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
        const drag = startDrag(gridview);

        for (const delta of deltas) {
            drag.move(delta);
        }
        drag.escape();

        expect(JSON.stringify(gridview.serialize())).toBe(before);
        gridview.dispose();
    });
});
