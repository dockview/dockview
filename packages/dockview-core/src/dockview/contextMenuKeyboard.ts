import { addDisposableListener } from '../events';
import { CompositeDisposable, Disposable, IDisposable } from '../lifecycle';

const COLOR_PICKER = '.dv-context-menu-color-picker';

/** Whatever acts as one menu item, the app's own items included. */
const MENU_ITEM = '[role^="menuitem"], .dv-context-menu-item';

const STOPS = [
    MENU_ITEM,
    'a[href]',
    'button',
    'input',
    'select',
    'textarea',
    '[tabindex]',
].join(', ');

const DISABLED =
    ':disabled, [aria-disabled="true"], .dv-context-menu-item--disabled';

/** Every element the arrow keys can reach, in DOM order. */
function findStops(menu: HTMLElement): HTMLElement[] {
    return Array.from(menu.querySelectorAll<HTMLElement>(STOPS)).filter(
        (element) =>
            !element.matches(DISABLED) &&
            // a control inside a menu item belongs to that item
            !element.parentElement?.closest(MENU_ITEM)
    );
}

/** The colour swatches are one stop between them: the current or first one. */
function rowStops(
    stops: HTMLElement[],
    current: HTMLElement | undefined
): HTMLElement[] {
    return stops.filter((stop) => {
        const picker = stop.closest(COLOR_PICKER);
        if (!picker) {
            return true;
        }
        const swatches = stops.filter((other) => picker.contains(other));
        const entry =
            swatches.find((swatch) => swatch === current) ??
            swatches.find(
                (swatch) => swatch.getAttribute('aria-checked') === 'true'
            ) ??
            swatches[0];
        return stop === entry;
    });
}

function focusStop(stop: HTMLElement | undefined): void {
    if (!stop) {
        return;
    }
    if (stop.tabIndex < 0 && !stop.hasAttribute('tabindex')) {
        stop.tabIndex = -1;
    }
    stop.focus({ preventScroll: true });
}

/** A field whose own use of `key` comes before the menu's. */
function fieldKeeps(target: Element, key: string): boolean {
    if (target.matches('input')) {
        // Up and Down do nothing in a single-line text field, so the menu
        // takes them. `selectionStart` is null for the other input types.
        const isText = (target as HTMLInputElement).selectionStart !== null;
        return !isText || (key !== 'ArrowUp' && key !== 'ArrowDown');
    }
    return (
        target.matches('select, textarea') ||
        (target as HTMLElement).isContentEditable
    );
}

/** The index in `count` stops that `key` moves to, or `undefined`. */
function nextIndex(
    key: string,
    index: number,
    count: number
): number | undefined {
    switch (key) {
        case 'ArrowDown':
            return (index + 1) % count;
        case 'ArrowUp':
            return index <= 0 ? count - 1 : index - 1;
        case 'Home':
            return 0;
        case 'End':
            return count - 1;
        default:
            return undefined;
    }
}

function moveFocus(
    menu: HTMLElement,
    target: HTMLElement,
    key: string
): boolean {
    const stops = findStops(menu);
    const current = stops.find((stop) => stop.contains(target));

    const picker = current?.closest(COLOR_PICKER);
    if (current && picker && (key === 'ArrowLeft' || key === 'ArrowRight')) {
        const swatches = stops.filter((stop) => picker.contains(stop));
        const step = key === 'ArrowRight' ? 1 : -1;
        const index = swatches.indexOf(current) + step + swatches.length;
        focusStop(swatches[index % swatches.length]);
        return true;
    }

    const rows = rowStops(stops, current);
    const index = nextIndex(
        key,
        current ? rows.indexOf(current) : -1,
        rows.length
    );
    if (index === undefined) {
        return false;
    }
    focusStop(rows[index]);
    return true;
}

/** Act on a key pressed in the menu. Returns whether the menu used it. */
function handleKey(
    menu: HTMLElement,
    event: KeyboardEvent,
    close: () => void
): boolean {
    const target = event.target as HTMLElement;
    const isInput = target.matches('input');

    if (event.key === 'Escape' || (event.key === 'Enter' && isInput)) {
        close();
        return true;
    }
    if (event.key === 'Tab') {
        // Closing puts focus back where it was, and the browser then moves it
        // on from there.
        close();
        return false;
    }
    if (
        (event.key === 'Enter' || event.key === ' ') &&
        !target.matches('input, select, textarea')
    ) {
        // A button or link outside any item is left to the browser.
        const item = target.closest<HTMLElement>(MENU_ITEM);
        item?.click();
        return !!item;
    }
    return !fieldKeeps(target, event.key) && moveFocus(menu, target, event.key);
}

/** Whether nothing in `root`'s document holds focus. */
function isFocusLost(root: Document | ShadowRoot, doc: Document): boolean {
    const isNone = (element: Element | null) =>
        !element || element === doc.body;
    return isNone(root.activeElement) && isNone(doc.activeElement);
}

export interface MenuKeyboardOptions {
    readonly close: () => void;
    /** Focus something nearby when the element that had focus is gone. */
    readonly focusFallback: () => void;
    /** Whether opening the menu may focus a text field. */
    readonly focusFields: boolean;
}

/**
 * Keyboard use of an open menu. The menu takes focus and keeps every key
 * pressed in it, so none reaches the dock or the app: the arrow keys, Home and
 * End move between items, Enter and Space choose one, Escape and Tab close.
 * Dispose once the menu has left the DOM, and focus goes back to where it was,
 * unless something else has taken it.
 *
 * `previous` is the element that had focus before the menu opened.
 */
export function attachMenuKeyboard(
    menu: HTMLElement,
    previous: Element | null,
    options: MenuKeyboardOptions
): IDisposable {
    const doc = menu.ownerDocument;
    const win = doc.defaultView ?? globalThis.window;
    const root = menu.getRootNode() as Document | ShadowRoot;

    // A click on its padding or a separator keeps focus in the menu.
    menu.tabIndex = -1;

    // The next frame, so an item rendered by a framework is there to focus.
    const frame = win.requestAnimationFrame(() => {
        if (menu.contains(root.activeElement)) {
            return;
        }
        const first = rowStops(findStops(menu), undefined).find(
            (stop) => options.focusFields || !stop.matches('input, textarea')
        );
        // The menu itself when it has no item to focus.
        focusStop(first ?? menu);
        if (first?.matches('input')) {
            (first as HTMLInputElement).select();
        }
    });

    let hasPressedKey = false;

    return new CompositeDisposable(
        addDisposableListener(menu, 'keydown', (event) => {
            hasPressedKey = true;
            event.stopPropagation();
            const isPlain = !event.altKey && !event.ctrlKey && !event.metaKey;
            if (
                isPlain &&
                !event.defaultPrevented &&
                handleKey(menu, event, options.close)
            ) {
                event.preventDefault();
            }
        }),
        // Some browsers send the `contextmenu` for the key that opened this
        // menu late, to the item that now has focus. A right-click is left
        // alone.
        addDisposableListener(menu, 'contextmenu', (event) => {
            if (!hasPressedKey && event.button !== 2) {
                event.preventDefault();
            }
        }),
        Disposable.from(() => {
            win.cancelAnimationFrame(frame);
            if (!previous || previous === doc.body || !isFocusLost(root, doc)) {
                return;
            }
            if (previous.isConnected) {
                (previous as HTMLElement).focus({ preventScroll: true });
            }
            if (isFocusLost(root, doc)) {
                options.focusFallback();
            }
        })
    );
}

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
