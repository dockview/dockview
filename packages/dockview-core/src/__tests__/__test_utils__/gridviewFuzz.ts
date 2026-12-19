// Random operation sequences for `gridview.fuzz.<n>.spec.ts`, and fixtures
// shared with `gridview.invariants.spec.ts`.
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
} from './gridviewInvariants';

export class MockGridview implements IGridView {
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

export function createGridview(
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

export function restoreView(json: ISerializedLeafNode): IGridView {
    const data = json.data as { id: string; minimumSize: number };
    return new MockGridview(data.id, data.minimumSize);
}

// Views keep a minimum of 1px so that the greedy redistribution on
// show, which can squeeze a sibling to its minimum, is not reported
// as a view without size.
const MINIMUM_SIZE = 1;
export const GRIDVIEW_FUZZ_SEEDS = 400;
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

export function runGridviewFuzz(seed: number): void {
    const random = mulberry32(seed);
    const pick = <T>(items: T[]): T =>
        items[Math.floor(random() * items.length)];
    const between = (min: number, max: number): number =>
        min + Math.floor(random() * (max - min + 1));
    // undersized layouts draw from their own stream, so every seed's other
    // operations stay as they were before these were added
    const undersizedRandom = mulberry32(seed ^ 0x5eed);
    const undersizedSize = (): number =>
        undersizedRandom() < 0.5 ? 0 : 1 + Math.floor(undersizedRandom() * 200);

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

    const check = (when: string): void => {
        const violations = [
            ...checkGridviewInvariants(gridview),
            ...checkGridviewRoundTrip(
                gridview,
                () =>
                    createGridview(
                        margin,
                        proportionalLayout,
                        visibilityDistribution
                    ),
                restoreView
            ),
        ];
        if (violations.length > 0) {
            throw new Error(
                `seed ${seed}, margin ${margin}, proportional ${proportionalLayout}, visibility ${visibilityDistribution}, ${when}:\n  ${violations.join(
                    '\n  '
                )}\noperations:\n  ${log.join(
                    '\n  '
                )}\ntree before the last operation:\n  ${before}\ntree after:\n  ${JSON.stringify(
                    gridview.serialize().root
                )}`
            );
        }
    };

    let before = '';
    // laid out too small for the views' minimums: the tree cannot fit, so
    // it is checked once a real size comes back
    let undersized = false;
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
                    const last = target.location[target.location.length - 1];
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
                        Sizing.Exact(between(50, 300), orthogonal ? 0 : last),
                    ]);
                    log.push(`add ${JSON.stringify(sizing)} at [${location}]`);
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
                    const candidates = all.filter((leaf) => leaf.visible);
                    if (candidates.length === 0) break;
                    const target = pick(candidates);
                    log.push(`hide [${target.location}]`);
                    gridview.setViewVisible(target.location, false);
                    break;
                }
                case 'show': {
                    const candidates = all.filter((leaf) => !leaf.visible);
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
                    // now and then no usable size: 0, or too small for the
                    // views' minimums, so sizes asked for are held
                    const fullWidth = between(600, 1400);
                    const fullHeight = between(600, 1400);
                    undersized = undersizedRandom() < 0.25;
                    const width = undersized ? undersizedSize() : fullWidth;
                    const height = undersized ? undersizedSize() : fullHeight;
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

            if (undersized) {
                continue;
            }

            check(`after step ${step}`);
        }

        if (undersized) {
            log.push('resize 1000x1000');
            gridview.layout(1000, 1000);
            check('after the last step');
        }
    } finally {
        gridview.dispose();
    }
}

/**
 * Shard `n` of `shards` takes every `shards`th seed from `n`; jest runs each
 * spec file on one worker. GRIDVIEW_FUZZ_SEED=<seed> replays one seed in the
 * shard that holds it.
 */
export function gridviewFuzzShard(
    shard: number,
    shards: number
): { title: string; seeds: number[] } {
    const only = Number(process.env.GRIDVIEW_FUZZ_SEED);
    if (Number.isInteger(only) && only > 0) {
        const home = ((only - 1) % shards) + 1;
        return home === shard
            ? { title: `seed ${only}`, seeds: [only] }
            : { title: `seed ${only} runs in shard ${home}`, seeds: [] };
    }
    const seeds: number[] = [];
    for (let seed = shard; seed <= GRIDVIEW_FUZZ_SEEDS; seed += shards) {
        seeds.push(seed);
    }
    return {
        title: `seeds ${shard} to ${GRIDVIEW_FUZZ_SEEDS} step ${shards}: ${OPERATIONS} operations each keep the tree sound`,
        seeds,
    };
}

export function expectGridviewFuzzSound(seeds: number[]): void {
    for (const seed of seeds) {
        expect(() => runGridviewFuzz(seed)).not.toThrow();
    }
}
