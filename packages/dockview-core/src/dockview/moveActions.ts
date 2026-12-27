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
    // nothing would be left in the group, so it has nothing to split from
    const isWholeGroup = () =>
        host.options.closeEmptyGroups !== false &&
        (tabGroup ? tabGroup.panelIds.length : 1) >= group.panels.length;
    const hasSource = () =>
        api.groups.includes(group) &&
        (panel
            ? group.panels.includes(panel)
            : group.model.getTabGroups().includes(tabGroup));

    // The layout can change while the menu is open, so what is allowed is
    // checked again when an action runs.
    const action = (
        label: string,
        isAllowed: () => boolean,
        move: () => void
    ): LayoutAction => ({
        label,
        disabled: !isAllowed(),
        run: () => {
            if (hasSource() && isAllowed()) {
                move();
            }
        },
    });

    const splits = SPLITS.map((position) =>
        action(
            messages.menuMoveSplit(position),
            () =>
                !isWholeGroup() &&
                // an edge group has no grid of its own to split
                group.api.location.type !== 'edge' &&
                group.model.acceptsUserDrop(position),
            () => host.moveGroupOrPanel({ from, to: { group, position } })
        )
    );

    const isOnlyGridGroup = () =>
        group.api.location.type === 'grid' &&
        !api.groups.some(
            (other) => other !== group && other.api.location.type === 'grid'
        );
    const windows = [
        action(
            messages.menuMoveNewGroup(),
            () => !(isWholeGroup() && isOnlyGridGroup()),
            () => host.moveToLayoutEdge(from, 'right')
        ),
    ];
    if (panel && !host.options.disableFloatingGroups) {
        windows.push(
            action(
                messages.menuFloat(),
                () =>
                    !(isWholeGroup() && group.api.location.type === 'floating'),
                () => host.withOrigin('user', () => api.addFloatingGroup(panel))
            )
        );
    }

    const groups = api.groups
        .filter((other) => other !== group && isShown(host, other))
        .map((other) =>
            action(
                messages.menuMoveToGroup(other.activePanel?.title ?? other.id),
                () =>
                    api.groups.includes(other) &&
                    other.model.acceptsUserDrop('center'),
                () =>
                    host.moveGroupOrPanel({
                        from,
                        to: { group: other, position: 'center' },
                    })
            )
        );

    return { splits, windows, groups };
}

/** Whether any of the group is on screen: a collapsed edge group reports that
 *  it isn't visible, but its tabs are. */
function isShown(host: IContextMenuHost, group: DockviewGroupPanel): boolean {
    const { location } = group.api;
    return location.type === 'edge'
        ? host.isEdgeGroupVisible(location.position)
        : group.api.isVisible;
}
