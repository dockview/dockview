import { Emitter } from '../../events';
import {
    type IView,
    LayoutPriority,
    Orientation,
    Sizing,
    Splitview,
} from '../../splitview/splitview';

class View implements IView {
    readonly element = document.createElement('div');
    private readonly _onDidChange = new Emitter<{ size?: number }>();
    readonly onDidChange = this._onDidChange.event;

    constructor(
        readonly minimumSize = 50,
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
        this._onDidChange.dispose();
    }
}

function create(proportionalLayout = true, margin = 0): Splitview {
    return new Splitview(document.createElement('div'), {
        orientation: Orientation.HORIZONTAL,
        proportionalLayout,
        margin,
    });
}

function sizes(splitview: Splitview): number[] {
    return splitview.getViews().map((_, i) => splitview.getViewSize(i));
}

/** A row of views at `initial` sizes, laid out at their total. */
function row(initial: number[], proportionalLayout = true): Splitview {
    const total = initial.reduce((a, b) => a + b, 0);
    const splitview = new Splitview(document.createElement('div'), {
        orientation: Orientation.HORIZONTAL,
        proportionalLayout,
        descriptor: {
            size: total,
            views: initial.map((size) => ({ size, view: new View() })),
        },
    });
    splitview.layout(total, 100);
    expect(sizes(splitview)).toEqual(initial);
    return splitview;
}

describe('Sizing.Exact (DV-136)', () => {
    test('adding on the left takes from the reference view (after it)', () => {
        const splitview = row([400, 300, 300]);
        // left of view 0
        splitview.addView(new View(), Sizing.Exact(100, 0), 0);
        expect(sizes(splitview)).toEqual([100, 300, 300, 300]);
    });

    test('adding on the right takes from the reference view (before it)', () => {
        const splitview = row([400, 300, 300]);
        // right of view 0
        splitview.addView(new View(), Sizing.Exact(100, 0), 1);
        expect(sizes(splitview)).toEqual([300, 100, 300, 300]);
    });

    test('adding in the middle takes from the named side', () => {
        const right = row([400, 300, 300]);
        // left of view 1: same insert index as "right of view 0"
        right.addView(new View(), Sizing.Exact(100, 1), 1);
        expect(sizes(right)).toEqual([400, 100, 200, 300]);
    });

    test('adding at the end takes from the last view (unchanged)', () => {
        const splitview = row([400, 300, 300]);
        splitview.addView(new View(), Sizing.Exact(100, 2), 3);
        expect(sizes(splitview)).toEqual([400, 300, 200, 100]);
        // and a plain number still takes from the end
        const plain = row([400, 300, 300]);
        plain.addView(new View(), 100, 0);
        expect(sizes(plain)).toEqual([100, 400, 300, 200]);
    });

    test('a reference at its minimum spills to the nearest views outward', () => {
        const splitview = row([400, 100, 400, 100]);
        // right of view 1 (min 50): takes 50 from it, then the rest from the
        // nearest views: view 2 (the other side, distance 1) before view 0
        splitview.addView(new View(), Sizing.Exact(200, 1), 2);
        expect(sizes(splitview)).toEqual([400, 50, 200, 250, 100]);
    });

    test("a size below the new view's minimum is taken from the reference at that minimum", () => {
        const splitview = row([300, 300, 300]);
        splitview.addView(new View(100), Sizing.Exact(40, 0), 0);
        expect(sizes(splitview)).toEqual([100, 200, 300, 300]);
    });

    test("a size above the new view's maximum is taken from the reference at that maximum", () => {
        const splitview = row([300, 300, 300]);
        splitview.addView(new View(50, 150), Sizing.Exact(300, 0), 0);
        expect(sizes(splitview)).toEqual([150, 150, 300, 300]);
    });

    test('without an index the view before the insert is the reference', () => {
        const splitview = row([400, 300, 300]);
        splitview.addView(new View(), Sizing.Exact(100), 1);
        expect(sizes(splitview)).toEqual([300, 100, 300, 300]);
        const start = row([400, 300, 300]);
        start.addView(new View(), Sizing.Exact(100), 0);
        expect(sizes(start)).toEqual([100, 300, 300, 300]);
    });

    test('high-priority views give first, low-priority views last', () => {
        const splitview = new Splitview(document.createElement('div'), {
            orientation: Orientation.HORIZONTAL,
            proportionalLayout: true,
            descriptor: {
                size: 1000,
                views: [
                    {
                        size: 200,
                        view: new View(50, Infinity, LayoutPriority.Low),
                    },
                    {
                        size: 600,
                        view: new View(50, Infinity, LayoutPriority.High),
                    },
                    { size: 200, view: new View() },
                ],
            },
        });
        splitview.layout(1000, 100);
        expect(sizes(splitview)).toEqual([200, 600, 200]);
        splitview.addView(new View(), Sizing.Exact(100, 0), 1);
        expect(sizes(splitview)).toEqual([200, 100, 500, 200]);
    });

    test('works without proportional layout and with a margin', () => {
        const plain = row([400, 300, 300], false);
        plain.addView(new View(), Sizing.Exact(100, 0), 0);
        expect(sizes(plain)).toEqual([100, 300, 300, 300]);

        const gapped = create(true, 10);
        gapped.layout(1010, 100);
        gapped.addView(new View(), 500, 0);
        gapped.addView(new View(), 500, 1);
        gapped.addView(new View(), Sizing.Exact(100, 0), 0);
        // 100 + the new gap come out of view 0
        expect(sizes(gapped)).toEqual([100, 390, 500]);
    });

    test('Sizing.Exact is not valid on removal', () => {
        const splitview = row([500, 500]);
        expect(() => splitview.removeView(0, Sizing.Exact(100))).toThrow(
            'dockview: Sizing.Exact only applies to addView'
        );
    });
});
