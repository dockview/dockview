import { addStyles, Classnames, CspNonceProvider, isShadowRoot } from './dom';
import { Emitter, addDisposableListener } from './events';
import { CompositeDisposable, Disposable, IDisposable } from './lifecycle';
import { Box } from './types';

/**
 * A popout window at a lifecycle boundary. `id` is the target name dockview
 * passed to `window.open`; `window` is the live handle.
 */
export interface PopoutWindowEvent {
    readonly id: string;
    readonly window: Window;
}

/**
 * Why a popout window could not be used:
 *
 * - `url-refused`: the URL failed {@link getPopoutUrlError}.
 * - `blocked`: `window.open` returned nothing, the browser's popup blocker
 *   being the usual reason.
 * - `unscriptable`: a window opened, but the opener cannot reach its document,
 *   so panel DOM cannot be moved into it. Hosts that answer `window.open`
 *   themselves can do this.
 * - `closed`: the window went away before it finished loading.
 */
export type PopoutWindowFailureReason =
    | 'url-refused'
    | 'blocked'
    | 'unscriptable'
    | 'closed';

export interface PopoutWindowFailure {
    readonly reason: PopoutWindowFailureReason;
    /** The refusal itself, where there was one. */
    readonly error?: Error;
}

/**
 * Everything dockview would pass to `window.open`, handed to a
 * `popoutWindowFactory` so a host can open the window itself.
 */
export interface PopoutWindowOpenRequest {
    /** The window name dockview would pass to `window.open`. */
    readonly id: string;
    /** The popout url, resolved to an absolute same-origin URL. */
    readonly url: string;
    /** The window bounds dockview would request, in screen coordinates. */
    readonly box: Box;
    /** The features string dockview would pass to `window.open`. */
    readonly features: string;
}

/**
 * Supply the popout `Window` yourself instead of dockview calling
 * `window.open`. Return `null` (or throw) to signal "blocked"; dockview then
 * runs its existing blocked-popout recovery. The returned `Window` must be
 * same-process and same-origin: dockview drives its normal pipeline against
 * it (load → move DOM container → clone styles). A window that has already
 * finished loading `request.url` is attached to immediately; any other
 * window is attached once it has finished loading `request.url`, so a
 * factory that reuses a window can point it at `request.url` and return it
 * straight away. The match is exact, query and hash included; a window still
 * waiting after 10 seconds gets a console warning naming both urls.
 *
 * A factory that navigates or reloads a window that is ALREADY at
 * `request.url` must resolve only once the new page has loaded. Until the
 * navigation commits, the outgoing page still reports itself loaded at the
 * same url, so dockview would attach to it and the popout would close when
 * it unloads; nothing on the window says a reload is pending. Wait for a new
 * document rather than a `load` listener: a reloaded page gets a new Window
 * object, so a listener added before the reload never fires.
 *
 * A window resolved after the popout was disposed is closed.
 */
export type PopoutWindowFactory = (
    request: PopoutWindowOpenRequest
) => Window | null | Promise<Window | null>;

/**
 * Feature names derived from the placement box; not overridable. Lowercase,
 * because browsers lowercase feature names, and including the aliases the
 * HTML spec maps onto the same four settings (screenx → left, screeny → top,
 * innerwidth → width, innerheight → height). The last entry for a setting
 * wins, so any of these appended after the box would replace it.
 */
const GEOMETRY_FEATURE_KEYS: ReadonlySet<string> = new Set([
    'top',
    'left',
    'width',
    'height',
    'screenx',
    'screeny',
    'innerwidth',
    'innerheight',
]);

/**
 * Feature names that make `window.open` return `null` (`noreferrer` implies
 * `noopener`). Dockview needs the window handle to move the group into it,
 * so a popout opened with either always failed and was reported as a
 * blocked popup, sending the host looking for a popup blocker.
 */
const OPENER_FEATURE_KEYS: ReadonlySet<string> = new Set([
    'noopener',
    'noreferrer',
]);

/** The features-string delimiters: ',', '=' and ASCII whitespace. */
const FEATURE_DELIMITERS = /[,=\t\n\f\r ]/;

/**
 * The `window.open` features string: the placement box, then the host's
 * extra entries. Geometry keys come from the box, so an override would make
 * the string disagree with the box a factory receives. ',', '=' and ASCII
 * whitespace are the string's delimiters (the HTML features tokenizer splits
 * on all three), so an entry carrying them would corrupt or inject other
 * entries: `{ tag: 'my app' }` would become `tag=my` and `app`, and
 * `{ x: '1 noopener' }` would inject `noopener`. `noopener` and
 * `noreferrer` leave dockview without a window handle. All of these are
 * dropped with a warning.
 */
function buildWindowFeatures(
    box: Box,
    extra: Record<string, string | number | boolean> | undefined
): string {
    const entries = Object.entries(box).map(
        ([key, value]) => `${key}=${value}`
    );
    for (const [key, value] of Object.entries(extra ?? {})) {
        if (GEOMETRY_FEATURE_KEYS.has(key.toLowerCase())) {
            console.warn(
                `dockview: ignoring extra window feature '${key}': geometry keys come from the placement box`
            );
            continue;
        }
        if (OPENER_FEATURE_KEYS.has(key.toLowerCase())) {
            console.warn(
                `dockview: ignoring extra window feature '${key}': window.open returns no window with it, and dockview needs the window to move the group into`
            );
            continue;
        }
        if (
            FEATURE_DELIMITERS.test(key) ||
            FEATURE_DELIMITERS.test(String(value))
        ) {
            console.warn(
                `dockview: ignoring extra window feature '${key}': ',', '=' and whitespace cannot appear in a feature`
            );
            continue;
        }
        let serialized: string | number = value as string | number;
        if (typeof value === 'boolean') {
            serialized = value ? 1 : 0;
        }
        entries.push(`${key}=${serialized}`);
    }
    return entries.join(',');
}

export type PopoutWindowOptions = {
    url: string;
    onDidOpen?: (event: PopoutWindowEvent) => void;
    onWillClose?: (event: PopoutWindowEvent) => void;
    nonce?: CspNonceProvider;
    /** The root node dockview is mounted in, read when the popout loads.
     *  When it is a shadow root its stylesheets are copied too, since they are
     *  not in `document.styleSheets`. Rules that target the shadow host
     *  (`:host`, `::slotted`) match nothing in the popout. */
    styleRoot?: () => Node;
    windowFactory?: PopoutWindowFactory;
    /**
     * Extra window.open feature entries appended to the features string —
     * e.g. a marker for an Electron `setWindowOpenHandler` to match on, or
     * nonstandard features a host honours. Booleans serialize as 1/0 (the
     * form window features expect). Geometry keys, `noopener`/`noreferrer`
     * and entries containing ',', '=' or whitespace are ignored with a
     * warning.
     */
    extraFeatures?: Record<string, string | number | boolean>;
} & Box;

/**
 * Throwing form of {@link getPopoutUrlError}, for callers with no way to
 * recover from a refused URL.
 */
export function assertSameOriginPopoutUrl(url: string): void {
    const error = getPopoutUrlError(url);

    if (error) {
        throw error;
    }
}

/**
 * Schemes a popout must never open: each runs script in a context the browser
 * still associates with the opener, or (for `file:`) has no origin to check.
 */
const UNSAFE_POPOUT_PROTOCOLS = new Set([
    'javascript:',
    'data:',
    'blob:',
    'vbscript:',
    'file:',
]);

/** How often an open popout window's `closed` flag is checked. */
const CLOSED_POLL_INTERVAL_MS = 250;

/**
 * How long a window from a `popoutWindowFactory` may wait for `load` before
 * dockview warns that it may never come.
 */
const FACTORY_LOAD_WARNING_MS = 10_000;

/**
 * How often a window from a `popoutWindowFactory` is checked for a finished
 * document at the popout url while dockview waits for it.
 */
const FACTORY_LOAD_POLL_MS = 100;

/**
 * Whether `win` is showing a document that has finished loading `url`.
 * False while the document can't be read, as can happen mid-navigation.
 */
function hasFinishedLoading(win: Window, url: string): boolean {
    try {
        const doc = win.document;
        return doc?.readyState === 'complete' && doc.URL === url;
    } catch {
        return false;
    }
}

/** The url a popout window is showing, for diagnostics. */
function describeWindowUrl(win: Window): string {
    try {
        return win.document.URL;
    } catch {
        return '(not readable: the window is not same-origin)';
    }
}

/**
 * The reason `url` is unusable as a popout target, or `undefined` if it is
 * allowed. Rejects anything that isn't same-origin with the page (scheme and
 * host, so a packaged webview's own scheme such as `tauri://` qualifies), and
 * the `javascript:`, `data:`, `blob:`, `vbscript:` and `file:` schemes that
 * would otherwise execute in a context the browser still associates with the
 * opener via `window.opener`.
 *
 * Callers that can recover from a refusal use this rather than catching, so it
 * can be handled without a rejected promise. `page` is what the URL resolves
 * against, and defaults to this page.
 */
export function getPopoutUrlError(
    url: string,
    page: Pick<Location, 'href' | 'protocol' | 'host'> = globalThis.location
): Error | undefined {
    let resolved: URL;
    try {
        resolved = new URL(url, page.href);
    } catch {
        return new Error(`dockview: invalid popout URL: ${url}`);
    }

    if (UNSAFE_POPOUT_PROTOCOLS.has(resolved.protocol)) {
        return new Error(
            `dockview: popout URL must not use the "${resolved.protocol}" protocol, which would run in the opener's context; got: ${url}`
        );
    }

    // Scheme + host rather than `origin`, which the URL spec makes opaque for a
    // custom scheme (`tauri://`, `app://`) and so reads "null" on both sides.
    // For http(s) the two agree, since `host` carries the port.
    const sameOrigin =
        resolved.protocol === page.protocol && resolved.host === page.host;

    if (!sameOrigin) {
        return new Error(
            `dockview: popout URL must be same-origin with the page (${page.protocol}//${page.host}); got: ${url}`
        );
    }

    return undefined;
}

export class PopoutWindow extends CompositeDisposable {
    private readonly _onWillClose = new Emitter<void>();
    readonly onWillClose = this._onWillClose.event;

    private readonly _onDidClose = new Emitter<void>();
    readonly onDidClose = this._onDidClose.event;

    private _window: { value: Window; disposable: IDisposable } | null = null;
    private _failure: PopoutWindowFailure | undefined;

    get window(): Window | null {
        return this._window?.value ?? null;
    }

    /** Set when {@link open} resolved `null`, saying which way it failed. */
    get failure(): PopoutWindowFailure | undefined {
        return this._failure;
    }

    // The theme's classes and inline custom properties, kept so a window
    // still opening gets the latest when its container is made.
    private _themeClassName: string;
    private _themeProperties: Record<string, string | undefined> = {};
    private _container: HTMLElement | undefined;
    private _containerClassNames: Classnames | undefined;

    constructor(
        private readonly target: string,
        className: string,
        private readonly options: PopoutWindowOptions
    ) {
        super();
        this._themeClassName = className;

        this.addDisposables(this._onWillClose, this._onDidClose);
    }

    /**
     * Close before `super.dispose()` kills the close emitters, so an explicit
     * dispose still fires `onWillClose` / `onDidClose` (the component's
     * per-window teardown hangs off them). A closed window is a no-op.
     */
    override dispose(): void {
        this.close();
        super.dispose();
    }

    dimensions(): Box | null {
        if (!this._window) {
            return null;
        }

        const left = this._window.value.screenX;
        const top = this._window.value.screenY;
        const width = this._window.value.innerWidth;
        const height = this._window.value.innerHeight;

        return { top, left, width, height };
    }

    close(): void {
        const current = this._window;

        if (!current) {
            return;
        }

        // Cleared before the teardown that closes the window: a host running the
        // document's unload handlers there re-enters through `beforeunload`.
        this._window = null;

        this._onWillClose.fire();

        this.options.onWillClose?.({
            id: this.target,
            window: current.value,
        });

        current.disposable.dispose();

        this._onDidClose.fire();
    }

    async open(): Promise<HTMLElement | null> {
        if (this._window) {
            throw new Error('instance of popout window is already open');
        }

        const url = `${this.options.url}`;
        assertSameOriginPopoutUrl(url);
        // Absolute, so a factory gets a URL it can use or compare as is,
        // whatever page it runs in or passes it on to.
        const resolvedUrl = new URL(url, globalThis.location.href).href;

        const box: Box = {
            top: this.options.top,
            left: this.options.left,
            width: this.options.width,
            height: this.options.height,
        };
        const features = buildWindowFeatures(box, this.options.extraFeatures);

        /**
         * @see https://developer.mozilla.org/en-US/docs/Web/API/Window/open
         */
        let externalWindow: Window | null;
        if (this.options.windowFactory) {
            try {
                externalWindow = await this.options.windowFactory({
                    id: this.target,
                    url: resolvedUrl,
                    box,
                    features,
                });
            } catch (err) {
                // A throwing factory settles like a blocked popup: the
                // recovery re-docks the group and reports the failure, rather
                // than a silent rejection that would orphan a restored group.
                this._failure = {
                    reason: 'blocked',
                    error: err instanceof Error ? err : new Error(String(err)),
                };
                return null;
            }

            // Disposed while the factory was pending (the component torn
            // down, or the popout abandoned): `close()` ran with no window to
            // close, so nothing would ever take or close this one. Close it
            // here, as `close()` would have, rather than attaching a popout
            // that no longer exists.
            if (this.isDisposed) {
                try {
                    externalWindow?.close();
                } catch {
                    // a window from another context may refuse to close
                }
                this._failure = { reason: 'closed' };
                return null;
            }
        } else {
            externalWindow = window.open(url, this.target, features);
        }

        if (!externalWindow) {
            this._failure = { reason: 'blocked' };
            return null;
        }

        const disposable = new CompositeDisposable();

        this._window = { value: externalWindow, disposable };

        disposable.addDisposables(
            Disposable.from(() => {
                externalWindow.close();
            }),
            this.watchForClose(externalWindow),
            addDisposableListener(globalThis.window, 'beforeunload', () => {
                /**
                 * before the main window closes we should close this popup too
                 * to be good citizens
                 *
                 * @see https://developer.mozilla.org/en-US/docs/Web/API/Window/beforeunload_event
                 */
                this.close();
            })
        );

        const container = this.createPopoutWindowContainer();
        this._container = container;
        // A theme's className can combine several classes.
        this._containerClassNames = new Classnames(container);
        this.applyTheme();

        this.options.onDidOpen?.({
            id: this.target,
            window: externalWindow,
        });

        return new Promise<HTMLElement | null>((resolve) => {
            /**
             * A host can answer `window.open` with a window in its own
             * JavaScript context, which throws on first touch and cannot be
             * filled with panel DOM. Settle as a blocked popup does, so the
             * caller's fallback returns the group to the grid.
             */
            const abandon = (err: unknown): void => {
                this._failure = {
                    reason: 'unscriptable',
                    error: err instanceof Error ? err : new Error(String(err)),
                };
                this.close();
                resolve(null);
            };

            const attach = (): void => {
                try {
                    const externalDocument = externalWindow.document;
                    externalDocument.title = document.title;

                    externalDocument.body.appendChild(container);

                    // Constructed sheets (`adoptedStyleSheets`) are not in
                    // `styleSheets`, and a build that ships its CSS that way
                    // would otherwise pop out unstyled.
                    addStyles(
                        externalDocument,
                        [
                            ...Array.from(globalThis.document.styleSheets),
                            ...(globalThis.document.adoptedStyleSheets ?? []),
                        ],
                        {
                            nonce: this.options.nonce,
                        }
                    );

                    // Walk out through every host: a dock inside a component
                    // nested in another component is styled by each root it
                    // sits under, not just the innermost.
                    const sheets: CSSStyleSheet[] = [];
                    for (
                        let root = this.options.styleRoot?.();
                        isShadowRoot(root);
                        root = root.host.getRootNode()
                    ) {
                        sheets.push(
                            ...Array.from(root.styleSheets ?? []),
                            ...(root.adoptedStyleSheets ?? [])
                        );
                    }
                    if (sheets.length > 0) {
                        addStyles(externalDocument, sheets, {
                            nonce: this.options.nonce,
                        });
                    }

                    /**
                     * beforeunload must be registered after load for reasons I could not determine
                     * otherwise the beforeunload event will not fire when the window is closed
                     */
                    addDisposableListener(
                        externalWindow,
                        'beforeunload',
                        () => {
                            /**
                             * @see https://developer.mozilla.org/en-US/docs/Web/API/Window/beforeunload_event
                             */
                            this.close();
                        }
                    );

                    resolve(container);
                } catch (err) {
                    // opened, but its document cannot be reached
                    abandon(err);
                }
            };

            // A factory may hand over a window that has ALREADY loaded
            // (pre-opened / reused windows are an advertised use); 'load'
            // never re-fires there, so waiting would hang forever. Attach
            // immediately — but only when the loaded document is the popout
            // url itself. Any other document that reports 'complete' may be
            // on its way out: a fresh window's initial about:blank, or a
            // reused window the factory has just pointed at `request.url`.
            // Attaching there would put the group into a document the
            // navigation is about to replace (and its `beforeunload` would
            // close the popout), so those wait for the popout url to finish
            // loading (below). A reload of a window already at the
            // popout url cannot be told apart from a loaded one; the factory
            // contract requires it to resolve once the new page has loaded.
            if (this.options.windowFactory) {
                try {
                    const doc = externalWindow.document;
                    if (
                        doc?.readyState === 'complete' &&
                        doc.URL === resolvedUrl
                    ) {
                        attach();
                        return;
                    }
                } catch (err) {
                    abandon(err);
                    return;
                }
            }

            try {
                externalWindow.addEventListener('unload', () => {
                    // Deliberately not a settle signal. `unload` fires on the
                    // window's initial `about:blank` document as it navigates to
                    // `url`, which happens *before* `load` on a perfectly healthy
                    // popout - resolving here would send every popout down the
                    // blocked-popup path.
                });
            } catch (err) {
                abandon(err);
                return;
            }

            /**
             * `load` is the only event that resolves this promise with a
             * container, so a window that goes away first would leave the
             * caller awaiting a promise that never settles - and
             * `addPopoutGroup` holds its layout transaction open until it does.
             * Settle with `null` on close, the same signal a blocked popup
             * gives and one the caller already handles. `resolve` after the
             * fact is a no-op, so a `load` that arrived first still wins.
             */
            disposable.addDisposables(
                this.onWillClose(() => {
                    this._failure ??= { reason: 'closed' };
                    resolve(null);
                })
            );

            // A window that navigates away from a loaded page gets a new
            // Window object, and listeners added to the old one never fire;
            // only a fresh window's first navigation from about:blank keeps
            // them. So a factory window (one the factory has just pointed at
            // `request.url`, say) is also polled for a finished document at
            // `request.url`. Whichever of the poll and `load` comes first
            // attaches.
            let attached = false;
            let loadWarning: ReturnType<typeof setTimeout> | undefined;
            let loadPoll: ReturnType<typeof setInterval> | undefined;
            const attachOnce = (): void => {
                if (attached) {
                    return;
                }
                attached = true;
                clearTimeout(loadWarning);
                clearInterval(loadPoll);
                attach();
            };

            if (this.options.windowFactory) {
                loadPoll = setInterval(() => {
                    if (hasFinishedLoading(externalWindow, resolvedUrl)) {
                        attachOnce();
                    }
                }, FACTORY_LOAD_POLL_MS);

                // A factory window that never loads `request.url` (one
                // pre-opened at a slightly different url, say `?x=1` or a
                // `#hash`, or one left at about:blank) waits here until it is
                // closed, holding `addPopoutGroup` open with no other sign of
                // why. A window that is navigating loads well within this, so
                // warn only once the wait has gone on long enough to look
                // stuck.
                loadWarning = setTimeout(() => {
                    console.warn(
                        `dockview: the popout window from popoutWindowFactory has not loaded ${resolvedUrl} after ${FACTORY_LOAD_WARNING_MS / 1000}s; it is showing ${describeWindowUrl(externalWindow)}. A window is used once it has finished loading request.url, matched exactly, query and hash included. Point the window at request.url, or close it to cancel the popout.`
                    );
                }, FACTORY_LOAD_WARNING_MS);
                disposable.addDisposables(
                    Disposable.from(() => {
                        clearTimeout(loadWarning);
                        clearInterval(loadPoll);
                    })
                );
            }

            externalWindow.addEventListener('load', () => {
                /**
                 * @see https://developer.mozilla.org/en-US/docs/Web/API/Window/load_event
                 */
                attachOnce();
            });
        });
    }

    /**
     * Backstop for the `beforeunload` signal, which a window torn down without
     * running its unload handlers never sends: a native shell destroying the
     * webview, or a browser discarding the page. `closed` is readable on any
     * handle, cross-origin included. Whichever signal arrives first wins.
     */
    private watchForClose(externalWindow: Window): IDisposable {
        if (typeof externalWindow.closed !== 'boolean') {
            // nothing to observe, so no timer that can never fire
            return Disposable.NONE;
        }

        const handle = setInterval(() => {
            if (externalWindow.closed) {
                this.close();
            }
        }, CLOSED_POLL_INTERVAL_MS);

        return Disposable.from(() => {
            clearInterval(handle);
        });
    }

    /**
     * Follows the main window's theme: its classes, and the custom properties
     * the dock writes inline on its shell (`undefined` removes one).
     */
    updateTheme(
        className: string,
        properties: Record<string, string | undefined>
    ): void {
        this._themeClassName = className;
        this._themeProperties = { ...properties };
        this.applyTheme();
    }

    private applyTheme(): void {
        const container = this._container;
        if (!container) {
            return;
        }
        this._containerClassNames?.setClassNames(
            this._themeClassName.split(/\s+/).filter(Boolean).join(' ')
        );
        for (const [name, value] of Object.entries(this._themeProperties)) {
            if (value === undefined) {
                container.style.removeProperty(name);
            } else {
                container.style.setProperty(name, value);
            }
        }
    }

    private createPopoutWindowContainer(): HTMLElement {
        const el = document.createElement('div');
        el.classList.add('dv-popout-window');
        el.id = 'dv-popout-window';
        el.style.position = 'absolute';
        el.style.width = '100%';
        el.style.height = '100%';
        el.style.top = '0px';
        el.style.left = '0px';

        return el;
    }
}
