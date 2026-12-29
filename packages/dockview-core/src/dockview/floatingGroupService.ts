import {
    CompositeDisposable,
    IDisposable,
    MutableDisposable,
} from '../lifecycle';
import { remove } from '../array';
import { watchElementResize } from '../dom';
import {
    GridNode,
    Gridview,
    IGridView,
    ISerializedLeafNode,
    isGridBranchNode,
} from '../gridview/gridview';
import { Orientation } from '../splitview/splitview';
import { Overlay } from '../overlay/overlay';
import { DEFAULT_FLOATING_GROUP_OVERFLOW_SIZE } from '../constants';
import { DockviewFloatingGroupPanel } from './dockviewFloatingGroupPanel';
import { DockviewGroupPanel } from './dockviewGroupPanel';
import { DockviewOptions } from './options';
import { SerializedFloatingGroup } from './dockviewComponent';
import { GroupPanelViewState } from './dockviewGroupPanelModel';
import { defineModule } from './modules';
import { LayoutChangeReason } from '../types';

/**
 * Narrow callback surface the FloatingGroupService needs from its host
 * component. Keeps the service decoupled from DockviewComponent.
 */
export interface IFloatingGroupHost {
    fireLayoutChange(reason: LayoutChangeReason): void;
    /** Reports a change of size or position that is the app's own. */
    fireAppResize(): void;
}

export interface IFloatingGroupService extends IDisposable {
    readonly floatingGroups: readonly DockviewFloatingGroupPanel[];

    add(
        group: DockviewGroupPanel,
        overlay: Overlay,
        gridview: Gridview,
        dragHandleMode?: 'titlebar' | 'tabbar'
    ): DockviewFloatingGroupPanel;

    findByGroup(
        group: DockviewGroupPanel
    ): DockviewFloatingGroupPanel | undefined;

    serialize(): SerializedFloatingGroup[];

    constrainBounds(): void;

    updateBounds(options: Partial<DockviewOptions>): void;

    disposeAll(): void;
}

export class FloatingGroupService implements IFloatingGroupService {
    private readonly _host: IFloatingGroupHost;
    private readonly _floatingGroups: DockviewFloatingGroupPanel[] = [];

    get floatingGroups(): readonly DockviewFloatingGroupPanel[] {
        return this._floatingGroups;
    }

    constructor(host: IFloatingGroupHost) {
        this._host = host;
    }

    add(
        group: DockviewGroupPanel,
        overlay: Overlay,
        gridview: Gridview,
        dragHandleMode?: 'titlebar' | 'tabbar'
    ): DockviewFloatingGroupPanel {
        const floatingGroupPanel = new DockviewFloatingGroupPanel(
            group,
            overlay,
            gridview,
            dragHandleMode
        );

        const disposable = new CompositeDisposable(
            (() => {
                // The floating window's nested gridview fills the overlay
                // beneath the (optional) title bar; size it from its own
                // measured box so it follows the overlay as the user drags
                // / resizes the window.
                let lastWidth = -1;
                let lastHeight = -1;
                return watchElementResize(gridview.element, (entry) => {
                    const width = Math.round(entry.contentRect.width);
                    const height = Math.round(entry.contentRect.height);
                    if (width === lastWidth && height === lastHeight) {
                        return;
                    }
                    // a hidden window has no size: its groups keep theirs
                    if (width === 0 || height === 0) {
                        return;
                    }
                    lastWidth = width;
                    lastHeight = height;
                    gridview.layout(width, height);
                });
            })()
        );

        // The observer comes too late for a layout saved in the meantime, so
        // the changes made here are laid out at once.
        const layoutWindow = (): void => {
            const { clientWidth, clientHeight } = gridview.element;
            gridview.layout(
                clientWidth || gridview.width,
                clientHeight || gridview.height
            );
        };

        // Floating windows are non-modal dialogs (role set in Overlay). Give
        // the dialog an accessible name from the representative group's active
        // panel, refreshed as the active panel changes. An untitled panel
        // leaves the dialog unnamed rather than hard-coding a label string.
        const updateDialogLabel = (anchor: DockviewGroupPanel): void => {
            const title = anchor.activePanel?.title;
            if (title) {
                overlay.element.setAttribute('aria-label', title);
            } else {
                overlay.element.removeAttribute('aria-label');
            }
        };

        // Z-order, the dialog label and size requests track the window's
        // *current* anchor, so these subscriptions are rebound whenever the
        // anchor is reassigned.
        const anchorDisposable = new MutableDisposable();
        const bindAnchor = (anchor: DockviewGroupPanel): void => {
            updateDialogLabel(anchor);
            anchorDisposable.value = new CompositeDisposable(
                anchor.api.onDidActiveChange((event) => {
                    if (event.isActive) {
                        overlay.bringToFront();
                    }
                }),
                anchor.api.onDidActivePanelChange(() =>
                    updateDialogLabel(anchor)
                ),
                anchor.onDidChange((event) => {
                    // On an axis the anchor shares with other groups the
                    // gridview has already resized it, within the window. On
                    // one it fills alone, the window is resized instead.
                    const width = gridview.isViewAlone(
                        anchor.element,
                        Orientation.HORIZONTAL
                    )
                        ? event?.width
                        : undefined;
                    // `event.height` is the anchor's requested *content*
                    // height. When a dedicated title bar is present the
                    // overlay's outer box is taller by the header, so add it
                    // back to preserve the requested content size.
                    const height =
                        typeof event?.height !== 'number' ||
                        !gridview.isViewAlone(
                            anchor.element,
                            Orientation.VERTICAL
                        )
                            ? undefined
                            : event.height + overlay.headerHeight;
                    // a change that asks for no size can come midway through
                    // an operation, before the window's limits are settled
                    if (height !== undefined || width !== undefined) {
                        overlay.setBounds({ height, width });
                    }
                })
            );
        };
        bindAnchor(group);

        floatingGroupPanel.addDisposables(
            anchorDisposable,
            floatingGroupPanel.onDidChangeAnchorGroup((anchor) =>
                bindAnchor(anchor)
            ),
            overlay.onDidChange(layoutWindow),
            floatingGroupPanel.onDidPosition(() => this._host.fireAppResize()),
            overlay.onDidChangeEnd(() => {
                // the floating group was moved or resized
                this._host.fireLayoutChange('geometry');
            }),
            {
                dispose: () => {
                    disposable.dispose();
                    remove(this._floatingGroups, floatingGroupPanel);
                    floatingGroupPanel.group.model.location = { type: 'grid' };
                },
            }
        );

        this._floatingGroups.push(floatingGroupPanel);
        layoutWindow();
        return floatingGroupPanel;
    }

    findByGroup(
        group: DockviewGroupPanel
    ): DockviewFloatingGroupPanel | undefined {
        // A floating window may host several groups in a nested gridview, so
        // match by membership (DOM containment) rather than only the anchor
        // group. `floating.group === group` covers the brief window before the
        // anchor's element is attached to the gridview.
        return this._floatingGroups.find(
            (floating) =>
                floating.group === group ||
                floating.gridview.element.contains(group.element)
        );
    }

    serialize(): SerializedFloatingGroup[] {
        return this._floatingGroups.map((floating) => {
            const grid = floating.gridview.serialize();
            const position = floating.overlay.toJSON();
            const root = grid.root;

            // A window of one shown group keeps the legacy `data` shape so
            // layouts round-trip byte-stably and older readers keep working;
            // other windows emit the nested `grid` form, which keeps each
            // group's visibility.
            if (
                root.type === 'branch' &&
                root.data.length === 1 &&
                root.data[0].type === 'leaf' &&
                root.data[0].visible !== false
            ) {
                return {
                    data: (
                        root.data[0] as ISerializedLeafNode<GroupPanelViewState>
                    ).data,
                    position,
                };
            }

            return { grid, position };
        });
    }

    constrainBounds(): void {
        for (const floating of this._floatingGroups) {
            floating.overlay.setBounds();
        }
    }

    updateBounds(options: Partial<DockviewOptions>): void {
        if (!('floatingGroupBounds' in options)) {
            return;
        }
        for (const group of this._floatingGroups) {
            switch (options.floatingGroupBounds) {
                case 'boundedWithinViewport':
                    group.overlay.minimumInViewportHeight = undefined;
                    group.overlay.minimumInViewportWidth = undefined;
                    break;
                case undefined:
                    group.overlay.minimumInViewportHeight =
                        DEFAULT_FLOATING_GROUP_OVERFLOW_SIZE;
                    group.overlay.minimumInViewportWidth =
                        DEFAULT_FLOATING_GROUP_OVERFLOW_SIZE;
                    break;
                default:
                    group.overlay.minimumInViewportHeight =
                        options.floatingGroupBounds?.minimumHeightWithinViewport;
                    group.overlay.minimumInViewportWidth =
                        options.floatingGroupBounds?.minimumWidthWithinViewport;
            }
            group.overlay.setBounds();
        }
    }

    disposeAll(): void {
        // Iterate a copy: dispose removes entries from _floatingGroups as it goes.
        for (const floating of [...this._floatingGroups]) {
            // read before dispose, which takes the groups out of the gridview
            const members = groupsIn(floating.gridview.getView());
            floating.dispose();
            for (const member of members) {
                member.model.location = { type: 'grid' };
            }
        }
    }

    dispose(): void {
        this.disposeAll();
    }
}

/** The groups in a floating window's gridview, hidden ones included. */
function groupsIn(node: GridNode<IGridView>): DockviewGroupPanel[] {
    return isGridBranchNode(node)
        ? node.children.flatMap(groupsIn)
        : [node.view as DockviewGroupPanel];
}

export const FloatingGroupModule = defineModule<
    'floatingGroupService',
    IFloatingGroupHost
>({
    name: 'FloatingGroup',
    serviceKey: 'floatingGroupService',
    create: (host) => new FloatingGroupService(host),
});
