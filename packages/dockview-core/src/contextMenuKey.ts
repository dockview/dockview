/**
 * Open `element`'s context menu for Shift+F10 or the Menu key, by sending it
 * the `contextmenu` event a right-click would, placed at its bottom left.
 * Browsers differ in whether and where they send one of their own. Returns
 * whether `event` was one of those keys, pressed on `element` itself.
 */
export function openContextMenuOnKey(
    element: HTMLElement,
    event: KeyboardEvent
): boolean {
    const isMenuKey =
        event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey);
    // A control inside the element handles its own keys.
    if (!isMenuKey || event.target !== element) {
        return false;
    }
    const { left, bottom } = element.getBoundingClientRect();
    const shown = !element.dispatchEvent(
        new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
            composed: true,
            clientX: left,
            clientY: bottom,
        })
    );
    // With no menu to show, the browser's own still opens.
    if (shown) {
        event.preventDefault();
    }
    return true;
}
