import { IDockviewPanel } from './dockviewPanel';

/**
 * Panels in an order safe to remove one by one: each group's active panel
 * last. A group opens another panel when its active one is removed, which
 * would show a panel only to remove it.
 */
export function activeLast(
    panels: readonly IDockviewPanel[]
): IDockviewPanel[] {
    const isActive = (panel: IDockviewPanel) =>
        panel.group.activePanel === panel;
    return [
        ...panels.filter((panel) => !isActive(panel)),
        ...panels.filter(isActive),
    ];
}
