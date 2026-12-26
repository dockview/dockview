import { createChevronRightButton } from '../../../svg';

export type DropdownElement = {
    element: HTMLButtonElement;
    update: (params: { tabs: number; label: string }) => void;
    readonly isExpanded: boolean;
    setExpanded: (isExpanded: boolean) => void;
    dispose?: () => void;
};

export function createDropdownElementHandle(): DropdownElement {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'dv-tabs-overflow-dropdown-default';
    el.setAttribute('aria-haspopup', 'listbox');
    el.setAttribute('aria-expanded', 'false');

    const text = document.createElement('span');
    text.textContent = ``;
    const icon = createChevronRightButton();
    el.appendChild(icon);
    el.appendChild(text);

    return {
        element: el,
        update: (params) => {
            text.textContent = `${params.tabs}`;
            el.setAttribute('aria-label', params.label);
        },
        get isExpanded() {
            return el.getAttribute('aria-expanded') === 'true';
        },
        setExpanded: (isExpanded) => {
            el.setAttribute('aria-expanded', String(isExpanded));
        },
    };
}
