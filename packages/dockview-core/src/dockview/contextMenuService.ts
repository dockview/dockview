import { findRelativeZIndexParent, isFocusLost } from '../dom';
import { SashHandle } from '../splitview/splitview';
import { ContextMenu } from './components/contextMenu/contextMenu';
import {
    buildColorPicker,
    buildItem,
    buildRenameInput,
    buildSeparator,
    buildSubmenuItem,
} from './components/contextMenu/contextMenuItems';
import { DockviewGroupPanel } from './dockviewGroupPanel';
import { IDockviewPanel } from './dockviewPanel';
import { activeLast } from './panelRemovalOrder';
import {
    BuiltInChipContextMenuItem,
    BuiltInContextMenuItem,
    ContextMenuItemConfig,
    ContextMenuItem,
    IContextMenuItemComponentProps,
    IChipContextMenuItemComponentProps,
} from './options';
import { ITabGroup } from './tabGroup';
import { defineModule } from './modules';
import { LayoutAction, MoveSource, moveActions } from './moveActions';
import { sashActions } from './sashActions';
import { IContextMenuHost, IContextMenuService } from './moduleContracts';

function popoverZIndexFor(
    target: EventTarget | null,
    group: DockviewGroupPanel
): string | undefined {
    // A peeking auto-hide edge group slides its active panel out as an overlay
    // (inline z-index 999) with a title bar above it (z-index 1001), both
    // mounted on the shell. A context menu opened from that group's tab strip
    // shares the shell stacking context but anchors *earlier* in DOM order, so
    // at the default overlay z-index it renders behind the peek. The clicked
    // tab isn't a descendant of the peek overlay, so the ancestor walk below
    // can't discover the peek's z-index — key off the peek state directly and
    // lift the menu clear of the peek band (mirrors the smart-guide "+100").
    if (group.api?.isPeeking?.()) {
        return 'calc(var(--dv-overlay-z-index, 999) + 100)';
    }
    if (!(target instanceof HTMLElement)) {
        return undefined;
    }
    // Floating overlays live in the shell as siblings of the popover anchor
    // and the OverlayLevelTracker sets their inline z-index. Without this, a
    // popover opened from inside a floating group would render behind it
    // because they share the shell stacking context.
    const relativeParent = findRelativeZIndexParent(target);
    return relativeParent?.style.zIndex
        ? `calc(${relativeParent.style.zIndex} * 2)`
        : undefined;
}

let _nextId = 0;
const nextContextMenuItemId = () => `dv-ctx-menu-item-${_nextId++}`;

function isItemConfig(
    item: BuiltInChipContextMenuItem | ContextMenuItemConfig | ContextMenuItem
): item is ContextMenuItemConfig {
    return typeof item === 'object';
}

/** Close `panels`, the active one last so no other is shown on the way. */
function closeEach(panels: readonly IDockviewPanel[]): void {
    for (const panel of activeLast(panels)) {
        panel.api.close();
    }
}

function appendActions(
    menu: ContextMenu,
    actions: readonly LayoutAction[],
    options?: { keepOpen: boolean }
): void {
    const close = options?.keepOpen ? () => {} : menu.close;
    for (const { label, run, disabled } of actions) {
        menu.append(buildItem(label, close, run, disabled));
    }
}

export class ContextMenuController implements IContextMenuService {
    constructor(private readonly accessor: IContextMenuHost) {}

    /**
     * A single maximize/restore toggle whose label and behaviour track the
     * group's live state: it reads *Restore* + calls `exitMaximized` when the
     * group is maximized, otherwise *Maximize* + `maximize`. Only grid groups
     * can be maximized, so the item is disabled for floating / popout panels
     * that are not already maximized.
     */
    private buildMaximizeItem(
        panel: IDockviewPanel,
        close: () => void
    ): HTMLElement {
        const { messages } = this.accessor.api;
        const isMaximized = panel.api.isMaximized();
        const label = isMaximized
            ? messages.menuRestore()
            : messages.menuMaximize();
        const action = isMaximized
            ? () => panel.api.exitMaximized()
            : () => panel.api.maximize();
        const disabled = !isMaximized && panel.api.location.type !== 'grid';
        return buildItem(label, close, action, disabled);
    }

    /**
     * A single collapse/expand toggle whose label tracks the tab group's live
     * state: *Expand* when the group is already collapsed, otherwise *Collapse*.
     */
    private buildCollapseItem(
        tabGroup: ITabGroup,
        close: () => void
    ): HTMLElement {
        const { messages } = this.accessor.api;
        const label = tabGroup.collapsed
            ? messages.menuExpand()
            : messages.menuCollapse();
        return buildItem(label, close, () => tabGroup.toggle());
    }

    /**
     * Whether to auto-inject the built-in Pin/Unpin item at the top of the tab
     * menu. True only when the PinnedTabs module is registered, pinning is
     * enabled, and the app has not opted out via `pinnedTabs.contextMenuItem:
     * false` (the item is on by default). This keeps pinning reachable from the
     * menu without the app having to return `'pin'` from
     * `getTabContextMenuItems` itself.
     */
    private _shouldInjectPin(): boolean {
        return (
            this._isPinningActive() &&
            this.accessor.options.pinnedTabs?.contextMenuItem !== false
        );
    }

    /** Pinning is on: `pinnedTabs.enabled` with the PinnedTabs module. */
    private _isPinningActive(): boolean {
        return (
            !!this.accessor.pinnedTabsService &&
            !!this.accessor.options.pinnedTabs?.enabled
        );
    }

    /**
     * The tab menu items: the app's own items (if any) with the built-in
     * `'pin'` item prepended when {@link _shouldInjectPin} applies and the app
     * has not placed it itself, so the app
     * keeps full control of its list, and pinning is added without disturbing
     * it. Reuses the existing `'pin'` token rendering below.
     */
    private _resolveTabItems(
        panel: IDockviewPanel,
        group: DockviewGroupPanel,
        event: MouseEvent
    ): ContextMenuItem[] {
        const appItems =
            this.accessor.options.getTabContextMenuItems?.({
                panel,
                group,
                api: this.accessor.api,
                event,
            }) ?? [];

        return this._shouldInjectPin() && !appItems.includes('pin')
            ? ['pin', ...appItems]
            : appItems;
    }

    /**
     * Render a custom `component` menu item and append it to `menu`. Builds
     * the framework renderer via the host's `createContextMenuItemComponent`
     * factory and initialises it. Shared by the tab menu and the chip menu,
     * which differ only in `identity`: the tab menu passes the `panel`, the chip
     * menu passes the `tabGroup`. No-op when no renderer could be created (no
     * factory configured, or the factory declined the component).
     */
    private appendComponentItem(
        menu: ContextMenu,
        item: ContextMenuItemConfig,
        identity:
            | Pick<IContextMenuItemComponentProps, 'panel'>
            | Pick<IChipContextMenuItemComponentProps, 'tabGroup'>,
        group: DockviewGroupPanel
    ): void {
        const renderer = this.accessor.options.createContextMenuItemComponent?.(
            {
                id: nextContextMenuItemId(),
                component: item.component,
            }
        );
        if (!renderer) {
            return;
        }
        menu.own(renderer);
        renderer.init({
            ...identity,
            group,
            api: this.accessor.api,
            close: menu.close,
            componentProps: item.componentProps,
        } as
            | IContextMenuItemComponentProps
            | IChipContextMenuItemComponentProps);
        // Read after `init`, which may be where it is created.
        menu.append(renderer.element);
    }

    /**
     * The element for one built-in tab item, or `undefined` for a token this
     * version doesn't know (an app on a newer typings version, or plain JS):
     * an unrecognised token renders nothing rather than throwing.
     */
    private buildBuiltInTabItem(
        item: BuiltInContextMenuItem,
        panel: IDockviewPanel,
        group: DockviewGroupPanel,
        close: () => void,
        openMoveMenu: () => void
    ): HTMLElement | undefined {
        const { messages } = this.accessor.api;
        switch (item) {
            case 'separator':
                return buildSeparator();
            case 'close':
                return buildItem(messages.menuClose(), close, () =>
                    panel.api.close()
                );
            case 'closeOthers':
                return buildItem(messages.menuCloseOthers(), close, () => {
                    closeEach(group.panels.filter((p) => p !== panel));
                });
            case 'closeAll':
                return buildItem(messages.menuCloseAll(), close, () => {
                    closeEach(group.panels);
                });
            case 'closeLeft': {
                const index = group.panels.indexOf(panel);
                return buildItem(
                    messages.menuCloseLeft(),
                    close,
                    () => closeEach(group.panels.filter((_, i) => i < index)),
                    index <= 0
                );
            }
            case 'closeRight': {
                const index = group.panels.indexOf(panel);
                return buildItem(
                    messages.menuCloseRight(),
                    close,
                    () => closeEach(group.panels.filter((_, i) => i > index)),
                    index === -1 || index >= group.panels.length - 1
                );
            }
            case 'maximize':
                return this.buildMaximizeItem(panel, close);
            case 'float':
                if (this.accessor.options.disableFloatingGroups) {
                    return undefined;
                }
                return buildItem(
                    messages.menuFloat(),
                    close,
                    () =>
                        this.accessor.withOrigin('user', () =>
                            this.accessor.api.addFloatingGroup(panel)
                        ),
                    panel.api.location.type === 'floating'
                );
            case 'popout':
                return buildItem(
                    messages.menuPopout(),
                    close,
                    () => {
                        // errors are caught and logged inside addPopoutGroup
                        void this.accessor.withOrigin('user', () =>
                            this.accessor.api.addPopoutGroup(panel)
                        );
                    },
                    panel.api.location.type === 'popout'
                );
            case 'pin':
                if (!this._isPinningActive()) {
                    return undefined;
                }
                return buildItem(
                    panel.api.isPinned
                        ? messages.menuUnpin()
                        : messages.menuPin(),
                    close,
                    () => panel.api.setPinned(!panel.api.isPinned)
                );
            case 'moveTo':
                return buildSubmenuItem(messages.menuMoveTo(), openMoveMenu);
            default:
                return undefined;
        }
    }

    /**
     * Append one app-supplied item. A raw `element` is used as-is, a
     * `component` goes through the framework renderer, and a `label` builds the
     * default row; an item carrying none of the three renders nothing. Shared
     * by both menus, which differ only in `identity`.
     */
    private appendConfigItem(
        menu: ContextMenu,
        item: ContextMenuItemConfig,
        identity:
            | Pick<IContextMenuItemComponentProps, 'panel'>
            | Pick<IChipContextMenuItemComponentProps, 'tabGroup'>,
        group: DockviewGroupPanel
    ): void {
        if (item.element) {
            menu.append(item.element);
        } else if (item.component) {
            this.appendComponentItem(menu, item, identity, group);
        } else if (item.label) {
            menu.append(
                buildItem(
                    item.label,
                    menu.close,
                    () => item.action?.(),
                    item.disabled
                )
            );
        }
    }

    show(
        panel: IDockviewPanel,
        group: DockviewGroupPanel,
        event: MouseEvent
    ): void {
        const items: ContextMenuItem[] = this._resolveTabItems(
            panel,
            group,
            event
        );

        if (items.length === 0) {
            return;
        }

        const openMoveMenu = this.moveMenuOpener({ panel, group }, event);
        this.openMenu(
            group,
            event,
            (menu) => {
                for (const item of items) {
                    if (isItemConfig(item)) {
                        this.appendConfigItem(menu, item, { panel }, group);
                        continue;
                    }
                    const el = this.buildBuiltInTabItem(
                        item,
                        panel,
                        group,
                        menu.close,
                        openMoveMenu
                    );
                    if (el) {
                        menu.append(el);
                    }
                }
            },
            panel
        );
    }

    private openMenu(
        group: DockviewGroupPanel,
        event: MouseEvent,
        addItems: (menu: ContextMenu) => void,
        panel?: IDockviewPanel,
        zIndex = popoverZIndexFor(event.target, group)
    ): void {
        const menu = new ContextMenu(
            this.accessor.getPopupServiceForGroup(group)
        );
        try {
            addItems(menu);
        } catch (err) {
            menu.dispose();
            throw err;
        }
        menu.open(event, {
            zIndex,
            focusScope: group.element,
            canRestore: (previous) => !this.isInactiveContent(previous),
            focusFallback: () => this.focusTabNear(group, panel),
        });
    }

    /**
     * Opens the menu of places `source` can move to, where the menu `event`
     * opened is and in its place. Call while `event` is being handled: its
     * target is not there to read later.
     */
    private moveMenuOpener(source: MoveSource, event: MouseEvent): () => void {
        const { group, panel, tabGroup } = source;
        const zIndex = popoverZIndexFor(event.target, group);
        return () => {
            const { splits, windows, groups } = moveActions(
                this.accessor,
                source
            );
            this.openMenu(
                group,
                event,
                (menu) => {
                    menu.label = this.accessor.api.messages.menuMoveTo();
                    appendActions(menu, splits);
                    menu.append(buildSeparator());
                    appendActions(menu, windows);
                    menu.append(buildSeparator());
                    appendActions(menu, groups);
                },
                panel ??
                    group.panels.find((p) => tabGroup?.containsPanel(p.id)),
                zIndex
            );
        };
    }

    showForSash(sash: SashHandle, event: MouseEvent): void {
        const { api } = this.accessor;
        const views = [sash.before?.element, sash.after?.element];
        // Any group beside the sash is in its window.
        const group = api.groups.find((candidate) =>
            views.some((view) => view?.contains(candidate.element))
        );
        if (!group) {
            return;
        }
        // An edge group is itself a view of the splitview it is in.
        const edgeGroup = api.groups.find(
            (candidate) =>
                candidate.api.location.type === 'edge' &&
                views.includes(candidate.element)
        );
        const { resize, others } = sashActions(api.messages, sash, edgeGroup);
        this.openMenu(group, event, (menu) => {
            menu.label = api.messages.sashMenu();
            // The menu stays open, to move the sash more than one step.
            appendActions(menu, resize, { keepOpen: true });
            menu.append(buildSeparator());
            appendActions(menu, others);
        });
    }

    /**
     * Whether `element` is in the content of a group that isn't the active one.
     * Focusing it would make that group active again, as after a long press on
     * another group's tab, which leaves focus in the content.
     */
    private isInactiveContent(element: Element): boolean {
        const { groups, activeGroup } = this.accessor.api;
        const owner = groups.find(({ panels }) =>
            panels.some(({ view }) => {
                const content = view.content.element;
                return (
                    content.contains(element) ||
                    content.parentElement === element
                );
            })
        );
        return owner !== undefined && owner !== activeGroup;
    }

    /**
     * Focus the tab of the menu's panel, else the active tab of the menu's own
     * group, else of the active group.
     */
    private focusTabNear(
        group: DockviewGroupPanel,
        panel: IDockviewPanel | undefined
    ): void {
        if (panel?.group.element.isConnected) {
            panel.group.model.header.focusTab(panel.id);
            if (!isFocusLost(panel.group.element.getRootNode() as Document)) {
                return;
            }
        }
        [group, this.accessor.api.activeGroup]
            .find(
                (candidate) =>
                    candidate?.element.isConnected &&
                    candidate.panels.length > 0
            )
            ?.model.focusActiveTab();
    }

    showForChip(
        tabGroup: ITabGroup,
        group: DockviewGroupPanel,
        event: MouseEvent
    ): void {
        if (!this.accessor.options.getTabGroupChipContextMenuItems) {
            return;
        }

        const items = this.accessor.options.getTabGroupChipContextMenuItems({
            tabGroup,
            group,
            api: this.accessor.api,
            event,
        });

        if (items.length === 0) {
            return;
        }

        const { messages } = this.accessor.api;
        const openMoveMenu = this.moveMenuOpener({ tabGroup, group }, event);
        this.openMenu(group, event, (menu) => {
            for (const item of items) {
                if (item === 'separator') {
                    menu.append(buildSeparator());
                } else if (item === 'rename') {
                    menu.append(
                        buildRenameInput(
                            tabGroup,
                            messages.renameTabGroup(),
                            messages.renameTabGroupPlaceholder()
                        )
                    );
                } else if (item === 'colorPicker') {
                    menu.append(
                        buildColorPicker(
                            tabGroup,
                            this.accessor.tabGroupColorPalette,
                            messages.tabGroupColor()
                        )
                    );
                } else if (item === 'collapse') {
                    menu.append(this.buildCollapseItem(tabGroup, menu.close));
                } else if (item === 'close') {
                    menu.append(
                        buildItem(messages.menuCloseAll(), menu.close, () =>
                            closeEach(
                                group.panels.filter((p) =>
                                    tabGroup.containsPanel(p.id)
                                )
                            )
                        )
                    );
                } else if (item === 'moveTo') {
                    menu.append(
                        buildSubmenuItem(messages.menuMoveTo(), openMoveMenu)
                    );
                } else if (isItemConfig(item)) {
                    this.appendConfigItem(menu, item, { tabGroup }, group);
                }
            }
        });
    }
}

export const ContextMenuModule = defineModule<
    'contextMenuService',
    IContextMenuHost
>({
    name: 'ContextMenu',
    // No `options`: that field pins an enterprise module to its
    // `OPTION_MODULE_RULES` entry, and this module is always registered.
    serviceKey: 'contextMenuService',
    create: (host) => new ContextMenuController(host),
});
