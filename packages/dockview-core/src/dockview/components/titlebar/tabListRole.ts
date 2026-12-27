import { DockviewHeaderDirection } from '../../options';

/**
 * Gives a tab strip its `tablist` role. The strip has it itself until it holds
 * a tab group chip: a `tablist` may only have tabs in it, and a chip is a
 * button. The role then moves to an empty element that owns the tabs through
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

    /** Call when the tabs, their order or the chips in the strip change. */
    update(tabIds: readonly string[], hasChips: boolean): void {
        if (!hasChips) {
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
