import { DockviewComponentOptions, KeyboardNavigationOptions } from 'dockview';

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

/**
 * Whether a key event was pressed on a tab element (`.dv-tab`) itself. A
 * control focused inside a custom tab renderer handles its own keys, so tab
 * key handlers act only when this holds. Duck-typed, not `instanceof`, so it
 * holds for a tab in a popout window too. Reads `event.target`, so call it from
 * a listener in the tab's own tree (the target is retargeted outside it).
 */
export function isTabKeyTarget(event: Event): boolean {
    const target = event.target as Element | null;
    return (
        !!target &&
        typeof target.matches === 'function' &&
        target.matches('.dv-tab')
    );
}
