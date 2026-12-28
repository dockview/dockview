import { addDisposableListener } from '../../../events';
import { CompositeDisposable } from '../../../lifecycle';

let _listboxId = 0;

/** A row of the list, in display order. */
export interface OverflowListboxOption {
    readonly element: HTMLElement;
    activate(): void;
}

/**
 * The `role="listbox"` of a tab overflow popover: its semantics, its
 * highlighted option and its keys. Focus stays on one element, which points at
 * the highlighted option with `aria-activedescendant`.
 *
 * `Tab` stays in the list; `Enter` and `Escape` leave it.
 */
export class OverflowListbox extends CompositeDisposable {
    private _options: readonly OverflowListboxOption[] = [];
    private _activeIndex = -1;

    constructor(
        private readonly params: {
            /** The popover's content, where keys are listened for. */
            readonly body: HTMLElement;
            readonly list: HTMLElement;
            /** Holds focus. The list itself, or a search field above it. */
            readonly focusTarget: HTMLElement;
            /** Accessible name of the list. */
            readonly label: string;
            /** Close the popover, on `Escape`. */
            readonly close: () => void;
        }
    ) {
        super();

        const { body, list, focusTarget, label } = params;
        list.id = `dv-tabs-overflow-listbox-${_listboxId++}`;
        list.setAttribute('role', 'listbox');
        list.setAttribute('aria-label', label);
        if (focusTarget === list) {
            list.tabIndex = 0;
        } else {
            focusTarget.setAttribute('aria-controls', list.id);
        }

        this.addDisposables(
            addDisposableListener(body, 'keydown', (event) => {
                if (!event.defaultPrevented) {
                    this._onKeyDown(event);
                }
            })
        );
    }

    /** Take on the rows now in the list, and highlight the first. */
    setOptions(options: readonly OverflowListboxOption[]): void {
        this._options = options;
        options.forEach(({ element }, index) => {
            element.id = `${this.params.list.id}-option-${index}`;
            element.setAttribute('role', 'option');
        });
        this._highlight(0);
    }

    /** Focus the list on the next frame, once the popover is in place. */
    focus(): void {
        const { focusTarget } = this.params;
        focusTarget.ownerDocument.defaultView?.requestAnimationFrame(() =>
            focusTarget.focus({ preventScroll: true })
        );
    }

    private _highlight(index: number): void {
        this._activeIndex = index;
        this._options.forEach(({ element }, i) => {
            const isActive = i === index;
            element.classList.toggle(
                'dv-tabs-overflow-option--focused',
                isActive
            );
            element.setAttribute('aria-selected', String(isActive));
        });
        const active = this._options[index]?.element;
        if (active) {
            this.params.focusTarget.setAttribute(
                'aria-activedescendant',
                active.id
            );
            active.scrollIntoView?.({ block: 'nearest' });
        } else {
            this.params.focusTarget.removeAttribute('aria-activedescendant');
        }
    }

    private _onKeyDown(event: KeyboardEvent): void {
        const count = this._options.length;
        switch (event.key) {
            case 'ArrowDown':
                this._highlight((this._activeIndex + 1) % count);
                break;
            case 'ArrowUp':
                this._highlight((this._activeIndex - 1 + count) % count);
                break;
            case 'Home':
                this._highlight(0);
                break;
            case 'End':
                this._highlight(count - 1);
                break;
            case 'Tab':
                break;
            case 'Enter':
                // Before the popover's own dismissal sees it, or it would
                // close without the row activating. A key still held from
                // opening the popover does nothing.
                event.stopPropagation();
                if (!event.repeat) {
                    this._options[this._activeIndex]?.activate();
                }
                break;
            case 'Escape':
                event.stopPropagation();
                this.params.close();
                break;
            default:
                return;
        }
        event.preventDefault();
    }
}
