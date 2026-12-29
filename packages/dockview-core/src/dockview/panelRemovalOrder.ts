import { IDockviewPanel } from './dockviewPanel';

/**
 * Panels in an order safe to remove one by one: each group's active panel
 * last. A group opens another panel when its active one is removed, which
 * would show a panel only to remove it. Panels that a listener of an earlier
 * removal has removed are left out.
 */
export function* activeLast(
    panels: readonly IDockviewPanel[]
): Generator<IDockviewPanel, void> {
    const isActive = (panel: IDockviewPanel) =>
        panel.group.activePanel === panel;
    const ordered = [
        ...panels.filter((panel) => !isActive(panel)),
        ...panels.filter(isActive),
    ];
    for (const panel of ordered) {
        if (panel.group.panels.includes(panel)) {
            yield panel;
        }
    }
}
