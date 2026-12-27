import type { Position } from '../dnd/droptarget';
import type { DockviewGroupPanel } from './dockviewGroupPanel';
import type { IDockviewPanel } from './dockviewPanel';
import type { IContextMenuHost } from './moduleContracts';
import type { ITabGroup } from './tabGroup';

/** Something a user can do to the layout, ready to list in a menu. */
export interface LayoutAction {
    readonly label: string;
    readonly disabled: boolean;
    readonly run: () => void;
}

/** A tab, or a tab group with all its tabs, and the group it is in. */
export type MoveSource = {
    readonly group: DockviewGroupPanel;
} & (
    | { readonly panel: IDockviewPanel; readonly tabGroup?: never }
    | { readonly tabGroup: ITabGroup; readonly panel?: never }
);

const SPLITS: Exclude<Position, 'center'>[] = [
    'left',
    'right',
    'top',
    'bottom',
];

/** The places a tab or tab group can be moved to, as dragging it could. */
export function moveActions(
    host: IContextMenuHost,
    source: MoveSource
): { splits: LayoutAction[]; windows: LayoutAction[]; groups: LayoutAction[] } {
    const { api } = host;
    const { messages } = api;
    const { group, panel, tabGroup } = source;
    const from = {
        groupId: group.id,
        panelId: panel?.id,
        tabGroupId: tabGroup?.id,
    };
    // everything in the group is moving, so it has nothing to split from
    const isWholeGroup =
        (tabGroup ? tabGroup.panelIds.length : 1) >= group.panels.length;
    const { type } = group.api.location;

    const splits = SPLITS.map((position) => ({
        label: messages.menuMoveSplit(position),
        disabled:
            isWholeGroup ||
            // an edge group has no grid of its own to split
            type === 'edge' ||
            !group.model.acceptsUserDrop(position),
        run: () => host.moveGroupOrPanel({ from, to: { group, position } }),
    }));

    const isOnlyGridGroup =
        type === 'grid' &&
        !api.groups.some(
            (other) => other !== group && other.api.location.type === 'grid'
        );
    const windows: LayoutAction[] = [
        {
            label: messages.menuMoveNewGroup(),
            disabled: isWholeGroup && isOnlyGridGroup,
            run: () => host.moveToLayoutEdge(from, 'right'),
        },
    ];
    if (panel && !host.options.disableFloatingGroups) {
        windows.push({
            label: messages.menuFloat(),
            disabled: isWholeGroup && type === 'floating',
            run: () => api.addFloatingGroup(panel),
        });
    }

    const groups = api.groups
        .filter((other) => other !== group && other.api.isVisible)
        .map((other) => ({
            label: messages.menuMoveToGroup(
                other.activePanel?.title ?? other.id
            ),
            disabled: !other.model.acceptsUserDrop('center'),
            run: () =>
                host.moveGroupOrPanel({
                    from,
                    to: { group: other, position: 'center' },
                }),
        }));

    return { splits, windows, groups };
}
