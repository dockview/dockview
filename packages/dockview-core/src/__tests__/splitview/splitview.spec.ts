import { Emitter } from '../../events';
import { CompositeDisposable } from '../../lifecycle';
import {
    IView,
    LayoutPriority,
    Orientation,
    Sizing,
    Splitview,
} from '../../splitview/splitview';
import { fireEvent } from '@testing-library/dom';
import { mockAnimationFrames } from '../__test_utils__/animationFrames';

class Testview implements IView {
    private _element: HTMLElement = document.createElement('div');
    private _size = 0;
    private _orthogonalSize = 0;
    private _priority: LayoutPriority | undefined;

    private readonly _onDidChange = new Emitter<{
        size?: number;
        orthogonalSize?: number;
    }>();
    readonly onDidChange = this._onDidChange.event;

    private readonly _onLayoutCalled = new Emitter<void>();
    readonly onLayoutCalled = this._onLayoutCalled.event;

    private readonly _onRendered = new Emitter<void>();
    readonly onRenderered = this._onRendered.event;

    get minimumSize() {
        return this._minimumSize;
    }

    get maximumSize() {
        return this._maxiumSize;
    }

    get element() {
        this._onRendered.fire();
        return this._element;
    }

    get size() {
        return this._size;
    }

    get orthogonalSize() {
        return this._orthogonalSize;
    }

    get priority() {
        return this._priority;
    }

    constructor(
        private _minimumSize: number,
        private _maxiumSize: number,
        priority?: LayoutPriority
    ) {
        this._priority = priority;
    }

    layout(size: number, orthogonalSize: number) {
        this._size = size;
        this._orthogonalSize = orthogonalSize;
        this._onLayoutCalled.fire();
    }

    fireChangeEvent(value: { size?: number; orthogonalSize?: number }) {
        this._onDidChange.fire(value);
    }

    setVisible(isVisible: boolean) {
        //
    }

    dispose() {
        this._onDidChange.dispose();
    }
}

describe('splitview', () => {
    let container: HTMLElement;

    beforeEach(() => {
        container = document.createElement('div');
        container.className = 'container';

        jest.clearAllMocks();
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    test('vertical splitview', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
        });

        expect(splitview.orientation).toBe(Orientation.HORIZONTAL);

        const viewQuery = container.querySelectorAll(
            '.dv-split-view-container dv-horizontal'
        );
        expect(viewQuery).toBeTruthy();

        splitview.dispose();
    });

    test('horiziontal splitview', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.VERTICAL,
        });

        expect(splitview.orientation).toBe(Orientation.VERTICAL);

        const viewQuery = container.querySelectorAll(
            '.dv-split-view-container dv-vertical'
        );
        expect(viewQuery).toBeTruthy();

        splitview.dispose();
    });

    test('Sizing.Split halves the view it splits, not the branch (#1612)', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
        });
        splitview.layout(600, 100);

        splitview.addView(new Testview(0, 1000), 400);
        splitview.addView(new Testview(0, 1000), 200);

        // Split the first view, inserting after it: the newcomer takes half
        // of that view and the second view keeps its size.
        splitview.addView(new Testview(0, 1000), Sizing.Split(0), 1);

        expect(splitview.getViewSize(0)).toBe(200);
        expect(splitview.getViewSize(1)).toBe(200);
        expect(splitview.getViewSize(2)).toBe(200);

        splitview.dispose();
    });

    describe('Sizing.Adjacent on removal', () => {
        const sizes = (splitview: Splitview) =>
            [...Array(splitview.length).keys()].map((i) =>
                splitview.getViewSize(i)
            );

        function create(firstMaximumSize = 1000) {
            const splitview = new Splitview(container, {
                orientation: Orientation.HORIZONTAL,
            });
            splitview.layout(1000, 100);
            splitview.addView(new Testview(0, firstMaximumSize));
            splitview.addView(new Testview(0, 1000));
            splitview.addView(new Testview(0, 1000));
            splitview.resizeView(0, 700);
            splitview.resizeView(2, 100);
            expect(sizes(splitview)).toEqual([700, 200, 100]);
            return splitview;
        }

        test('gives the space to the view before', () => {
            const splitview = create();
            splitview.removeView(1, Sizing.Adjacent);
            expect(sizes(splitview)).toEqual([900, 100]);
            splitview.dispose();
        });

        test('gives the space to the view after when the first is removed', () => {
            const splitview = create();
            splitview.removeView(0, Sizing.Adjacent);
            expect(sizes(splitview)).toEqual([900, 100]);
            splitview.dispose();
        });

        test('skips a hidden view before', () => {
            const splitview = create();
            splitview.setViewVisible(0, false);
            const [, b, c] = sizes(splitview);
            expect(b + c).toBe(1000);
            splitview.removeView(1, Sizing.Adjacent);
            expect(sizes(splitview)).toEqual([0, 1000]);
            splitview.dispose();
        });

        test('clamps the neighbour to its maximum and spills the rest', () => {
            const splitview = create(750);
            splitview.removeView(1, Sizing.Adjacent);
            expect(sizes(splitview)).toEqual([750, 250]);
            splitview.dispose();
        });

        test('without a sizing the last view still takes the space', () => {
            const splitview = create();
            splitview.removeView(1);
            expect(sizes(splitview)).toEqual([700, 300]);
            splitview.dispose();
        });

        test('is rejected by addView and with skipLayout', () => {
            const splitview = create();
            expect(() =>
                splitview.addView(new Testview(0, 1000), Sizing.Adjacent)
            ).toThrow('dockview: Sizing.Adjacent only applies to removeView');
            expect(() =>
                splitview.removeView(1, Sizing.Adjacent, true)
            ).toThrow('dockview: Sizing.Adjacent requires a layout');
            // neither call changed the layout
            expect(sizes(splitview)).toEqual([700, 200, 100]);
            splitview.dispose();
        });

        test('add-only sizings are rejected by removeView', () => {
            const splitview = create();
            expect(() => splitview.removeView(1, Sizing.Split(0))).toThrow(
                'dockview: Sizing.Split only applies to addView'
            );
            expect(() =>
                splitview.removeView(1, Sizing.Invisible(100))
            ).toThrow('dockview: Sizing.Invisible only applies to addView');
            expect(sizes(splitview)).toEqual([700, 200, 100]);
            splitview.dispose();
        });

        test('under a margin the neighbour also takes the freed gap', () => {
            const splitview = new Splitview(container, {
                orientation: Orientation.HORIZONTAL,
                margin: 10,
            });
            splitview.layout(1000, 100);
            splitview.addView(new Testview(0, 1000));
            splitview.addView(new Testview(0, 1000));
            splitview.addView(new Testview(0, 1000));
            splitview.resizeView(0, 700);
            splitview.resizeView(2, 100);
            // three views, two gaps
            expect(sizes(splitview)).toEqual([700, 180, 100]);

            splitview.removeView(1, Sizing.Adjacent);
            expect(sizes(splitview)).toEqual([890, 100]);
            splitview.dispose();
        });
    });

    test('Sizing.Split of a hidden view halves the size it keeps for when it is shown', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
        });
        splitview.layout(600, 100);

        splitview.addView(new Testview(0, 1000), 400);
        splitview.addView(new Testview(0, 1000), 200);
        splitview.setViewVisible(0, false);
        expect(splitview.getViewSize(1)).toBe(600);

        // Split the hidden view: the newcomer takes half of the size the
        // hidden view had, and that half is taken back from the view that
        // grew when it was hidden.
        splitview.addView(new Testview(0, 1000), Sizing.Split(0), 1);

        expect(splitview.isViewVisible(0)).toBe(false);
        expect(splitview.getViewSize(1)).toBe(200);
        expect(splitview.getViewSize(2)).toBe(400);

        // shown again, the pair fills the space the one view had
        splitview.setViewVisible(0, true);
        expect(splitview.getViewSize(0)).toBe(200);
        expect(splitview.getViewSize(1)).toBe(200);
        expect(splitview.getViewSize(2)).toBe(200);

        splitview.dispose();
    });

    test('has views and sashes', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
        });

        splitview.addView(new Testview(50, 50));
        splitview.addView(new Testview(50, 50));
        splitview.addView(new Testview(50, 50));

        let viewQuery = container.querySelectorAll(
            '.dv-split-view-container > .dv-view-container > .dv-view'
        );
        expect(viewQuery).toHaveLength(3);

        let sashQuery = container.querySelectorAll(
            '.dv-split-view-container > .dv-sash-container > .dv-sash'
        );
        expect(sashQuery).toHaveLength(2);

        splitview.removeView(2);

        viewQuery = container.querySelectorAll(
            '.dv-split-view-container > .dv-view-container > .dv-view'
        );
        expect(viewQuery).toHaveLength(2);

        sashQuery = container.querySelectorAll(
            '.dv-split-view-container > .dv-sash-container > .dv-sash'
        );
        expect(sashQuery).toHaveLength(1);

        splitview.removeView(0);

        viewQuery = container.querySelectorAll(
            '.dv-split-view-container > .dv-view-container > .dv-view'
        );
        expect(viewQuery).toHaveLength(1);

        sashQuery = container.querySelectorAll(
            '.dv-split-view-container > .dv-sash-container > .dv-sash'
        );
        expect(sashQuery).toHaveLength(0);

        splitview.removeView(0);

        viewQuery = container.querySelectorAll(
            '.dv-split-view-container > .dv-view-container > .dv-view'
        );
        expect(viewQuery).toHaveLength(0);

        sashQuery = container.querySelectorAll(
            '.dv-split-view-container > .dv-sash-container > .dv-sash'
        );
        expect(sashQuery).toHaveLength(0);

        splitview.dispose();
    });

    test('visiblity classnames', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
        });

        const view1 = new Testview(50, 50);
        const view2 = new Testview(50, 50);

        splitview.addView(view1);
        splitview.addView(view2);

        let viewQuery = container.querySelectorAll(
            '.dv-split-view-container > .dv-view-container > .dv-view.visible'
        );
        expect(viewQuery).toHaveLength(2);

        splitview.setViewVisible(1, false);

        viewQuery = container.querySelectorAll(
            '.dv-split-view-container > .dv-view-container > .dv-view.visible'
        );
        expect(viewQuery).toHaveLength(1);

        splitview.dispose();
    });

    test('calls lifecycle methods on view', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
        });

        splitview.layout(200, 500);

        let rendered = false;
        let layout = false;

        const view = new Testview(50, Number.POSITIVE_INFINITY);
        const layoutDisposable = view.onLayoutCalled(() => {
            layout = true;
        });
        const renderDisposable = view.onRenderered(() => {
            rendered = true;
        });

        splitview.addView(view);

        splitview.layout(100, 100);

        expect(rendered).toBeTruthy();
        expect(layout).toBeTruthy();

        layoutDisposable.dispose();
        renderDisposable.dispose();
        splitview.dispose();
    });

    test('add view at specified index', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
        });

        splitview.layout(200, 500);

        const view1 = new Testview(50, 200);
        const view2 = new Testview(50, 200);
        const view3 = new Testview(50, 200);

        splitview.addView(view1);
        splitview.addView(view2, Sizing.Distribute, 0);
        splitview.addView(view3, Sizing.Distribute, 1);

        expect(splitview.getViews()).toEqual([view2, view3, view1]);
    });

    test('streches to viewport', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
        });

        splitview.layout(200, 500);

        const view = new Testview(50, Number.POSITIVE_INFINITY);

        splitview.addView(view);
        expect(view.size).toBe(200);

        splitview.layout(100, 500);
        expect(view.size).toBe(100);

        splitview.layout(50, 500);
        expect(view.size).toBe(50);

        splitview.layout(30, 500);
        expect(view.size).toBe(50);

        splitview.layout(100, 500);
        expect(view.size).toBe(100);

        splitview.dispose();
    });

    test('can resize views 1', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
        });

        splitview.layout(200, 500);

        const view1 = new Testview(50, 200);
        const view2 = new Testview(50, 200);

        splitview.addView(view1);
        splitview.addView(view2);

        expect(view1.size).toBe(100);
        expect(view2.size).toBe(100);

        view1.fireChangeEvent({ size: 65 });

        expect(view1.size).toBe(65);
        expect(view2.size).toBe(135);

        view2.fireChangeEvent({ size: 75 });

        expect(view1.size).toBe(125);
        expect(view2.size).toBe(75);

        view2.fireChangeEvent({});

        expect(view1.size).toBe(125);
        expect(view2.size).toBe(75);

        splitview.dispose();
    });

    test('can resize views 2', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
        });

        splitview.layout(200, 500);

        const view1 = new Testview(50, 200);
        const view2 = new Testview(50, 200);
        const view3 = new Testview(50, 200);

        splitview.addView(view1);
        splitview.addView(view2);
        splitview.addView(view3);

        expect([view1.size, view2.size, view3.size]).toEqual([66, 66, 68]);

        splitview.resizeView(1, 100);
        expect([view1.size, view2.size, view3.size]).toEqual([50, 100, 50]);

        splitview.resizeView(2, 60);
        expect([view1.size, view2.size, view3.size]).toEqual([50, 90, 60]);

        expect([
            splitview.getViewSize(0),
            splitview.getViewSize(1),
            splitview.getViewSize(2),
            splitview.getViewSize(3),
        ]).toEqual([50, 90, 60, -1]);

        splitview.dispose();
    });

    test('move view', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
        });

        splitview.layout(200, 500);

        const view1 = new Testview(50, 200);
        const view2 = new Testview(50, 200);
        const view3 = new Testview(50, 200);

        splitview.addView(view1);
        splitview.addView(view2);
        splitview.addView(view3);

        expect([view1.size, view2.size, view3.size]).toEqual([66, 66, 68]);

        splitview.moveView(2, 0);
        expect(splitview.getViews()).toEqual([view3, view1, view2]);
        expect([view1.size, view2.size, view3.size]).toEqual([66, 66, 68]);

        splitview.moveView(0, 2);
        expect(splitview.getViews()).toEqual([view1, view2, view3]);
        expect([view1.size, view2.size, view3.size]).toEqual([66, 66, 68]);

        splitview.dispose();
    });

    test('layout called after views added', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
        });

        const view1 = new Testview(50, 200);
        const view2 = new Testview(50, 200);
        const view3 = new Testview(50, 200);

        splitview.addView(view1);
        splitview.addView(view2);
        splitview.addView(view3);

        splitview.layout(200, 500);

        expect([view1.size, view2.size, view3.size]).toEqual([67, 67, 66]);

        splitview.dispose();
    });

    test('proportional layout', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
        });

        splitview.layout(200, 500);

        const view1 = new Testview(20, Number.POSITIVE_INFINITY);
        const view2 = new Testview(20, Number.POSITIVE_INFINITY);

        splitview.addView(view1);
        splitview.addView(view2);

        expect([view1.size, view2.size]).toEqual([100, 100]);

        splitview.layout(100, 500);

        expect([view1.size, view2.size]).toEqual([50, 50]);

        splitview.dispose();
    });

    test('disable proportional layout', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
            proportionalLayout: false,
        });

        splitview.layout(200, 500);

        const view1 = new Testview(20, Number.POSITIVE_INFINITY);
        const view2 = new Testview(20, Number.POSITIVE_INFINITY);

        splitview.addView(view1);
        splitview.addView(view2);

        expect([view1.size, view2.size]).toEqual([100, 100]);

        splitview.layout(100, 500);

        expect([view1.size, view2.size]).toEqual([80, 20]);

        splitview.dispose();
    });

    test('setting orientation to its current value does not swap the axes', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
        });

        splitview.layout(800, 200);

        const view1 = new Testview(20, Number.POSITIVE_INFINITY);
        const view2 = new Testview(20, Number.POSITIVE_INFINITY);

        splitview.addView(view1);
        splitview.addView(view2);

        splitview.orientation = Orientation.HORIZONTAL;

        expect(splitview.orientation).toBe(Orientation.HORIZONTAL);
        expect(splitview.size).toBe(800);
        expect(splitview.orthogonalSize).toBe(200);
        expect(splitview.contentSize).toBe(800);
        expect([view1.size, view2.size]).toEqual([400, 400]);

        splitview.dispose();
    });

    test('changing orientation rescales view sizes onto the new axis', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
            proportionalLayout: false,
        });

        splitview.layout(800, 200);

        const view1 = new Testview(20, Number.POSITIVE_INFINITY);
        const view2 = new Testview(20, Number.POSITIVE_INFINITY);
        const view3 = new Testview(20, Number.POSITIVE_INFINITY);

        splitview.addView(view1);
        splitview.addView(view2);
        splitview.addView(view3);
        splitview.resizeView(0, 400);
        splitview.resizeView(1, 200);
        expect([view1.size, view2.size, view3.size]).toEqual([400, 200, 200]);

        splitview.setViewVisible(1, false);
        expect(splitview.getViewCachedVisibleSize(1)).toBe(200);
        expect([view1.size, view2.size, view3.size]).toEqual([400, 0, 400]);

        splitview.orientation = Orientation.VERTICAL;

        expect(splitview.size).toBe(200);
        expect(splitview.orthogonalSize).toBe(800);
        expect([0, 1, 2].map((i) => splitview.getViewSize(i))).toEqual([
            100, 0, 100,
        ]);
        expect(splitview.getViewCachedVisibleSize(1)).toBe(50);
        expect(splitview.contentSize).toBe(200);

        // the follow-up relayout has nothing left to absorb
        splitview.layout(200, 800);
        expect([view1.size, view2.size, view3.size]).toEqual([100, 0, 100]);

        splitview.dispose();
    });

    test('changing orientation before the first layout leaves view sizes alone', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
            proportionalLayout: false,
        });

        const view1 = new Testview(20, Number.POSITIVE_INFINITY);
        splitview.addView(view1, 300, undefined, true);

        splitview.orientation = Orientation.VERTICAL;

        expect(splitview.orientation).toBe(Orientation.VERTICAL);
        expect(splitview.getViewSize(0)).toBe(300);

        splitview.dispose();
    });

    test('setting proportionalLayout to its current value keeps the saved proportions', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
        });

        splitview.layout(200, 500);

        const view1 = new Testview(20, Number.POSITIVE_INFINITY);
        const view2 = new Testview(20, Number.POSITIVE_INFINITY);

        splitview.addView(view1);
        splitview.addView(view2);
        splitview.resizeView(0, 150);

        const proportions = splitview.proportions;
        expect(proportions).toEqual([0.75, 0.25]);

        // shrinking clamps view2 to its minimum, so the sizes no longer
        // match the saved proportions
        splitview.layout(50, 500);
        expect([view1.size, view2.size]).toEqual([30, 20]);
        expect(splitview.proportions).toEqual(proportions);

        // a no-op assignment must not re-capture proportions from the
        // current (clamped) sizes
        splitview.proportionalLayout = true;
        expect(splitview.proportionalLayout).toBe(true);
        expect(splitview.proportions).toEqual(proportions);

        splitview.layout(200, 500);
        expect([view1.size, view2.size]).toEqual([150, 50]);

        splitview.dispose();
    });

    test('views added with skipLayout adopt their proportions on the first layout (#1692)', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
        });

        splitview.layout(300, 500);

        const view1 = new Testview(20, Number.POSITIVE_INFINITY);
        const view2 = new Testview(20, Number.POSITIVE_INFINITY);
        const view3 = new Testview(20, Number.POSITIVE_INFINITY);

        // a batch add (as the gridview's clone/flip of a branch does) never
        // runs the relayout that captures proportions
        splitview.addView(view1, 100, 0, true);
        splitview.addView(view2, 100, 1, true);
        splitview.addView(view3, 100, 2, true);
        expect(splitview.proportions).toBeUndefined();

        splitview.layout(300, 500);
        expect(splitview.proportions).toEqual([1 / 3, 1 / 3, 1 / 3]);

        // shrinking and growing scales every view, rather than pushing the
        // whole delta onto the last one
        splitview.layout(600, 500);
        expect([view1.size, view2.size, view3.size]).toEqual([200, 200, 200]);

        splitview.layout(300, 500);
        expect([view1.size, view2.size, view3.size]).toEqual([100, 100, 100]);

        splitview.dispose();
    });

    test('splitting a view at its minimum gives the new view its minimum from the other views', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
        });

        splitview.layout(1000, 500);

        const view1 = new Testview(100, Number.POSITIVE_INFINITY);
        const view2 = new Testview(20, Number.POSITIVE_INFINITY);

        splitview.addView(view1, 100, 0);
        splitview.addView(view2, 900, 1);
        expect([view1.size, view2.size]).toEqual([100, 900]);

        // half of 100 is below both minimums, so the pair takes what it
        // needs from the view beside it
        const view3 = new Testview(100, Number.POSITIVE_INFINITY);
        splitview.addView(view3, Sizing.Split(0), 1);
        expect([view1.size, view3.size, view2.size]).toEqual([100, 100, 800]);

        splitview.dispose();
    });

    test('a hidden view keeps its share of the container under proportional layout', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
        });

        splitview.layout(900, 500);

        const view1 = new Testview(20, Number.POSITIVE_INFINITY);
        const view2 = new Testview(20, Number.POSITIVE_INFINITY);
        const view3 = new Testview(20, Number.POSITIVE_INFINITY);

        splitview.addView(view1, Sizing.Distribute, 0);
        splitview.addView(view2, Sizing.Distribute, 1);
        splitview.addView(view3, Sizing.Distribute, 2);
        expect([view1.size, view2.size, view3.size]).toEqual([300, 300, 300]);

        // hiding hands the freed space to the last view
        splitview.setViewVisible(1, false);
        expect(splitview.getViewCachedVisibleSize(1)).toBe(300);
        expect([view1.size, view2.size, view3.size]).toEqual([300, 0, 600]);

        // the hidden view's kept size follows the container like the shown
        // ones, so showing it again restores its share rather than its old
        // pixel size
        splitview.layout(450, 500);
        expect([view1.size, view2.size, view3.size]).toEqual([150, 0, 300]);
        expect(splitview.getViewCachedVisibleSize(1)).toBe(150);

        splitview.setViewVisible(1, true);
        expect([view1.size, view2.size, view3.size]).toEqual([150, 150, 150]);

        // and growing scales it back up
        splitview.setViewVisible(1, false);
        splitview.layout(900, 500);
        expect(splitview.getViewCachedVisibleSize(1)).toBe(300);
        splitview.setViewVisible(1, true);
        expect([view1.size, view2.size, view3.size]).toEqual([300, 300, 300]);

        splitview.dispose();
    });

    test('visibilityDistribution: proportional shares the room a hidden view frees and takes back', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
            proportionalLayout: false,
            visibilityDistribution: 'proportional',
        });

        splitview.layout(900, 500);

        const view1 = new Testview(0, Number.POSITIVE_INFINITY);
        const view2 = new Testview(0, Number.POSITIVE_INFINITY);
        const view3 = new Testview(0, Number.POSITIVE_INFINITY);

        splitview.addView(view1, Sizing.Distribute, 0);
        splitview.addView(view2, Sizing.Distribute, 1);
        splitview.addView(view3, Sizing.Distribute, 2);
        splitview.resizeView(1, 200);
        expect([view1.size, view2.size, view3.size]).toEqual([300, 200, 400]);

        // hiding: the 300px go to the others in proportion, 1:2
        splitview.setViewVisible(0, false);
        expect([view1.size, view2.size, view3.size]).toEqual([0, 300, 600]);

        // showing takes them back the same way
        splitview.setViewVisible(0, true);
        expect([view1.size, view2.size, view3.size]).toEqual([300, 200, 400]);

        // the default keeps the last view paying for it
        splitview.visibilityDistribution = 'last';
        splitview.setViewVisible(0, false);
        expect([view1.size, view2.size, view3.size]).toEqual([0, 200, 700]);
        splitview.setViewVisible(0, true);
        expect([view1.size, view2.size, view3.size]).toEqual([300, 200, 400]);

        splitview.dispose();
    });

    test('visibilityDistribution: proportional respects a sibling at its minimum', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
            proportionalLayout: false,
            visibilityDistribution: 'proportional',
        });

        splitview.layout(900, 500);

        // view1 cannot go below 250, so on show it gives only 50 of its
        // 100 share; the other 50 come from the end of the row
        const view1 = new Testview(250, Number.POSITIVE_INFINITY);
        const view2 = new Testview(0, Number.POSITIVE_INFINITY);
        const view3 = new Testview(0, Number.POSITIVE_INFINITY);

        splitview.addView(view1, Sizing.Distribute, 0);
        splitview.addView(view2, Sizing.Distribute, 1);
        splitview.addView(view3, Sizing.Distribute, 2);
        expect([view1.size, view2.size, view3.size]).toEqual([300, 300, 300]);

        splitview.setViewVisible(1, false);
        expect([view1.size, view2.size, view3.size]).toEqual([450, 0, 450]);

        splitview.setViewVisible(1, true);
        expect([view1.size, view2.size, view3.size]).toEqual([300, 300, 300]);

        splitview.resizeView(0, 250);
        expect([view1.size, view2.size, view3.size]).toEqual([250, 350, 300]);
        splitview.resizeView(2, 350);
        expect([view1.size, view2.size, view3.size]).toEqual([250, 300, 350]);
        splitview.setViewVisible(1, false);
        expect([view1.size, view2.size, view3.size]).toEqual([375, 0, 525]);
        splitview.setViewVisible(1, true);
        expect([view1.size, view2.size, view3.size]).toEqual([250, 300, 350]);

        splitview.dispose();
    });

    test('high priority', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
            proportionalLayout: false,
        });

        splitview.layout(300, 500);

        const view1 = new Testview(50, Number.POSITIVE_INFINITY);
        const view2 = new Testview(
            50,
            Number.POSITIVE_INFINITY,
            LayoutPriority.High
        );
        const view3 = new Testview(50, Number.POSITIVE_INFINITY);

        splitview.addView(view1);
        splitview.addView(view2);
        splitview.addView(view3);

        expect([view1.size, view2.size, view3.size]).toEqual([100, 100, 100]);

        splitview.layout(400, 500);

        expect([view1.size, view2.size, view3.size]).toEqual([100, 200, 100]);

        splitview.dispose();
    });

    test('low priority', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
            proportionalLayout: false,
        });

        splitview.layout(300, 500);

        const view1 = new Testview(
            50,
            Number.POSITIVE_INFINITY,
            LayoutPriority.Low
        );
        const view2 = new Testview(50, Number.POSITIVE_INFINITY);
        const view3 = new Testview(50, Number.POSITIVE_INFINITY);

        splitview.addView(view1);
        splitview.addView(view2);
        splitview.addView(view3);

        expect([view1.size, view2.size, view3.size]).toEqual([100, 100, 100]);

        splitview.layout(400, 500);

        expect([view1.size, view2.size, view3.size]).toEqual([100, 100, 200]);

        splitview.dispose();
    });

    test('from descriptor', () => {
        const descriptor = {
            size: 300,
            views: [
                {
                    size: 80,
                    view: new Testview(0, Number.POSITIVE_INFINITY),
                },
                {
                    size: 100,
                    view: new Testview(0, Number.POSITIVE_INFINITY),
                },
                {
                    size: 120,
                    view: new Testview(0, Number.POSITIVE_INFINITY),
                },
            ],
        };

        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
            proportionalLayout: false,
            descriptor,
        });

        expect([
            descriptor.views[0].size,
            descriptor.views[1].size,
            descriptor.views[2].size,
        ]).toEqual([80, 100, 120]);
        expect(splitview.size).toBe(300);
    });

    test('onDidAddView and onDidRemoveView events', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
            proportionalLayout: false,
        });

        const added: IView[] = [];
        const removed: IView[] = [];

        const disposable = new CompositeDisposable(
            splitview.onDidAddView((view) => added.push(view)),
            splitview.onDidRemoveView((view) => removed.push(view))
        );

        const view1 = new Testview(0, 100);
        const view2 = new Testview(0, 100);

        expect(added).toHaveLength(0);
        expect(removed).toHaveLength(0);

        splitview.addView(view1);
        expect(added).toHaveLength(1);
        expect(removed).toHaveLength(0);
        expect(added[0]).toBe(view1);

        splitview.addView(view2);
        expect(added).toHaveLength(2);
        expect(removed).toHaveLength(0);
        expect(added[1]).toBe(view2);

        splitview.removeView(0);
        expect(added).toHaveLength(2);
        expect(removed).toHaveLength(1);
        expect(removed[0]).toBe(view1);

        splitview.removeView(0);
        expect(added).toHaveLength(2);
        expect(removed).toHaveLength(2);
        expect(removed[1]).toBe(view2);

        disposable.dispose();
    });

    test('dispose of splitview', () => {
        expect(container.childNodes).toHaveLength(0);

        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
            proportionalLayout: false,
        });

        const view1 = new Testview(0, 100);
        const view2 = new Testview(0, 100);

        splitview.addView(view1);
        splitview.addView(view2);

        expect(container.childNodes.length).toBeGreaterThan(0);

        let anyEvents = false;
        const listener = splitview.onDidRemoveView((e) => {
            anyEvents = true; // disposing of the splitview shouldn't fire onDidRemoveView events
        });

        splitview.dispose();
        listener.dispose();

        expect(anyEvents).toBeFalsy();
        expect(container.childNodes).toHaveLength(0);
    });

    test.each([
        'pointerup',
        'pointercancel',
        'contextmenu',
    ])('a sash drag suppresses text selection until %s', (endEvent) => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
        });
        splitview.layout(400, 500);
        splitview.addView(new Testview(0, 1000));
        splitview.addView(new Testview(0, 1000));

        const sash = container.querySelector('.dv-sash') as HTMLElement;
        const down = new MouseEvent('pointerdown', { cancelable: true });
        sash.dispatchEvent(down);
        expect(down.defaultPrevented).toBe(false);

        const during = new Event('selectstart', { cancelable: true });
        document.dispatchEvent(during);
        expect(during.defaultPrevented).toBe(true);

        document.dispatchEvent(new MouseEvent(endEvent));
        const after = new Event('selectstart', { cancelable: true });
        document.dispatchEvent(after);
        expect(after.defaultPrevented).toBe(false);
        splitview.dispose();
    });

    test('overlapping sash drags restore text selection when both end', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
        });
        splitview.layout(600, 500);
        splitview.addView(new Testview(0, 1000), 200);
        splitview.addView(new Testview(0, 1000), 200);
        splitview.addView(new Testview(0, 1000), 200);

        const root = document.documentElement;
        root.style.userSelect = '';

        // e.g. two fingers, one on each sash
        const [first, second] = Array.from(
            container.querySelectorAll('.dv-sash')
        ) as HTMLElement[];
        first.dispatchEvent(new MouseEvent('pointerdown'));
        second.dispatchEvent(new MouseEvent('pointerdown'));

        // one pointerup ends both drags, in the order they started
        document.dispatchEvent(new MouseEvent('pointerup'));

        expect(root.style.userSelect).toBe('');
        const after = new Event('selectstart', { cancelable: true });
        document.dispatchEvent(after);
        expect(after.defaultPrevented).toBe(false);
        splitview.dispose();
    });

    test('dnd: pointer events to move sash', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
            proportionalLayout: false,
        });
        splitview.layout(400, 500);

        const view1 = new Testview(0, 1000);
        const view2 = new Testview(0, 1000);

        splitview.addView(view1);
        splitview.addView(view2);

        const frames = mockAnimationFrames();
        const addEventListenerSpy = jest.spyOn(document, 'addEventListener');
        const removeEventListenerSpy = jest.spyOn(
            document,
            'removeEventListener'
        );

        const sashElement = container
            .getElementsByClassName('dv-sash')
            .item(0) as HTMLElement;

        expect([view1.size, view2.size]).toEqual([200, 200]);
        expect(sashElement).toBeTruthy();
        expect(view1.element.parentElement!.style.pointerEvents).toBe('');
        expect(view2.element.parentElement!.style.pointerEvents).toBe('');

        fireEvent(
            sashElement,
            new MouseEvent('pointerdown', { clientX: 50, clientY: 100 })
        );

        // move, up, cancel, contextmenu and the Escape key
        expect(addEventListenerSpy).toHaveBeenCalledTimes(6);

        // during a sash drag the views should have pointer-events disabled
        expect(view1.element.parentElement!.style.pointerEvents).toBe('none');
        expect(view2.element.parentElement!.style.pointerEvents).toBe('none');

        // expect a delta move of 70 - 50 = 20
        fireEvent(
            document,
            new MouseEvent('pointermove', { clientX: 70, clientY: 110 })
        );
        frames.flush();
        expect([view1.size, view2.size]).toEqual([220, 180]);

        // expect a delta move of 75 - 70 = 5
        fireEvent(
            document,
            new MouseEvent('pointermove', { clientX: 75, clientY: 110 })
        );
        frames.flush();
        expect([view1.size, view2.size]).toEqual([225, 175]);

        fireEvent(
            document,
            new MouseEvent('pointerup', { clientX: 70, clientY: 110 })
        );

        expect(removeEventListenerSpy).toHaveBeenCalledTimes(6);

        // expect pointer-eventes on views to be restored
        expect(view1.element.parentElement!.style.pointerEvents).toBe('');
        expect(view2.element.parentElement!.style.pointerEvents).toBe('');

        fireEvent(
            document,
            new MouseEvent('pointermove', { clientX: 100, clientY: 100 })
        );
        // expect no additional resizes
        expect([view1.size, view2.size]).toEqual([225, 175]);
        // expect no additional document listeners
        expect(addEventListenerSpy).toHaveBeenCalledTimes(6);
        expect(removeEventListenerSpy).toHaveBeenCalledTimes(6);
    });

    test("dnd: sash drag follows pointer events in the element's own document", () => {
        // A popout window (api.addPopoutGroup) has its own document, and the
        // group's element is moved into it. The sash's pointer events are then
        // dispatched into THAT document — so listeners bound to the global
        // document never fire and the sash cannot be dragged.
        const otherDocument = document.implementation.createHTMLDocument();
        const otherContainer = otherDocument.createElement('div');
        otherDocument.body.appendChild(otherContainer);

        const splitview = new Splitview(otherContainer, {
            orientation: Orientation.HORIZONTAL,
            proportionalLayout: false,
        });
        splitview.layout(400, 500);

        const view1 = new Testview(0, 1000);
        const view2 = new Testview(0, 1000);

        splitview.addView(view1);
        splitview.addView(view2);

        const frames = mockAnimationFrames();
        const sashElement = otherContainer
            .getElementsByClassName('dv-sash')
            .item(0) as HTMLElement;

        expect(sashElement).toBeTruthy();
        expect([view1.size, view2.size]).toEqual([200, 200]);

        fireEvent(
            sashElement,
            new MouseEvent('pointerdown', { clientX: 50, clientY: 100 })
        );

        // expect a delta move of 70 - 50 = 20, driven from the owning document
        fireEvent(
            otherDocument,
            new MouseEvent('pointermove', { clientX: 70, clientY: 110 })
        );
        frames.flush();
        expect([view1.size, view2.size]).toEqual([220, 180]);

        fireEvent(
            otherDocument,
            new MouseEvent('pointerup', { clientX: 70, clientY: 110 })
        );

        // the drag has ended, so further moves must not resize
        fireEvent(
            otherDocument,
            new MouseEvent('pointermove', { clientX: 100, clientY: 110 })
        );
        expect([view1.size, view2.size]).toEqual([220, 180]);

        splitview.dispose();
    });

    test('should restore iframe pointer events on contextmenu during sash drag', () => {
        const addEventListenerSpy = jest.spyOn(document, 'addEventListener');
        const removeEventListenerSpy = jest.spyOn(
            document,
            'removeEventListener'
        );

        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
        });
        splitview.layout(400, 500);

        const view1 = new Testview(0, 1000);
        const view2 = new Testview(0, 1000);

        splitview.addView(view1, Sizing.Distribute);
        splitview.addView(view2, Sizing.Distribute);

        const sashElement = container
            .getElementsByClassName('dv-sash')
            .item(0) as HTMLElement;

        expect([view1.size, view2.size]).toEqual([200, 200]);
        expect(view1.element.parentElement!.style.pointerEvents).toBe('');
        expect(view2.element.parentElement!.style.pointerEvents).toBe('');

        fireEvent(
            sashElement,
            new MouseEvent('pointerdown', { clientX: 50, clientY: 100 })
        );

        // during a sash drag the views should have pointer-events disabled
        expect(view1.element.parentElement!.style.pointerEvents).toBe('none');
        expect(view2.element.parentElement!.style.pointerEvents).toBe('none');

        // simulate contextmenu event (e.g., right-click during drag)
        fireEvent(
            document,
            new MouseEvent('contextmenu', { clientX: 60, clientY: 105 })
        );

        // expect pointer-events on views to be restored after contextmenu
        expect(view1.element.parentElement!.style.pointerEvents).toBe('');
        expect(view2.element.parentElement!.style.pointerEvents).toBe('');

        addEventListenerSpy.mockRestore();
        removeEventListenerSpy.mockRestore();
    });

    test('setViewVisible', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
            proportionalLayout: false,
        });
        splitview.layout(900, 500);

        const view1 = new Testview(0, 1000);
        const view2 = new Testview(0, 1000);
        const view3 = new Testview(0, 1000);

        splitview.addView(view1);
        splitview.addView(view2);
        splitview.addView(view3);

        expect([view1.size, view2.size, view3.size]).toEqual([300, 300, 300]);

        splitview.setViewVisible(0, false);
        expect([view1.size, view2.size, view3.size]).toEqual([0, 300, 600]);

        splitview.setViewVisible(0, true);
        expect([view1.size, view2.size, view3.size]).toEqual([300, 300, 300]);
    });

    test('setViewVisible with one view having high layout priority', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
            proportionalLayout: false,
        });
        splitview.layout(900, 500);

        const view1 = new Testview(0, 1000);
        const view2 = new Testview(0, 1000, LayoutPriority.High);
        const view3 = new Testview(0, 1000);

        splitview.addView(view1);
        splitview.addView(view2);
        splitview.addView(view3);

        expect([view1.size, view2.size, view3.size]).toEqual([300, 300, 300]);

        splitview.setViewVisible(0, false);
        expect([view1.size, view2.size, view3.size]).toEqual([0, 600, 300]);

        splitview.setViewVisible(0, true);
        expect([view1.size, view2.size, view3.size]).toEqual([300, 300, 300]);
    });

    test('set view size', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
            proportionalLayout: false,
        });
        splitview.layout(900, 500);

        const view1 = new Testview(0, 1000);
        const view2 = new Testview(0, 1000);
        const view3 = new Testview(0, 1000);

        splitview.addView(view1);
        splitview.addView(view2);
        splitview.addView(view3);

        expect([view1.size, view2.size, view3.size]).toEqual([300, 300, 300]);

        // the view after the resized one gives or takes the difference
        view1.fireChangeEvent({ size: 0 });
        expect([view1.size, view2.size, view3.size]).toEqual([0, 600, 300]);

        view1.fireChangeEvent({ size: 300 });
        expect([view1.size, view2.size, view3.size]).toEqual([300, 300, 300]);
    });

    test('set view size with one view having high layout priority', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
            proportionalLayout: false,
        });
        splitview.layout(900, 500);

        const view1 = new Testview(0, 1000);
        const view2 = new Testview(0, 1000, LayoutPriority.High);
        const view3 = new Testview(0, 1000);

        splitview.addView(view1);
        splitview.addView(view2);
        splitview.addView(view3);

        expect([view1.size, view2.size, view3.size]).toEqual([300, 300, 300]);

        view1.fireChangeEvent({ size: 0 });
        expect([view1.size, view2.size, view3.size]).toEqual([0, 600, 300]);

        view1.fireChangeEvent({ size: 300 });
        expect([view1.size, view2.size, view3.size]).toEqual([300, 300, 300]);
    });

    test('under a margin a view keeps its size and the gaps come out of the room', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
            proportionalLayout: false,
            margin: 24,
        });
        splitview.layout(924, 500);

        const views = [
            new Testview(0, 1000),
            new Testview(0, 1000),
            new Testview(0, 1000),
            new Testview(0, 1000),
        ];
        splitview.addView(views[0]);
        expect(views[0].size).toBe(924);

        splitview.addView(views[1]);
        splitview.addView(views[2]);
        splitview.addView(views[3]);
        // four views, three margins: the views share what the margins leave
        const sizes = () => views.map((v) => v.size);
        expect(sizes()).toEqual([213, 213, 213, 213]);
        expect(splitview.getViewSize(0)).toBe(views[0].size);

        // hiding a view takes a margin out; the view before the hidden one's
        // neighbour at the end picks the room up and the others keep theirs
        splitview.setViewVisible(1, false);
        expect(sizes()).toEqual([213, 0, 213, 450]);

        splitview.setViewVisible(1, true);
        expect(sizes()).toEqual([213, 213, 213, 213]);

        // the splitview's own constraints include the gaps the views cannot use
        expect(splitview.minimumSize).toBe(3 * 24);
        expect(splitview.maximumSize).toBe(4 * 1000 + 3 * 24);
    });

    test('a size requested by a view under a margin is the size the view gets', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
            proportionalLayout: false,
            margin: 24,
        });
        splitview.layout(924, 500);

        const view1 = new Testview(0, 1000);
        const view2 = new Testview(0, 1000);
        const view3 = new Testview(0, 1000);
        splitview.addView(view1);
        splitview.addView(view2);
        splitview.addView(view3);

        view1.fireChangeEvent({ size: 300 });
        expect(view1.size).toBe(300);

        // asking again for the same size does not shrink the view
        view1.fireChangeEvent({ size: 300 });
        expect(view1.size).toBe(300);

        // the views still fill the splitview with their margins
        expect(view1.size + view2.size + view3.size + 2 * 24).toBe(924);
    });

    test('that margins are applied to view sizing', () => {
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
            proportionalLayout: false,
            margin: 24,
        });
        splitview.layout(924, 500);

        const view1 = new Testview(0, 1000);
        const view2 = new Testview(0, 1000);
        const view3 = new Testview(0, 1000);
        const view4 = new Testview(0, 1000);

        splitview.addView(view1);
        expect([view1.size]).toEqual([924]);

        splitview.addView(view2);
        expect([view1.size, view2.size]).toEqual([450, 450]); // 450 + 24 + 450  = 924

        splitview.addView(view3);
        expect([view1.size, view2.size, view3.size]).toEqual([292, 292, 292]); // 292 + 24 + 292 + 24 + 292 = 924

        splitview.addView(view4);
        expect([view1.size, view2.size, view3.size, view4.size]).toEqual([
            213, 213, 213, 213,
        ]); // 213 + 24 + 213 + 24 + 213 + 24 + 213 = 924

        let viewQuery = Array.from(
            container
                .querySelectorAll(
                    '.dv-split-view-container > .dv-view-container > .dv-view'
                )
                .entries()
        )
            .map(([i, e]) => e as HTMLElement)
            .map((e) => ({
                left: e.style.left,
                top: e.style.top,
                height: e.style.height,
                width: e.style.width,
            }));

        let sashQuery = Array.from(
            container
                .querySelectorAll(
                    '.dv-split-view-container > .dv-sash-container > .dv-sash'
                )
                .entries()
        )
            .map(([i, e]) => e as HTMLElement)
            .map((e) => ({
                left: e.style.left,
                top: e.style.top,
            }));

        // check HTMLElement positions since these are the ones that really matter

        expect(viewQuery).toEqual([
            { left: '0px', top: '', width: '213px', height: '' },
            // 213 + 24 = 237
            { left: '237px', top: '', width: '213px', height: '' },
            // 237 + 213 + 24 = 474
            { left: '474px', top: '', width: '213px', height: '' },
            // 474 + 213 + 24 = 474
            { left: '711px', top: '', width: '213px', height: '' },
            // 711 + 213 = 924
        ]);

        // 924 / 4 = 231 view size
        // 231 - (24*3/4) = 213 margin adjusted view size
        // 213 - 4/2 + 24/2 = 223
        expect(sashQuery).toEqual([
            // 213 - 4/2 + 24/2 = 223
            { left: '223px', top: '0px' },
            // 213 + 24 + 213 = 450
            // 450 - 4/2 + 24/2 = 460
            { left: '460px', top: '0px' },
            // 213 + 24 + 213 + 24 + 213 = 687
            // 687 - 4/2 + 24/2 = 697
            { left: '697px', top: '0px' },
        ]);

        splitview.setViewVisible(0, false);

        viewQuery = Array.from(
            container
                .querySelectorAll(
                    '.dv-split-view-container > .dv-view-container > .dv-view'
                )
                .entries()
        )
            .map(([i, e]) => e as HTMLElement)
            .map((e) => ({
                left: e.style.left,
                top: e.style.top,
                height: e.style.height,
                width: e.style.width,
            }));

        sashQuery = Array.from(
            container
                .querySelectorAll(
                    '.dv-split-view-container > .dv-sash-container > .dv-sash'
                )
                .entries()
        )
            .map(([i, e]) => e as HTMLElement)
            .map((e) => ({
                left: e.style.left,
                top: e.style.top,
            }));

        // the hidden view's margin goes with it; the other views keep their
        // sizes and the last one takes the room (213 + 213 + 24 = 450)
        expect(viewQuery).toEqual([
            { left: '0px', top: '', width: '0px', height: '' },
            { left: '0px', top: '', width: '213px', height: '' },
            // 213 + 24 = 237
            { left: '237px', top: '', width: '213px', height: '' },
            // 237 + 213 + 24 = 474
            { left: '474px', top: '', width: '450px', height: '' },
            // 474 + 450 = 924
        ]);

        expect(sashQuery).toEqual([
            // a hidden view's sash sits where the view would start
            { left: '0px', top: '0px' },
            // 213 - 4/2 + 24/2 = 223
            { left: '223px', top: '0px' },
            // 237 + 213 - 4/2 + 24/2 = 460
            { left: '460px', top: '0px' },
        ]);
    });
});

describe('a maximised splitview view', () => {
    function splitview() {
        const container = document.createElement('div');
        const view = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
            proportionalLayout: false,
        });
        view.layout(300, 100);
        const views = [0, 1, 2].map(() => new Testview(0, 1000));
        for (const v of views) {
            view.addView(v, Sizing.Distribute);
        }
        return {
            view,
            views,
            containers: () => [
                ...view.element.querySelectorAll<HTMLElement>('.dv-view'),
            ],
        };
    }

    test('covers the splitview while the others keep their sizes', () => {
        const { view, views, containers } = splitview();
        const layouts = jest.fn();
        for (const v of views) {
            v.onLayoutCalled(layouts);
        }

        view.setMaximizedView(1);

        expect(view.element.classList).toContain('dv-splitview-maximized');
        expect(containers()[1].classList).toContain('dv-view-maximized');
        expect([
            containers()[1].style.left,
            containers()[1].style.width,
        ]).toEqual(['0px', '100%']);
        expect([0, 1, 2].map((i) => view.getViewSize(i))).toEqual([
            100, 100, 100,
        ]);
        expect(layouts).not.toHaveBeenCalled();

        view.setMaximizedView(undefined);

        expect(view.element.classList).not.toContain('dv-splitview-maximized');
        expect([
            containers()[1].style.left,
            containers()[1].style.width,
        ]).toEqual(['100px', '100px']);
        expect(layouts).not.toHaveBeenCalled();
    });

    test('ends when the maximised view is removed', () => {
        const { view } = splitview();
        view.setMaximizedView(1);

        view.removeView(1);

        expect(view.element.classList).not.toContain('dv-splitview-maximized');
        expect(view.element.querySelector('.dv-view-maximized')).toBeNull();
    });

    test('throws for an index with no view', () => {
        const { view } = splitview();

        expect(() => view.setMaximizedView(3)).toThrow(
            'dockview: no view at index 3'
        );
    });
});
