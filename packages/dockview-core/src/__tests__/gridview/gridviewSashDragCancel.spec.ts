import { fireEvent } from '@testing-library/dom';
import type { BranchNode } from '../../gridview/branchNode';
import { Sizing } from '../../splitview/splitview';
import { mockAnimationFrames } from '../__test_utils__/animationFrames';
import { MockGridview, createGridview } from '../__test_utils__/gridviewFuzz';
import { rootOf } from '../__test_utils__/gridviewInvariants';

function sashesOf(branch: BranchNode): HTMLElement[] {
    return (
        branch as unknown as {
            splitview: { sashes: { container: HTMLElement }[] };
        }
    ).splitview.sashes.map((sash) => sash.container);
}

/** `[a | (b / (c | d | e))]` in a 1000x1000 grid. */
function nestedRow(margin: number, proportionalLayout: boolean) {
    const gridview = createGridview(margin, proportionalLayout);
    gridview.addView(new MockGridview('a'), Sizing.Distribute, [0]);
    gridview.addView(new MockGridview('b'), Sizing.Distribute, [1]);
    gridview.addView(new MockGridview('c'), Sizing.Distribute, [1, 1]);
    gridview.addView(new MockGridview('d'), Sizing.Distribute, [1, 1, 1]);
    gridview.addView(new MockGridview('e'), Sizing.Distribute, [1, 1, 2]);
    return gridview;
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
