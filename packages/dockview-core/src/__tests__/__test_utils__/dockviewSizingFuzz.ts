// Random sizing operations through DockviewComponent for
// `dockview.sizingFuzz.<n>.spec.ts`: adds with initialWidth / initialHeight
// (DV-136, DV-152), group.api.setSize (DV-152), and changes made before the
// first layout or while laid out at 0x0 (DV-128).
//
// Before the first layout the fuzz makes only changes that end as the same
// changes made at the real size, so it leaves out:
// - setSize and resize (a setSize held for the first layout has a mode of
//   its own),
// - an add that wraps its reference in a new branch, and an outer edge add
//   across the root (see wrapsReference),
// - a second sized add: the two held sizes keep their sizes, where at the
//   real size the second add takes from the first group,
// - a sized add after fromJSON, which lays the dock out at the saved size:
//   the size then scales with the dock at the first layout.
import { DockviewComponent } from '../../dockview/dockviewComponent';
import type { DockviewGroupPanel } from '../../dockview/dockviewGroupPanel';
import type { IContentRenderer } from '../../dockview/types';
import type { Direction } from '../../dockview/options';
import type { BranchNode } from '../../gridview/branchNode';
import { type Gridview, getGridLocation } from '../../gridview/gridview';
import { Orientation } from '../../splitview/splitview';
import { fuzzShard, mulberry32 } from './gridviewFuzz';
import { checkGridviewInvariants, rootOf } from './gridviewInvariants';
import {
    type TreeSnapshot,
    branchOf,
    checkExactAdd,
    checkTakesFromNeighbours,
    checkUnchangedOutside,
    mustGet,
    sameAxisBranches,
    snapshotTree,
    trackBranchLayouts,
} from './sizingContract';

export const DOCKVIEW_SIZING_FUZZ_SEEDS = 200;
const OPERATIONS = 30;
const MAXIMUM_GROUPS = 8;
const EPSILON = 1e-6;

class TestPanel implements IContentRenderer {
    element = document.createElement('div');
    init(): void {
        /* noop */
    }
    layout(): void {
        /* noop */
    }
    dispose(): void {
        /* noop */
    }
}

function create(): DockviewComponent {
    return new DockviewComponent(document.createElement('div'), {
        createComponent: () => new TestPanel(),
    });
}

function gridviewOf(dockview: DockviewComponent): Gridview {
    return (dockview as unknown as { gridview: Gridview }).gridview;
}

function groupOf(dockview: DockviewComponent, id: string): DockviewGroupPanel {
    const group = dockview.groups.find((g) => g.id === id);
    if (!group) {
        throw new Error(`no group ${id}`);
    }
    return group;
}

/** Each group's id and size, and the saved grid. */
function layoutOf(dockview: DockviewComponent): string {
    const groups = [...dockview.groups]
        .sort((a, b) => Number(a.id) - Number(b.id))
        .map((g) => `${g.id}:${g.api.width}x${g.api.height}`)
        .join(' ');
    return `${groups}\n    ${JSON.stringify(dockview.toJSON().grid)}`;
}

/**
 * The same groups and tree, with every size within a pixel per group:
 * where the odd pixels of an even share land depends on the size the share
 * was made at.
 */
function sameLayout(a: DockviewComponent, b: DockviewComponent): boolean {
    const tolerance = Math.max(1, a.groups.length);
    const close = (x: unknown, y: unknown): boolean => {
        if (typeof x === 'number' && typeof y === 'number') {
            return Math.abs(x - y) <= tolerance;
        }
        if (Array.isArray(x) && Array.isArray(y)) {
            return x.length === y.length && x.every((v, i) => close(v, y[i]));
        }
        if (x && y && typeof x === 'object' && typeof y === 'object') {
            const keys = Object.keys(x);
            return (
                keys.length === Object.keys(y).length &&
                keys.every((key) =>
                    close(
                        (x as Record<string, unknown>)[key],
                        (y as Record<string, unknown>)[key]
                    )
                )
            );
        }
        return x === y;
    };
    const groups = (dockview: DockviewComponent) =>
        [...dockview.groups]
            .sort((g, h) => Number(g.id) - Number(h.id))
            .map((g) => [g.id, g.api.width, g.api.height]);
    return (
        close(groups(a), groups(b)) && close(a.toJSON().grid, b.toJSON().grid)
    );
}

type Size = { width?: number; height?: number };

type Operation =
    | {
          type: 'add';
          /** a group, or an empty group with `addGroup` */
          kind: 'panel' | 'group';
          id: string;
          /** relative to this group, or at an outer edge without one */
          reference?: string;
          direction?: Direction;
          size: Size;
      }
    | { type: 'setSize'; group: string; size: Size }
    | { type: 'remove'; group: string }
    | { type: 'resize'; width: number; height: number };

function describe(operation: Operation): string {
    switch (operation.type) {
        case 'add': {
            const where = operation.reference
                ? `${operation.direction} of ${operation.reference}`
                : (operation.direction ?? 'anywhere');
            return `add ${operation.kind} ${where} ${JSON.stringify(operation.size)}`;
        }
        case 'setSize':
            return `setSize ${operation.group} ${JSON.stringify(operation.size)}`;
        case 'remove':
            return `remove ${operation.group}`;
        case 'resize':
            return `resize ${operation.width}x${operation.height}`;
    }
}

function apply(dockview: DockviewComponent, operation: Operation): void {
    switch (operation.type) {
        case 'add': {
            const { reference, direction, size } = operation;
            const initial = {
                initialWidth: size.width,
                initialHeight: size.height,
            };
            if (operation.kind === 'group') {
                dockview.addGroup(
                    reference
                        ? { referenceGroup: reference, direction, ...initial }
                        : { direction: direction ?? 'right', ...initial }
                );
                return;
            }
            dockview.addPanel({
                id: operation.id,
                component: 'default',
                position: reference
                    ? { referenceGroup: reference, direction }
                    : direction
                      ? { direction }
                      : undefined,
                ...initial,
            });
            return;
        }
        case 'setSize':
            groupOf(dockview, operation.group).api.setSize(operation.size);
            return;
        case 'remove':
            dockview.removeGroup(groupOf(dockview, operation.group));
            return;
        case 'resize':
            dockview.layout(operation.width, operation.height);
            return;
    }
}

/**
 * Whether an add beside `reference` along `dimension` wraps it in a new
 * branch. Before the first layout the shell lays the dock out at its
 * minimum, and such a branch, too small for two groups, is laid out again
 * at exactly their minimums: a size it holds is applied and dropped, and
 * the branches above save the squeezed sizes as their proportions. An
 * outer edge add across the root, which wraps the root in a new one, does
 * the same. The fuzz makes neither add before the first layout, unless
 * fromJSON has laid the dock out at the saved size.
 */
function wrapsReference(
    dockview: DockviewComponent,
    reference: string,
    dimension: 'width' | 'height'
): boolean {
    const { branch } = branchOf(
        gridviewOf(dockview),
        groupOf(dockview, reference).element
    );
    return (
        branch.orientation !==
        (dimension === 'width' ? Orientation.HORIZONTAL : Orientation.VERTICAL)
    );
}

/**
 * Where a size given to a group lands, as `group.api.setSize` does: along
 * its branch's axis in that branch, across it in the branch above, which
 * resizes the group's branch. None across the root.
 */
function landing(
    gridview: Gridview,
    group: DockviewGroupPanel,
    dimension: 'width' | 'height'
): { branch: BranchNode; index: number } | undefined {
    const along =
        dimension === 'width' ? Orientation.HORIZONTAL : Orientation.VERTICAL;
    const location = getGridLocation(group.element);
    const target =
        branchAt(gridview, location.slice(0, -1)).orientation === along
            ? location
            : location.slice(0, -1);
    if (target.length === 0) {
        return undefined;
    }
    return {
        branch: branchAt(gridview, target.slice(0, -1)),
        index: target[target.length - 1],
    };
}

function branchAt(gridview: Gridview, location: number[]): BranchNode {
    let branch = rootOf(gridview);
    for (const i of location) {
        branch = branch.children[i] as BranchNode;
    }
    return branch;
}

/**
 * DV-152: `group.api.setSize` gives the group, or the branch it is in for
 * the other axis, the size within its limits, taken from the view after it
 * first and then the nearest views outward. Nothing else moves.
 */
function checkSetSize(
    gridview: Gridview,
    before: TreeSnapshot,
    group: DockviewGroupPanel,
    size: Size,
    laidOut: ReadonlySet<BranchNode>
): string[] {
    const after = snapshotTree(gridview);
    const violations: string[] = [];
    const allowed = new Set<BranchNode>();
    for (const dimension of ['width', 'height'] as const) {
        const wanted = size[dimension];
        if (wanted === undefined) {
            continue;
        }
        const target = landing(gridview, group, dimension);
        if (!target) {
            continue;
        }
        const { branch, index } = target;
        for (const b of sameAxisBranches(branch)) {
            allowed.add(b);
        }
        const now = mustGet(after, branch);
        violations.push(
            ...checkTakesFromNeighbours({
                where: `${dimension} of ${group.id} in branch [${now.location}]`,
                now,
                before: mustGet(before, branch).sizes,
                index,
                first: index + 1 < now.sizes.length ? index + 1 : index - 1,
                wanted,
            })
        );
    }
    violations.push(...checkUnchangedOutside(before, after, allowed, laidOut));
    return violations;
}

/** A size held before the first layout is the group's size once laid out. */
function checkHeldSetSize(
    gridview: Gridview,
    group: DockviewGroupPanel,
    size: Size
): string[] {
    const violations: string[] = [];
    for (const dimension of ['width', 'height'] as const) {
        const wanted = size[dimension];
        if (wanted === undefined) {
            continue;
        }
        const target = landing(gridview, group, dimension);
        if (!target) {
            continue;
        }
        const { branch, index } = target;
        const child = branch.children[index];
        const visible = branch.children.filter((_, i) =>
            branch.isChildVisible(i)
        ).length;
        const expected = Math.max(wanted, child.minimumSize);
        const room =
            branch.size - branch.minimumOrthogonalSize + child.minimumSize;
        if (visible < 2 || expected > room) {
            continue;
        }
        const actual = branch.getChildSize(index);
        if (Math.abs(actual - expected) > 1) {
            violations.push(
                `${dimension} of ${group.id}: ${actual} after the first layout, asked for ${expected}`
            );
        }
    }
    return violations;
}

export function runDockviewSizingFuzz(seed: number): void {
    const random = mulberry32(seed);
    const pick = <T>(items: T[]): T =>
        items[Math.floor(random() * items.length)];
    const between = (min: number, max: number): number =>
        min + Math.floor(random() * (max - min + 1));

    const mode = pick([
        'laid out',
        'before the first layout',
        'setSize before the first layout',
    ]);
    let width = between(1000, 1800);
    let height = between(1000, 1800);

    // the dock under test, laid out at 0x0 now and then, or not at all
    // until the first layout; the control is laid out from the start
    const dockview = create();
    let control: DockviewComponent | undefined = create();
    control.layout(width, height);
    const log: string[] = [`${mode} at ${width}x${height}`];
    let hidden = false;
    let nextPanel = 0;
    let sizedBeforeLayout = false;
    // restored with fromJSON before the first layout, so laid out at the
    // saved size
    let restoredBeforeLayout = false;
    // the dock a layout to restore is built in
    let building: DockviewComponent | undefined;

    const report = (when: string, violations: string[]): void => {
        if (violations.length > 0) {
            throw new Error(
                `seed ${seed}, ${when}:\n  ${violations.join(
                    '\n  '
                )}\noperations:\n  ${log.join('\n  ')}\nlayout:\n    ${layoutOf(building ?? control ?? dockview)}`
            );
        }
    };

    const compare = (when: string): void => {
        if (!control) {
            return;
        }
        report(
            when,
            sameLayout(dockview, control)
                ? []
                : [
                      `the dock is\n    ${layoutOf(dockview)}\n  the control is\n    ${layoutOf(control)}`,
                  ]
        );
    };

    const generate = (beforeLayout: boolean): Operation => {
        const ids = (building ?? control ?? dockview).groups.map((g) => g.id);
        const kinds =
            ids.length === 0
                ? ['add']
                : [
                      'add',
                      'add',
                      'add',
                      'setSize',
                      'setSize',
                      'remove',
                      'resize',
                  ];
        let type = pick(kinds);
        if (beforeLayout && (type === 'setSize' || type === 'resize')) {
            type = 'add';
        }
        if (type === 'add' && ids.length >= MAXIMUM_GROUPS) {
            type = 'remove';
        }
        switch (type) {
            case 'add': {
                const kind = random() < 0.7 ? 'panel' : 'group';
                const id = `p${nextPanel++}`;
                const relative = ids.length > 0 && random() < 0.6;
                const directions: Direction[] = [
                    'left',
                    'right',
                    'above',
                    'below',
                ];
                // within a group, initialWidth / initialHeight are a setSize
                if (
                    relative &&
                    kind === 'panel' &&
                    !beforeLayout &&
                    random() < 0.15
                ) {
                    return {
                        type: 'add',
                        kind,
                        id,
                        reference: pick(ids),
                        direction: 'within',
                        size: {
                            width:
                                random() < 0.5 ? between(50, 900) : undefined,
                            height:
                                random() < 0.5 ? between(50, 900) : undefined,
                        },
                    };
                }
                // see wrapsReference: before the first layout an outer
                // edge add stays on the root's axis, so it inserts no root
                const rootAxis: Direction[] =
                    gridviewOf(building ?? control ?? dockview).orientation ===
                    Orientation.HORIZONTAL
                        ? ['left', 'right']
                        : ['above', 'below'];
                const direction = pick(
                    beforeLayout &&
                        !restoredBeforeLayout &&
                        !relative &&
                        ids.length > 0
                        ? rootAxis
                        : directions
                );
                const along =
                    direction === 'left' || direction === 'right'
                        ? 'width'
                        : 'height';
                const across = along === 'width' ? 'height' : 'width';
                const size: Size = {};
                if (random() < 0.6) {
                    size[along] = between(50, 700);
                }
                // an outer edge applies the other dimension with setSize
                if (!beforeLayout && random() < 0.3) {
                    size[across] = between(50, 700);
                }
                if (beforeLayout && size[along] !== undefined) {
                    // two sizes held before the first layout keep their
                    // sizes; at the real size the second add takes from
                    // the first group. After fromJSON the dock is laid out
                    // at the saved size, and a size given then scales with
                    // it at the first layout.
                    if (sizedBeforeLayout) {
                        delete size[along];
                    }
                    sizedBeforeLayout = true;
                }
                if (relative) {
                    let reference = pick(ids);
                    if (beforeLayout && !restoredBeforeLayout) {
                        // see wrapsReference
                        const beside = ids.filter(
                            (g) =>
                                !wrapsReference(control ?? dockview, g, along)
                        );
                        if (beside.length === 0) {
                            return {
                                type: 'add',
                                kind,
                                id,
                                direction: pick(rootAxis),
                                size: {},
                            };
                        }
                        reference = pick(beside);
                    }
                    return {
                        type: 'add',
                        kind,
                        id,
                        reference,
                        direction,
                        size,
                    };
                }
                if (ids.length === 0 && kind === 'panel' && random() < 0.5) {
                    return { type: 'add', kind, id, size: {} };
                }
                return { type: 'add', kind, id, direction, size };
            }
            case 'setSize': {
                const which = pick(['width', 'height', 'both']);
                return {
                    type: 'setSize',
                    group: pick(ids),
                    size: {
                        width:
                            which !== 'height' ? between(50, 1200) : undefined,
                        height:
                            which !== 'width' ? between(50, 1200) : undefined,
                    },
                };
            }
            case 'remove':
                return { type: 'remove', group: pick(ids) };
            default:
                return {
                    type: 'resize',
                    width: between(1000, 1800),
                    height: between(1000, 1800),
                };
        }
    };

    const layouts = trackBranchLayouts();

    /** Applies `operation` to both docks and checks the contract it has. */
    const step = (operation: Operation, when: string): void => {
        log.push(describe(operation));
        const subject = control ?? dockview;
        const gridview = gridviewOf(subject);
        const before = snapshotTree(gridview);
        const reference =
            operation.type === 'add' && operation.reference
                ? groupOf(subject, operation.reference)
                : undefined;
        const referenceLocation = reference
            ? branchOf(gridview, reference.element)
            : undefined;
        const referenceSize = reference
            ? { width: reference.api.width, height: reference.api.height }
            : { width: subject.width, height: subject.height };
        const groupsBefore = new Set(subject.groups.map((g) => g.id));
        const rootLength = (gridview as unknown as { root: BranchNode }).root
            .children.length;

        if (operation.type === 'resize') {
            width = operation.width;
            height = operation.height;
            hidden = false;
        }
        layouts.start();
        apply(dockview, operation);
        if (control) {
            apply(control, operation);
        }

        const violations = [...checkGridviewInvariants(gridview)];
        const laidOut = !(subject === dockview && hidden);
        if (laidOut && operation.type === 'setSize') {
            violations.push(
                ...checkSetSize(
                    gridview,
                    before,
                    groupOf(subject, operation.group),
                    operation.size,
                    layouts.laidOut()
                )
            );
        }
        if (
            laidOut &&
            operation.type === 'add' &&
            operation.direction === 'within' &&
            reference
        ) {
            violations.push(
                ...checkSetSize(
                    gridview,
                    before,
                    reference,
                    operation.size,
                    layouts.laidOut()
                )
            );
        }
        if (
            laidOut &&
            operation.type === 'add' &&
            operation.direction !== 'within'
        ) {
            const added = subject.groups.find((g) => !groupsBefore.has(g.id));
            const along =
                operation.direction === 'left' ||
                operation.direction === 'right'
                    ? operation.size.width
                    : operation.size.height;
            const across =
                operation.direction === 'left' ||
                operation.direction === 'right'
                    ? operation.size.height
                    : operation.size.width;
            // the add sizes the group along its axis; a size across is a
            // setSize after it
            if (
                added &&
                along !== undefined &&
                across === undefined &&
                operation.direction
            ) {
                const index = referenceLocation
                    ? referenceLocation.index
                    : operation.direction === 'left' ||
                        operation.direction === 'above'
                      ? 0
                      : rootLength - 1;
                violations.push(
                    ...checkExactAdd(
                        gridview,
                        before,
                        added.element,
                        along,
                        index,
                        referenceSize,
                        layouts.laidOut()
                    )
                );
            }
        }
        report(when, violations);
        compare(when);
    };

    try {
        if (mode === 'laid out') {
            dockview.layout(width, height);
        }

        // DV-128: changes before the first layout match the same changes at
        // the real size
        if (mode !== 'laid out') {
            // now and then from a layout restored with fromJSON, which lays
            // the dock out at the saved size: a setSize then applies at that
            // size and scales with it, so it is not held
            if (random() < 0.5 && mode !== 'setSize before the first layout') {
                const source = create();
                source.layout(width, height);
                building = source;
                try {
                    const count = between(1, 6);
                    for (let i = 0; i < count; i++) {
                        const operation = generate(false);
                        log.push(
                            `${describe(operation)} (the layout to restore)`
                        );
                        apply(source, operation);
                    }
                    log.push('fromJSON');
                    sizedBeforeLayout = true;
                    restoredBeforeLayout = true;
                    const saved = source.toJSON();
                    dockview.fromJSON(saved);
                    control.fromJSON(saved);
                } finally {
                    building = undefined;
                    source.dispose();
                }
            }
            const count = between(1, 8);
            for (let i = 0; i < count; i++) {
                const operation = generate(true);
                log.push(describe(operation));
                apply(dockview, operation);
                apply(control, operation);
            }
            if (
                mode === 'setSize before the first layout' &&
                dockview.groups.length > 0
            ) {
                const group = pick(dockview.groups);
                const which = pick(['width', 'height', 'both']);
                const size: Size = {
                    width: which !== 'height' ? between(50, 1200) : undefined,
                    height: which !== 'width' ? between(50, 1200) : undefined,
                };
                log.push(
                    `setSize ${group.id} ${JSON.stringify(size)}, then the first layout`
                );
                group.api.setSize(size);
                dockview.layout(width, height);
                control.dispose();
                control = undefined;
                report('after the first layout', [
                    ...checkGridviewInvariants(gridviewOf(dockview)),
                    ...checkHeldSetSize(gridviewOf(dockview), group, size),
                ]);
            } else {
                log.push(`first layout ${width}x${height}`);
                dockview.layout(width, height);
                report(
                    'after the first layout',
                    checkGridviewInvariants(gridviewOf(dockview))
                );
                compare('after the first layout');
            }
        }

        for (let i = 0; i < OPERATIONS; i++) {
            // DV-128: laid out at 0x0, or 0 on one axis, keeps the last size
            if (control && random() < 0.15) {
                if (hidden) {
                    log.push(`show at ${width}x${height}`);
                    dockview.layout(width, height);
                    hidden = false;
                } else {
                    const zero = pick([
                        [0, 0],
                        [width, 0],
                        [0, height],
                    ]);
                    log.push(`hide at ${zero[0]}x${zero[1]}`);
                    dockview.layout(zero[0], zero[1]);
                    hidden = true;
                }
                compare(`after step ${i}`);
            }
            step(generate(false), `after step ${i}`);
        }

        // DV-128: fromJSON before the first layout lays out at the saved
        // size, and then scales to the real size as a dock laid out first
        if (hidden) {
            dockview.layout(width, height);
        }
        const saved = dockview.toJSON();
        const otherWidth = between(1000, 1800);
        const otherHeight = between(1000, 1800);
        log.push(
            `fromJSON into a dock with no size, then lay it out at ${width}x${height} and at ${otherWidth}x${otherHeight}`
        );
        const restored = create();
        const laidOutFirst = create();
        try {
            restored.fromJSON(saved);
            restored.layout(width, height);
            const expected = layoutOf(dockview);
            const actual = layoutOf(restored);
            report(
                'after fromJSON',
                actual === expected
                    ? []
                    : [`restored\n    ${actual}\n  saved\n    ${expected}`]
            );

            const scaled = create();
            try {
                scaled.fromJSON(saved);
                scaled.layout(otherWidth, otherHeight);
                laidOutFirst.layout(otherWidth, otherHeight);
                laidOutFirst.fromJSON(saved);
                report(
                    'after fromJSON at another size',
                    sameLayout(scaled, laidOutFirst)
                        ? []
                        : [
                              `restored\n    ${layoutOf(scaled)}\n  restored after a layout\n    ${layoutOf(laidOutFirst)}`,
                          ]
                );
            } finally {
                scaled.dispose();
            }
        } finally {
            restored.dispose();
            laidOutFirst.dispose();
        }
    } finally {
        dockview.dispose();
        control?.dispose();
        jest.restoreAllMocks();
    }
}

export function dockviewSizingFuzzShard(
    shard: number,
    shards: number
): { title: string; seeds: number[] } {
    return fuzzShard({
        envVar: 'DOCKVIEW_SIZING_FUZZ_SEED',
        shard,
        shards,
        seeds: DOCKVIEW_SIZING_FUZZ_SEEDS,
        what: `${OPERATIONS} sizing operations each keep the sizing contracts`,
    });
}

export function expectDockviewSizingFuzzSound(seeds: number[]): void {
    for (const seed of seeds) {
        expect(() => runDockviewSizingFuzz(seed)).not.toThrow();
    }
}
