import { Position } from '../dnd/droptarget';

/**
 * The localisable strings of dockview: what it shows in its menus, and what it
 * says to assistive technology. Each entry returns the complete text so a
 * translator owns wording *and* word order.
 *
 * Override any subset via the `messages` option; unset entries keep the
 * English defaults below. For fine-grained, per-event announcement overrides
 * (with access to the panel) use `getAnnouncement`, which takes precedence.
 */
export interface DockviewMessages {
    // --- LiveRegion announcements (the affected panel's title) ---
    panelOpened(title: string): string;
    panelClosed(title: string): string;
    groupMaximized(title: string): string;
    groupRestored(title: string): string;
    groupFloated(title: string): string;
    groupDocked(title: string): string;
    groupPoppedOut(title: string): string;

    // --- tab affordances ---
    /** @deprecated Not used: the default tab's close button has no accessible name. */
    closeTab(title: string): string;
    /** @deprecated Not used: the default tab's close button has no accessible name. */
    closeTabPlain(): string;
    /** Description of a pinned tab, read after its name. */
    pinnedTab(): string;
    /** Heading of the pinned tabs in the tab overflow list. */
    pinnedTabs(): string;

    // --- tab overflow ---
    /** Accessible name for the button that lists the tabs with no room in the header. */
    overflowTabs(count: number): string;
    /** Accessible name for the list that button opens. */
    overflowTabsList(): string;
    /** Accessible name for the field that searches it, and its placeholder. */
    overflowTabsSearch(): string;

    // --- tab groups ---
    /** Accessible name for the chip that collapses and expands a tab group. */
    tabGroup(label: string): string;
    /** Accessible name for the chip of a tab group with no label. */
    tabGroupUnnamed(): string;
    /** Accessible name for the text field that renames a tab group. */
    renameTabGroup(): string;
    /** Placeholder of that field. */
    renameTabGroupPlaceholder(): string;
    /** Accessible name for the set of colours a tab group can take. */
    tabGroupColor(): string;

    // --- auto-hide edge groups ---
    /** Button that keeps an auto-hidden panel open. */
    edgeGroupPin(): string;
    /** Button that hides an edge group until it is needed. */
    edgeGroupAutoHide(): string;
    /** Announced when an auto-hidden panel is shown over the layout. */
    edgePanelShown(title: string): string;
    /** Announced when it is kept open. */
    edgePanelPinned(title: string): string;

    // --- dragging ---
    /** Shown at the pointer while a group is dragged by its header. */
    draggedPanels(count: number): string;

    // --- labels of the built-in context menu items ---
    /** `close` */
    menuClose(): string;
    /** `closeOthers` */
    menuCloseOthers(): string;
    /** `closeAll`, and a tab group's `close` */
    menuCloseAll(): string;
    /** `closeLeft` */
    menuCloseLeft(): string;
    /** `closeRight` */
    menuCloseRight(): string;
    /** `maximize` */
    menuMaximize(): string;
    /** `maximize`, of a maximized group */
    menuRestore(): string;
    /** `float` */
    menuFloat(): string;
    /** `popout` */
    menuPopout(): string;
    /** `pin` */
    menuPin(): string;
    /** `pin`, of a pinned tab */
    menuUnpin(): string;
    /** `collapse` */
    menuCollapse(): string;
    /** `collapse`, of a collapsed tab group */
    menuExpand(): string;
    /** `moveTo` */
    menuMoveTo(): string;
    /** In the `moveTo` menu: split the group and move to that side of it. */
    menuMoveSplit(position: Exclude<Position, 'center'>): string;
    /** In the `moveTo` menu: a new group at the right of the layout. */
    menuMoveNewGroup(): string;
    /** In the `moveTo` menu: another group, named after its active panel. */
    menuMoveToGroup(group: string): string;

    // --- the menu of a sash (`sashContextMenu`) ---
    /** Accessible name of the menu. */
    sashMenu(): string;
    /** Move the sash one step that way. */
    menuSashMove(direction: 'left' | 'right' | 'up' | 'down'): string;
    /** Make the groups on either side the same size. */
    menuSashEven(): string;
    /** Collapse the edge group beside the sash. */
    menuSashCollapse(): string;
    /** Expand the collapsed edge group beside the sash. */
    menuSashExpand(): string;

    // --- keyboard resize, reorder and floating window narration ---
    /** Resizing a group started, and how to proceed. */
    resizeStarted(group: string): string;
    /** The size a group or floating window now has, in pixels. */
    sizeChanged(width: number, height: number): string;
    /** The group can't be resized any further that way. */
    resizeLimit(): string;
    /** Resizing finished with Enter. */
    resizeCommitted(width: number, height: number): string;
    /** Resizing cancelled: the sizes are back as they were. */
    resizeCancelled(): string;
    /** A tab moved within its tab strip. `position` counts from 1. */
    tabMoved(tab: string, position: number, total: number): string;
    /** Where a floating window now is, in pixels from the dock's top left. */
    floatingMoved(left: number, top: number): string;

    // --- keyboard-docking narration ---
    /** Target phase: which group is highlighted, and how to proceed. */
    movePickTarget(
        source: string,
        target: string,
        current: number,
        total: number
    ): string;
    /** Edge phase: which drop position is selected, and how to proceed. */
    movePickEdge(position: Position, target: string): string;
    /** A move committed. */
    moveCommitted(source: string, target: string, position: Position): string;
    /** A move cancelled with Escape. */
    moveCancelled(): string;
    /** A move the layout rejected. */
    moveNotAllowed(): string;
    /** The panel was floated as a terminal move action. */
    moveFloated(source: string): string;
}

/** Where a drop position lands, phrased for the *edge prompt*. */
function edgeWhere(position: Position, target: string): string {
    return position === 'center'
        ? `Tab into ${target}`
        : `Split ${position} of ${target}`;
}

/** Where a drop position landed, phrased for the *commit* sentence. */
function committedWhere(position: Position, target: string): string {
    return position === 'center'
        ? `docked into ${target}`
        : `split ${position} of ${target}`;
}

export const DEFAULT_MESSAGES: DockviewMessages = {
    panelOpened: (title) => `${title} opened`,
    panelClosed: (title) => `${title} closed`,
    groupMaximized: (title) => `${title} maximized`,
    groupRestored: (title) => `${title} restored`,
    groupFloated: (title) => `${title} floated`,
    groupDocked: (title) => `${title} docked`,
    groupPoppedOut: (title) => `${title} opened in a new window`,

    closeTab: (title) => `Close ${title}`,
    closeTabPlain: () => `Close`,
    pinnedTab: () => `Pinned`,
    pinnedTabs: () => `Pinned`,

    overflowTabs: (count) =>
        count === 1 ? `1 more tab` : `${count} more tabs`,
    overflowTabsList: () => `More tabs`,
    overflowTabsSearch: () => 'Search tabs',
    tabGroup: (label) => `${label} tab group`,
    tabGroupUnnamed: () => `Tab group`,
    renameTabGroup: () => `Tab group name`,
    renameTabGroupPlaceholder: () => `Name This Group`,
    tabGroupColor: () => `Tab group color`,

    edgeGroupPin: () => `Pin`,
    edgeGroupAutoHide: () => `Auto-hide`,
    edgePanelShown: (title) => `${title} shown`,
    edgePanelPinned: (title) => `${title} pinned`,

    draggedPanels: (count) => `Multiple Panels (${count})`,

    menuClose: () => `Close`,
    menuCloseOthers: () => `Close Others`,
    menuCloseAll: () => `Close All`,
    menuCloseLeft: () => `Close to the Left`,
    menuCloseRight: () => `Close to the Right`,
    menuMaximize: () => `Maximize`,
    menuRestore: () => `Restore`,
    menuFloat: () => `Float`,
    menuPopout: () => `Open in New Window`,
    menuPin: () => `Pin tab`,
    menuUnpin: () => `Unpin tab`,
    menuCollapse: () => `Collapse`,
    menuExpand: () => `Expand`,
    menuMoveTo: () => `Move to…`,
    menuMoveSplit: (position) =>
        ({
            left: `Split Left`,
            right: `Split Right`,
            top: `Split Up`,
            bottom: `Split Down`,
        })[position],
    menuMoveNewGroup: () => `New Group`,
    menuMoveToGroup: (group) => group,
    sashMenu: () => `Resize`,
    menuSashMove: (direction) =>
        ({
            left: `Move Left`,
            right: `Move Right`,
            up: `Move Up`,
            down: `Move Down`,
        })[direction],
    menuSashEven: () => `Equal Sizes`,
    menuSashCollapse: () => `Collapse`,
    menuSashExpand: () => `Expand`,

    movePickTarget: (source, target, current, total) =>
        `Moving ${source}. Target ${target}, ${current} of ${total}. Enter to choose where, Escape to cancel.`,
    movePickEdge: (position, target) =>
        `${edgeWhere(position, target)}. Arrows to change, Enter to confirm, Escape to go back.`,
    moveCommitted: (source, target, position) =>
        `${source} ${committedWhere(position, target)}.`,
    resizeStarted: (group) =>
        `Resizing ${group}. Use the arrow keys to resize, Enter to finish, Escape to cancel.`,
    sizeChanged: (width, height) =>
        `${Math.round(width)} by ${Math.round(height)} pixels.`,
    resizeLimit: () => `Can't be resized further that way.`,
    resizeCommitted: (width, height) =>
        `Resized to ${Math.round(width)} by ${Math.round(height)} pixels.`,
    resizeCancelled: () => `Resize cancelled.`,
    tabMoved: (tab, position, total) =>
        `${tab} moved to position ${position} of ${total}.`,
    floatingMoved: (left, top) =>
        `${Math.round(left)} pixels from the left, ${Math.round(top)} from the top.`,
    moveCancelled: () => `Move cancelled.`,
    moveNotAllowed: () => `That move is not allowed.`,
    moveFloated: (source) => `${source} floated.`,
};

/** Merge an app's partial overrides over the English defaults. */
export function resolveMessages(
    overrides?: Partial<DockviewMessages>
): DockviewMessages {
    return overrides ? { ...DEFAULT_MESSAGES, ...overrides } : DEFAULT_MESSAGES;
}
