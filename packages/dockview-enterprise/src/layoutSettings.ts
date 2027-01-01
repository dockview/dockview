import {
    EdgeGroupPosition,
    GroupviewPanelState,
    SerializedDockview,
    SerializedEdgeGroups,
} from 'dockview';

type GridNode = SerializedDockview['grid']['root'];
type GroupState = Exclude<GridNode['data'], unknown[]>;
type SerializedEdgeGroup = NonNullable<SerializedEdgeGroups[EdgeGroupPosition]>;

/** For each part of a saved layout, whether it is a setting (`true`) or what a
 *  step changes (`false`). Every part is listed, so that a new one has to be. */
type Settings<T> = Readonly<Record<keyof T, boolean>>;

const PANEL_SETTINGS: Settings<GroupviewPanelState> = {
    id: false,
    contentComponent: false,
    tabComponent: false,
    title: true,
    params: true,
    renderer: true,
    pinned: true,
    hidden: true,
    minimumWidth: true,
    minimumHeight: true,
    maximumWidth: true,
    maximumHeight: true,
};
const GROUP_SETTINGS: Settings<GroupState> = {
    id: false,
    views: false,
    activeView: false,
    tabGroups: false,
    // options for adding a group, which are not saved
    skipSetActive: false,
    constraints: false,
    initialWidth: false,
    initialHeight: false,
    locked: true,
    hideHeader: true,
    headerPosition: true,
};
const EDGE_SETTINGS: Settings<SerializedEdgeGroup> = {
    size: false,
    group: false,
    minimumSize: false,
    maximumSize: false,
    collapsedSize: false,
    autoReveal: false,
    visible: true,
    collapsed: true,
    autoHide: true,
    pinnedTabPosition: true,
    headerPosition: true,
};

/** Whether two parts of a saved layout are the same. Panel params that JSON
 *  can't hold (a BigInt, or a store that refers to itself) are when they are
 *  the same object. */
export function isSameJson(a: unknown, b: unknown): boolean {
    if (a === b) {
        return true;
    }
    try {
        return JSON.stringify(a) === JSON.stringify(b);
    } catch {
        return false;
    }
}

/**
 * A copy of `target`, the layout at one end of an undo step whose other end is
 * `source`, with the settings that the step did not change as they are in
 * `live`. Changing a setting is not a step, so undoing or redoing one must not
 * revert what was set since.
 */
export function withLiveSettings(
    target: SerializedDockview,
    source: SerializedDockview,
    live: SerializedDockview
): SerializedDockview {
    const sourceGroups = groupsOf(source);
    const liveGroups = groupsOf(live);
    const group = (state: GroupState): GroupState =>
        merge(
            state,
            sourceGroups.get(state.id),
            liveGroups.get(state.id),
            GROUP_SETTINGS
        );
    const node = (saved: GridNode): GridNode => ({
        ...saved,
        data: Array.isArray(saved.data)
            ? saved.data.map(node)
            : group(saved.data),
    });
    const window = <T extends { data?: GroupState; grid?: { root: GridNode } }>(
        saved: T
    ): T => ({
        ...saved,
        ...(saved.data && { data: group(saved.data) }),
        ...(saved.grid && {
            grid: { ...saved.grid, root: node(saved.grid.root) },
        }),
    });

    const result: SerializedDockview = {
        ...target,
        grid: { ...target.grid, root: node(target.grid.root) },
        panels: Object.fromEntries(
            Object.entries(target.panels).map(([id, panel]) => [
                id,
                merge(
                    panel,
                    source.panels[id],
                    live.panels[id],
                    PANEL_SETTINGS
                ),
            ])
        ),
    };
    if (target.floatingGroups) {
        result.floatingGroups = target.floatingGroups.map(window);
    }
    if (target.popoutGroups) {
        result.popoutGroups = target.popoutGroups.map(window);
    }
    if (target.edgeGroups) {
        const edgeGroups: SerializedEdgeGroups = {};
        for (const [edge, saved] of entriesOf(target.edgeGroups)) {
            const merged = merge(
                saved,
                source.edgeGroups?.[edge],
                live.edgeGroups?.[edge],
                EDGE_SETTINGS
            );
            edgeGroups[edge] = merged.group
                ? { ...merged, group: group(merged.group as GroupState) }
                : merged;
        }
        result.edgeGroups = edgeGroups;
    }
    return result;
}

function merge<T extends object>(
    target: T,
    source: T | undefined,
    live: T | undefined,
    settings: Settings<T>
): T {
    if (!live) {
        return target;
    }
    const result = { ...target };
    for (const setting of Object.keys(settings) as (keyof T)[]) {
        if (!settings[setting]) {
            continue;
        }
        const isChangedByStep =
            source && !isSameJson(source[setting], target[setting]);
        if (!isChangedByStep) {
            result[setting] = live[setting];
        }
    }
    return result;
}

function entriesOf(
    edgeGroups: SerializedEdgeGroups
): [EdgeGroupPosition, SerializedEdgeGroup][] {
    return Object.entries(edgeGroups) as [
        EdgeGroupPosition,
        SerializedEdgeGroup,
    ][];
}

function groupsOf(layout: SerializedDockview): Map<string, GroupState> {
    const groups = new Map<string, GroupState>();
    const add = (state: GroupState | undefined) => {
        if (state) {
            groups.set(state.id, state);
        }
    };
    const visit = (saved: GridNode | undefined) => {
        if (Array.isArray(saved?.data)) {
            saved.data.forEach(visit);
        } else {
            add(saved?.data);
        }
    };
    visit(layout.grid.root);
    for (const window of [
        ...(layout.floatingGroups ?? []),
        ...(layout.popoutGroups ?? []),
    ]) {
        add(window.data);
        visit(window.grid?.root);
    }
    for (const [, edge] of entriesOf(layout.edgeGroups ?? {})) {
        add(edge.group as GroupState | undefined);
    }
    return groups;
}
