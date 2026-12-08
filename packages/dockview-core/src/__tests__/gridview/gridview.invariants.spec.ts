import { Emitter, Event } from '../../events';
import {
    Gridview,
    IGridView,
    ISerializedLeafNode,
    IViewSize,
    getGridLocation,
} from '../../gridview/gridview';
import {
    Orientation,
    Sizing,
    type VisibilityDistribution,
} from '../../splitview/splitview';
import {
    checkGridviewInvariants,
    checkGridviewRoundTrip,
    findOverConstrainedBranches,
} from '../__test_utils__/gridviewInvariants';

class MockGridview implements IGridView {
    minimumWidth: number;
    maximumWidth: number = Number.MAX_VALUE;
    minimumHeight: number;
    maximumHeight: number = Number.MAX_VALUE;
    onDidChange: Event<IViewSize | undefined> = new Emitter<
        IViewSize | undefined
    >().event;
    element: HTMLElement = document.createElement('div');
    width = 0;
    height = 0;

    constructor(
        readonly id: string,
        minimumSize = 0
    ) {
        this.minimumWidth = minimumSize;
        this.minimumHeight = minimumSize;
    }

    layout(width: number, height: number): void {
        this.width = width;
        this.height = height;
    }

    toJSON(): object {
        return { id: this.id, minimumSize: this.minimumWidth };
    }
}

function createGridview(
    margin: number,
    proportionalLayout = false,
    visibilityDistribution: VisibilityDistribution = 'last'
): Gridview {
    const gridview = new Gridview(
        proportionalLayout,
        { separatorBorder: '' },
        Orientation.HORIZONTAL,
        false,
        margin,
        visibilityDistribution
    );
    gridview.layout(1000, 1000);
    return gridview;
}

function restoreView(json: ISerializedLeafNode): IGridView {
    const data = json.data as { id: string; minimumSize: number };
    return new MockGridview(data.id, data.minimumSize);
}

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

        // Open: a branch squeezed to its minimum is not laid out again when a
        // split inside it raises that minimum, so it is left smaller than its
        // children and their gap need.
        test.failing('splitting inside a branch that is squeezed to its minimum', () => {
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
    });

    describe('hold through random operation sequences', () => {
        // Views keep a minimum of 1px so that the greedy redistribution on
        // show, which can squeeze a sibling to its minimum, is not reported
        // as a view without size. A branch squeezed that far and then split
        // inside is over-constrained (see the expected failure above); its
        // fill and round trip are not checked, the other invariants are.
        const MINIMUM_SIZE = 1;
        const SEEDS = 400;
        const OPERATIONS = 40;

        function mulberry32(seed: number): () => number {
            let state = seed >>> 0;
            return () => {
                state = (state + 0x6d2b79f5) >>> 0;
                let t = state;
                t = Math.imul(t ^ (t >>> 15), t | 1);
                t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
                return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
            };
        }

        interface Leaf {
            view: MockGridview;
            location: number[];
            visible: boolean;
            shown: boolean;
        }

        function leaves(gridview: Gridview, views: MockGridview[]): Leaf[] {
            return views.map((view) => {
                const location = getGridLocation(view.element);
                let shown = true;
                for (let depth = 1; depth <= location.length; depth++) {
                    if (!gridview.isViewVisible(location.slice(0, depth))) {
                        shown = false;
                    }
                }
                return {
                    view,
                    location,
                    visible: gridview.isViewVisible(location),
                    shown,
                };
            });
        }

        function run(seed: number): void {
            const random = mulberry32(seed);
            const pick = <T>(items: T[]): T =>
                items[Math.floor(random() * items.length)];
            const between = (min: number, max: number): number =>
                min + Math.floor(random() * (max - min + 1));

            const margin = pick([0, 0, 4, 10]);
            const proportionalLayout = pick([false, true]);
            const visibilityDistribution = pick<VisibilityDistribution>([
                'last',
                'proportional',
            ]);
            const gridview = createGridview(
                margin,
                proportionalLayout,
                visibilityDistribution
            );
            const views: MockGridview[] = [];
            const log: string[] = [];
            let nextId = 0;

            const addView = (sizing: number | Sizing, location: number[]) => {
                const view = new MockGridview(`v${nextId++}`, MINIMUM_SIZE);
                gridview.addView(view, sizing, location);
                views.push(view);
            };

            let before = '';
            try {
                for (let step = 0; step < OPERATIONS; step++) {
                    before = JSON.stringify(gridview.serialize().root);
                    const all = leaves(gridview, views);
                    const operation =
                        views.length === 0
                            ? 'add'
                            : pick([
                                  'add',
                                  'add',
                                  'add',
                                  'remove',
                                  'remove',
                                  'hide',
                                  'hide',
                                  'show',
                                  'show',
                                  'flip',
                                  'resize',
                                  'maximize',
                              ]);

                    switch (operation) {
                        case 'add': {
                            if (all.length === 0) {
                                log.push('add [0]');
                                addView(Sizing.Distribute, [0]);
                                break;
                            }
                            const target = pick(all);
                            const last =
                                target.location[target.location.length - 1];
                            const orthogonal = random() < 0.5;
                            const location = orthogonal
                                ? [...target.location, between(0, 1)]
                                : [
                                      ...target.location.slice(0, -1),
                                      last + between(0, 1),
                                  ];
                            const sizing = pick<number | Sizing>([
                                Sizing.Distribute,
                                Sizing.Split(orthogonal ? 0 : last),
                                between(50, 300),
                            ]);
                            log.push(
                                `add ${JSON.stringify(sizing)} at [${location}]`
                            );
                            addView(sizing, location);
                            break;
                        }
                        case 'remove': {
                            const target = pick(all);
                            const sizing = pick([undefined, Sizing.Distribute]);
                            log.push(
                                `remove [${target.location}] ${JSON.stringify(sizing)}`
                            );
                            gridview.removeView(target.location, sizing);
                            views.splice(views.indexOf(target.view), 1);
                            break;
                        }
                        case 'hide': {
                            const candidates = all.filter(
                                (leaf) => leaf.visible
                            );
                            if (candidates.length === 0) break;
                            const target = pick(candidates);
                            log.push(`hide [${target.location}]`);
                            gridview.setViewVisible(target.location, false);
                            break;
                        }
                        case 'show': {
                            const candidates = all.filter(
                                (leaf) => !leaf.visible
                            );
                            if (candidates.length === 0) break;
                            const target = pick(candidates);
                            log.push(`show [${target.location}]`);
                            gridview.setViewVisible(target.location, true);
                            break;
                        }
                        case 'flip': {
                            log.push('flip');
                            gridview.orientation =
                                gridview.orientation === Orientation.HORIZONTAL
                                    ? Orientation.VERTICAL
                                    : Orientation.HORIZONTAL;
                            break;
                        }
                        case 'resize': {
                            const width = between(600, 1400);
                            const height = between(600, 1400);
                            log.push(`resize ${width}x${height}`);
                            gridview.layout(width, height);
                            break;
                        }
                        case 'maximize': {
                            const candidates = all.filter((leaf) => leaf.shown);
                            if (candidates.length === 0) break;
                            const target = pick(candidates);
                            log.push(`maximize [${target.location}] and exit`);
                            gridview.maximizeView(target.view);
                            gridview.exitMaximizedView();
                            break;
                        }
                    }

                    const overConstrained =
                        findOverConstrainedBranches(gridview).length > 0;
                    const violations = [
                        ...checkGridviewInvariants(gridview, {
                            allowOverConstrained: true,
                        }),
                        ...(overConstrained
                            ? []
                            : checkGridviewRoundTrip(
                                  gridview,
                                  () =>
                                      createGridview(
                                          margin,
                                          proportionalLayout,
                                          visibilityDistribution
                                      ),
                                  restoreView
                              )),
                    ];
                    if (violations.length > 0) {
                        throw new Error(
                            `seed ${seed}, margin ${margin}, proportional ${proportionalLayout}, visibility ${visibilityDistribution}, after step ${step}:\n  ${violations.join(
                                '\n  '
                            )}\noperations:\n  ${log.join(
                                '\n  '
                            )}\ntree before the last operation:\n  ${before}\ntree after:\n  ${JSON.stringify(
                                gridview.serialize().root
                            )}`
                        );
                    }
                }
            } finally {
                gridview.dispose();
            }
        }

        // Replay one seed with GRIDVIEW_FUZZ_SEED=<seed>.
        test(`${SEEDS} seeded sequences of ${OPERATIONS} operations keep the tree sound`, () => {
            const only = Number(process.env.GRIDVIEW_FUZZ_SEED);
            if (only > 0) {
                run(only);
                return;
            }
            for (let seed = 1; seed <= SEEDS; seed++) {
                run(seed);
            }
        });
    });
});
