import { isEventWithin, retargetInto } from '../../dom';
import { addDisposableListener } from '../../events';
import {
    CompositeDisposable,
    Disposable,
    type IDisposable,
} from '../../lifecycle';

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
/** How long after the finger lifts its `click` can still arrive, in ms. */
const RELEASE_CLICK_WAIT = 500;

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
            this._installClickGuard(targetWindow, event);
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
                this._installClickGuard(targetWindow, event);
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

    /**
     * When the finger lifts, touch browsers dispatch a `click` to whatever is
     * under it: the source, whose click is a primary action (activate a tab,
     * collapse a chip) that must not run under the open menu, or an item of
     * the menu, which opens at the finger. Suppress that one click, however
     * long the press is held.
     */
    private _installClickGuard(
        targetWindow: Window,
        press: PointerEvent
    ): void {
        const guard = new CompositeDisposable();
        let released = false;
        let timeout: ReturnType<typeof setTimeout> | undefined;
        const capture = { capture: true };

        guard.addDisposables(
            Disposable.from(() => clearTimeout(timeout)),
            addDisposableListener(
                targetWindow,
                'pointerup',
                (event) => {
                    if (event.pointerId === press.pointerId) {
                        released = true;
                        clearTimeout(timeout);
                        timeout = setTimeout(
                            () => guard.dispose(),
                            RELEASE_CLICK_WAIT
                        );
                    }
                },
                capture
            ),
            addDisposableListener(
                targetWindow,
                'pointercancel',
                (event) => {
                    // A cancelled press isn't followed by a click.
                    if (event.pointerId === press.pointerId) {
                        guard.dispose();
                    }
                },
                capture
            ),
            addDisposableListener(
                targetWindow,
                'pointerdown',
                (event) => {
                    // The start of the next tap, whose click must get through.
                    // Another finger may go down while this one is held, but
                    // is only primary once this one is gone.
                    if (
                        released ||
                        (event.isPrimary &&
                            event.pointerType === press.pointerType)
                    ) {
                        guard.dispose();
                    }
                },
                capture
            ),
            addDisposableListener(
                targetWindow,
                'click',
                (event) => {
                    // A click from code or the keyboard has no click count.
                    if (
                        event.detail > 0 &&
                        (released || isEventWithin(event, [this.element]))
                    ) {
                        event.preventDefault();
                        event.stopPropagation();
                        guard.dispose();
                    }
                },
                capture
            )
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
