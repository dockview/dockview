import type { DockviewKeyBinding } from '../../../keybinding';
import type { DockviewComponent } from '../../dockviewComponent';
import type { DockviewGroupPanel } from '../../dockviewGroupPanel';
import type { DockviewComponentOptions } from '../../options';

/** Default for `tabCloseGestures.keys`. */
export const DEFAULT_TAB_CLOSE_KEYS: DockviewKeyBinding = [
    'delete',
    'meta+backspace',
];

/**
 * Whether a close gesture with no visible control (a key on the focused tab,
 * or middle-click) may close a tab in `group`. A `locked` layout or group
 * (`true` or `'no-drop-target'`) stops them; the close button and the context
 * menu are explicit controls and stay available.
 */
export function canGestureCloseTab(
    accessor: Pick<DockviewComponent, 'locked'>,
    group: Pick<DockviewGroupPanel, 'locked'>
): boolean {
    return !accessor.locked && !group.locked;
}

/**
 * Whether a middle-click closes a tab in `group`: `tabCloseGestures.middleClick`
 * is not `false` and {@link canGestureCloseTab} allows it. Shared by the tab
 * strip and the pinned tabs row so both follow the same setting.
 */
export function canMiddleClickCloseTab(
    accessor: {
        readonly locked: boolean;
        readonly options: Pick<DockviewComponentOptions, 'tabCloseGestures'>;
    },
    group: Pick<DockviewGroupPanel, 'locked'>
): boolean {
    return (
        accessor.options.tabCloseGestures?.middleClick !== false &&
        canGestureCloseTab(accessor, group)
    );
}
