// The sizing contracts the gridview and dockview fuzzes check an operation
// against: which views a size change may move, and in what order.
import { BranchNode } from '../../gridview/branchNode';
import { Gridview, getGridLocation } from '../../gridview/gridview';
import { Orientation } from '../../splitview/splitview';
import { LeafNode } from '../../gridview/leafNode';
import { rootOf } from './gridviewInvariants';

const EPSILON = 1e-6;

type Node = BranchNode | LeafNode;

export interface BranchSnapshot {
    location: number[];
    /** Shown along its whole path. */
    shown: boolean;
    /** Along the branch's axis. */
    size: number;
    orthogonalSize: number;
    children: Node[];
    sizes: number[];
    visible: boolean[];
    cached: (number | undefined)[];
    minimums: number[];
    maximums: number[];
    /**
     * Its sizes are off the proportions it keeps, as after a minimum
     * squeezed a view: its next layout puts them back on.
     */
    drifted: boolean;
}

export type TreeSnapshot = Map<BranchNode, BranchSnapshot>;

/** Every branch of the tree with its children's sizes along its axis. */
export function snapshotTree(gridview: Gridview): TreeSnapshot {
    const snapshot: TreeSnapshot = new Map();
    const visit = (branch: BranchNode, location: number[], shown: boolean) => {
        const children = [...branch.children] as Node[];
        snapshot.set(branch, {
            location,
            shown,
            size: branch.size,
            orthogonalSize: branch.orthogonalSize,
            children,
            sizes: children.map((_, i) => branch.getChildSize(i)),
            visible: children.map((_, i) => branch.isChildVisible(i)),
            cached: children.map((_, i) => branch.getChildCachedVisibleSize(i)),
            minimums: children.map((child) => child.minimumSize),
            maximums: children.map((child) => child.maximumSize),
            drifted: isDrifted(branch),
        });
        children.forEach((child, i) => {
            if (child instanceof BranchNode) {
                visit(
                    child,
                    [...location, i],
                    shown && branch.isChildVisible(i)
                );
            }
        });
    };
    visit(rootOf(gridview), [], true);
    return snapshot;
}

function isDrifted(branch: BranchNode): boolean {
    const proportions = (
        branch as unknown as {
            splitview: { proportions: (number | undefined)[] | undefined };
        }
    ).splitview.proportions;
    if (!proportions) {
        return false;
    }
    let content = 0;
    for (let i = 0; i < branch.children.length; i++) {
        content += branch.getChildSize(i);
    }
    return branch.children.some((_, i) => {
        const proportion = proportions[i];
        return (
            typeof proportion === 'number' &&
            Math.abs(proportion * content - branch.getChildSize(i)) > EPSILON
        );
    });
}

/** The branch that holds `element`'s view, and the view's index in it. */
export function branchOf(
    gridview: Gridview,
    element: HTMLElement
): { branch: BranchNode; index: number } {
    const location = getGridLocation(element);
    let branch = rootOf(gridview);
    for (const i of location.slice(0, -1)) {
        branch = branch.children[i] as BranchNode;
    }
    return { branch, index: location[location.length - 1] };
}

/**
 * `branch` and the branches inside it on the same axis: a change of a
 * child's size along `branch`'s axis is a change along theirs too.
 */
export function sameAxisBranches(branch: BranchNode): Set<BranchNode> {
    const found = new Set<BranchNode>([branch]);
    const visit = (node: BranchNode) => {
        for (const child of node.children) {
            if (child instanceof BranchNode) {
                if (child.orientation === branch.orientation) {
                    found.add(child);
                }
                visit(child);
            }
        }
    };
    visit(branch);
    return found;
}

/**
 * Records the branches laid out since the last `start()`. Restore with
 * `jest.restoreAllMocks()`.
 */
export function trackBranchLayouts(): {
    start: () => void;
    laidOut: () => ReadonlySet<BranchNode>;
} {
    const layout = jest.spyOn(BranchNode.prototype, 'layout');
    return {
        start: () => layout.mockClear(),
        laidOut: () => new Set(layout.mock.contexts as BranchNode[]),
    };
}

/**
 * Branches outside `allowed` keep their children's sizes, visibility and
 * kept sizes, except those off their proportions that the operation laid
 * out (`laidOut`), and the branches inside them on the same axis: a layout
 * puts them back on their proportions. A branch whose child count changed
 * is reported; one whose child at an index was replaced (a leaf wrapped in
 * a new branch) is compared by index.
 */
export function checkUnchangedOutside(
    before: TreeSnapshot,
    after: TreeSnapshot,
    allowed: ReadonlySet<BranchNode>,
    laidOut: ReadonlySet<BranchNode>
): string[] {
    const skipped = new Set(allowed);
    for (const [branch, was] of before) {
        if (was.drifted && laidOut.has(branch)) {
            for (const b of sameAxisBranches(branch)) {
                skipped.add(b);
            }
        }
    }
    const violations: string[] = [];
    for (const [branch, was] of before) {
        const now = after.get(branch);
        if (!now || skipped.has(branch)) {
            continue;
        }
        const where = `branch [${now.location}]`;
        if (now.children.length !== was.children.length) {
            violations.push(
                `${where}: ${was.children.length} children became ${now.children.length}`
            );
            continue;
        }
        for (let i = 0; i < was.children.length; i++) {
            if (
                Math.abs(now.sizes[i] - was.sizes[i]) > EPSILON ||
                now.visible[i] !== was.visible[i] ||
                !sameSize(now.cached[i], was.cached[i])
            ) {
                violations.push(
                    `${where}: child ${i} went from ${describe(was, i)} to ${describe(now, i)}`
                );
            }
        }
    }
    return violations;
}

function sameSize(a: number | undefined, b: number | undefined): boolean {
    if (a === undefined || b === undefined) {
        return a === b;
    }
    return Math.abs(a - b) <= EPSILON;
}

function describe(snapshot: BranchSnapshot, i: number): string {
    return snapshot.visible[i]
        ? `${snapshot.sizes[i]}`
        : `hidden (kept ${snapshot.cached[i]})`;
}

/**
 * The visible views other than `index`, in the order they give or take
 * space for it (DV-136, DV-152): `first`, then the others nearest first,
 * hidden views not counting towards the distance, alternating sides from
 * `first`'s side. The fuzzes give no view a layout priority.
 */
export function neighbourOrder(
    visible: boolean[],
    index: number,
    first: number
): number[] {
    const step = first < index ? -1 : 1;
    const shown = visible
        .map((_, i) => i)
        .filter((i) => i === index || visible[i]);
    const position = shown.indexOf(index);
    const order: number[] = [];
    for (let distance = 1; distance < shown.length; distance++) {
        for (const side of [step, -step]) {
            const i = position + side * distance;
            if (i >= 0 && i < shown.length) {
                order.push(shown[i]);
            }
        }
    }
    const at = order.indexOf(first);
    if (at > 0) {
        order.splice(at, 1);
        order.unshift(first);
    }
    return order;
}

/**
 * The views in `order` move in `direction` (1 grows, -1 shrinks) one after
 * another: a view changes only once every view before it has reached its
 * limit.
 */
export function checkInTurn(
    where: string,
    order: number[],
    before: number[],
    after: number[],
    minimums: number[],
    maximums: number[],
    direction: 1 | -1
): string[] {
    const violations: string[] = [];
    const atLimit = (i: number) =>
        Math.abs(after[i] - (direction > 0 ? maximums[i] : minimums[i])) <=
        EPSILON;
    let last = -1;
    order.forEach((i, k) => {
        const change = after[i] - before[i];
        if (Math.abs(change) <= EPSILON) {
            return;
        }
        if (change * direction < 0) {
            violations.push(
                `${where}: view ${i} went from ${before[i]} to ${after[i]}, against the change`
            );
        }
        last = k;
    });
    for (let k = 0; k < last; k++) {
        if (!atLimit(order[k])) {
            violations.push(
                `${where}: view ${order[last]} changed while view ${order[k]}, before it in [${order}], is at ${after[order[k]]} with room to ${direction > 0 ? 'grow' : 'shrink'}`
            );
        }
    }
    return violations;
}

/**
 * A view given a size (`group.api.setSize`, a size it asks for, or a sized
 * add) gets `wanted`, the size within its own limits, and the difference
 * comes from (or goes to) the views in `neighbourOrder(index, first)` in
 * turn. The view gives back only what they cannot absorb; no other view in
 * the branch changes. `before` holds the sizes before the change, aligned
 * to the branch as it is now (0 for a view just added).
 */
export function checkTakesFromNeighbours(options: {
    where: string;
    now: BranchSnapshot;
    before: number[];
    index: number;
    first: number;
    wanted: number;
}): string[] {
    const { where, now, before, index, first } = options;
    const after = now.sizes;
    const wanted = Math.min(
        Math.max(options.wanted, now.minimums[index]),
        now.maximums[index]
    );
    const order = neighbourOrder(now.visible, index, first);
    const violations: string[] = [];

    for (let i = 0; i < after.length; i++) {
        if (
            i !== index &&
            !order.includes(i) &&
            Math.abs(after[i] - before[i]) > EPSILON
        ) {
            violations.push(
                `${where}: view ${i} is not a neighbour of view ${index} yet went from ${before[i]} to ${after[i]}`
            );
        }
    }

    const need = wanted - before[index];
    if (Math.abs(need) <= EPSILON) {
        return violations;
    }
    const direction = need > 0 ? -1 : 1;
    violations.push(
        ...checkInTurn(
            where,
            order,
            before,
            after,
            now.minimums,
            now.maximums,
            direction
        )
    );

    if (Math.abs(after[index] - wanted) > EPSILON) {
        const limit = direction < 0 ? now.minimums : now.maximums;
        const stuck = order.filter(
            (i) => Math.abs(after[i] - limit[i]) > EPSILON
        );
        if (stuck.length > 0) {
            violations.push(
                `${where}: view ${index} is ${after[index]}, wanted ${wanted}, while views [${stuck}] have room`
            );
        }
    }
    return violations;
}

export function mustGet(
    snapshot: TreeSnapshot,
    branch: BranchNode
): BranchSnapshot {
    const found = snapshot.get(branch);
    if (!found) {
        throw new Error('the branch is no longer in the tree');
    }
    return found;
}

/**
 * DV-136: a view added with `Sizing.Exact` (`initialWidth` / `initialHeight`
 * in dockview) gets that size, taken from the
 * reference view first and then the nearest views outward; nothing outside
 * its branch moves. `reference` is the reference's index before the add,
 * for an add into the reference's own branch; an add that wraps the
 * reference in a new branch takes the size from the reference.
 */
export function checkExactAdd(
    gridview: Gridview,
    before: TreeSnapshot,
    element: HTMLElement,
    size: number,
    reference: number,
    referenceSize: { width: number; height: number },
    laidOut: ReadonlySet<BranchNode>
): string[] {
    const after = snapshotTree(gridview);
    const { branch, index } = branchOf(gridview, element);
    const now = mustGet(after, branch);
    const where = `branch [${now.location}]`;
    const was = before.get(branch);
    // the room the branch had, along its axis and across
    const horizontal = branch.orientation === Orientation.HORIZONTAL;
    const room = was
        ? { along: was.size, across: was.orthogonalSize }
        : {
              along: horizontal ? referenceSize.width : referenceSize.height,
              across: horizontal ? referenceSize.height : referenceSize.width,
          };
    // too small for the new view: its parent lays it out again
    if (
        room.along + EPSILON < branch.minimumOrthogonalSize ||
        room.across + EPSILON < branch.minimumSize
    ) {
        return [];
    }
    if (was) {
        if (
            !was.shown ||
            !was.visible.some(Boolean) ||
            was.children.length + 1 !== now.children.length
        ) {
            return [];
        }
        const aligned = [...was.sizes];
        aligned.splice(index, 0, 0);
        return [
            ...checkTakesFromNeighbours({
                where,
                now,
                before: aligned,
                index,
                first: reference >= index ? reference + 1 : reference,
                wanted: size,
            }),
            ...checkUnchangedOutside(
                before,
                after,
                sameAxisBranches(branch),
                laidOut
            ),
        ];
    }
    // a hidden reference stays hidden in the new branch, which shows it;
    // a root rebuilt by normalising holds more than the pair
    if (
        !now.shown ||
        !now.visible.every(Boolean) ||
        now.children.length !== 2
    ) {
        return [];
    }
    const other = 1 - index;
    return [
        ...checkTakesFromNeighbours({
            where,
            now,
            before: index === 0 ? [0, room.along] : [room.along, 0],
            index,
            first: other,
            wanted: size,
        }),
        ...checkUnchangedOutside(
            before,
            after,
            sameAxisBranches(branch),
            laidOut
        ),
    ];
}
