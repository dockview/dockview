import { Gridview, getGridLocation } from '../../gridview/gridview';
import { Orientation, Sizing } from '../../splitview/splitview';
import {
    checkGridviewInvariants,
    checkGridviewRoundTrip,
    findOverConstrainedBranches,
} from '../__test_utils__/gridviewInvariants';
import {
    MockGridview,
    createGridview,
    restoreView,
} from '../__test_utils__/gridviewFuzz';

function expectSound(
    gridview: Gridview,
    margin: number,
    proportionalLayout = false
): void {
    expect(checkGridviewInvariants(gridview)).toEqual([]);
    expect(
        checkGridviewRoundTrip(
            gridview,
            () => createGridview(margin, proportionalLayout),
            restoreView
        )
    ).toEqual([]);
}

describe('gridview invariants', () => {
    describe('hold through each hidden-view scenario', () => {
        const margin = 10;
        let gridview: Gridview;
        let views: MockGridview[];

        beforeEach(() => {
            gridview = createGridview(margin);
            views = ['a', 'b', 'c'].map((id) => new MockGridview(id));
            views.forEach((view, index) =>
                gridview.addView(view, Sizing.Distribute, [index])
            );
        });

        afterEach(() => {
            gridview.dispose();
        });

        test('hiding and showing a view', () => {
            gridview.setViewVisible([1], false);
            expectSound(gridview, margin);
            gridview.setViewVisible([1], true);
            expectSound(gridview, margin);
        });

        test('splitting a hidden view orthogonally', () => {
            gridview.setViewVisible([1], false);
            gridview.addView(new MockGridview('n'), Sizing.Distribute, [1, 1]);
            expectSound(gridview, margin);
            gridview.setViewVisible([1, 0], true);
            expectSound(gridview, margin);
        });

        test('removing the visible view next to a hidden one', () => {
            gridview.addView(new MockGridview('n'), Sizing.Distribute, [1, 1]);
            gridview.setViewVisible([1, 0], false);
            gridview.removeView([1, 1]);
            expectSound(gridview, margin);
            gridview.setViewVisible([1], true);
            expectSound(gridview, margin);
        });

        test('splitting a hidden view along its own axis', () => {
            gridview.setViewVisible([1], false);
            gridview.addView(new MockGridview('n'), Sizing.Split(1), [2]);
            expectSound(gridview, margin);
            gridview.setViewVisible([1], true);
            expectSound(gridview, margin);
        });

        test('adding a visible view to a branch whose views are all hidden', () => {
            gridview.addView(new MockGridview('n'), Sizing.Distribute, [1, 1]);
            gridview.setViewVisible([1, 0], false);
            gridview.setViewVisible([1, 1], false);
            expectSound(gridview, margin);
            gridview.addView(new MockGridview('m'), Sizing.Distribute, [1, 2]);
            expectSound(gridview, margin);
        });

        test('removing the only visible view of a branch', () => {
            gridview.addView(new MockGridview('n'), Sizing.Distribute, [1, 1]);
            gridview.addView(new MockGridview('m'), Sizing.Distribute, [1, 2]);
            gridview.setViewVisible([1, 0], false);
            gridview.setViewVisible([1, 1], false);
            gridview.removeView([1, 2]);
            expectSound(gridview, margin);
            gridview.setViewVisible([1, 0], true);
            expectSound(gridview, margin);
        });

        test('flipping the orientation with a hidden view', () => {
            gridview.setViewVisible([1], false);
            gridview.orientation = Orientation.VERTICAL;
            expectSound(gridview, margin);
            gridview.setViewVisible(getGridLocation(views[1].element), true);
            expectSound(gridview, margin);
        });

        test('maximizing beside a hidden view and exiting', () => {
            gridview.setViewVisible([1], false);
            gridview.maximizeView(views[0]);
            expectSound(gridview, margin);
            gridview.exitMaximizedView();
            expectSound(gridview, margin);
        });

        test('splitting a hidden view orthogonally inside a hidden branch', () => {
            gridview.addView(new MockGridview('n'), Sizing.Distribute, [1, 1]);
            gridview.setViewVisible([1, 0], false);
            gridview.setViewVisible([1, 1], false);
            gridview.addView(
                new MockGridview('m'),
                Sizing.Distribute,
                [1, 0, 1]
            );
            expectSound(gridview, margin);
            gridview.setViewVisible([1, 0, 0], true);
            expectSound(gridview, margin);
        });

        test('removing the visible view next to a hidden one inside a hidden branch', () => {
            gridview.addView(new MockGridview('n'), Sizing.Distribute, [1, 1]);
            gridview.setViewVisible([1, 0], false);
            gridview.setViewVisible([1, 1], false);
            gridview.removeView([1, 1]);
            expectSound(gridview, margin);
            gridview.setViewVisible([1], true);
            expectSound(gridview, margin);
        });

        // Open without proportional layout: a hidden view's kept size is not
        // rescaled with the container, and showing it takes the whole
        // difference from the last sibling.
        test.failing('resizing the container while a view is hidden, then showing it', () => {
            gridview.setViewVisible([1], false);
            gridview.layout(500, 500);
            gridview.setViewVisible([1], true);
            expectSound(gridview, margin);
        });

        test('resizing the container while a view is hidden, then showing it, with visibilityDistribution: proportional', () => {
            gridview.dispose();
            gridview = createGridview(margin, false, 'proportional');
            for (const [index, view] of views.entries()) {
                gridview.addView(view, Sizing.Distribute, [index]);
            }
            gridview.setViewVisible([1], false);
            // without proportional layout the last view absorbs the resize
            gridview.layout(800, 800);
            const [before0, , before2] = views.map((view) => view.width);
            expect(before2).toBeGreaterThan(0);
            gridview.setViewVisible([1], true);
            // the shown view keeps the size it was hidden at, so it is wide,
            // but its siblings give it room in proportion to their sizes
            // instead of the last one being squeezed to nothing
            expectSound(gridview, margin, false);
            expect(views[2].width).toBeGreaterThan(100);
            const ratio = before0 / before2;
            expect(
                Math.abs(views[0].width / views[2].width - ratio) / ratio
            ).toBeLessThan(0.02);
        });

        test('resizing the container while a view is hidden, then showing it, under proportional layout', () => {
            gridview.dispose();
            gridview = createGridview(margin, true);
            for (const [index, view] of views.entries()) {
                gridview.addView(view, Sizing.Distribute, [index]);
            }
            gridview.setViewVisible([1], false);
            gridview.layout(500, 500);
            gridview.setViewVisible([1], true);
            expectSound(gridview, margin, true);
            // the shown view comes back at its third of the row, to within
            // the rounding of its extent; the gap it brings back is paid by
            // the last sibling for now
            const third = (500 - 2 * margin) / 3;
            expect(Math.abs(views[1].width - third)).toBeLessThanOrEqual(2);
            for (const view of views) {
                expect(Math.abs(view.width - third)).toBeLessThanOrEqual(
                    margin
                );
            }

            // the same holds for a view hidden inside a nested branch
            gridview.addView(new MockGridview('n'), Sizing.Distribute, [1, 1]);
            gridview.setViewVisible([1, 1], false);
            gridview.layout(1000, 1000);
            gridview.setViewVisible([1, 1], true);
            expectSound(gridview, margin, true);
        });

        // A split inside a branch squeezed to its minimum raises that
        // minimum, and the branch asks its ancestors for the room its
        // children and their gap need.
        test('splitting inside a branch that is squeezed to its minimum', () => {
            gridview.dispose();
            gridview = new Gridview(
                false,
                { separatorBorder: '' },
                Orientation.VERTICAL
            );
            gridview.margin = margin;
            gridview.layout(1000, 1000);
            const rows = ['a', 'b', 'c'].map((id) => new MockGridview(id, 1));
            rows.forEach((view, index) =>
                gridview.addView(view, Sizing.Distribute, [index])
            );
            // a row of two beside the middle, then a tall view squeezes the
            // rows above it to their minimum
            gridview.addView(
                new MockGridview('d', 1),
                Sizing.Distribute,
                [1, 1]
            );
            gridview.addView(new MockGridview('e', 1), 995, [3]);
            gridview.addView(
                new MockGridview('f', 1),
                Sizing.Distribute,
                [1, 0, 1]
            );
            expect(findOverConstrainedBranches(gridview)).toEqual([]);
            expectSound(gridview, margin);
        });

        // DV-156: splitting a hidden view puts a new branch in its place,
        // which holds a shown view. In a branch squeezed to its minimum the
        // new branch is laid out with no room, and its own check skips a
        // branch without room, so the branch around it asks for the room.
        test('splitting a hidden view inside a branch that is squeezed to its minimum', () => {
            gridview.dispose();
            gridview = new Gridview(
                false,
                { separatorBorder: '' },
                Orientation.VERTICAL
            );
            gridview.margin = 0;
            gridview.layout(1000, 1000);
            ['a', 'b', 'c'].forEach((id, index) => {
                gridview.addView(new MockGridview(id, 1), Sizing.Distribute, [
                    index,
                ]);
            });
            // the middle row holds b over a hidden g, beside d
            gridview.addView(
                new MockGridview('d', 1),
                Sizing.Distribute,
                [1, 1]
            );
            const g = new MockGridview('g', 1);
            gridview.addView(g, Sizing.Distribute, [1, 0, 1]);
            gridview.setViewVisible([1, 0, 1], false);
            // a tall view squeezes the rows above it to their minimum
            gridview.addView(new MockGridview('e', 1), 998, [3]);

            const h = new MockGridview('h', 1);
            gridview.addView(h, Sizing.Distribute, [1, 0, 1, 1]);

            expect(findOverConstrainedBranches(gridview)).toEqual([]);
            expect(h.height).toBeGreaterThanOrEqual(1);
            expectSound(gridview, 0);
        });
    });
});
