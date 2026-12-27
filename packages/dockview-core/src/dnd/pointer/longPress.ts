import { isEventWithin, retargetInto } from '../../dom';
import { addDisposableListener } from '../../events';
import { CompositeDisposable, IDisposable } from '../../lifecycle';

export interface LongPressOptions {
    /** Default 500ms. */
    delay?: number;
    /** Default 8px. */
    tolerance?: number;
    /** Default true: mouse users have right-click and don't need this. */
    touchOnly?: boolean;
    /** Read at each press; `false` ignores it. Default: always on. */
    isEnabled?: () => boolean;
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
    private _contextMenuListener: IDisposable | undefined;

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
        if (this.options.isEnabled?.() === false) {
            return;
        }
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
        // Read during dispatch: afterwards a target in a shadow root is
        // retargeted to its host (or cleared).
        const pressed = (event.composedPath?.()[0] ??
            event.target) as Element | null;

        const delay = this.options.delay ?? DEFAULT_DELAY;
        const tolerance = this.options.tolerance ?? DEFAULT_TOLERANCE;

        // Source's owning window; popout drags fire on their own window.
        const targetWindow: Window =
            this.element.ownerDocument?.defaultView ?? globalThis.window;

        this._timer = setTimeout(() => {
            this._timer = undefined;
            this._cancelPending();
            this._dispatchContextMenu(event, pressed);
            // A browser that fires its own `contextmenu` for the long-press
            // later than this timer would open a second menu (and its native
            // one). Swallow it with a one-shot capture-phase guard.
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

        // A browser that fires its own `contextmenu` before this timer has
        // already opened the menu through the consumer's listener: drop the
        // timer, but still keep the release click off the source.
        // Capture phase, so content that stops the event's propagation can't
        // hide it.
        this._contextMenuListener = addDisposableListener(
            this.element,
            'contextmenu',
            () => {
                this._cancelPending();
                this._installClickGuard(targetWindow);
            },
            { capture: true }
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

    private _dispatchContextMenu(
        press: PointerEvent,
        pressed: Element | null
    ): void {
        // The pressed element, unless a re-render removed it from the source.
        // It may sit in a custom tab's own shadow root below the source.
        const target =
            pressed &&
            this.element.contains(retargetInto(pressed, this.element))
                ? pressed
                : this.element;
        // A `PointerEvent` where the browser has one, so a listener can read
        // `pointerType` to tell a long-press from a right-click. Built from
        // the target's window for popouts.
        const win = (target.ownerDocument?.defaultView ??
            globalThis.window) as Window & typeof globalThis;
        const ContextMenuEvent = win.PointerEvent ?? win.MouseEvent;
        target.dispatchEvent(
            new ContextMenuEvent('contextmenu', {
                bubbles: true,
                cancelable: true,
                composed: true,
                button: 2,
                pointerId: press.pointerId,
                pointerType: press.pointerType,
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
        this._contextMenuListener?.dispose();
        this._contextMenuListener = undefined;
        this._moveListener = undefined;
        this._upListener = undefined;
        this._cancelListener = undefined;
    }

    dispose(): void {
        this._cancelPending();
        super.dispose();
    }
}
