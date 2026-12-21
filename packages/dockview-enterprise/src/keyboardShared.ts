import { DockviewComponentOptions, KeyboardNavigationOptions } from 'dockview';

/**
 * Marks (on the dockview root element) that a keyboard move is in progress, so
 * the default navigation listener stands down while the advanced docking module
 * drives the keys. A neutral DOM signal keeps the two listeners coordinated
 * without either service holding a reference to the other.
 */
export const KEYBOARD_MOVE_ATTRIBUTE = 'data-dv-kbd-moving';

// The binding matcher lives in core (shared with `tabCloseGestures.keys`).
export { matchesBinding } from 'dockview';

/**
 * Resolve the `keyboardNavigation` opt-in to its options object, or `undefined`
 * when keyboard support is off. Both keyboard modules read the same opt-in.
 */
export function readKeyboardNavigation(
    options: DockviewComponentOptions
): KeyboardNavigationOptions | undefined {
    const opt = options.keyboardNavigation;
    if (!opt) {
        return undefined;
    }
    return opt === true ? {} : opt;
}
