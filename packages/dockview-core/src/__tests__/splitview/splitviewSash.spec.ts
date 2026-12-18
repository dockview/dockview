import { fireEvent } from '@testing-library/dom';
import { Emitter } from '../../events';
import {
    IView,
    LayoutPriority,
    Orientation,
    Splitview,
} from '../../splitview/splitview';
import { GridviewComponent } from '../../gridview/gridviewComponent';
import { GridviewPanel } from '../../gridview/gridviewPanel';
import { DockviewComponent } from '../../dockview/dockviewComponent';
import { IContentRenderer } from '../../dockview/types';
import { Orientation as GridOrientation } from '../../splitview/splitview';

class TestView implements IView {
    readonly element = document.createElement('div');
    readonly onDidChange = new Emitter<{
        size?: number;
        orthogonalSize?: number;
    }>().event;
    layoutCount = 0;
    size = 0;

    constructor(
        readonly minimumSize = 0,
        readonly maximumSize = Number.POSITIVE_INFINITY,
        readonly priority?: LayoutPriority,
        readonly snap = false
    ) {}

    layout(size: number): void {
        this.size = size;
        this.layoutCount++;
    }

    setVisible(): void {
        // noop
    }

    dispose(): void {
        // noop
    }
}

/** Queues `requestAnimationFrame` callbacks until the test flushes them. */
function mockAnimationFrames() {
    let callbacks = new Map<number, FrameRequestCallback>();
    let next = 1;
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
        const id = next++;
        callbacks.set(id, cb);
        return id;
    });
    jest.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
        callbacks.delete(id);
    });
    return {
        flush: () => {
            const run = callbacks;
            callbacks = new Map();
            run.forEach((cb) => cb(performance.now()));
            return run.size;
        },
        pending: () => callbacks.size,
    };
}

function horizontal(
    views: TestView[],
    viewSizes: number[],
    options: { margin?: number; disableSashDoubleClick?: boolean } = {}
) {
    const container = document.createElement('div');
    const margin = options.margin ?? 0;
    const size =
        viewSizes.reduce((a, b) => a + b, 0) +
        margin * Math.max(0, views.length - 1);
    const splitview = new Splitview(container, {
        orientation: Orientation.HORIZONTAL,
        proportionalLayout: true,
        descriptor: {
            size,
            views: views.map((view, i) => ({ view, size: viewSizes[i] })),
        },
        ...options,
    });
    splitview.layout(size, 100);
    expect(sizes(splitview)).toEqual(viewSizes);
    return { splitview, container, sashes: () => sashesOf(container) };
}

function sashesOf(root: Element): HTMLElement[] {
    return Array.from(root.querySelectorAll('.dv-sash')) as HTMLElement[];
}

function sizes(splitview: Splitview): number[] {
    return Array.from({ length: splitview.length }, (_, i) =>
        splitview.getViewSize(i)
    );
}

afterEach(() => {
    jest.restoreAllMocks();
});

describe('DV-132: live sash drag lays out at most once per frame', () => {
    test('several pointer moves in one frame cause one layout', () => {
        const frames = mockAnimationFrames();
        const views = [new TestView(), new TestView()];
        const { splitview, sashes } = horizontal(views, [200, 200]);
        const before = views.map((v) => v.layoutCount);

        fireEvent(
            sashes()[0],
            new MouseEvent('pointerdown', { clientX: 200, clientY: 0 })
        );
        for (const x of [205, 210, 215, 220]) {
            fireEvent(
                document,
                new MouseEvent('pointermove', { clientX: x, clientY: 0 })
            );
        }

        // nothing has moved yet: one frame is pending
        expect(views.map((v) => v.layoutCount)).toEqual(before);
        expect(frames.pending()).toBe(1);

        expect(frames.flush()).toBe(1);
        expect(views.map((v, i) => v.layoutCount - before[i])).toEqual([1, 1]);
        expect(sizes(splitview)).toEqual([220, 180]);

        fireEvent(
            document,
            new MouseEvent('pointerup', { clientX: 220, clientY: 0 })
        );
    });

    test('release applies the last position at once and cancels the frame', () => {
        const frames = mockAnimationFrames();
        const views = [new TestView(), new TestView()];
        const { splitview, sashes } = horizontal(views, [200, 200]);
        const ends: number[][] = [];
        splitview.onDidSashEnd(() => ends.push(sizes(splitview)));

        fireEvent(
            sashes()[0],
            new MouseEvent('pointerdown', { clientX: 200, clientY: 0 })
        );
        fireEvent(
            document,
            new MouseEvent('pointermove', { clientX: 150, clientY: 0 })
        );
        fireEvent(
            document,
            new MouseEvent('pointerup', { clientX: 150, clientY: 0 })
        );

        // final sizes are exact without waiting for a frame, and
        // onDidSashEnd sees them
        expect(sizes(splitview)).toEqual([150, 250]);
        expect(ends).toEqual([[150, 250]]);
        expect(frames.pending()).toBe(0);
        expect(splitview.proportions).toEqual([150 / 400, 250 / 400]);
    });

    test('final sizes match an unthrottled drag, with limits', () => {
        mockAnimationFrames();
        const views = [new TestView(100), new TestView(0, 250)];
        const { splitview, sashes } = horizontal(views, [200, 200]);

        fireEvent(
            sashes()[0],
            new MouseEvent('pointerdown', { clientX: 200, clientY: 0 })
        );
        for (const x of [100, 20, 0]) {
            fireEvent(
                document,
                new MouseEvent('pointermove', { clientX: x, clientY: 0 })
            );
        }
        fireEvent(
            document,
            new MouseEvent('pointerup', { clientX: 0, clientY: 0 })
        );

        // view 2's maximum (250) stops the sash before view 1's minimum
        expect(sizes(splitview)).toEqual([150, 250]);
    });
});

describe('DV-133: sash double-click', () => {
    test('evens the two neighbours', () => {
        const views = [new TestView(), new TestView(), new TestView()];
        const { splitview, sashes } = horizontal(views, [100, 300, 200]);
        let ends = 0;
        splitview.onDidSashEnd(() => ends++);

        fireEvent.dblClick(sashes()[0]);

        expect(sizes(splitview)).toEqual([200, 200, 200]);
        expect(ends).toBe(1);
        // the proportions are saved: a later resize keeps the split
        splitview.layout(1200, 100);
        expect(sizes(splitview)).toEqual([400, 400, 400]);
    });

    test('only the two neighbours change', () => {
        const views = [new TestView(), new TestView(), new TestView()];
        const { splitview, sashes } = horizontal(views, [100, 300, 200]);

        fireEvent.dblClick(sashes()[1]);

        expect(sizes(splitview)).toEqual([100, 250, 250]);
    });

    test('respects the neighbours limits', () => {
        const views = [new TestView(0, 150), new TestView()];
        const { splitview, sashes } = horizontal(views, [100, 300]);

        fireEvent.dblClick(sashes()[0]);

        expect(sizes(splitview)).toEqual([150, 250]);

        const views2 = [new TestView(), new TestView(300)];
        const s2 = horizontal(views2, [50, 350]);
        fireEvent.dblClick(s2.sashes()[0]);
        expect(sizes(s2.splitview)).toEqual([100, 300]);
    });

    test('does nothing when a neighbour has a fixed size', () => {
        const views = [new TestView(100, 100), new TestView()];
        const { splitview, sashes } = horizontal(views, [100, 300]);
        let ends = 0;
        splitview.onDidSashEnd(() => ends++);

        fireEvent.dblClick(sashes()[0]);

        expect(sizes(splitview)).toEqual([100, 300]);
        expect(ends).toBe(0);
    });

    test('does nothing when disabled (locked) or turned off', () => {
        const views = [new TestView(), new TestView()];
        const { splitview, sashes } = horizontal(views, [100, 300]);

        splitview.disabled = true;
        fireEvent.dblClick(sashes()[0]);
        expect(sizes(splitview)).toEqual([100, 300]);

        splitview.disabled = false;
        splitview.disableSashDoubleClick = true;
        fireEvent.dblClick(sashes()[0]);
        expect(sizes(splitview)).toEqual([100, 300]);

        splitview.disableSashDoubleClick = false;
        fireEvent.dblClick(sashes()[0]);
        expect(sizes(splitview)).toEqual([200, 200]);
    });

    test('skips a hidden neighbour for the nearest visible view', () => {
        const views = [new TestView(), new TestView(), new TestView()];
        const { splitview, sashes } = horizontal(views, [100, 200, 300]);
        splitview.setViewVisible(1, false);
        const [a, , c] = sizes(splitview);
        expect(a + c).toBe(600);

        fireEvent.dblClick(sashes()[0]);

        expect(sizes(splitview)).toEqual([300, 0, 300]);
    });

    test('keeps whole extents under a margin', () => {
        // three views with a 5px margin: each view's extent is its size plus
        // a third of the two gaps, and the extents are whole
        const share = 10 / 3;
        const views = [new TestView(), new TestView(), new TestView()];
        const { splitview, sashes } = horizontal(
            views,
            [100 - share, 300 - share, 200 - share],
            { margin: 5 }
        );

        fireEvent.dblClick(sashes()[0]);

        const extents = sizes(splitview).map(
            (size) => Math.round((size + share) * 1e6) / 1e6
        );
        expect(extents).toEqual([200, 200, 200]);
    });

    test('shift-double-click evens every resizable view; fixed views keep their size', () => {
        const views = [
            new TestView(),
            new TestView(50, 50),
            new TestView(),
            new TestView(),
        ];
        const { splitview, sashes } = horizontal(views, [100, 50, 400, 100]);
        let ends = 0;
        splitview.onDidSashEnd(() => ends++);

        fireEvent.dblClick(sashes()[2], { shiftKey: true });

        expect(sizes(splitview)).toEqual([200, 50, 200, 200]);
        expect(ends).toBe(1);
    });

    test('a real double-click also runs two zero-length drags', () => {
        // pointerdown/pointerup of each click start and end a drag that
        // moves nothing, and each fires onDidSashEnd today
        const views = [new TestView(), new TestView()];
        const { splitview, sashes } = horizontal(views, [100, 300]);
        let ends = 0;
        splitview.onDidSashEnd(() => ends++);
        const sash = sashes()[0];

        for (let i = 0; i < 2; i++) {
            fireEvent(
                sash,
                new MouseEvent('pointerdown', { clientX: 100, clientY: 0 })
            );
            fireEvent(
                document,
                new MouseEvent('pointerup', { clientX: 100, clientY: 0 })
            );
        }
        fireEvent.dblClick(sash);

        expect(sizes(splitview)).toEqual([200, 200]);
        expect(ends).toBe(3);
    });
});

class GridPanel extends GridviewPanel {
    constructor(id: string) {
        super(id, 'default');
    }
    getComponent() {
        return {
            update: () => {
                /* noop */
            },
            dispose: () => {
                /* noop */
            },
        };
    }
}

describe('DV-133: gridview and dockview', () => {
    function grid(locked = false) {
        const container = document.createElement('div');
        const gridview = new GridviewComponent(container, {
            proportionalLayout: true,
            orientation: GridOrientation.HORIZONTAL,
            createComponent: (options) => new GridPanel(options.id),
        });
        // GridviewComponent has no `locked` option; only the class setter
        gridview.locked = locked;
        gridview.layout(900, 600);
        gridview.addPanel({ id: 'a', component: 'default' });
        gridview.addPanel({
            id: 'b',
            component: 'default',
            position: { referencePanel: 'a', direction: 'right' },
        });
        gridview.addPanel({
            id: 'c',
            component: 'default',
            position: { referencePanel: 'b', direction: 'below' },
        });
        return { gridview, container };
    }

    test('double-click on a grid sash evens the neighbours and fires one layout change', async () => {
        const { gridview, container } = grid();
        const a = gridview.getPanel('a')!;
        const b = gridview.getPanel('b')!;
        a.api.setSize({ width: 200 });
        expect([a.width, b.width]).toEqual([200, 700]);
        let changes = 0;
        gridview.onDidLayoutChange(() => changes++);

        // the root splitview's sash is the first in document order
        fireEvent.dblClick(sashesOf(container)[0]);

        expect([a.width, b.width]).toEqual([450, 450]);
        // onDidLayoutChange is buffered to a microtask
        await Promise.resolve();
        expect(changes).toBe(1);
        // the nested column (b over c) is untouched along its own axis
        expect(b.height + gridview.getPanel('c')!.height).toBe(600);
    });

    test('nested sash evens the column', () => {
        const { gridview, container } = grid();
        const b = gridview.getPanel('b')!;
        const c = gridview.getPanel('c')!;
        b.api.setSize({ height: 100 });
        expect([b.height, c.height]).toEqual([100, 500]);

        const nested = sashesOf(container)[1];
        fireEvent.dblClick(nested);

        expect([b.height, c.height]).toEqual([300, 300]);
    });

    test('a locked grid ignores the double-click', () => {
        const { gridview, container } = grid(true);
        const a = gridview.getPanel('a')!;
        a.api.setSize({ width: 200 });
        expect(a.width).toBe(200);

        fireEvent.dblClick(sashesOf(container)[0]);

        expect(a.width).toBe(200);
    });

    test('edge group sashes ignore the double-click', () => {
        const container = document.createElement('div');
        const dockview = new DockviewComponent(container, {
            createComponent: () =>
                ({
                    element: document.createElement('div'),
                    init: () => undefined,
                    layout: () => undefined,
                    dispose: () => undefined,
                }) as IContentRenderer,
        });
        dockview.layout(1000, 600);
        dockview.addPanel({ id: 'p1', component: 'default' });
        dockview.addEdgeGroup('left', { id: 'edge-left', initialSize: 200 });
        dockview.addPanel({
            id: 'e1',
            component: 'default',
            position: { referenceGroup: 'edge-left', direction: 'within' },
        });
        const outer = (dockview as any)._shellManager._outerSplitview;
        const before = outer.getViewSize(0);
        expect(before).toBeGreaterThan(0);

        const shellSashes = Array.from(
            dockview.rootElement.querySelectorAll(
                ':scope > .dv-split-view-container > .dv-sash-container > .dv-sash'
            )
        ) as HTMLElement[];
        expect(shellSashes.length).toBe(1);
        fireEvent.dblClick(shellSashes[0]);

        expect(outer.getViewSize(0)).toBe(before);

        // control: the same double-click would split the edge sash evenly
        // if the shell did not turn it off
        outer.disableSashDoubleClick = false;
        fireEvent.dblClick(shellSashes[0]);
        expect(outer.getViewSize(0)).not.toBe(before);
        dockview.dispose();
    });
});
