// Random operation sequences for `gridview.fuzz.<n>.spec.ts` and
// `gridview.sizingFuzz.<n>.spec.ts`, and fixtures shared with
// `gridview.invariants.spec.ts`.
import { fireEvent } from '@testing-library/dom';
import { Emitter, Event } from '../../events';
import { BranchNode } from '../../gridview/branchNode';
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
    rootOf,
    findOverConstrainedBranches,
} from './gridviewInvariants';
import { mockAnimationFrames } from './animationFrames';
import {
    type BranchSnapshot,
    type TreeSnapshot,
    checkExactAdd,
    checkInTurn,
    checkTakesFromNeighbours,
    checkUnchangedOutside,
    mustGet,
    sameAxisBranches,
    snapshotTree,
    trackBranchLayouts,
} from './sizingContract';

export class MockGridview implements IGridView {
    minimumWidth: number;
    maximumWidth: number = Number.MAX_VALUE;
    minimumHeight: number;
    maximumHeight: number = Number.MAX_VALUE;
    private readonly _onDidChange = new Emitter<IViewSize | undefined>();
    readonly onDidChange: Event<IViewSize | undefined> =
        this._onDidChange.event;
    element: HTMLElement = document.createElement('div');
    width = 0;
    height = 0;
    layoutCount = 0;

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
        this.layoutCount++;
    }

    /** Asks the gridview for `size`, as a panel's `api.setSize` does. */
    requestSize(size: IViewSize): void {
        this._onDidChange.fire(size);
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
export const GRIDVIEW_FUZZ_SEEDS = 1000;
const OPERATIONS = 40;

export function mulberry32(seed: number): () => number {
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

/** The branch that holds the view at `location`, and its index there. */
function parentOf(
    gridview: Gridview,
    location: number[]
): { parent: BranchNode; index: number } {
    let parent = rootOf(gridview);
    for (const i of location.slice(0, -1)) {
        const child = parent.children[i];
        if (!(child instanceof BranchNode)) {
            throw new Error(`no branch at [${location}]`);
        }
        parent = child;
    }
    return { parent, index: location[location.length - 1] };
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

export interface GridviewFuzzOptions {
    /**
     * Also drag sashes (released, cancelled, across frames, cancelled after
     * a container resize) and double-click them, and give views minimums up
     * to 120px. These draw from their own random streams, so every seed's
     * other operations are unchanged.
     */
    sizing?: boolean;
}

export function runGridviewFuzz(
    seed: number,
    options: GridviewFuzzOptions = {}
): void {
    const random = mulberry32(seed);
    const pick = <T>(items: T[]): T =>
        items[Math.floor(random() * items.length)];
    const between = (min: number, max: number): number =>
        min + Math.floor(random() * (max - min + 1));
    // undersized layouts draw from their own stream so they don't change
    // the other operations a seed produces
    const undersizedRandom = mulberry32(seed ^ 0x5eed);
    // 0, about a pixel per view (which hiding or removing a view can make
    // fit again without a layout), or up to 200px
    const undersizedSize = (): number => {
        const kind = undersizedRandom();
        if (kind < 1 / 3) {
            return 0;
        }
        const most = kind < 2 / 3 ? views.length : 200;
        return 1 + Math.floor(undersizedRandom() * most);
    };
    // as do the sizes views ask for
    const requestRandom = mulberry32(seed ^ 0x5123);
    // and the sizing operations and minimums
    const sizingRandom = mulberry32(seed ^ 0x51e3);
    // and the container resizes during a sash drag
    const resizeRandom = mulberry32(seed ^ 0x2e51);
    const frames = options.sizing ? mockAnimationFrames() : undefined;
    const layouts = trackBranchLayouts();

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
        const minimum = options.sizing
            ? [MINIMUM_SIZE, MINIMUM_SIZE, 40, 120][
                  Math.floor(sizingRandom() * 4)
              ]
            : MINIMUM_SIZE;
        const view = new MockGridview(`v${nextId++}`, minimum);
        gridview.addView(view, sizing, location);
        views.push(view);
        return view;
    };

    const check = (when: string): void => {
        report(when, [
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
        ]);
    };

    const report = (when: string, violations: string[]): void => {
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
    // laid out at a usable size, with no size held and room in every
    // branch: the sizing contracts apply
    const settled = (): boolean =>
        !undersized &&
        findOverConstrainedBranches(gridview).length === 0 &&
        !hasHeldSizes(gridview);
    // laid out too small for the views' minimums: the tree cannot fit, so
    // it is checked once a real size comes back
    let undersized = false;
    // the last size each view asked for since the last real layout, add or
    // remove (which hold sizes of their own)
    const requested = new Map<MockGridview, number>();

    /**
     * The sizes held for views in `requested`, each with the size last asked
     * for and what its branch holds in all, to check once a real size comes
     * back.
     */
    const heldRequests = () =>
        leaves(gridview, views).flatMap((leaf) => {
            const asked = requested.get(leaf.view);
            const { parent, index } = parentOf(gridview, leaf.location);
            const held = parent.getChildPendingSize(index);
            if (asked === undefined || held === undefined) {
                return [];
            }
            // the minimums of the views with a held size, which take that
            // size instead
            let heldMinimum = 0;
            let heldTotal = 0;
            let freeCount = 0;
            for (let i = 0; i < parent.children.length; i++) {
                const size = parent.getChildPendingSize(i);
                if (size !== undefined) {
                    heldMinimum += parent.children[i].minimumSize;
                    heldTotal += size;
                } else if (parent.isChildVisible(i)) {
                    freeCount++;
                }
            }
            return [
                {
                    view: leaf.view,
                    parent,
                    asked,
                    held,
                    heldMinimum,
                    heldTotal,
                    freeCount,
                },
            ];
        });

    /** A visible view asks for a size along its branch's axis. */
    const requestSize = (step: number): void => {
        const candidates = leaves(gridview, views).filter(
            (leaf) => leaf.visible
        );
        if (candidates.length === 0) {
            return;
        }
        const target =
            candidates[Math.floor(requestRandom() * candidates.length)];
        const size = 50 + Math.floor(requestRandom() * 251);
        const { parent, index } = parentOf(gridview, target.location);
        const along =
            parent.orientation === Orientation.HORIZONTAL ? 'width' : 'height';
        log.push(`request ${along} ${size} for [${target.location}]`);
        const wasSettled = settled();
        const sizesBefore = snapshotTree(gridview);
        layouts.start();
        target.view.requestSize({ [along]: size });
        // within the view's minimum
        const kept = Math.max(
            size,
            along === 'width'
                ? target.view.minimumWidth
                : target.view.minimumHeight
        );
        requested.set(target.view, kept);

        // a size held for the view is the one just asked for
        const held = parent.getChildPendingSize(index);
        report(
            `after the request at step ${step}`,
            held === undefined || held === kept
                ? []
                : [`[${target.location}] holds ${held}, asked for ${kept}`]
        );

        // DV-152: the size comes from the view after it, then the nearest
        // views outward, and nothing outside the branch moves
        if (wasSettled && settled()) {
            const sizesAfter = snapshotTree(gridview);
            const now = mustGet(sizesAfter, parent);
            report(`after the request at step ${step}`, [
                ...checkTakesFromNeighbours({
                    where: `branch [${now.location}]`,
                    now,
                    before: mustGet(sizesBefore, parent).sizes,
                    index,
                    first: index + 1 < now.sizes.length ? index + 1 : index - 1,
                    wanted: size,
                }),
                ...checkUnchangedOutside(
                    sizesBefore,
                    sizesAfter,
                    sameAxisBranches(parent),
                    layouts.laidOut()
                ),
            ]);
        }
    };

    /**
     * A held size is the one last asked for. After a real layout it is the
     * view's size when the branch has room for it and a view without a held
     * size to take up the rest.
     */
    const checkHeldApplied = (held: ReturnType<typeof heldRequests>) => {
        const shown = new Set(
            leaves(gridview, views)
                .filter((leaf) => leaf.shown)
                .map((leaf) => leaf.view)
        );
        const violations: string[] = [];
        for (const entry of held) {
            const { view, parent } = entry;
            const location = getGridLocation(view.element);
            if (entry.held !== entry.asked) {
                violations.push(
                    `${view.id} at [${location}] held ${entry.held}, last asked for ${entry.asked}`
                );
                continue;
            }
            const room =
                parent.size - parent.minimumOrthogonalSize + entry.heldMinimum;
            if (
                !shown.has(view) ||
                entry.freeCount === 0 ||
                entry.heldTotal > room
            ) {
                continue;
            }
            const size = parent.getChildSize(location[location.length - 1]);
            if (Math.abs(size - entry.held) > 1) {
                violations.push(
                    `${view.id} at [${location}]: ${size}, asked for ${entry.held}`
                );
            }
        }
        report('after a real size came back', violations);
    };
    /** The shown branches with room, each with its sashes. */
    const sashBranches = () => {
        const found: {
            branch: BranchNode;
            snapshot: BranchSnapshot;
            sashes: HTMLElement[];
        }[] = [];
        for (const [branch, snapshot] of snapshotTree(gridview)) {
            const sashes = sashesOf(branch);
            if (
                snapshot.shown &&
                snapshot.size > 0 &&
                sashes.length > 0 &&
                snapshot.visible.filter(Boolean).length > 1
            ) {
                found.push({ branch, snapshot, sashes });
            }
        }
        return found;
    };

    /**
     * A sash double-click (DV-133), or a sash drag across animation frames
     * (DV-132) that is released or cancelled (DV-154).
     */
    const sizingOperation = (step: number): void => {
        const candidates = sashBranches();
        if (candidates.length === 0) {
            return;
        }
        const { branch, snapshot, sashes } =
            candidates[Math.floor(sizingRandom() * candidates.length)];
        const where = `branch [${snapshot.location}]`;
        const when = `after the sizing operation at step ${step}`;
        const kind = ['even', 'even all', 'drag', 'drag'][
            Math.floor(sizingRandom() * 4)
        ];

        if (kind === 'even' || kind === 'even all') {
            const sashIndex = Math.floor(sizingRandom() * sashes.length);
            const shiftKey = kind === 'even all';
            log.push(
                `double-click sash ${sashIndex} of ${where}${shiftKey ? ' with shift' : ''}`
            );
            const sizesBefore = snapshotTree(gridview);
            layouts.start();
            fireEvent.dblClick(sashes[sashIndex], { shiftKey });
            const sizesAfter = snapshotTree(gridview);
            const now = mustGet(sizesAfter, branch);
            report(when, [
                ...(shiftKey
                    ? checkEvenAll(where, snapshot, now)
                    : checkEvenPair(where, snapshot, now, sashIndex)),
                ...checkUnchangedOutside(
                    sizesBefore,
                    sizesAfter,
                    sameAxisBranches(branch),
                    layouts.laidOut()
                ),
            ]);
            return;
        }

        const enabled = sashes
            .map((sash, sashIndex) => ({ sash, sashIndex }))
            .filter(({ sash }) => !sash.classList.contains('dv-disabled'));
        if (enabled.length === 0 || !frames) {
            return;
        }
        const { sash, sashIndex } =
            enabled[Math.floor(sizingRandom() * enabled.length)];
        const axis =
            branch.orientation === Orientation.HORIZONTAL
                ? 'clientX'
                : 'clientY';
        const pointer = (type: string, position: number) =>
            new MouseEvent(type, { [axis]: position });

        const sizesBefore = snapshotTree(gridview);
        const treeBefore = JSON.stringify(gridview.serialize());
        const viewSizesBefore = views.map((v) => `${v.width}x${v.height}`);
        const moves: number[] = [];
        let position = 0;

        layouts.start();
        fireEvent(sash, pointer('pointerdown', 0));
        const frameCount = 1 + Math.floor(sizingRandom() * 3);
        // the last frame's moves may still wait for their frame at the end
        const flushLast = sizingRandom() < 0.5;
        // a drag may go as far as the views' limits allow and then put the
        // sash back where it started, so that only the views inside the
        // views it resized were changed
        const returns = frameCount > 1 && flushLast && sizingRandom() < 0.3;
        for (let frame = 0; frame < frameCount; frame++) {
            const shown = snapshotTree(gridview);
            const moveCount = 1 + Math.floor(sizingRandom() * 3);
            const lastFrame = frame === frameCount - 1;
            for (let move = 0; move < moveCount; move++) {
                // now and then past where the views meet their limits
                const kind = sizingRandom();
                if (returns) {
                    position = lastFrame ? 0 : kind < 0.5 ? -2000 : 2000;
                } else if (kind < 0.1) {
                    position = kind < 0.05 ? -2000 : 2000;
                } else {
                    position = Math.floor(sizingRandom() * 801) - 400;
                }
                moves.push(position);
                fireEvent(document, pointer('pointermove', position));
            }
            // DV-132: a move waits for its frame
            report(
                `moving sash ${sashIndex} of ${where} before the frame at step ${step}`,
                checkUnchangedOutside(
                    shown,
                    snapshotTree(gridview),
                    new Set(),
                    new Set()
                )
            );
            if (frame === frameCount - 1 && !flushLast) {
                break;
            }
            for (const view of views) {
                view.layoutCount = 0;
            }
            frames.flush();
            const laidOutTwice = views.filter((v) => v.layoutCount > 1);
            report(
                `dragging sash ${sashIndex} of ${where} to ${position} at step ${step}`,
                [
                    ...laidOutTwice.map(
                        (v) =>
                            `${v.id} laid out ${v.layoutCount} times in one frame`
                    ),
                    ...checkGridviewInvariants(gridview),
                    ...checkUnchangedOutside(
                        sizesBefore,
                        snapshotTree(gridview),
                        sameAxisBranches(branch),
                        layouts.laidOut()
                    ),
                ]
            );
        }

        const end = ['pointerup', 'contextmenu', 'Escape', 'pointercancel'][
            Math.floor(sizingRandom() * 4)
        ];
        log.push(
            `drag sash ${sashIndex} of ${where} through [${moves}]${flushLast ? '' : ' (last frame pending)'}, then ${end}`
        );
        switch (end) {
            case 'pointerup':
                fireEvent(document, pointer('pointerup', position));
                break;
            case 'contextmenu':
                fireEvent(document, pointer('contextmenu', position));
                break;
            case 'Escape':
                fireEvent.keyDown(document, { key: 'Escape' });
                break;
            case 'pointercancel':
                fireEvent(document, pointer('pointercancel', position));
                break;
        }

        if (end === 'Escape' || end === 'pointercancel') {
            // DV-154: every size exactly as before the drag
            const treeAfter = JSON.stringify(gridview.serialize());
            const viewSizesAfter = views.map((v) => `${v.width}x${v.height}`);
            report(when, [
                ...(treeAfter === treeBefore
                    ? []
                    : [
                          `the cancelled drag left ${treeAfter}, it started from ${treeBefore}`,
                      ]),
                ...views.flatMap((v, i) =>
                    viewSizesAfter[i] === viewSizesBefore[i]
                        ? []
                        : [
                              `${v.id} is ${viewSizesAfter[i]} after the cancelled drag, was ${viewSizesBefore[i]}`,
                          ]
                ),
            ]);
            return;
        }

        const sizesAfter = snapshotTree(gridview);
        report(when, [
            ...checkDragRelease(
                where,
                snapshot,
                mustGet(sizesAfter, branch),
                sashIndex,
                position
            ),
            ...checkUnchangedOutside(
                sizesBefore,
                sizesAfter,
                sameAxisBranches(branch),
                layouts.laidOut()
            ),
        ]);
    };

    /**
     * A sash drag that is cancelled after the container is resized across
     * the drag's axis: the same layout as the resize alone, held sizes
     * included. The views inside the views the drag resized are laid out
     * at new sizes, and a size held for them may apply. Left out: resizing
     * along the axis, and a drag in a branch that holds a size. The branch
     * dragged is then put back from its start sizes rather than laid out
     * by `layout`, which would apply the held sizes.
     */
    const resizeMidDrag = (step: number): void => {
        const enabled = sashBranches().flatMap(({ branch, snapshot, sashes }) =>
            sashes
                .map((sash, sashIndex) => ({
                    branch,
                    snapshot,
                    sash,
                    sashIndex,
                }))
                .filter(
                    ({ sash }) =>
                        !sash.classList.contains('dv-disabled') &&
                        branch.children.every(
                            (_, i) =>
                                branch.getChildPendingSize(i) === undefined
                        )
                )
        );
        if (enabled.length === 0 || !frames) {
            return;
        }
        const { branch, snapshot, sash, sashIndex } =
            enabled[Math.floor(resizeRandom() * enabled.length)];
        const axis =
            branch.orientation === Orientation.HORIZONTAL
                ? 'clientX'
                : 'clientY';
        const pointer = (type: string, position: number) =>
            new MouseEvent(type, { [axis]: position });
        const between = (min: number, max: number): number =>
            min + Math.floor(resizeRandom() * (max - min + 1));
        const { width: wasWidth, height: wasHeight } = gridview.serialize();
        const across = (size: number): [number, number] =>
            branch.orientation === Orientation.HORIZONTAL
                ? [wasWidth, size]
                : [size, wasHeight];

        // now and then too short across the axis for the views inside the
        // views the drag resizes, with a size held for one of them
        if (resizeRandom() < 0.5) {
            const [shortWidth, shortHeight] = across(between(1, 200));
            gridview.layout(shortWidth, shortHeight);
            log.push(`resize ${shortWidth}x${shortHeight}`);
            const candidates = leaves(gridview, views).filter(
                (leaf) =>
                    leaf.visible &&
                    parentOf(gridview, leaf.location).parent.orientation !==
                        branch.orientation
            );
            if (candidates.length > 0) {
                const target =
                    candidates[Math.floor(resizeRandom() * candidates.length)];
                const along =
                    branch.orientation === Orientation.HORIZONTAL
                        ? 'height'
                        : 'width';
                const size = between(50, 300);
                log.push(`request ${along} ${size} for [${target.location}]`);
                target.view.requestSize({ [along]: size });
            }
        }

        const restoreStart = captureSizing(gridview);
        fireEvent(sash, pointer('pointerdown', 0));
        const moves: number[] = [];
        const frameCount = between(1, 2);
        for (let frame = 0; frame < frameCount; frame++) {
            const position = between(-400, 400);
            moves.push(position);
            fireEvent(document, pointer('pointermove', position));
            frames.flush();
        }
        const [width, height] = across(between(600, 1400));
        gridview.layout(width, height);
        const end = resizeRandom() < 0.5 ? 'Escape' : 'pointercancel';
        log.push(
            `drag sash ${sashIndex} of branch [${snapshot.location}] through [${moves}], resize ${width}x${height}, then ${end}`
        );
        if (end === 'Escape') {
            fireEvent.keyDown(document, { key: 'Escape' });
        } else {
            fireEvent(
                document,
                pointer('pointercancel', moves[moves.length - 1])
            );
        }
        const after = sizingState(gridview, views);

        restoreStart();
        gridview.layout(width, height);
        const reference = sizingState(gridview, views);
        report(
            `after the drag cancelled across a resize at step ${step}`,
            sameSizing(after, reference)
                ? []
                : [
                      `left ${JSON.stringify(after)}, the resize alone gives ${JSON.stringify(reference)}`,
                  ]
        );
        // `undersized` is a layout not at a full size along both axes, so
        // one too small along the drag's axis, which kept its size, still is
        if (!undersized) {
            requested.clear();
        }
    };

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
            if (operation === 'add' || operation === 'remove') {
                requested.clear();
            }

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
                    const wasSettled = settled();
                    const sizesBefore = snapshotTree(gridview);
                    const referenceSize = {
                        width: target.view.width,
                        height: target.view.height,
                    };
                    layouts.start();
                    const added = addView(sizing, location);
                    if (
                        typeof sizing !== 'number' &&
                        sizing.type === 'exact' &&
                        wasSettled &&
                        settled()
                    ) {
                        report(
                            `after step ${step}`,
                            checkExactAdd(
                                gridview,
                                sizesBefore,
                                added.element,
                                sizing.size,
                                last,
                                referenceSize,
                                layouts.laidOut()
                            )
                        );
                    }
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
                    const held = undersized ? [] : heldRequests();
                    gridview.layout(width, height);
                    if (!undersized) {
                        checkHeldApplied(held);
                        requested.clear();
                    }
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

            if (options.sizing && sizingRandom() < 0.4 && settled()) {
                sizingOperation(step);
            }

            // with sizes held or not, which the resize may apply
            if (options.sizing && resizeRandom() < 0.15) {
                resizeMidDrag(step);
            }

            // more often while undersized, where the sizes asked for are held
            if (requestRandom() < (undersized ? 0.6 : 0.2)) {
                requestSize(step);
            }

            if (undersized) {
                continue;
            }

            check(`after step ${step}`);
        }

        if (undersized) {
            log.push('resize 1000x1000');
            const held = heldRequests();
            gridview.layout(1000, 1000);
            checkHeldApplied(held);
            check('after the last step');
        }
    } finally {
        gridview.dispose();
        jest.restoreAllMocks();
    }
}

function hasHeldSizes(gridview: Gridview): boolean {
    for (const branch of snapshotTree(gridview).keys()) {
        for (let i = 0; i < branch.children.length; i++) {
            if (branch.getChildPendingSize(i) !== undefined) {
                return true;
            }
        }
    }
    return false;
}

interface SplitviewInternals {
    viewItems: { _size: number; _cachedVisibleSize: number | undefined }[];
    _size: number;
    _orthogonalSize: number;
    _contentSize: number;
    _proportions: (number | undefined)[] | undefined;
    _hiddenProportions: (number | undefined)[] | undefined;
    _pendingSizes: Map<unknown, number>;
}

/**
 * Captures what every branch's splitview lays out from, and returns a
 * function that writes it back, for a reference laid out as if what came
 * between had not happened.
 */
function captureSizing(gridview: Gridview): () => void {
    const restores = [...snapshotTree(gridview).keys()].map((branch) => {
        const splitview = (
            branch as unknown as { splitview: SplitviewInternals }
        ).splitview;
        const items = splitview.viewItems.map((item) => ({
            item,
            size: item._size,
            cached: item._cachedVisibleSize,
        }));
        const { _size, _orthogonalSize, _contentSize } = splitview;
        const { _proportions, _hiddenProportions } = splitview;
        const pending = new Map(splitview._pendingSizes);
        return () => {
            for (const { item, size, cached } of items) {
                item._size = size;
                item._cachedVisibleSize = cached;
            }
            Object.assign(splitview, {
                _size,
                _orthogonalSize,
                _contentSize,
                _proportions,
                _hiddenProportions,
            });
            splitview._pendingSizes.clear();
            for (const [item, size] of pending) {
                splitview._pendingSizes.set(item, size);
            }
        };
    });
    return () => {
        for (const restore of restores) {
            restore();
        }
    };
}

/** The tree, the views' sizes and the sizes held, to compare two layouts. */
function sizingState(gridview: Gridview, views: MockGridview[]): unknown {
    const held = [...snapshotTree(gridview)].map(([branch, snapshot]) => [
        snapshot.location,
        snapshot.children.map((_, i) => branch.getChildPendingSize(i)),
    ]);
    // round trip through JSON so the two states compare as plain data
    return JSON.parse(
        JSON.stringify({
            tree: gridview.serialize().root,
            views: views.map((v) => [v.id, v.width, v.height]),
            held,
        })
    );
}

/**
 * Two sizing states match when they have the same shape and every size is
 * within `EPSILON`: two routes to the same layout can round differently.
 */
function sameSizing(a: unknown, b: unknown): boolean {
    if (typeof a === 'number' && typeof b === 'number') {
        return Math.abs(a - b) <= EPSILON;
    }
    if (Array.isArray(a) && Array.isArray(b)) {
        return (
            a.length === b.length &&
            a.every((value, i) => sameSizing(value, b[i]))
        );
    }
    if (a && b && typeof a === 'object' && typeof b === 'object') {
        const keys = Object.keys(a);
        return (
            keys.length === Object.keys(b).length &&
            keys.every((key) =>
                sameSizing(
                    (a as Record<string, unknown>)[key],
                    (b as Record<string, unknown>)[key]
                )
            )
        );
    }
    return a === b;
}

function sashesOf(branch: BranchNode): HTMLElement[] {
    return (
        branch as unknown as {
            splitview: { sashes: { container: HTMLElement }[] };
        }
    ).splitview.sashes.map((sash) => sash.container);
}

const EPSILON = 1e-6;

/**
 * DV-133: a double-click shares the nearest visible view on each side of
 * the sash evenly, within their limits; the other views keep their sizes.
 */
function checkEvenPair(
    where: string,
    was: BranchSnapshot,
    now: BranchSnapshot,
    sashIndex: number
): string[] {
    let before = -1;
    for (let i = sashIndex; i >= 0; i--) {
        if (was.visible[i]) {
            before = i;
            break;
        }
    }
    let after = -1;
    for (let i = sashIndex + 1; i < was.sizes.length; i++) {
        if (was.visible[i]) {
            after = i;
            break;
        }
    }
    const violations: string[] = [];
    for (let i = 0; i < now.sizes.length; i++) {
        if (
            i !== before &&
            i !== after &&
            Math.abs(now.sizes[i] - was.sizes[i]) > EPSILON
        ) {
            violations.push(
                `${where}: view ${i} went from ${was.sizes[i]} to ${now.sizes[i]}, not beside sash ${sashIndex}`
            );
        }
    }
    if (before < 0 || after < 0) {
        return violations;
    }
    const total = was.sizes[before] + was.sizes[after];
    if (Math.abs(now.sizes[before] + now.sizes[after] - total) > EPSILON) {
        violations.push(
            `${where}: views ${before} and ${after} share ${now.sizes[before] + now.sizes[after]}, had ${total}`
        );
    }
    const atLimit = (i: number) =>
        Math.abs(now.sizes[i] - now.minimums[i]) <= EPSILON ||
        Math.abs(now.sizes[i] - now.maximums[i]) <= EPSILON;
    if (
        Math.abs(now.sizes[before] - now.sizes[after]) > 1 + EPSILON &&
        !atLimit(before) &&
        !atLimit(after)
    ) {
        violations.push(
            `${where}: views ${before} and ${after} are ${now.sizes[before]} and ${now.sizes[after]} after evening sash ${sashIndex}`
        );
    }
    return violations;
}

/**
 * DV-133: a shift-double-click gives every visible view an even share; the
 * share's remainder goes to one view. Hidden views keep their sizes.
 */
function checkEvenAll(
    where: string,
    was: BranchSnapshot,
    now: BranchSnapshot
): string[] {
    const violations: string[] = [];
    const visible = now.sizes.map((_, i) => i).filter((i) => now.visible[i]);
    for (let i = 0; i < now.sizes.length; i++) {
        if (
            !now.visible[i] &&
            (now.visible[i] !== was.visible[i] ||
                now.cached[i] !== was.cached[i])
        ) {
            violations.push(
                `${where}: hidden view ${i} kept ${was.cached[i]}, now ${now.cached[i]}`
            );
        }
    }
    const available = visible.reduce((total, i) => total + was.sizes[i], 0);
    const share = Math.floor(available / visible.length);
    if (visible.some((i) => now.minimums[i] > share)) {
        // a minimum above the share takes from the others
        return violations;
    }
    const sizes = visible.map((i) => now.sizes[i]);
    const spread = Math.max(...sizes) - Math.min(...sizes);
    // the remainder of a whole share is less than one pixel per view
    if (spread >= visible.length) {
        violations.push(
            `${where}: views are [${sizes}] after an even share of ${available}`
        );
    }
    return violations;
}

/**
 * A released drag moves the sash by the last pointer position, within the
 * limits of the views on each side, and the views on each side give or take
 * nearest first.
 */
function checkDragRelease(
    where: string,
    was: BranchSnapshot,
    now: BranchSnapshot,
    sashIndex: number,
    delta: number
): string[] {
    const indexes = was.sizes.map((_, i) => i);
    const up = indexes.filter((i) => i <= sashIndex && was.visible[i]);
    const down = indexes.filter((i) => i > sashIndex && was.visible[i]);
    const room = (side: number[], limit: number[]) =>
        side.reduce((total, i) => total + (limit[i] - was.sizes[i]), 0);
    const minDelta = Math.max(
        room(up, was.minimums),
        -room(down, was.maximums)
    );
    const maxDelta = Math.min(
        -room(down, was.minimums),
        room(up, was.maximums)
    );
    const moved = Math.min(Math.max(delta, minDelta), maxDelta);
    const upBefore = up.reduce((total, i) => total + was.sizes[i], 0);
    const upAfter = up.reduce((total, i) => total + now.sizes[i], 0);
    const violations: string[] = [];
    if (Math.abs(upAfter - upBefore - moved) > EPSILON) {
        violations.push(
            `${where}: sash ${sashIndex} moved ${upAfter - upBefore}, dragged ${delta} with room [${minDelta}, ${maxDelta}]`
        );
    }
    if (Math.abs(moved) > EPSILON) {
        const direction = moved > 0 ? 1 : -1;
        violations.push(
            ...checkInTurn(
                where,
                [...up].reverse(),
                was.sizes,
                now.sizes,
                was.minimums,
                was.maximums,
                direction
            ),
            ...checkInTurn(
                where,
                down,
                was.sizes,
                now.sizes,
                was.minimums,
                was.maximums,
                direction > 0 ? -1 : 1
            )
        );
    }
    return violations;
}

/**
 * Shard `n` of `shards` takes every `shards`th seed from `n` up to `seeds`;
 * jest runs each spec file on one worker. `<envVar>=<seed>` replays one seed
 * in the shard that holds it.
 */
export function fuzzShard(options: {
    envVar: string;
    shard: number;
    shards: number;
    seeds: number;
    what: string;
}): { title: string; seeds: number[] } {
    const { envVar, shard, shards } = options;
    const only = Number(process.env[envVar]);
    if (Number.isInteger(only) && only > 0) {
        const home = ((only - 1) % shards) + 1;
        return home === shard
            ? { title: `seed ${only}`, seeds: [only] }
            : { title: `seed ${only} runs in shard ${home}`, seeds: [] };
    }
    const seeds: number[] = [];
    for (let seed = shard; seed <= options.seeds; seed += shards) {
        seeds.push(seed);
    }
    return {
        title: `seeds ${shard} to ${options.seeds} step ${shards}: ${options.what}`,
        seeds,
    };
}

export function gridviewFuzzShard(
    shard: number,
    shards: number
): { title: string; seeds: number[] } {
    return fuzzShard({
        envVar: 'GRIDVIEW_FUZZ_SEED',
        shard,
        shards,
        seeds: GRIDVIEW_FUZZ_SEEDS,
        what: `${OPERATIONS} operations each keep the tree sound`,
    });
}

export function gridviewSizingFuzzShard(
    shard: number,
    shards: number
): { title: string; seeds: number[] } {
    return fuzzShard({
        envVar: 'GRIDVIEW_FUZZ_SEED',
        shard,
        shards,
        seeds: GRIDVIEW_FUZZ_SEEDS,
        what: `${OPERATIONS} operations with sash drags and double-clicks each keep the sizing contracts`,
    });
}

export function expectGridviewFuzzSound(
    seeds: number[],
    options: GridviewFuzzOptions = {}
): void {
    for (const seed of seeds) {
        expect(() => runGridviewFuzz(seed, options)).not.toThrow();
    }
}
