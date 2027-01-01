/**
 * The menu control: the surface, rows and text field shared by the context
 * menus and the tab overflow list. `theme/_context-menu.scss` styles it, by the
 * class names an app's own context menu items use.
 */

/** The surface. `classNames` are the extra classes of one kind of menu. */
export function createMenu(...classNames: string[]): HTMLElement {
    const element = document.createElement('div');
    element.classList.add('dv-context-menu', ...classNames);
    return element;
}

export function createMenuItem(...classNames: string[]): HTMLElement {
    const element = document.createElement('div');
    element.classList.add('dv-context-menu-item', ...classNames);
    return element;
}

export function createMenuInput(...classNames: string[]): HTMLInputElement {
    const element = document.createElement('input');
    element.type = 'text';
    element.classList.add('dv-context-menu-input', ...classNames);
    return element;
}
