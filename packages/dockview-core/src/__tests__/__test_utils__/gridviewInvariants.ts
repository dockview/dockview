import { BranchNode } from '../../gridview/branchNode';
import {
    Gridview,
    IGridView,
    ISerializedLeafNode,
    SerializedGridObject,
} from '../../gridview/gridview';
import { LeafNode } from '../../gridview/leafNode';

/**
 * The invariants a gridview tree must satisfy after any operation. Each
 * hidden-view bug found so far breaks one of them:
 *
 * 1. A branch is hidden in its parent exactly when none of its children is
 *    visible.
 * 2. A leaf that is visible along its whole path has a size on both axes,
 *    within its minimum and maximum.
 * 3. The visible children of a branch fill it along its axis, less the gaps
 *    between them.
 * 4. A hidden leaf keeps a size greater than 0 to come back to.
 *
 * Returns one line per violation; an empty array means the tree is sound.
 */
export function checkGridviewInvariants(
    gridview: Gridview,
    options: { allowOverConstrained?: boolean } = {}
): string[] {
    const root = rootOf(gridview);
    const violations: string[] = [];
    visitBranch(
        root,
        [],
        true,
        options.allowOverConstrained ? 'allow' : 'strict',
        violations
    );
    return violations;
}

/**
 * A branch is over-constrained when it is smaller along its own axis than
 * its children's minimums and the gaps between them need. The tree cannot
 * satisfy invariant 3 there, nor reload to the same sizes, until an ancestor
 * is laid out again. Returns one line per such branch.
 */
export function findOverConstrainedBranches(gridview: Gridview): string[] {
    const found: string[] = [];
    const visit = (branch: BranchNode, location: number[]) => {
        if (isOverConstrained(branch)) {
            found.push(
                `branch [${location.join(',')}]: ${branch.size} along its axis, needs ${branch.minimumOrthogonalSize}`
            );
        }
        branch.children.forEach((child, index) => {
            if (child instanceof BranchNode) {
                visit(child, [...location, index]);
            }
        });
    };
    visit(rootOf(gridview), []);
    return found;
}

export function rootOf(gridview: Gridview): BranchNode {
    return (gridview as unknown as { root: BranchNode }).root;
}

function isOverConstrained(branch: BranchNode): boolean {
    return branch.size < branch.minimumOrthogonalSize;
}

function hasVisibleChild(branch: BranchNode): boolean {
    return branch.children.some((_, index) => branch.isChildVisible(index));
}

/**
 * 'strict': every invariant must hold. 'allow': a branch that is
 * over-constrained is tolerated, and so is everything under it, since
 * neither the fill nor the minimum sizes can hold without room. 'under': an
 * ancestor is over-constrained.
 */
type OverConstrained = 'strict' | 'allow' | 'under';

function visitBranch(
    branch: BranchNode,
    location: number[],
    shown: boolean,
    overConstrained: OverConstrained,
    violations: string[]
): void {
    const where = `[${location.join(',')}]`;

    if (overConstrained === 'allow' && isOverConstrained(branch)) {
        overConstrained = 'under';
    }
    const tolerated = overConstrained === 'under';

    const visibleIndexes = branch.children
        .map((_, index) => index)
        .filter((index) => branch.isChildVisible(index));

    if (visibleIndexes.length > 0 && !tolerated) {
        const sum = visibleIndexes.reduce(
            (total, index) => total + branch.getChildSize(index),
            0
        );
        const expected =
            branch.size - branch.margin * (visibleIndexes.length - 1);
        // views that are all at their maximum leave the rest empty
        const isFull = visibleIndexes.every(
            (index) =>
                branch.getChildSize(index) >= branch.children[index].maximumSize
        );
        if (sum - expected > 1e-6 || (expected - sum > 1e-6 && !isFull)) {
            violations.push(
                `branch ${where}: visible children sum to ${sum}, the branch has ${expected}`
            );
        }
    }

    branch.children.forEach((child, index) => {
        const childLocation = [...location, index];
        const childWhere = `[${childLocation.join(',')}]`;
        const visible = branch.isChildVisible(index);

        if (child instanceof BranchNode) {
            if (
                child.children.length > 0 &&
                visible !== hasVisibleChild(child)
            ) {
                violations.push(
                    `branch ${childWhere}: ${
                        visible ? 'visible' : 'hidden'
                    } in its parent but ${
                        visible ? 'none of' : 'one of'
                    } its children is visible`
                );
            }
            visitBranch(
                child,
                childLocation,
                shown && visible,
                overConstrained,
                violations
            );
            return;
        }

        if (!visible) {
            const cached = branch.getChildCachedVisibleSize(index);
            if (typeof cached !== 'number' || cached <= 0) {
                violations.push(
                    `leaf ${childWhere}: hidden with a cached size of ${cached}`
                );
            }
            return;
        }

        if (
            shown &&
            !tolerated &&
            !hasSize(child, branch, location.length === 0)
        ) {
            violations.push(
                `leaf ${childWhere}: visible but ${child.width}x${child.height} (minimum ${child.view.minimumWidth}x${child.view.minimumHeight}, maximum ${child.view.maximumWidth}x${child.view.maximumHeight})`
            );
        }
    });
}

/**
 * The view has its size along the branch and across it. Across, the widest
 * minimum in the branch wins over a maximum, and the outermost branch fills the
 * container whatever its views allow.
 */
function hasSize(
    child: LeafNode,
    branch: BranchNode,
    isRoot: boolean
): boolean {
    const across = isRoot
        ? Number.POSITIVE_INFINITY
        : Math.max(child.maximumOrthogonalSize, branch.minimumSize);
    return (
        child.width > 0 &&
        child.height > 0 &&
        isWithin(child.size, child.minimumSize, child.maximumSize) &&
        isWithin(child.orthogonalSize, child.minimumOrthogonalSize, across)
    );
}

function isWithin(size: number, minimum: number, maximum: number): boolean {
    return size >= minimum - 1e-6 && size <= maximum + 1e-6;
}

/**
 * Serializes the gridview, loads that into a fresh gridview and compares the
 * two trees: structure, visibility and sizes must survive a round trip.
 */
export function checkGridviewRoundTrip(
    gridview: Gridview,
    createGridview: () => Gridview,
    createView: (json: ISerializedLeafNode) => IGridView
): string[] {
    const serialized = gridview.serialize();
    const restored = createGridview();
    restored.deserialize(JSON.parse(JSON.stringify(serialized)), {
        fromJSON: createView,
    });
    restored.layout(serialized.width, serialized.height);
    const reserialized = restored.serialize();
    restored.dispose();

    const violations: string[] = [];
    compareNodes(serialized.root, reserialized.root, [], violations);
    return violations;
}

type SerializedNode = SerializedGridObject<unknown>;

function compareNodes(
    a: SerializedNode,
    b: SerializedNode,
    location: number[],
    violations: string[]
): void {
    const where = `[${location.join(',')}]`;
    if (a.type !== b.type) {
        violations.push(`${where}: ${a.type} became ${b.type}`);
        return;
    }
    if ((a.visible ?? true) !== (b.visible ?? true)) {
        violations.push(
            `${where}: visible ${a.visible ?? true} became ${b.visible ?? true}`
        );
    }
    if (Math.abs((a.size ?? 0) - (b.size ?? 0)) > 1e-6) {
        violations.push(`${where}: size ${a.size} became ${b.size}`);
    }
    if (a.type === 'branch' && b.type === 'branch') {
        const aChildren = a.data as SerializedNode[];
        const bChildren = b.data as SerializedNode[];
        if (aChildren.length !== bChildren.length) {
            violations.push(
                `${where}: ${aChildren.length} children became ${bChildren.length}`
            );
            return;
        }
        aChildren.forEach((child, index) =>
            compareNodes(
                child,
                bChildren[index],
                [...location, index],
                violations
            )
        );
    }
}
