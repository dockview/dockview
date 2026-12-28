import {
    EdgeGroupPosition,
    GroupviewPanelState,
    SerializedDockview,
    SerializedEdgeGroups,
} from 'dockview';

type GridNode = SerializedDockview['grid']['root'];
type GroupState = Exclude<GridNode['data'], unknown[]>;
type SerializedEdgeGroup = NonNullable<SerializedEdgeGroups[EdgeGroupPosition]>;

const PANEL_SETTINGS: readonly (keyof GroupviewPanelState)[] = [
    'title',
    'params',
    'renderer',
    'pinned',
    'minimumWidth',
    'minimumHeight',
    'maximumWidth',
    'maximumHeight',
];
const GROUP_SETTINGS: readonly (keyof GroupState)[] = [
    'locked',
    'hideHeader',
    'headerPosition',
];
const EDGE_SETTINGS: readonly (keyof SerializedEdgeGroup)[] = [
    'visible',
    'collapsed',
    'autoHide',
    'pinnedTabPosition',
    'headerPosition',
];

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
    settings: readonly (keyof T)[]
): T {
    if (!live) {
        return target;
    }
    const result = { ...target };
    for (const setting of settings) {
        const isChangedByStep =
            source &&
            JSON.stringify(source[setting]) !== JSON.stringify(target[setting]);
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
