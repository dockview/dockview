import { fireEvent } from '@testing-library/dom';
import { Emitter } from '../../events';
import {
    type IView,
    type LayoutPriority,
    Orientation,
    Splitview,
} from '../../splitview/splitview';
import { mockAnimationFrames } from '../__test_utils__/animationFrames';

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

function horizontal(
    views: TestView[],
    viewSizes: number[],
    options: { margin?: number; proportionalLayout?: boolean } = {}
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

function drag(sash: HTMLElement, from: number, to: number) {
    fireEvent(
        sash,
        new MouseEvent('pointerdown', { clientX: from, clientY: 0 })
    );
    fireEvent(
        document,
        new MouseEvent('pointermove', { clientX: to, clientY: 0 })
    );
}

function release(to: number) {
    fireEvent(
        document,
        new MouseEvent('pointerup', { clientX: to, clientY: 0 })
    );
}

afterEach(() => {
    jest.restoreAllMocks();
});

describe('a live sash drag lays out at most once per frame', () => {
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

    test('a second pointer on a sash finishes the drag in progress first', () => {
        const frames = mockAnimationFrames();
        const views = [new TestView(), new TestView(), new TestView()];
        const { splitview, sashes } = horizontal(views, [200, 200, 200]);
        const ends: number[][] = [];
        splitview.onDidSashEnd(() => ends.push(sizes(splitview)));

        fireEvent(
            sashes()[0],
            new MouseEvent('pointerdown', { clientX: 200, clientY: 0 })
        );
        fireEvent(
            document,
            new MouseEvent('pointermove', { clientX: 250, clientY: 0 })
        );
        expect(frames.pending()).toBe(1);

        // another finger on the second sash
        fireEvent(
            sashes()[1],
            new MouseEvent('pointerdown', { clientX: 400, clientY: 0 })
        );

        // the first drag ended at its last position, saved and reported
        expect(ends).toEqual([[250, 150, 200]]);
        expect(splitview.proportions).toEqual([
            250 / 600,
            150 / 600,
            200 / 600,
        ]);
        expect(frames.pending()).toBe(0);

        // the second drag starts from those sizes
        fireEvent(
            document,
            new MouseEvent('pointermove', { clientX: 450, clientY: 0 })
        );
        fireEvent(
            document,
            new MouseEvent('pointerup', { clientX: 450, clientY: 0 })
        );
        expect(ends).toEqual([
            [250, 150, 200],
            [250, 200, 150],
        ]);
    });

    test('disposing during a drag cancels the frame and stops listening', () => {
        const frames = mockAnimationFrames();
        const views = [new TestView(), new TestView()];
        const { splitview, sashes } = horizontal(views, [200, 200]);
        const ends = jest.fn();
        splitview.onDidSashEnd(ends);
        const removeEventListener = jest.spyOn(document, 'removeEventListener');

        fireEvent(
            sashes()[0],
            new MouseEvent('pointerdown', { clientX: 200, clientY: 0 })
        );
        fireEvent(
            document,
            new MouseEvent('pointermove', { clientX: 250, clientY: 0 })
        );
        expect(frames.pending()).toBe(1);

        splitview.dispose();

        expect(frames.pending()).toBe(0);
        const removed = removeEventListener.mock.calls.map(([type]) => type);
        expect(removed).toEqual(
            expect.arrayContaining([
                'pointermove',
                'pointerup',
                'pointercancel',
                'contextmenu',
            ])
        );

        // later pointer events reach nothing
        const layouts = views.map((v) => v.layoutCount);
        fireEvent(
            document,
            new MouseEvent('pointermove', { clientX: 300, clientY: 0 })
        );
        fireEvent(
            document,
            new MouseEvent('pointerup', { clientX: 300, clientY: 0 })
        );
        expect(frames.pending()).toBe(0);
        expect(views.map((v) => v.layoutCount)).toEqual(layouts);
        expect(ends).not.toHaveBeenCalled();
    });

    test('the frame comes from the window of the sash', () => {
        const mainFrames = mockAnimationFrames();
        const otherDocument = document.implementation.createHTMLDocument();
        const popoutFrames: FrameRequestCallback[] = [];
        const popoutWindow = {
            requestAnimationFrame: jest.fn((cb: FrameRequestCallback) => {
                popoutFrames.push(cb);
                return popoutFrames.length;
            }),
            cancelAnimationFrame: jest.fn(),
        };
        Object.defineProperty(otherDocument, 'defaultView', {
            configurable: true,
            get: () => popoutWindow,
        });

        const views = [new TestView(), new TestView()];
        const container = otherDocument.createElement('div');
        otherDocument.body.appendChild(container);
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
            proportionalLayout: true,
            descriptor: {
                size: 400,
                views: views.map((view) => ({ view, size: 200 })),
            },
        });
        splitview.layout(400, 100);

        fireEvent(
            sashesOf(container)[0],
            new MouseEvent('pointerdown', { clientX: 200, clientY: 0 })
        );
        fireEvent(
            otherDocument,
            new MouseEvent('pointermove', { clientX: 230, clientY: 0 })
        );

        expect(popoutWindow.requestAnimationFrame).toHaveBeenCalledTimes(1);
        expect(mainFrames.pending()).toBe(0);
        popoutFrames[0](0);
        expect(sizes(splitview)).toEqual([230, 170]);

        fireEvent(
            otherDocument,
            new MouseEvent('pointerup', { clientX: 230, clientY: 0 })
        );
        splitview.dispose();
    });
});

describe('a drag frame lays out only the views it resizes or moves', () => {
    test('a view the frame leaves in place is not laid out', () => {
        const frames = mockAnimationFrames();
        const views = [new TestView(), new TestView(), new TestView()];
        const { splitview, sashes } = horizontal(views, [200, 200, 200]);
        const before = views.map((v) => v.layoutCount);

        drag(sashes()[0], 200, 220);
        frames.flush();

        expect(sizes(splitview)).toEqual([220, 180, 200]);
        expect(views.map((v, i) => v.layoutCount - before[i])).toEqual([
            1, 1, 0,
        ]);

        // the frame already applied the last move: nothing left to lay out
        release(220);
        expect(views.map((v, i) => v.layoutCount - before[i])).toEqual([
            1, 1, 0,
        ]);
    });

    test('a view the frame moves without resizing is laid out', () => {
        const frames = mockAnimationFrames();
        // the middle view is at its minimum, so the drag pushes it along
        const views = [new TestView(), new TestView(100), new TestView()];
        const { splitview, sashes } = horizontal(views, [200, 100, 200]);
        const before = views.map((v) => v.layoutCount);

        drag(sashes()[0], 200, 250);
        frames.flush();

        expect(sizes(splitview)).toEqual([250, 100, 150]);
        expect(views.map((v, i) => v.layoutCount - before[i])).toEqual([
            1, 1, 1,
        ]);

        release(250);
    });

    test('a frame that snaps a view lays out every view', () => {
        const frames = mockAnimationFrames();
        // With a gap, hiding the second view moves the third one back by a
        // gap without changing any size before it: the first view, capped at
        // 400, takes exactly what the second gives up, and the third has a
        // fixed size. The freed gap goes to the last view.
        const views = [
            new TestView(0, 400),
            new TestView(100, Number.POSITIVE_INFINITY, undefined, true),
            new TestView(200, 200),
            new TestView(),
        ];
        const { splitview, sashes } = horizontal(views, [200, 200, 200, 200], {
            margin: 8,
        });
        const before = views.map((v) => v.layoutCount);

        drag(sashes()[0], 200, 580);
        frames.flush();

        expect(splitview.isViewVisible(1)).toBe(false);
        expect(sizes(splitview)).toEqual([400, 0, 200, 208]);
        expect(views.map((v, i) => v.layoutCount - before[i])).toEqual([
            1, 1, 1, 1,
        ]);

        release(580);
    });

    test('a move applied at release lays out every view', () => {
        const frames = mockAnimationFrames();
        const views = [new TestView(), new TestView(), new TestView()];
        const { splitview, sashes } = horizontal(views, [200, 200, 200]);
        const before = views.map((v) => v.layoutCount);

        drag(sashes()[0], 200, 220);
        release(220);

        expect(frames.pending()).toBe(0);
        expect(sizes(splitview)).toEqual([220, 180, 200]);
        expect(views.map((v, i) => v.layoutCount - before[i])).toEqual([
            1, 1, 1,
        ]);
    });
});

describe('snapping a view hidden at the start of a drag', () => {
    test('open and shut again, it keeps the size it had when hidden', () => {
        const frames = mockAnimationFrames();
        const views = [
            new TestView(),
            new TestView(100, Number.POSITIVE_INFINITY, undefined, true),
            new TestView(),
        ];
        const { splitview, sashes } = horizontal(views, [200, 150, 250], {
            proportionalLayout: false,
        });
        splitview.setViewVisible(1, false);
        let ends = 0;
        splitview.onDidSashEnd(() => ends++);

        drag(sashes()[1], 200, 300);
        frames.flush();
        expect(splitview.isViewVisible(1)).toBe(true);
        fireEvent(
            document,
            new MouseEvent('pointermove', { clientX: 40, clientY: 0 })
        );
        frames.flush();
        release(40);

        expect(splitview.isViewVisible(1)).toBe(false);
        expect(sizes(splitview)).toEqual([40, 0, 560]);
        expect(ends).toBe(1);
        splitview.setViewVisible(1, true);
        expect(splitview.getViewSize(1)).toBe(150);
    });
});

describe('cancelling a sash drag', () => {
    function pressEscape() {
        const event = new KeyboardEvent('keydown', {
            key: 'Escape',
            bubbles: true,
            cancelable: true,
        });
        document.body.dispatchEvent(event);
        return event;
    }

    function pointerCancel() {
        fireEvent(document, new MouseEvent('pointercancel'));
    }

    const cancels: [string, () => void][] = [
        ['Escape', () => pressEscape()],
        ['pointercancel', pointerCancel],
    ];

    test.each(
        cancels
    )('%s restores the start sizes with one layout and no events', (_, cancel) => {
        const frames = mockAnimationFrames();
        const views = [new TestView(), new TestView(), new TestView()];
        const { splitview, sashes } = horizontal(views, [200, 200, 200]);
        const proportions = splitview.proportions;
        let ends = 0;
        splitview.onDidSashEnd(() => ends++);

        drag(sashes()[0], 200, 260);
        frames.flush();
        expect(sizes(splitview)).toEqual([260, 140, 200]);
        const before = views.map((v) => v.layoutCount);

        cancel();

        expect(sizes(splitview)).toEqual([200, 200, 200]);
        expect(views.map((v) => v.size)).toEqual([200, 200, 200]);
        expect(views.map((v, i) => v.layoutCount - before[i])).toEqual([
            1, 1, 1,
        ]);
        expect(ends).toBe(0);
        expect(splitview.proportions).toEqual(proportions);

        // the drag is over: later moves and the release do nothing
        fireEvent(
            document,
            new MouseEvent('pointermove', { clientX: 300, clientY: 0 })
        );
        release(300);
        expect(frames.pending()).toBe(0);
        expect(sizes(splitview)).toEqual([200, 200, 200]);
        expect(ends).toBe(0);
    });

    test.each(
        cancels
    )('%s drops a move still waiting for its frame', (_, cancel) => {
        const frames = mockAnimationFrames();
        const views = [new TestView(), new TestView()];
        const { splitview, sashes } = horizontal(views, [200, 200]);
        const before = views.map((v) => v.layoutCount);

        drag(sashes()[0], 200, 260);
        expect(frames.pending()).toBe(1);

        cancel();

        expect(frames.pending()).toBe(0);
        expect(sizes(splitview)).toEqual([200, 200]);
        // nothing was applied, so nothing is laid out again
        expect(views.map((v) => v.layoutCount)).toEqual(before);
    });

    test.each(cancels)('%s shows a view the drag snapped shut', (_, cancel) => {
        const frames = mockAnimationFrames();
        const views = [
            new TestView(),
            new TestView(100, Number.POSITIVE_INFINITY, undefined, true),
            new TestView(),
        ];
        const { splitview, sashes } = horizontal(views, [200, 200, 200], {
            margin: 8,
        });

        drag(sashes()[0], 200, 600);
        frames.flush();
        expect(splitview.isViewVisible(1)).toBe(false);

        cancel();

        expect(splitview.isViewVisible(1)).toBe(true);
        expect(sizes(splitview)).toEqual([200, 200, 200]);
        expect(views.map((v) => v.size)).toEqual([200, 200, 200]);
    });

    test.each(
        cancels
    )('%s hides a view the drag snapped open, keeping its size', (_, cancel) => {
        const frames = mockAnimationFrames();
        const views = [
            new TestView(),
            new TestView(100, Number.POSITIVE_INFINITY, undefined, true),
            new TestView(),
        ];
        const { splitview, sashes } = horizontal(views, [200, 150, 250]);
        splitview.setViewVisible(1, false);
        expect(sizes(splitview)).toEqual([200, 0, 400]);

        drag(sashes()[1], 200, 300);
        frames.flush();
        expect(splitview.isViewVisible(1)).toBe(true);

        cancel();

        expect(splitview.isViewVisible(1)).toBe(false);
        expect(sizes(splitview)).toEqual([200, 0, 400]);

        // shown again, it comes back at the size it had when hidden
        splitview.setViewVisible(1, true);
        expect(splitview.getViewSize(1)).toBe(150);
    });

    test.each(
        cancels
    )('%s keeps the size of a view the drag snapped open and shut again', (_, cancel) => {
        const frames = mockAnimationFrames();
        const views = [
            new TestView(),
            new TestView(100, Number.POSITIVE_INFINITY, undefined, true),
            new TestView(),
        ];
        // without proportions, nothing rescales the kept size on cancel
        const { splitview, sashes } = horizontal(views, [200, 150, 250], {
            proportionalLayout: false,
        });
        splitview.setViewVisible(1, false);

        drag(sashes()[1], 200, 300);
        frames.flush();
        expect(splitview.isViewVisible(1)).toBe(true);
        fireEvent(
            document,
            new MouseEvent('pointermove', { clientX: 0, clientY: 0 })
        );
        frames.flush();
        expect(splitview.isViewVisible(1)).toBe(false);

        cancel();

        expect(sizes(splitview)).toEqual([200, 0, 400]);
        splitview.setViewVisible(1, true);
        expect(splitview.getViewSize(1)).toBe(150);
    });

    test.each(
        cancels
    )('%s keeps the size of a view snapped open and shut with no other change', (_, cancel) => {
        const frames = mockAnimationFrames();
        const views = [
            // at its minimum, so snapping B shut puts every size back
            new TestView(200),
            new TestView(100, Number.POSITIVE_INFINITY, undefined, true),
            new TestView(),
        ];
        const { splitview, sashes } = horizontal(views, [200, 150, 250], {
            proportionalLayout: false,
        });
        splitview.setViewVisible(1, false);

        drag(sashes()[1], 200, 300);
        frames.flush();
        expect(splitview.isViewVisible(1)).toBe(true);
        fireEvent(
            document,
            new MouseEvent('pointermove', { clientX: 200, clientY: 0 })
        );
        frames.flush();
        expect(sizes(splitview)).toEqual([200, 0, 400]);

        cancel();

        splitview.setViewVisible(1, true);
        expect(splitview.getViewSize(1)).toBe(150);
    });

    test.each(
        cancels
    )('%s restores the kept size of a view shown, resized and hidden mid-drag', (_, cancel) => {
        const frames = mockAnimationFrames();
        const views = [
            new TestView(),
            new TestView(100, Number.POSITIVE_INFINITY, undefined, true),
            new TestView(),
        ];
        const { splitview, sashes } = horizontal(views, [200, 150, 250], {
            proportionalLayout: false,
        });
        splitview.setViewVisible(1, false);

        drag(sashes()[0], 200, 190);
        frames.flush();
        splitview.setViewVisible(1, true);
        splitview.resizeView(1, 120);
        splitview.setViewVisible(1, false);

        cancel();

        expect(sizes(splitview)).toEqual([200, 0, 400]);
        splitview.setViewVisible(1, true);
        expect(splitview.getViewSize(1)).toBe(150);
    });

    test.each(
        cancels
    )('%s leaves a size held for when the views fit', (_, cancel) => {
        const frames = mockAnimationFrames();
        const views = [new TestView(50), new TestView(50), new TestView(50)];
        const container = document.createElement('div');
        const splitview = new Splitview(container, {
            orientation: Orientation.HORIZONTAL,
            proportionalLayout: true,
            descriptor: {
                size: 120,
                views: views.map((view) => ({ view, size: 40 })),
            },
        });
        splitview.layout(120, 100);
        // too small for three views: the size is held
        splitview.resizeView(0, 400);
        // two views fit, but nothing has laid out since
        splitview.setViewVisible(2, false);
        expect(sizes(splitview)).toEqual([50, 70, 0]);

        drag(sashesOf(container)[0], 50, 56);
        frames.flush();
        cancel();

        expect(sizes(splitview)).toEqual([50, 70, 0]);
        // the next layout applies the held size
        splitview.layout(600, 100);
        expect(splitview.getViewSize(0)).toBe(400);
    });

    test.each(
        cancels
    )('%s restores the start sizes after a mid-drag resize of a view', (_, cancel) => {
        const frames = mockAnimationFrames();
        const views = [new TestView(), new TestView(), new TestView()];
        const { splitview, sashes } = horizontal(views, [200, 200, 200]);

        drag(sashes()[0], 200, 260);
        frames.flush();
        // saves the mid-drag sizes as the proportions
        splitview.resizeView(2, 100);
        expect(sizes(splitview)).not.toEqual([200, 200, 200]);

        cancel();

        expect(sizes(splitview)).toEqual([200, 200, 200]);
        expect(views.map((v) => v.size)).toEqual([200, 200, 200]);

        // and the start proportions, for the layouts that follow
        splitview.layout(900, 100);
        expect(sizes(splitview)).toEqual([300, 300, 300]);
    });

    function withPointerId<T extends Event>(event: T, pointerId: number): T {
        Object.defineProperty(event, 'pointerId', { value: pointerId });
        return event;
    }

    test("another pointer's pointercancel leaves the drag alone", () => {
        const frames = mockAnimationFrames();
        const views = [new TestView(), new TestView()];
        const { splitview, sashes } = horizontal(views, [200, 200]);
        let ends = 0;
        splitview.onDidSashEnd(() => ends++);

        fireEvent(
            sashes()[0],
            withPointerId(
                new MouseEvent('pointerdown', { clientX: 200, clientY: 0 }),
                1
            )
        );
        fireEvent(
            document,
            withPointerId(
                new MouseEvent('pointermove', { clientX: 260, clientY: 0 }),
                1
            )
        );
        frames.flush();

        // a second finger, scrolling a panel, is taken over by the browser
        fireEvent(document, withPointerId(new MouseEvent('pointercancel'), 2));
        expect(sizes(splitview)).toEqual([260, 140]);

        // the drag goes on, and its own pointer can still cancel it
        fireEvent(
            document,
            withPointerId(
                new MouseEvent('pointermove', { clientX: 280, clientY: 0 }),
                1
            )
        );
        frames.flush();
        expect(sizes(splitview)).toEqual([280, 120]);

        fireEvent(document, withPointerId(new MouseEvent('pointercancel'), 1));
        expect(sizes(splitview)).toEqual([200, 200]);
        expect(ends).toBe(0);
    });

    test("another pointer's moves and release leave the drag alone", () => {
        const frames = mockAnimationFrames();
        const views = [new TestView(), new TestView()];
        const { splitview, sashes } = horizontal(views, [200, 200]);
        let ends = 0;
        splitview.onDidSashEnd(() => ends++);

        fireEvent(
            sashes()[0],
            withPointerId(
                new MouseEvent('pointerdown', { clientX: 200, clientY: 0 }),
                1
            )
        );
        fireEvent(
            document,
            withPointerId(
                new MouseEvent('pointermove', { clientX: 260, clientY: 0 }),
                1
            )
        );
        frames.flush();

        fireEvent(
            document,
            withPointerId(
                new MouseEvent('pointermove', { clientX: 300, clientY: 0 }),
                2
            )
        );
        frames.flush();
        fireEvent(
            document,
            withPointerId(
                new MouseEvent('pointerup', { clientX: 300, clientY: 0 }),
                2
            )
        );
        expect(sizes(splitview)).toEqual([260, 140]);
        expect(ends).toBe(0);

        fireEvent(
            document,
            withPointerId(
                new MouseEvent('pointerup', { clientX: 260, clientY: 0 }),
                1
            )
        );
        expect(sizes(splitview)).toEqual([260, 140]);
        expect(ends).toBe(1);
    });

    test('Escape after the splitview was resized mid-drag still fills it', () => {
        const frames = mockAnimationFrames();
        const views = [new TestView(), new TestView(), new TestView()];
        const { splitview, sashes } = horizontal(views, [200, 200, 200]);

        drag(sashes()[0], 200, 260);
        frames.flush();
        splitview.layout(900, 100);

        pressEscape();

        // the start proportions, at the new size
        expect(sizes(splitview)).toEqual([300, 300, 300]);
        expect(views.map((v) => v.size)).toEqual([300, 300, 300]);
    });

    test('Escape is consumed by the drag and goes no further', () => {
        mockAnimationFrames();
        const views = [new TestView(), new TestView()];
        const { sashes } = horizontal(views, [200, 200]);
        const seen = jest.fn();
        document.addEventListener('keydown', seen);

        try {
            drag(sashes()[0], 200, 260);
            const event = pressEscape();
            expect(event.defaultPrevented).toBe(true);
            expect(seen).not.toHaveBeenCalled();

            // with no drag in progress, Escape is left alone
            const later = pressEscape();
            expect(later.defaultPrevented).toBe(false);
            expect(seen).toHaveBeenCalledTimes(1);
        } finally {
            document.removeEventListener('keydown', seen);
        }
    });

    test('other keys do not cancel the drag', () => {
        const frames = mockAnimationFrames();
        const views = [new TestView(), new TestView()];
        const { splitview, sashes } = horizontal(views, [200, 200]);

        drag(sashes()[0], 200, 260);
        document.body.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
        );
        frames.flush();
        release(260);

        expect(sizes(splitview)).toEqual([260, 140]);
    });

    test('a right-click during a live drag still commits it', () => {
        const frames = mockAnimationFrames();
        const views = [new TestView(), new TestView()];
        const { splitview, sashes } = horizontal(views, [200, 200]);
        let ends = 0;
        splitview.onDidSashEnd(() => ends++);

        drag(sashes()[0], 200, 260);
        fireEvent(document, new MouseEvent('contextmenu'));

        expect(frames.pending()).toBe(0);
        expect(sizes(splitview)).toEqual([260, 140]);
        expect(ends).toBe(1);
    });

    test('a cancelled drag is not the first tap of a double tap', () => {
        const frames = mockAnimationFrames();
        const views = [new TestView(), new TestView()];
        const { splitview, sashes } = horizontal(views, [100, 300]);
        const touchDown = () => {
            const down = new MouseEvent('pointerdown', {
                clientX: 100,
                clientY: 0,
            });
            Object.defineProperty(down, 'pointerType', { value: 'touch' });
            fireEvent(sashes()[0], down);
        };

        touchDown();
        fireEvent(
            document,
            new MouseEvent('pointermove', { clientX: 160, clientY: 0 })
        );
        frames.flush();
        pressEscape();
        expect(sizes(splitview)).toEqual([100, 300]);

        // the next tap starts a drag rather than evening the views
        touchDown();
        release(100);
        expect(sizes(splitview)).toEqual([100, 300]);
    });
});
