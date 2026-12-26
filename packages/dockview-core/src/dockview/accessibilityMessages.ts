import { Position } from '../dnd/droptarget';

/**
 * The full set of localisable strings dockview speaks to assistive technology:
 * the LiveRegion announcements and the keyboard-docking narration. Each entry
 * returns the complete sentence so a translator owns wording *and* word order.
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

    // --- tab groups ---
    /** Accessible name for the chip that collapses and expands a tab group. */
    tabGroup(label: string): string;
    /** Accessible name for the chip of a tab group with no label. */
    tabGroupUnnamed(): string;
    /** Accessible name for the text field that renames a tab group. */
    renameTabGroup(): string;
    /** Accessible name for the set of colours a tab group can take. */
    tabGroupColor(): string;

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
    tabGroup: (label) => `${label} tab group`,
    tabGroupUnnamed: () => `Tab group`,
    renameTabGroup: () => `Tab group name`,
    tabGroupColor: () => `Tab group color`,

    movePickTarget: (source, target, current, total) =>
        `Moving ${source}. Target ${target}, ${current} of ${total}. Enter to choose where, Escape to cancel.`,
    movePickEdge: (position, target) =>
        `${edgeWhere(position, target)}. Arrows to change, Enter to confirm, Escape to go back.`,
    moveCommitted: (source, target, position) =>
        `${source} ${committedWhere(position, target)}.`,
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
