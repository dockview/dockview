import { fireEvent } from '@testing-library/dom';
import { Emitter } from '../../events';
import { mockAnimationFrames } from '../__test_utils__/animationFrames';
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

    /** Asks the splitview for `size`, as a panel's `api.setSize` does. */
    requestSize(size: number): void {
        this._onDidChange.fire({ size });
    }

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

    test('adding at the end takes from the last view', () => {
        const splitview = row([400, 300, 300]);
        splitview.addView(new View(), Sizing.Exact(100, 2), 3);
        expect(sizes(splitview)).toEqual([400, 300, 200, 100]);
        // a plain number takes from the end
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

describe('sizes held while the splitview has no usable size', () => {
    test('an exact add at size 0 is applied at the first real layout', () => {
        const splitview = create();
        splitview.addView(new View(), Sizing.Distribute, 0);
        splitview.addView(new View(), Sizing.Exact(250, 0), 1);
        splitview.addView(new View(), Sizing.Exact(180, 0), 0);
        expect(sizes(splitview)).toEqual([50, 50, 50]);

        splitview.layout(1000, 100);
        expect(sizes(splitview)).toEqual([180, 570, 250]);

        // and they are now proportions
        splitview.layout(2000, 100);
        expect(sizes(splitview)).toEqual([360, 1140, 500]);
    });

    test("below the views' minimums is no usable size either", () => {
        const splitview = create();
        splitview.layout(80, 100);
        splitview.addView(new View(), Sizing.Distribute, 0);
        splitview.addView(new View(), Sizing.Exact(300, 0), 1);
        splitview.layout(1000, 100);
        expect(sizes(splitview)).toEqual([700, 300]);
    });

    test('resizeView at size 0 is held too', () => {
        const splitview = create();
        splitview.addView(new View(), Sizing.Distribute, 0);
        splitview.addView(new View(), Sizing.Distribute, 1);
        splitview.resizeView(0, 300);
        splitview.layout(1000, 100);
        expect(sizes(splitview)).toEqual([300, 700]);
    });

    test('a Distribute add replaces the held sizes', () => {
        const splitview = create();
        splitview.addView(new View(), Sizing.Distribute, 0);
        splitview.addView(new View(), Sizing.Exact(300, 0), 1);
        splitview.addView(new View(), Sizing.Distribute, 2);
        splitview.layout(900, 100);
        expect(sizes(splitview)).toEqual([300, 300, 300]);
    });

    test('a removed view drops its held size', () => {
        const splitview = create();
        splitview.addView(new View(), Sizing.Distribute, 0);
        splitview.addView(new View(), Sizing.Exact(300, 0), 1);
        splitview.addView(new View(), Sizing.Exact(200, 1), 2);
        splitview.removeView(1);
        splitview.layout(1000, 100);
        expect(sizes(splitview)).toEqual([800, 200]);
    });

    test('a hidden view drops its held size', () => {
        const splitview = create();
        splitview.addView(new View(), Sizing.Distribute, 0);
        splitview.addView(new View(), Sizing.Exact(300, 0), 1);
        splitview.addView(new View(), Sizing.Exact(200, 1), 2);
        splitview.setViewVisible(1, false);
        splitview.setViewVisible(1, true);
        splitview.layout(1000, 100);
        // only the visible view's 200 is held; the shown view shares the rest
        expect(sizes(splitview)[2]).toBe(200);
        expect(sizes(splitview)[1]).not.toBe(300);
    });

    test('a moved view keeps its held size', () => {
        const splitview = create();
        splitview.addView(new View(), Sizing.Distribute, 0);
        splitview.addView(new View(), Sizing.Distribute, 1);
        splitview.addView(new View(), Sizing.Exact(300, 1), 2);
        splitview.moveView(2, 0);
        splitview.layout(1000, 100);
        expect(sizes(splitview)).toEqual([300, 350, 350]);
    });

    /** Three views at 120 with a 400 held for the first, then the third hidden so the rest fit. */
    function heldThenFitting(): Splitview {
        const splitview = create();
        splitview.addView(new View(), Sizing.Distribute, 0);
        splitview.addView(new View(), Sizing.Distribute, 1);
        splitview.addView(new View(), Sizing.Distribute, 2);
        splitview.layout(120, 100);
        splitview.resizeView(0, 400);
        splitview.setViewVisible(2, false);
        return splitview;
    }

    test('a size applied directly replaces the size held for the view', () => {
        const splitview = heldThenFitting();
        splitview.resizeView(0, 60);
        expect(sizes(splitview)).toEqual([60, 60, 0]);

        splitview.layout(1000, 100);
        expect(sizes(splitview)).toEqual([500, 500, 0]);
    });

    test('a size a view asks for directly replaces its held size', () => {
        const splitview = create();
        const first = new View();
        splitview.addView(first, Sizing.Distribute, 0);
        splitview.addView(new View(), Sizing.Distribute, 1);
        splitview.addView(new View(), Sizing.Distribute, 2);
        splitview.layout(120, 100);
        first.requestSize(400);
        splitview.setViewVisible(2, false);
        first.requestSize(60);

        splitview.layout(1000, 100);
        expect(sizes(splitview)).toEqual([500, 500, 0]);
    });

    describe('sash presses', () => {
        let container: HTMLElement;
        let splitview: Splitview;
        let sash: Element;

        /** As `heldThenFitting`, in the document so its sash can be pressed. */
        beforeEach(() => {
            container = document.createElement('div');
            document.body.appendChild(container);
            splitview = new Splitview(container, {
                orientation: Orientation.HORIZONTAL,
                proportionalLayout: true,
            });
            splitview.addView(new View(), Sizing.Distribute, 0);
            splitview.addView(new View(), Sizing.Distribute, 1);
            splitview.addView(new View(), Sizing.Distribute, 2);
            splitview.layout(120, 100);
            splitview.resizeView(0, 400);
            splitview.setViewVisible(2, false);
            expect(sizes(splitview)).toEqual([50, 70, 0]);

            const found = container.querySelector('.dv-sash');
            if (!found) {
                throw new Error('no sash');
            }
            sash = found;
        });

        afterEach(() => {
            splitview.dispose();
            container.remove();
            jest.restoreAllMocks();
        });

        test('a drag drops the held sizes', () => {
            fireEvent(sash, new MouseEvent('pointerdown', { clientX: 0 }));
            fireEvent(document, new MouseEvent('pointermove', { clientX: 6 }));
            fireEvent(document, new MouseEvent('pointerup', { clientX: 6 }));
            expect(sizes(splitview)).toEqual([56, 64, 0]);

            splitview.layout(1200, 100);
            expect(sizes(splitview)).toEqual([560, 640, 0]);
        });

        test('a click keeps the held sizes', () => {
            fireEvent(sash, new MouseEvent('pointerdown', { clientX: 0 }));
            fireEvent(document, new MouseEvent('pointerup', { clientX: 0 }));

            splitview.layout(1000, 100);
            expect(sizes(splitview)).toEqual([400, 600, 0]);
        });

        describe('a size asked for during a drag is kept', () => {
            test('when the drag is cancelled', () => {
                const frames = mockAnimationFrames();
                splitview.layout(80, 100);
                fireEvent(sash, new MouseEvent('pointerdown', { clientX: 0 }));
                fireEvent(
                    document,
                    new MouseEvent('pointermove', { clientX: 6 })
                );
                frames.flush();
                splitview.resizeView(0, 300);
                fireEvent(
                    document,
                    new MouseEvent('pointermove', { clientX: 8 })
                );
                frames.flush();
                fireEvent.keyDown(document, { key: 'Escape' });

                splitview.layout(1000, 100);
                expect(sizes(splitview)).toEqual([300, 700, 0]);
            });

            test('when the drag is released elsewhere', () => {
                const frames = mockAnimationFrames();
                fireEvent(sash, new MouseEvent('pointerdown', { clientX: 0 }));
                fireEvent(
                    document,
                    new MouseEvent('pointermove', { clientX: 6 })
                );
                frames.flush();
                // too small again, so the size asked for is held
                splitview.layout(80, 100);
                splitview.resizeView(0, 300);
                fireEvent(
                    document,
                    new MouseEvent('pointermove', { clientX: 8 })
                );
                frames.flush();
                fireEvent(
                    document,
                    new MouseEvent('pointerup', { clientX: 8 })
                );
                expect(sizes(splitview)).not.toEqual([50, 70, 0]);
                expect(splitview.getViewPendingSize(0)).toBe(300);
            });
        });

        test('a size applied during a cancelled drag drops the held size', () => {
            const frames = mockAnimationFrames();
            fireEvent(sash, new MouseEvent('pointerdown', { clientX: 0 }));
            fireEvent(document, new MouseEvent('pointermove', { clientX: 6 }));
            frames.flush();
            splitview.resizeView(0, 60);
            fireEvent.keyDown(document, { key: 'Escape' });
            expect(sizes(splitview)).toEqual([50, 70, 0]);
            expect(splitview.getViewPendingSize(0)).toBeUndefined();

            splitview.layout(1000, 100);
            expect(sizes(splitview)).toEqual([417, 583, 0]);
        });

        test('an even share during a cancelled drag drops the held size', () => {
            const frames = mockAnimationFrames();
            fireEvent(sash, new MouseEvent('pointerdown', { clientX: 0 }));
            fireEvent(document, new MouseEvent('pointermove', { clientX: 6 }));
            frames.flush();
            splitview.distributeViewSizes();
            fireEvent.keyDown(document, { key: 'Escape' });
            expect(sizes(splitview)).toEqual([50, 70, 0]);
            expect(splitview.getViewPendingSize(0)).toBeUndefined();

            splitview.layout(1000, 100);
            expect(sizes(splitview)).toEqual([417, 583, 0]);
        });

        test('a size dropped during a click stays dropped', () => {
            fireEvent(sash, new MouseEvent('pointerdown', { clientX: 0 }));
            splitview.setViewVisible(0, false);
            splitview.setViewVisible(0, true);
            fireEvent(document, new MouseEvent('pointerup', { clientX: 0 }));
            splitview.layout(1000, 100);

            // the same without the press
            const control = heldThenFitting();
            control.setViewVisible(0, false);
            control.setViewVisible(0, true);
            control.layout(1000, 100);
            expect(sizes(splitview)).toEqual(sizes(control));
            expect(sizes(splitview)[0]).not.toBe(400);
        });

        test('a size dropped during a drag back to the start stays dropped', () => {
            const frames = mockAnimationFrames();
            fireEvent(sash, new MouseEvent('pointerdown', { clientX: 0 }));
            fireEvent(document, new MouseEvent('pointermove', { clientX: 6 }));
            frames.flush();
            splitview.setViewVisible(0, false);
            splitview.setViewVisible(0, true);
            fireEvent(document, new MouseEvent('pointermove', { clientX: 0 }));
            frames.flush();
            fireEvent(document, new MouseEvent('pointerup', { clientX: 0 }));
            expect(sizes(splitview)).toEqual([50, 70, 0]);
            expect(splitview.getViewPendingSize(0)).toBeUndefined();
        });

        test('a cancelled drag keeps the held sizes', () => {
            const frames = mockAnimationFrames();
            fireEvent(sash, new MouseEvent('pointerdown', { clientX: 0 }));
            fireEvent(document, new MouseEvent('pointermove', { clientX: 6 }));
            frames.flush();
            expect(sizes(splitview)).toEqual([56, 64, 0]);
            fireEvent.keyDown(document, { key: 'Escape' });
            expect(sizes(splitview)).toEqual([50, 70, 0]);

            splitview.layout(1000, 100);
            expect(sizes(splitview)).toEqual([400, 600, 0]);
        });
    });

    test('held sizes larger than the space still respect minimums', () => {
        const splitview = create();
        splitview.addView(new View(), Sizing.Distribute, 0);
        splitview.addView(new View(), Sizing.Exact(900, 0), 1);
        splitview.layout(500, 100);
        expect(sizes(splitview)).toEqual([50, 450]);
    });
});

describe('resizing a view takes from its neighbours (DV-152)', () => {
    /** A row of views with the given priorities, 250 each. */
    function rowWithPriorities(
        priorities: (LayoutPriority | undefined)[]
    ): Splitview {
        const total = priorities.length * 250;
        const splitview = new Splitview(document.createElement('div'), {
            orientation: Orientation.HORIZONTAL,
            proportionalLayout: true,
            descriptor: {
                size: total,
                views: priorities.map((priority) => ({
                    size: 250,
                    view: new View(50, Number.POSITIVE_INFINITY, priority),
                })),
            },
        });
        splitview.layout(total, 100);
        return splitview;
    }

    test('growing a middle view takes from the view after it', () => {
        const splitview = row([250, 250, 250, 250]);
        splitview.resizeView(1, 350);
        expect(sizes(splitview)).toEqual([250, 350, 150, 250]);
    });

    test('shrinking a middle view gives to the view after it', () => {
        const splitview = row([250, 250, 250, 250]);
        splitview.resizeView(1, 150);
        expect(sizes(splitview)).toEqual([250, 150, 350, 250]);
    });

    test('the last view takes from the view before it', () => {
        const splitview = row([250, 250, 250, 250]);
        splitview.resizeView(3, 350);
        expect(sizes(splitview)).toEqual([250, 250, 150, 350]);
    });

    test('a neighbour at its minimum spills to the other side, then outward', () => {
        const splitview = row([250, 250, 100, 400]);
        // the view after gives 50, down to its minimum; the view before
        // gives the rest; the far end keeps its size
        splitview.resizeView(1, 400);
        expect(sizes(splitview)).toEqual([150, 400, 50, 400]);
    });

    test('a size the view requests itself takes from its neighbours too', () => {
        const splitview = row([250, 250, 250, 250]);
        (splitview.getViews()[1] as View).requestSize(350);
        expect(sizes(splitview)).toEqual([250, 350, 150, 250]);
    });

    test('a high priority view gives first', () => {
        const splitview = rowWithPriorities([
            undefined,
            undefined,
            undefined,
            LayoutPriority.High,
        ]);
        splitview.resizeView(1, 350);
        expect(sizes(splitview)).toEqual([250, 350, 250, 150]);
    });

    test('a low priority view gives last', () => {
        const splitview = rowWithPriorities([
            undefined,
            undefined,
            LayoutPriority.Low,
            undefined,
        ]);
        splitview.resizeView(1, 350);
        expect(sizes(splitview)).toEqual([150, 350, 250, 250]);
    });

    test('a hidden neighbour is skipped', () => {
        const splitview = row([250, 250, 250, 250], false);
        splitview.setViewVisible(2, false);
        const before = sizes(splitview);
        expect(before[2]).toBe(0);
        splitview.resizeView(1, before[1] + 100);
        const after = sizes(splitview);
        expect(after[0]).toBe(before[0]);
        expect(after[2]).toBe(0);
        expect(after[3]).toBe(before[3] - 100);
    });
});
