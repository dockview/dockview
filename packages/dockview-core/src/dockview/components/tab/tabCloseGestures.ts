import type { DockviewKeyBinding } from '../../../keybinding';
import type { DockviewComponent } from '../../dockviewComponent';
import type { DockviewGroupPanel } from '../../dockviewGroupPanel';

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
