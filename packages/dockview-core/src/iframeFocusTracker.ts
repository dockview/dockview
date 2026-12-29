import { getActiveElement } from './dom';
import { addDisposableListener, Emitter, Event } from './events';
import { CompositeDisposable, Disposable } from './lifecycle';

const POLL_INTERVAL_MS = 150;

/**
 * Tells when focus moves into, between or out of the iframes of `element`'s
 * window, as seen from `element`'s own tree.
 *
 * A click in an iframe sends the page no pointer or focus event. The window
 * blurs when focus goes from the page into an iframe, but nothing is sent when
 * it then goes to another iframe, or leaves for another window and comes back.
 * So from that blur until the window has focus itself again, this polls, except
 * while the window is hidden.
 */
export class IframeFocusTracker extends CompositeDisposable {
    private readonly _onDidChange = new Emitter<void>();
    readonly onDidChange: Event<void> = this._onDidChange.event;

    private _isInIframe = false;
    private _activeElement: Element | null = null;
    private _blurHandle: number | undefined;
    private _pollHandle: number | undefined;

    constructor(
        private readonly element: HTMLElement,
        private readonly window: Window
    ) {
        super();

        this.addDisposables(
            this._onDidChange,
            addDisposableListener(window, 'blur', () => this.onWindowBlur()),
            addDisposableListener(window, 'focus', () => this.onWindowFocus()),
            addDisposableListener(window.document, 'visibilitychange', () =>
                this.updatePolling()
            ),
            Disposable.from(() => {
                this.cancelBlur();
                this.stopPolling();
            })
        );
    }

    private onWindowBlur(): void {
        // focus may only arrive where it is going once the event is over
        this.cancelBlur();
        this._blurHandle = this.window.setTimeout(() => {
            // a document keeps focus while one of its iframes has it, and
            // loses it to another window
            if (this.window.document.hasFocus()) {
                this._isInIframe = true;
                this.updatePolling();
            }
        }, 0);
    }

    private onWindowFocus(): void {
        this.cancelBlur();
        if (!this._isInIframe) {
            return;
        }
        this._isInIframe = false;
        this.updatePolling();
        this._activeElement = null;
        this._onDidChange.fire();
    }

    private cancelBlur(): void {
        if (this._blurHandle !== undefined) {
            this.window.clearTimeout(this._blurHandle);
            this._blurHandle = undefined;
        }
    }

    private updatePolling(): void {
        this.stopPolling();
        if (!this._isInIframe || this.window.document.hidden) {
            return;
        }
        this._pollHandle = this.window.setInterval(
            () => this.check(),
            POLL_INTERVAL_MS
        );
        this.check();
    }

    private stopPolling(): void {
        if (this._pollHandle !== undefined) {
            this.window.clearInterval(this._pollHandle);
            this._pollHandle = undefined;
        }
    }

    private check(): void {
        const activeElement = getActiveElement(this.element);
        if (activeElement !== this._activeElement) {
            this._activeElement = activeElement;
            this._onDidChange.fire();
        }
    }
}
