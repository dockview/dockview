import {
    type Gridview,
    type SerializedGridview,
    getGridLocation,
} from '../../gridview/gridview';
import {
    Orientation,
    Sizing,
    type VisibilityDistribution,
} from '../../splitview/splitview';
import {
    MockGridview,
    createGridview,
    mulberry32,
    restoreView,
} from '../__test_utils__/gridviewFuzz';

const SEEDS = 300;

/** A view that records what it is told. */
class TrackedView extends MockGridview {
    visible = true;
    setVisibleCount = 0;

    setVisible(visible: boolean): void {
        this.visible = visible;
        this.setVisibleCount++;
    }
}

interface Layout {
    gridview: Gridview;
    /** An empty gridview with the same options. */
    createEmpty: () => Gridview;
    views: TrackedView[];
    /** A shown view to maximise. */
    target: TrackedView;
    /** A size to resize the grid to. */
    resize: { width: number; height: number };
}

/**
 * A random nested layout for `seed`: a gap or none, proportional layout or
 * not, either visibility distribution, a few views hidden.
 */
function randomLayout(seed: number): Layout {
    const rand = mulberry32(seed);
    const pick = <T>(values: T[]): T =>
        values[Math.floor(rand() * values.length)];
    const margin = pick([0, 4]);
    const proportional = rand() < 0.5;
    const distribution = pick<VisibilityDistribution>(['last', 'proportional']);
    const createEmpty = () =>
        createGridview(margin, proportional, distribution);
    const gridview = createEmpty();

    const views = [new TrackedView('v0', 1)];
    gridview.addView(views[0], Sizing.Distribute, [0]);
    const count = 3 + Math.floor(rand() * 8);
    for (let i = 1; i < count; i++) {
        const at = getGridLocation(pick(views).element);
        const location =
            rand() < 0.5
                ? [...at, Math.floor(rand() * 2)]
                : [
                      ...at.slice(0, -1),
                      at[at.length - 1] + Math.floor(rand() * 2),
                  ];
        const view = new TrackedView(`v${i}`, 1);
        const size =
            rand() < 0.5 ? Sizing.Distribute : Math.floor(50 + rand() * 300);
        gridview.addView(view, size, location);
        views.push(view);
    }
    for (const view of views) {
        if (rand() < 0.15) {
            gridview.setViewVisible(getGridLocation(view.element), false);
        }
    }

    const isShown = (view: TrackedView) =>
        gridview.isViewVisible(getGridLocation(view.element));
    if (!views.some(isShown)) {
        gridview.setViewVisible(getGridLocation(views[0].element), true);
    }
    const shown = views.filter(isShown);
    return {
        gridview,
        createEmpty,
        views,
        target: pick(shown),
        resize: {
            width: 600 + Math.floor(rand() * 800),
            height: 600 + Math.floor(rand() * 800),
        },
    };
}

/** The saved layout without its maximised view. */
function savedSizes(gridview: Gridview): SerializedGridview<unknown> {
    const { maximizedNode: _, ...rest } = gridview.serialize();
    return rest;
}

describe('a maximised view', () => {
    describe.each(
        Array.from({ length: SEEDS }, (_, i) => i + 1)
    )('in random layout %i', (seed) => {
        test('saves the sizes the layout had before the maximise', () => {
            const { gridview, target } = randomLayout(seed);
            const before = savedSizes(gridview);

            gridview.maximizeView(target);

            expect(savedSizes(gridview)).toEqual(before);
            expect(gridview.serialize().maximizedNode).toEqual({
                location: getGridLocation(target.element),
            });
        });

        test('leaves the sizes as they were when the maximise ends', () => {
            const { gridview, target } = randomLayout(seed);
            const before = savedSizes(gridview);

            gridview.maximizeView(target);
            gridview.exitMaximizedView();

            expect(savedSizes(gridview)).toEqual(before);
        });

        test('resizes the layout as it would without the maximise', () => {
            const { gridview, target, resize } = randomLayout(seed);
            const control = randomLayout(seed);
            control.gridview.layout(resize.width, resize.height);

            gridview.maximizeView(target);
            gridview.layout(resize.width, resize.height);

            expect(savedSizes(gridview)).toEqual(savedSizes(control.gridview));
        });

        test('loads maximised, with the sizes the layout loads with unmaximised', () => {
            const { gridview, createEmpty, target } = randomLayout(seed);
            gridview.maximizeView(target);
            const saved = gridview.serialize();
            const { maximizedNode, ...unmaximised } = saved;

            const loaded = createEmpty();
            loaded.deserialize(saved, { fromJSON: restoreView });
            const control = createEmpty();
            control.deserialize(unmaximised, { fromJSON: restoreView });

            expect(loaded.hasMaximizedView()).toBe(true);
            expect(loaded.serialize().maximizedNode).toEqual(maximizedNode);
            expect(savedSizes(loaded)).toEqual(savedSizes(control));
        });
    });
});

describe('the views of a maximised layout', () => {
    /** [a, [b, c]] in a 1000x1000 grid, with `c` hidden. */
    function layout() {
        const gridview = createGridview(0);
        const a = new TrackedView('a');
        const b = new TrackedView('b');
        const c = new TrackedView('c');
        gridview.addView(a, Sizing.Distribute, [0]);
        gridview.addView(b, Sizing.Distribute, [1]);
        gridview.addView(c, Sizing.Distribute, [1, 1]);
        gridview.setViewVisible([1, 1], false);
        return { gridview, a, b, c };
    }

    function resetCounts(...views: TrackedView[]): void {
        for (const view of views) {
            view.layoutCount = 0;
            view.setVisibleCount = 0;
        }
    }

    test('the maximised view is laid out over the grid and the others are hidden', () => {
        const { gridview, a, b, c } = layout();
        resetCounts(a, b, c);

        gridview.maximizeView(b);

        expect([b.width, b.height, b.visible]).toEqual([1000, 1000, true]);
        expect([b.layoutCount, b.setVisibleCount]).toEqual([1, 0]);
        expect([a.visible, a.setVisibleCount, a.layoutCount]).toEqual([
            false,
            1,
            0,
        ]);
        // hidden already, so told nothing
        expect([c.setVisibleCount, c.layoutCount]).toEqual([0, 0]);
    });

    test('a resize lays out the maximised view alone, over the grid', () => {
        const { gridview, a, b, c } = layout();
        gridview.maximizeView(b);
        resetCounts(a, b, c);

        gridview.layout(800, 600);

        expect([b.width, b.height, b.layoutCount]).toEqual([800, 600, 1]);
        expect(a.layoutCount + c.layoutCount).toBe(0);
        expect(a.setVisibleCount + b.setVisibleCount + c.setVisibleCount).toBe(
            0
        );
    });

    test('saving tells no view anything and fires no maximise change', () => {
        const { gridview, a, b, c } = layout();
        gridview.maximizeView(b);
        resetCounts(a, b, c);
        const changes = jest.fn();
        gridview.onDidMaximizedNodeChange(changes);

        gridview.serialize();

        expect(changes).not.toHaveBeenCalled();
        for (const view of [a, b, c]) {
            expect([view.layoutCount, view.setVisibleCount]).toEqual([0, 0]);
        }
    });

    test('ending it shows each view where its place in the layout says, once', () => {
        const { gridview, a, b, c } = layout();
        gridview.maximizeView(b);
        gridview.layout(800, 600);
        resetCounts(a, b, c);

        gridview.exitMaximizedView();

        expect([a.visible, a.setVisibleCount, a.layoutCount]).toEqual([
            true,
            1,
            1,
        ]);
        // not proportional, so the resize came off the last view
        expect([a.width, a.height]).toEqual([500, 600]);
        expect([b.width, b.height, b.layoutCount, b.setVisibleCount]).toEqual([
            300, 600, 1, 0,
        ]);
        expect([c.setVisibleCount, c.layoutCount]).toEqual([0, 0]);
    });

    test('a view hidden in the layout stays hidden while maximised', () => {
        const { gridview, a, c } = layout();
        resetCounts(a, c);

        gridview.maximizeView(c);
        gridview.layout(800, 600);

        expect(gridview.maximizedView()).toBe(c);
        expect([c.setVisibleCount, c.layoutCount]).toEqual([0, 0]);
        expect(a.visible).toBe(false);

        gridview.exitMaximizedView();

        expect([c.setVisibleCount, c.layoutCount]).toEqual([0, 0]);
        expect(a.visible).toBe(true);
    });

    test.each([
        ['clearing the grid', (gridview: Gridview) => gridview.clear()],
        [
            'loading a layout',
            (gridview: Gridview) =>
                gridview.deserialize(
                    {
                        root: {
                            type: 'branch',
                            data: [{ type: 'leaf', data: {}, size: 1000 }],
                            size: 1000,
                        },
                        width: 1000,
                        height: 1000,
                        orientation: Orientation.HORIZONTAL,
                    },
                    { fromJSON: () => new TrackedView('loaded') }
                ),
        ],
    ])('%s ends the maximise with its event', (_, replace) => {
        const { gridview, c } = layout();
        gridview.setViewVisible([1, 1], true);
        gridview.maximizeView(c);
        const events: boolean[] = [];
        gridview.onDidMaximizedNodeChange(({ view, isMaximized }) => {
            expect(view).toBe(c);
            expect(gridview.hasMaximizedView()).toBe(false);
            events.push(isMaximized);
        });

        replace(gridview);

        expect(events).toEqual([false]);
    });

    test('maximising another view moves the maximise to it', () => {
        const { gridview, a, b } = layout();
        gridview.maximizeView(b);

        gridview.maximizeView(a);

        expect(gridview.maximizedView()).toBe(a);
        expect([a.visible, a.width, a.height]).toEqual([true, 1000, 1000]);
        expect(b.visible).toBe(false);
    });

    test('only the splitviews on the path to the maximised view are maximised', () => {
        const { gridview, b } = layout();

        gridview.maximizeView(b);
        const maximized = gridview.element.querySelectorAll(
            '.dv-splitview-maximized'
        );
        const views = gridview.element.querySelectorAll('.dv-view-maximized');

        expect(maximized).toHaveLength(2);
        expect(views).toHaveLength(2);
        expect(views[1].contains(b.element)).toBe(true);

        gridview.exitMaximizedView();

        expect(
            gridview.element.querySelectorAll(
                '.dv-splitview-maximized, .dv-view-maximized'
            )
        ).toHaveLength(0);
    });
});

describe('a change to the tree while a view is maximised', () => {
    test.each([
        [
            'a flip of the orientation',
            (gridview: Gridview) => {
                gridview.orientation = Orientation.VERTICAL;
            },
        ],
        [
            'a new root across the old one',
            (gridview: Gridview) => gridview.insertOrthogonalSplitviewAtRoot(),
        ],
    ])('%s ends the maximise and shows every view', (_, change) => {
        const gridview = createGridview(0);
        const a = new TrackedView('a');
        const b = new TrackedView('b');
        gridview.addView(a, Sizing.Distribute, [0]);
        gridview.addView(b, Sizing.Distribute, [1]);
        gridview.maximizeView(a);
        const changes = jest.fn();
        gridview.onDidMaximizedNodeChange(changes);

        change(gridview);

        expect(gridview.hasMaximizedView()).toBe(false);
        expect(changes).toHaveBeenCalledWith({ view: a, isMaximized: false });
        expect(b.visible).toBe(true);
        expect(
            gridview.element.querySelector('.dv-splitview-maximized')
        ).toBeNull();
    });

    test('collapsing a redundant root ends the maximise', () => {
        const gridview = createGridview(0);
        const a = new TrackedView('a');
        const b = new TrackedView('b');
        gridview.addView(a, Sizing.Distribute, [0]);
        gridview.addView(b, Sizing.Distribute, [0, 1]);
        gridview.maximizeView(b);

        gridview.normalize();

        expect(gridview.hasMaximizedView()).toBe(false);
        expect(a.visible).toBe(true);
        expect(
            gridview.element.querySelector('.dv-splitview-maximized')
        ).toBeNull();
    });
});
