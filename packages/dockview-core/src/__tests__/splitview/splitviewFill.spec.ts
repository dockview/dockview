import { Emitter } from '../../events';
import {
    type IView,
    LayoutPriority,
    Orientation,
    Sizing,
    Splitview,
} from '../../splitview/splitview';

class TestView implements IView {
    readonly element = document.createElement('div');
    private readonly _onDidChange = new Emitter<{
        size?: number;
        orthogonalSize?: number;
    }>();
    readonly onDidChange = this._onDidChange.event;

    constructor(
        public priority?: LayoutPriority,
        public minimumSize = 50,
        public maximumSize = Number.MAX_SAFE_INTEGER
    ) {}

    setSize(size: number): void {
        this._onDidChange.fire({ size });
    }

    layout(): void {}
    setVisible(): void {}
    dispose(): void {
        this._onDidChange.dispose();
    }
}

const FILL = LayoutPriority.Fill;

function sizesOf(splitview: Splitview): number[] {
    return Array.from({ length: splitview.length }, (_, i) =>
        splitview.getViewSize(i)
    );
}

function setup(
    views: [size: number, view: TestView][],
    options: { margin?: number; proportionalLayout?: boolean } = {}
): Splitview {
    const margin = options.margin ?? 0;
    const splitview = new Splitview(document.createElement('div'), {
        orientation: Orientation.HORIZONTAL,
        proportionalLayout: options.proportionalLayout ?? true,
        margin,
        descriptor: {
            size:
                views.reduce((sum, [size]) => sum + size, 0) +
                margin * (views.length - 1),
            views: views.map(([size, view]) => ({ size, view })),
        },
    });
    splitview.layout(splitview.size, 500);
    return splitview;
}

describe('splitview LayoutPriority.Fill', () => {
    describe.each([
        { margin: 0, proportionalLayout: true },
        { margin: 0, proportionalLayout: false },
        { margin: 10, proportionalLayout: true },
        { margin: 10, proportionalLayout: false },
    ])('margin $margin, proportionalLayout $proportionalLayout', (options) => {
        const gaps = options.margin * 2;

        function threeViews(): Splitview {
            return setup(
                [
                    [200, new TestView()],
                    [600, new TestView(FILL)],
                    [150, new TestView()],
                ],
                options
            );
        }

        test('takes every container size change, the others keep their sizes', () => {
            const splitview = threeViews();

            splitview.layout(1350 + gaps, 500);
            expect(sizesOf(splitview)).toEqual([200, 1000, 150]);

            splitview.layout(650 + gaps, 500);
            expect(sizesOf(splitview)).toEqual([200, 300, 150]);
        });

        test('the others get their sizes back after a container too small for them', () => {
            const splitview = threeViews();

            splitview.layout(300 + gaps, 500);
            expect(splitview.getViewSize(1)).toBe(50);
            splitview.layout(0, 500);
            splitview.layout(950 + gaps, 500);

            expect(sizesOf(splitview)).toEqual([200, 600, 150]);
        });

        test('gives and takes the space of a view that is hidden and shown', () => {
            const splitview = threeViews();

            splitview.setViewVisible(2, false);
            expect(sizesOf(splitview)).toEqual([200, 750 + options.margin, 0]);

            splitview.layout(1150 + gaps, 500);
            splitview.setViewVisible(2, true);
            expect(sizesOf(splitview)).toEqual([200, 800, 150]);
        });

        test('gives and takes the space of a view that is added and removed', () => {
            const splitview = threeViews();

            splitview.addView(new TestView(), 100, 3);
            expect(sizesOf(splitview)).toEqual([
                200,
                500 - options.margin,
                150,
                100,
            ]);

            splitview.removeView(3, Sizing.Distribute);
            expect(sizesOf(splitview)).toEqual([200, 600, 150]);

            splitview.addView(new TestView(), Sizing.Distribute, 3);
            expect(splitview.getViewSize(0)).toBe(200);
            expect(splitview.getViewSize(2)).toBe(150);
            expect(splitview.getViewSize(3)).toBeGreaterThan(200);
        });

        test('gives and takes the space of a view that is resized', () => {
            const splitview = threeViews();

            splitview.resizeView(0, 300);
            expect(sizesOf(splitview)).toEqual([300, 500, 150]);

            splitview.getViews<TestView>()[2].setSize(100);
            expect(sizesOf(splitview)).toEqual([300, 550, 100]);

            splitview.layout(1050 + gaps, 500);
            expect(sizesOf(splitview)).toEqual([300, 650, 100]);
        });

        test('a size asked for on the fill view is applied', () => {
            const splitview = threeViews();

            splitview.getViews<TestView>()[1].setSize(500);

            expect(splitview.getViewSize(1)).toBe(500);
        });
    });

    test('several fill views keep their ratio', () => {
        const splitview = setup([
            [300, new TestView(FILL)],
            [200, new TestView()],
            [600, new TestView(FILL)],
        ]);

        splitview.layout(2000, 500);
        expect(sizesOf(splitview)).toEqual([600, 200, 1200]);

        splitview.layout(250, 500);
        splitview.layout(1100, 500);
        expect(sizesOf(splitview)).toEqual([300, 200, 600]);
    });

    test('a fill view at its limit leaves the rest to the other fill views, then to the others', () => {
        const splitview = setup([
            [300, new TestView(FILL, 50, 400)],
            [200, new TestView()],
            [300, new TestView(FILL, 50, 700)],
        ]);

        splitview.layout(1200, 500);
        expect(sizesOf(splitview)).toEqual([400, 200, 600]);

        splitview.layout(1400, 500);
        expect(sizesOf(splitview)).toEqual([400, 300, 700]);
    });

    test('comes before LayoutPriority.High', () => {
        const splitview = setup([
            [300, new TestView(LayoutPriority.High)],
            [700, new TestView(FILL)],
        ]);

        splitview.layout(1200, 500);

        expect(sizesOf(splitview)).toEqual([300, 900]);
    });

    test('a hidden fill view leaves the proportional layout in place', () => {
        const splitview = setup([
            [200, new TestView()],
            [400, new TestView(FILL)],
            [200, new TestView()],
        ]);

        splitview.setViewVisible(1, false);
        const [first, , last] = sizesOf(splitview);
        splitview.layout(1600, 500);

        expect(sizesOf(splitview)).toEqual([first * 2, 0, last * 2]);
    });

    test('sizes asked for in a container without a size are kept', () => {
        const splitview = setup([
            [200, new TestView()],
            [600, new TestView(FILL)],
            [150, new TestView()],
        ]);

        splitview.layout(0, 0);
        splitview.getViews<TestView>()[2].setSize(250);
        splitview.layout(1150, 500);

        expect(sizesOf(splitview)).toEqual([200, 700, 250]);
    });

    test('views added before the first layout share the space evenly, then hold', () => {
        const splitview = new Splitview(document.createElement('div'), {
            orientation: Orientation.HORIZONTAL,
        });
        splitview.addView(new TestView());
        splitview.addView(new TestView(FILL));

        splitview.layout(1000, 500);
        expect(sizesOf(splitview)).toEqual([500, 500]);

        splitview.layout(1200, 500);
        expect(sizesOf(splitview)).toEqual([500, 700]);
    });

    test('random operations keep the total, and the sizes of the other views', () => {
        let seed = 1378;
        const random = (n: number) => {
            seed = (seed * 48271) % 2147483647;
            return seed % n;
        };

        for (let run = 0; run < 60; run++) {
            const margin = [0, 8][run % 2];
            const splitview = setup(
                [
                    [200, new TestView()],
                    [900, new TestView(FILL)],
                    [200, new TestView()],
                    [500, new TestView(FILL)],
                ],
                { margin }
            );

            for (let step = 0; step < 40; step++) {
                const views = splitview.getViews<TestView>();
                const kept = new Map(
                    views.map((view, i) => [view, splitview.getViewSize(i)])
                );
                const others = views.filter((v) => v.priority !== FILL);
                const target = others[random(others.length)];
                const index = views.indexOf(target);

                switch (random(5)) {
                    case 0:
                        // enough for every view and both fill views
                        splitview.layout(3000 + random(1500), 500);
                        break;
                    case 1:
                        splitview.layout(random(400), 500);
                        splitview.layout(3000 + random(1500), 500);
                        break;
                    case 2:
                        splitview.setViewVisible(
                            index,
                            !splitview.isViewVisible(index)
                        );
                        kept.delete(target);
                        break;
                    case 3:
                        if (views.length < 7) {
                            splitview.addView(
                                new TestView(),
                                100 + random(150),
                                random(views.length + 1)
                            );
                        } else if (index >= 0) {
                            splitview.removeView(index, Sizing.Distribute);
                        }
                        break;
                    case 4:
                        if (splitview.isViewVisible(index)) {
                            splitview.resizeView(index, 60 + random(200));
                            kept.delete(target);
                        }
                        break;
                }

                const after = splitview.getViews<TestView>();
                const visible = after.filter((_, i) =>
                    splitview.isViewVisible(i)
                ).length;
                const total = sizesOf(splitview).reduce((a, b) => a + b, 0);
                expect(total + margin * (visible - 1)).toBeCloseTo(
                    splitview.size
                );
                after.forEach((view, i) => {
                    if (view.priority !== FILL && kept.has(view)) {
                        expect(splitview.getViewSize(i)).toBeCloseTo(
                            kept.get(view)!
                        );
                    }
                });
            }
        }
    });
});
