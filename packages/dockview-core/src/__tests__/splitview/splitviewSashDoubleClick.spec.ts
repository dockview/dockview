import { fireEvent } from '@testing-library/dom';
import { Emitter } from '../../events';
import {
    type IView,
    type LayoutPriority,
    Orientation,
    Splitview,
} from '../../splitview/splitview';
import { SplitviewComponent } from '../../splitview/splitviewComponent';
import { SplitviewPanel } from '../../splitview/splitviewPanel';

class TestView implements IView {
    readonly element = document.createElement('div');
    readonly onDidChange = new Emitter<{
        size?: number;
        orthogonalSize?: number;
    }>().event;

    constructor(
        readonly minimumSize = 0,
        readonly maximumSize = Number.POSITIVE_INFINITY,
        readonly priority?: LayoutPriority
    ) {}

    layout(): void {
        // noop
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

    let ends = 0;
    splitview.onDidSashEnd(() => ends++);

    return {
        splitview,
        sashes: () =>
            Array.from(container.querySelectorAll('.dv-sash')) as HTMLElement[],
        ends: () => ends,
    };
}

function sizes(splitview: Splitview): number[] {
    return Array.from({ length: splitview.length }, (_, i) =>
        splitview.getViewSize(i)
    );
}

/** A `pointerdown` then `pointerup` at `x` that moves nothing. */
function click(
    sash: HTMLElement,
    x: number,
    pointerType = 'mouse',
    init: MouseEventInit = {}
) {
    const down = new MouseEvent('pointerdown', {
        clientX: x,
        clientY: 0,
        ...init,
    });
    Object.defineProperty(down, 'pointerType', { value: pointerType });
    fireEvent(sash, down);
    fireEvent(
        document,
        new MouseEvent('pointerup', { clientX: x, clientY: 0 })
    );
}

afterEach(() => {
    jest.restoreAllMocks();
});

describe('sash double-click', () => {
    test('evens the two neighbours and reports it as a finished drag', () => {
        const views = [new TestView(), new TestView(), new TestView()];
        const { splitview, sashes, ends } = horizontal(views, [100, 300, 200]);

        fireEvent.dblClick(sashes()[0]);

        expect(sizes(splitview)).toEqual([200, 200, 200]);
        expect(ends()).toBe(1);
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

    test("respects the neighbours' limits", () => {
        const a = horizontal(
            [new TestView(0, 150), new TestView()],
            [100, 300]
        );
        fireEvent.dblClick(a.sashes()[0]);
        expect(sizes(a.splitview)).toEqual([150, 250]);

        const b = horizontal([new TestView(), new TestView(300)], [50, 350]);
        fireEvent.dblClick(b.sashes()[0]);
        expect(sizes(b.splitview)).toEqual([100, 300]);
    });

    test('does nothing when a neighbour has a fixed size', () => {
        const views = [new TestView(100, 100), new TestView()];
        const { splitview, sashes, ends } = horizontal(views, [100, 300]);

        fireEvent.dblClick(sashes()[0]);

        expect(sizes(splitview)).toEqual([100, 300]);
        expect(ends()).toBe(0);
    });

    test('does nothing when the neighbours are already even', () => {
        const views = [new TestView(), new TestView()];
        const { splitview, sashes, ends } = horizontal(views, [200, 200]);

        fireEvent.dblClick(sashes()[0]);

        expect(sizes(splitview)).toEqual([200, 200]);
        expect(ends()).toBe(0);
    });

    test('does nothing when disabled (locked) or turned off', () => {
        const views = [new TestView(), new TestView()];
        const { splitview, sashes, ends } = horizontal(views, [100, 300]);

        splitview.disabled = true;
        fireEvent.dblClick(sashes()[0]);
        expect(sizes(splitview)).toEqual([100, 300]);

        splitview.disabled = false;
        splitview.disableSashDoubleClick = true;
        fireEvent.dblClick(sashes()[0]);
        fireEvent.dblClick(sashes()[0], { shiftKey: true });
        expect(sizes(splitview)).toEqual([100, 300]);
        expect(ends()).toBe(0);

        splitview.disableSashDoubleClick = false;
        fireEvent.dblClick(sashes()[0]);
        expect(sizes(splitview)).toEqual([200, 200]);
    });

    test('the option turns it off from the start', () => {
        const views = [new TestView(), new TestView()];
        const { splitview, sashes } = horizontal(views, [100, 300], {
            disableSashDoubleClick: true,
        });

        fireEvent.dblClick(sashes()[0]);

        expect(splitview.disableSashDoubleClick).toBe(true);
        expect(sizes(splitview)).toEqual([100, 300]);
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
});

describe('sash shift-double-click', () => {
    test('evens every resizable view; fixed views keep their size', () => {
        const views = [
            new TestView(),
            new TestView(50, 50),
            new TestView(),
            new TestView(),
        ];
        const { splitview, sashes, ends } = horizontal(
            views,
            [100, 50, 400, 100]
        );

        fireEvent.dblClick(sashes()[0], { shiftKey: true });

        expect(sizes(splitview)).toEqual([200, 50, 200, 200]);
        expect(ends()).toBe(1);
    });

    test('a hidden view stays hidden and takes no share', () => {
        const views = [new TestView(), new TestView(), new TestView()];
        const { splitview, sashes } = horizontal(views, [100, 200, 300]);
        splitview.setViewVisible(1, false);

        fireEvent.dblClick(sashes()[0], { shiftKey: true });

        expect(splitview.isViewVisible(1)).toBe(false);
        expect(sizes(splitview)).toEqual([300, 0, 300]);
    });

    test('does nothing when every view is already even', () => {
        const views = [new TestView(), new TestView(), new TestView()];
        const { splitview, sashes, ends } = horizontal(views, [200, 200, 200]);

        fireEvent.dblClick(sashes()[1], { shiftKey: true });

        expect(sizes(splitview)).toEqual([200, 200, 200]);
        expect(ends()).toBe(0);
    });
});

describe('a sash click that moves nothing', () => {
    test('saves nothing and fires no onDidSashEnd', () => {
        const views = [new TestView(), new TestView()];
        const { splitview, sashes, ends } = horizontal(views, [100, 300]);

        click(sashes()[0], 100);

        expect(ends()).toBe(0);
        expect(sizes(splitview)).toEqual([100, 300]);
    });

    test('a mouse double-click fires onDidSashEnd once, for the evening', () => {
        const views = [new TestView(), new TestView()];
        const { splitview, sashes, ends } = horizontal(views, [100, 300]);
        const sash = sashes()[0];

        click(sash, 100);
        click(sash, 100);
        fireEvent.dblClick(sash);

        expect(sizes(splitview)).toEqual([200, 200]);
        expect(ends()).toBe(1);
    });

    test('a drag that moves and comes back to where it started reports nothing', () => {
        const views = [new TestView(), new TestView()];
        const { sashes, ends } = horizontal(views, [100, 300]);
        const sash = sashes()[0];

        fireEvent(
            sash,
            new MouseEvent('pointerdown', { clientX: 100, clientY: 0 })
        );
        fireEvent(
            document,
            new MouseEvent('pointermove', { clientX: 100, clientY: 0 })
        );
        fireEvent(
            document,
            new MouseEvent('pointerup', { clientX: 100, clientY: 0 })
        );

        expect(ends()).toBe(0);
    });
});

describe('sash double tap', () => {
    function clock(start = 1000) {
        let now = start;
        jest.spyOn(performance, 'now').mockImplementation(() => now);
        return {
            advance: (ms: number) => {
                now += ms;
            },
        };
    }

    test('two touch taps close together even the neighbours', () => {
        const time = clock();
        const views = [new TestView(), new TestView()];
        const { splitview, sashes, ends } = horizontal(views, [100, 300]);
        const sash = sashes()[0];

        click(sash, 100, 'touch');
        time.advance(200);
        click(sash, 104, 'touch');

        expect(sizes(splitview)).toEqual([200, 200]);
        expect(ends()).toBe(1);
    });

    test('a pen double tap counts too, and shift evens the row', () => {
        const time = clock();
        const views = [new TestView(), new TestView(), new TestView()];
        const { splitview, sashes } = horizontal(views, [100, 100, 400]);
        const sash = sashes()[0];

        click(sash, 100, 'pen');
        time.advance(100);
        click(sash, 100, 'pen', { shiftKey: true });

        expect(sizes(splitview)).toEqual([200, 200, 200]);
    });

    test('taps too far apart in time or space are not a double tap', () => {
        const time = clock();
        const views = [new TestView(), new TestView()];
        const { splitview, sashes, ends } = horizontal(views, [100, 300]);
        const sash = sashes()[0];

        click(sash, 100, 'touch');
        time.advance(301);
        click(sash, 100, 'touch');
        time.advance(100);
        click(sash, 111, 'touch');

        expect(sizes(splitview)).toEqual([100, 300]);
        expect(ends()).toBe(0);
    });

    test('taps on two different sashes are not a double tap', () => {
        const time = clock();
        const views = [new TestView(), new TestView(), new TestView()];
        const { splitview, sashes } = horizontal(views, [100, 300, 200]);

        click(sashes()[0], 100, 'touch');
        time.advance(100);
        click(sashes()[1], 100, 'touch');

        expect(sizes(splitview)).toEqual([100, 300, 200]);
    });

    test('a tap after a drag that resized is not a double tap', () => {
        const time = clock();
        const views = [new TestView(), new TestView()];
        const { splitview, sashes } = horizontal(views, [100, 300]);
        const sash = sashes()[0];

        const down = new MouseEvent('pointerdown', { clientX: 100 });
        Object.defineProperty(down, 'pointerType', { value: 'touch' });
        fireEvent(sash, down);
        fireEvent(document, new MouseEvent('pointermove', { clientX: 150 }));
        fireEvent(document, new MouseEvent('pointerup', { clientX: 150 }));
        expect(sizes(splitview)).toEqual([150, 250]);

        time.advance(100);
        click(sash, 150, 'touch');

        expect(sizes(splitview)).toEqual([150, 250]);
    });

    function press(sash: HTMLElement, x: number) {
        const down = new MouseEvent('pointerdown', { clientX: x });
        Object.defineProperty(down, 'pointerType', { value: 'touch' });
        fireEvent(sash, down);
    }

    function dragTo(x: number) {
        fireEvent(document, new MouseEvent('pointermove', { clientX: x }));
        fireEvent(document, new MouseEvent('pointerup', { clientX: x }));
    }

    test("a second tap that can't even anything still starts a drag", () => {
        const time = clock();
        const views = [new TestView(), new TestView()];
        const { splitview, sashes } = horizontal(views, [100, 300], {
            disableSashDoubleClick: true,
        });
        const sash = sashes()[0];

        click(sash, 100, 'touch');
        time.advance(100);
        press(sash, 100);
        dragTo(150);

        expect(sizes(splitview)).toEqual([150, 250]);
    });

    test('a second tap on views already even still starts a drag', () => {
        const time = clock();
        const views = [new TestView(), new TestView()];
        const { splitview, sashes } = horizontal(views, [200, 200]);
        const sash = sashes()[0];

        click(sash, 200, 'touch');
        time.advance(100);
        press(sash, 200);
        dragTo(250);

        expect(sizes(splitview)).toEqual([250, 150]);
    });

    test('a second tap on a locked splitview starts nothing', () => {
        const time = clock();
        const views = [new TestView(), new TestView()];
        const { splitview, sashes, ends } = horizontal(views, [100, 300]);
        splitview.disabled = true;
        const sash = sashes()[0];

        click(sash, 100, 'touch');
        time.advance(100);
        click(sash, 100, 'touch');

        expect(sizes(splitview)).toEqual([100, 300]);
        expect(ends()).toBe(0);
    });

    test('mouse pointerdowns never make a double tap', () => {
        const time = clock();
        const views = [new TestView(), new TestView()];
        const { splitview, sashes } = horizontal(views, [100, 300]);
        const sash = sashes()[0];

        click(sash, 100);
        time.advance(100);
        click(sash, 100);

        // the mouse goes through `dblclick`, which this test doesn't send
        expect(sizes(splitview)).toEqual([100, 300]);
    });
});

describe('SplitviewComponent', () => {
    class Panel extends SplitviewPanel {
        constructor(id: string) {
            super(id, 'default');
        }
        getComponent() {
            return {
                update: () => {
                    // noop
                },
                dispose: () => {
                    // noop
                },
            };
        }
    }

    function component(options: { disableSashDoubleClick?: boolean } = {}) {
        const container = document.createElement('div');
        const splitview = new SplitviewComponent(container, {
            orientation: Orientation.HORIZONTAL,
            createComponent: (o) => new Panel(o.id),
            ...options,
        });
        splitview.layout(400, 100);
        splitview.addPanel({ id: 'a', component: 'default', size: 100 });
        splitview.addPanel({ id: 'b', component: 'default', size: 300 });
        return { splitview, container };
    }

    function panelSizes(splitview: SplitviewComponent) {
        return splitview.panels.map((p) => p.api.width);
    }

    test('updateOptions turns it off and on at runtime', () => {
        const { splitview, container } = component();
        const sash = () => container.querySelector('.dv-sash') as HTMLElement;
        const start = panelSizes(splitview);

        splitview.updateOptions({ disableSashDoubleClick: true });
        fireEvent.dblClick(sash());
        expect(panelSizes(splitview)).toEqual(start);

        splitview.updateOptions({ disableSashDoubleClick: false });
        fireEvent.dblClick(sash());
        expect(panelSizes(splitview)).toEqual([200, 200]);
    });

    test('the option survives fromJSON', () => {
        const { splitview, container } = component({
            disableSashDoubleClick: true,
        });
        const before = panelSizes(splitview);

        splitview.fromJSON(splitview.toJSON());
        splitview.layout(400, 100);
        fireEvent.dblClick(container.querySelector('.dv-sash') as HTMLElement);

        expect(panelSizes(splitview)).toEqual(before);
    });
});
