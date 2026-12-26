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

/** Whether `node` is in an open context menu, which keeps its own keys. */
export function isInContextMenu(node: Node): boolean {
    // Not `instanceof`: a popout's nodes come from another window.
    const element = node as Partial<Element>;
    return !!element.closest?.('.dv-context-menu');
}

/** Input types that take no typed text, so their keys stay free for the dock. */
const NON_TEXT_INPUT_TYPES = new Set([
    'button',
    'checkbox',
    'color',
    'file',
    'hidden',
    'image',
    'radio',
    'range',
    'reset',
    'submit',
]);

/**
 * Whether a key event comes from a field that takes typed text: a text-like
 * `input`, a `textarea`, a `select` or a contenteditable region. Reads the
 * innermost node of the composed path, so a field inside a shadow root in
 * panel content counts too. Must be called during dispatch.
 */
export function isEditableEvent(e: Event): boolean {
    const origin = (e.composedPath?.()[0] ?? e.target) as Element | null;
    if (!origin || typeof origin.closest !== 'function') {
        return false;
    }
    // Tag names rather than `instanceof`: a popout's nodes come from another
    // window's constructors.
    switch (origin.tagName) {
        case 'INPUT':
            return !NON_TEXT_INPUT_TYPES.has((origin as HTMLInputElement).type);
        case 'TEXTAREA':
        case 'SELECT':
            return true;
    }
    const host = origin.closest('[contenteditable]');
    return !!host && host.getAttribute('contenteditable') !== 'false';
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
