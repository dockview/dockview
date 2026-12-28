import { getActiveElement } from '../../../dom';
import { CompositeDisposable, IDisposable } from '../../../lifecycle';
import { PopupService } from '../popupService';
import { tidySeparators } from './contextMenuItems';
import { attachMenuKeyboard } from './contextMenuKeyboard';

const CONTEXT_MENU_CLASS = 'dv-context-menu';

/** Whether `node` is in an open context menu, which keeps its own keys. */
export function isInContextMenu(node: Node): boolean {
    // Not `instanceof`: a popout's nodes come from another window.
    const element = node as Partial<Element>;
    return !!element.closest?.(`.${CONTEXT_MENU_CLASS}`);
}

function isCoarsePrimaryInput(): boolean {
    if (globalThis.window === undefined || !globalThis.matchMedia) {
        return false;
    }
    const coarse = globalThis.matchMedia('(pointer: coarse)').matches;
    const fine = globalThis.matchMedia('(pointer: fine)').matches;
    return coarse && !fine;
}

export interface OpenContextMenuOptions {
    readonly zIndex?: string;
    /** An element in the document or shadow root to put focus back in. */
    readonly focusScope: Node;
    /** Whether focus may go back to the element that had it, if still there. */
    readonly canRestore: (previous: Element) => boolean;
    /** Focus something nearby when it may not, or the element is gone. */
    readonly focusFallback: () => void;
}

/**
 * One context menu, from its empty element to focus going back when it closes.
 * It knows nothing about what its items do. Either `open` it or `dispose` it.
 */
export class ContextMenu implements IDisposable {
    private readonly _element = document.createElement('div');
    private readonly _disposables = new CompositeDisposable();

    readonly close = (): void => this._popupService.close();

    constructor(private readonly _popupService: PopupService) {
        this._element.className = CONTEXT_MENU_CLASS;
        this._element.setAttribute('role', 'menu');
        // A click on its padding or a separator keeps focus in the menu.
        this._element.tabIndex = -1;
    }

    append(item: HTMLElement): void {
        this._element.appendChild(item);
    }

    /** Dispose `disposable` when the menu goes away, opened or not. */
    own(disposable: IDisposable): void {
        this._disposables.addDisposables(disposable);
    }

    /**
     * Open at the pointer of `event`, or leave the browser's own menu if there
     * is no item to show.
     */
    open(event: MouseEvent, options: OpenContextMenuOptions): void {
        if (!tidySeparators(this._element)) {
            this.dispose();
            return;
        }
        event.preventDefault();
        // Closes any menu already open, which puts focus back, so the element
        // read here is never one inside that menu.
        this._popupService.close();
        const previous = getActiveElement(options.focusScope);
        this._popupService.openPopover(
            this._element,
            { x: event.clientX, y: event.clientY, zIndex: options.zIndex },
            { onClose: () => this.dispose() }
        );
        this.own(
            attachMenuKeyboard(this._element, previous, {
                close: this.close,
                canRestore: options.canRestore,
                focusFallback: options.focusFallback,
                // On touch, focusing a field brings up the on-screen keyboard
                // over a menu the user may only want to tap.
                focusFields: !isCoarsePrimaryInput(),
            })
        );
    }

    dispose(): void {
        this._disposables.dispose();
    }
}
