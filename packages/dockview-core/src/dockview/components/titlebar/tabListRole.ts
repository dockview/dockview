import { DockviewHeaderDirection } from '../../options';

/**
 * Gives a tab strip its `tablist` role. The strip has it itself, as long as all
 * its tabs are in it and nothing else is: a tab group chip is a button, and
 * pinned tabs can be in a row of their own. The role then moves to an empty element that owns the tabs through
 * `aria-owns`, so the tabs and chips stay where they are in the DOM.
 */
export class TabListRole {
    private _owner: HTMLElement | undefined;
    private _orientation: DockviewHeaderDirection = 'horizontal';

    constructor(private readonly _strip: HTMLElement) {
        this._apply(_strip);
    }

    set orientation(value: DockviewHeaderDirection) {
        this._orientation = value;
        this._apply(this._owner ?? this._strip);
    }

    /** Call when the tabs, their order or place, or the chips change. */
    update(tabIds: readonly string[], needsOwner: boolean): void {
        if (!needsOwner) {
            if (this._owner) {
                this._owner.remove();
                this._owner = undefined;
                this._apply(this._strip);
            }
            return;
        }
        if (!this._owner) {
            this._owner = document.createElement('div');
            this._owner.className = 'dv-tab-list-owner';
            this._strip.removeAttribute('role');
            this._strip.removeAttribute('aria-orientation');
            this._apply(this._owner);
            this._strip.appendChild(this._owner);
        }
        const owns = tabIds.join(' ');
        if (this._owner.getAttribute('aria-owns') !== owns) {
            this._owner.setAttribute('aria-owns', owns);
        }
    }

    private _apply(element: HTMLElement): void {
        element.setAttribute('role', 'tablist');
        element.setAttribute('aria-orientation', this._orientation);
    }
}
