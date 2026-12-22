import { isEventWithin } from '../../dom';
import { addDisposableListener } from '../../events';
import { CompositeDisposable, IDisposable } from '../../lifecycle';

export interface LongPressOptions {
    /** Default 500ms. */
    delay?: number;
    /** Default 8px. */
    tolerance?: number;
    /** Default true: mouse users have right-click and don't need this. */
    touchOnly?: boolean;
}

const DEFAULT_DELAY = 500;
const DEFAULT_TOLERANCE = 8;

/**
 * Turns a held press into a `contextmenu` event dispatched at the pressed
 * element, so a consumer handles long-press and right-click in one
 * `contextmenu` listener, and a host's `preventDefault()` on `contextmenu`
 * vetoes both. A cancelled `pointerdown` is not a veto: controls such as a
 * tab's close button prevent it only to keep focus.
 *
 * Doesn't consume the pointer; movement past `tolerance` cancels
 * silently so a sibling `PointerDragSource` can take over.
 */
export class LongPressDetector extends CompositeDisposable {
    private _pointerId: number | undefined;
    private _startX = 0;
    private _startY = 0;
    private _timer: ReturnType<typeof setTimeout> | undefined;
    private _moveListener: IDisposable | undefined;
    private _upListener: IDisposable | undefined;
    private _cancelListener: IDisposable | undefined;

    constructor(
        private readonly element: HTMLElement,
        private readonly options: LongPressOptions = {}
    ) {
        super();
        this.addDisposables(
            addDisposableListener(this.element, 'pointerdown', (e) => {
                this._onPointerDown(e);
            })
        );
    }

    private _onPointerDown(event: PointerEvent): void {
        const touchOnly = this.options.touchOnly ?? true;
        if (
            touchOnly &&
            event.pointerType !== 'touch' &&
            event.pointerType !== 'pen'
        ) {
            return;
        }

        this._cancelPending();

        this._pointerId = event.pointerId;
        this._startX = event.clientX;
        this._startY = event.clientY;

        const delay = this.options.delay ?? DEFAULT_DELAY;
        const tolerance = this.options.tolerance ?? DEFAULT_TOLERANCE;

        // Source's owning window; popout drags fire on their own window.
        const targetWindow: Window =
            this.element.ownerDocument?.defaultView ?? globalThis.window;

        this._timer = setTimeout(() => {
            this._timer = undefined;
            this._cancelPending();
            this._dispatchContextMenu(event);
            // Touch browsers may also synthesise their own `contextmenu` for
            // the long-press. Swallow it with a one-shot capture-phase guard,
            // so neither the native menu nor a second dockview menu opens.
            this._installContextMenuGuard(targetWindow);
            // When the finger lifts, touch browsers dispatch a `click` to the
            // element the touch ended on. Consumers wire click to a primary
            // action (activate a tab, collapse a chip, close a tab from its
            // close button), which must not run under the open menu. Scoped
            // to the source element so clicks on menu items still work.
            this._installClickGuard(targetWindow);
        }, delay);

        this._moveListener = addDisposableListener(
            targetWindow,
            'pointermove',
            (moveEvent) => {
                if (moveEvent.pointerId !== this._pointerId) {
                    return;
                }
                const dx = moveEvent.clientX - this._startX;
                const dy = moveEvent.clientY - this._startY;
                if (Math.hypot(dx, dy) > tolerance) {
                    this._cancelPending();
                }
            }
        );

        this._upListener = addDisposableListener(
            targetWindow,
            'pointerup',
            (upEvent) => {
                if (upEvent.pointerId !== this._pointerId) {
                    return;
                }
                this._cancelPending();
            }
        );

        this._cancelListener = addDisposableListener(
            targetWindow,
            'pointercancel',
            (cancelEvent) => {
                if (cancelEvent.pointerId !== this._pointerId) {
                    return;
                }
                this._cancelPending();
            }
        );
    }

    private _dispatchContextMenu(press: PointerEvent): void {
        // The pressed element, unless a re-render removed it from the source.
        const pressed = press.target as Node | null;
        const target =
            pressed && this.element.contains(pressed) ? pressed : this.element;
        target.dispatchEvent(
            new MouseEvent('contextmenu', {
                bubbles: true,
                cancelable: true,
                composed: true,
                button: 2,
                clientX: press.clientX,
                clientY: press.clientY,
                screenX: press.screenX,
                screenY: press.screenY,
                ctrlKey: press.ctrlKey,
                shiftKey: press.shiftKey,
                altKey: press.altKey,
                metaKey: press.metaKey,
            })
        );
    }

    private _installContextMenuGuard(targetWindow: Window): void {
        let guard: IDisposable | undefined;
        const timeout = setTimeout(() => guard?.dispose(), 500);
        guard = addDisposableListener(
            targetWindow,
            'contextmenu',
            (event) => {
                event.preventDefault();
                clearTimeout(timeout);
                guard?.dispose();
            },
            { capture: true }
        );
    }

    private _installClickGuard(targetWindow: Window): void {
        let guard: IDisposable | undefined;
        const timeout = setTimeout(() => guard?.dispose(), 500);
        guard = addDisposableListener(
            targetWindow,
            'click',
            (event) => {
                // Only suppress clicks targeted at the long-pressed element
                // or its descendants. A user tap on a context menu item (or
                // anywhere else) still gets through unchanged.
                if (isEventWithin(event, [this.element])) {
                    event.preventDefault();
                    event.stopPropagation();
                }
                clearTimeout(timeout);
                guard?.dispose();
            },
            { capture: true }
        );
    }

    private _cancelPending(): void {
        if (this._timer !== undefined) {
            clearTimeout(this._timer);
            this._timer = undefined;
        }
        this._pointerId = undefined;
        this._moveListener?.dispose();
        this._upListener?.dispose();
        this._cancelListener?.dispose();
        this._moveListener = undefined;
        this._upListener = undefined;
        this._cancelListener = undefined;
    }

    dispose(): void {
        this._cancelPending();
        super.dispose();
    }
}
