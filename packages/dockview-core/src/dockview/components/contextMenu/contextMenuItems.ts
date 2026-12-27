import { toggleClass } from '../../../dom';
import type { ITabGroup } from '../../tabGroup';
import type { TabGroupColorPalette } from '../../tabGroupAccent';

export function buildItem(
    label: string,
    close: () => void,
    action: () => void,
    disabled?: boolean
): HTMLElement {
    const el = document.createElement('div');
    el.className = 'dv-context-menu-item';
    el.setAttribute('role', 'menuitem');
    el.tabIndex = -1;
    if (disabled) {
        el.classList.add('dv-context-menu-item--disabled');
        el.setAttribute('aria-disabled', 'true');
    }
    el.textContent = label;
    if (!disabled) {
        el.addEventListener('click', (event) => {
            if (!event.defaultPrevented) {
                action();
            }
            close();
        });
    }
    return el;
}

/** An item that opens another menu, which takes the place of this one. */
export function buildSubmenuItem(label: string, open: () => void): HTMLElement {
    // Opening the other menu closes this one, so there is nothing to close.
    const el = buildItem(label, () => {}, open);
    el.setAttribute('aria-haspopup', 'menu');
    return el;
}

export function buildSeparator(): HTMLElement {
    const el = document.createElement('div');
    el.className = 'dv-context-menu-separator';
    el.setAttribute('role', 'separator');
    return el;
}

/**
 * Remove separators with no item on one side, which items left out (an
 * unavailable action) leave behind. Returns whether any item remains.
 */
export function tidySeparators(menuEl: HTMLElement): boolean {
    const isSeparator = (el: Element | null) =>
        !!el?.classList.contains('dv-context-menu-separator');
    for (const el of Array.from(menuEl.children)) {
        if (
            isSeparator(el) &&
            (!el.previousElementSibling ||
                isSeparator(el.previousElementSibling))
        ) {
            el.remove();
        }
    }
    let last = menuEl.lastElementChild;
    while (last && isSeparator(last)) {
        last.remove();
        last = menuEl.lastElementChild;
    }
    return menuEl.childElementCount > 0;
}

export function buildRenameInput(
    tabGroup: ITabGroup,
    label: string,
    placeholder: string
): HTMLElement {
    const wrapper = document.createElement('div');
    wrapper.className = 'dv-context-menu-rename';

    const input = document.createElement('input');
    input.className = 'dv-context-menu-rename-input';
    input.type = 'text';
    input.placeholder = placeholder;
    input.value = tabGroup.label;
    input.setAttribute('aria-label', label);
    input.addEventListener('input', () => {
        tabGroup.setLabel(input.value);
    });
    input.addEventListener('click', (e) => {
        e.stopPropagation();
    });

    wrapper.appendChild(input);

    return wrapper;
}

export function buildColorPicker(
    tabGroup: ITabGroup,
    palette: TabGroupColorPalette,
    label: string
): HTMLElement {
    const wrapper = document.createElement('div');
    wrapper.className = 'dv-context-menu-color-picker';

    if (!palette.enabled) {
        // Opt-out: render no swatches. Returning a wrapper rather than null
        // keeps the call site simple; the wrapper is empty and visually inert.
        return wrapper;
    }

    wrapper.setAttribute('role', 'group');
    wrapper.setAttribute('aria-label', label);

    const swatches = new Map<string, HTMLElement>();
    const showSelected = () => {
        for (const [id, swatch] of swatches) {
            const isSelected = tabGroup.color === id;
            swatch.setAttribute('aria-checked', String(isSelected));
            toggleClass(
                swatch,
                'dv-context-menu-color-swatch--selected',
                isSelected
            );
        }
    };

    for (const entry of palette.entries()) {
        const swatch = document.createElement('div');
        swatch.className = 'dv-context-menu-color-swatch';
        swatch.setAttribute('role', 'menuitemradio');
        swatch.setAttribute('aria-label', entry.label ?? entry.id);
        swatch.tabIndex = -1;
        // Use a CSS custom property rather than setting `backgroundColor`
        // directly: the IDL setter validates the value against a color
        // grammar and rejects `var(...)` references in some environments
        // (notably jsdom; some browsers have historically had similar
        // quirks). The matching SCSS rule reads the var at use time.
        swatch.style.setProperty('--dv-tab-group-color', entry.value);
        if (entry.label) {
            swatch.title = entry.label;
        }
        swatch.addEventListener('click', (event) => {
            if (event.defaultPrevented) {
                return;
            }
            tabGroup.setColor(entry.id);
            showSelected();
        });
        swatches.set(entry.id, swatch);
        wrapper.appendChild(swatch);
    }
    showSelected();

    return wrapper;
}
