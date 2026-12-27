import {
    Event as DockviewEvent,
    Emitter,
    addDisposableListener,
} from './events';
import { IDisposable, CompositeDisposable, Disposable } from './lifecycle';

export interface OverflowEvent {
    hasScrollX: boolean;
    hasScrollY: boolean;
}

export class OverflowObserver extends CompositeDisposable {
    private readonly _onDidChange = new Emitter<OverflowEvent>();
    readonly onDidChange = this._onDidChange.event;

    private _value: OverflowEvent | null = null;

    constructor(el: HTMLElement) {
        super();

        this.addDisposables(
            this._onDidChange,
            watchElementResize(el, (entry) => {
                const hasScrollX =
                    entry.target.scrollWidth > entry.target.clientWidth;

                const hasScrollY =
                    entry.target.scrollHeight > entry.target.clientHeight;

                this._value = { hasScrollX, hasScrollY };
                this._onDidChange.fire(this._value);
            })
        );
    }
}

/**
 * Force a synchronous layout, so styles set before the call are where a
 * transition started after it begins (for example, disable a transition,
 * set a size, force a reflow, then re-enable it).
 */
export function forceReflow(element: HTMLElement): void {
    element.getBoundingClientRect();
}

export function watchElementResize(
    element: HTMLElement,
    cb: (entry: ResizeObserverEntry) => void
): IDisposable {
    const pendingFrames = new Set<number>();

    const observer = new ResizeObserver((entires) => {
        /**
         * Fast browser window resize produces Error: ResizeObserver loop limit exceeded.
         * The error isn't visible in browser console, doesn't affect functionality, but degrades performance.
         * See https://stackoverflow.com/questions/49384120/resizeobserver-loop-limit-exceeded/58701523#58701523
         */
        let ran = false;
        let frame: number | undefined;
        frame = requestAnimationFrame(() => {
            ran = true;
            if (frame !== undefined) {
                pendingFrames.delete(frame);
            }
            const firstEntry = entires[0];
            cb(firstEntry);
        });
        // skip if the frame already ran synchronously
        if (!ran) {
            pendingFrames.add(frame);
        }
    });

    observer.observe(element);

    return {
        dispose: () => {
            observer.unobserve(element);
            observer.disconnect();
            for (const frame of pendingFrames) {
                cancelAnimationFrame(frame);
            }
            pendingFrames.clear();
        },
    };
}

export const removeClasses = (
    element: HTMLElement,
    ...classes: string[]
): void => {
    for (const classname of classes) {
        if (element.classList.contains(classname)) {
            element.classList.remove(classname);
        }
    }
};

export const addClasses = (
    element: HTMLElement,
    ...classes: string[]
): void => {
    for (const classname of classes) {
        if (!element.classList.contains(classname)) {
            element.classList.add(classname);
        }
    }
};

export const toggleClass = (
    element: HTMLElement,
    className: string,
    isToggled: boolean
): void => {
    const hasClass = element.classList.contains(className);
    if (isToggled && !hasClass) {
        element.classList.add(className);
    }
    if (!isToggled && hasClass) {
        element.classList.remove(className);
    }
};

export function isAncestor(
    testChild: Node | null,
    testAncestor: Node | null
): boolean {
    while (testChild) {
        if (testChild === testAncestor) {
            return true;
        }
        testChild = testChild.parentNode;
    }

    return false;
}

export function getElementsByTagName(
    tag: string,
    document: ParentNode
): HTMLElement[] {
    return Array.prototype.slice.call(document.querySelectorAll(tag), 0);
}

export interface IFocusTracker extends IDisposable {
    readonly onDidFocus: DockviewEvent<void>;
    readonly onDidBlur: DockviewEvent<void>;
    refreshState?(): void;
}

export function trackFocus(element: HTMLElement): IFocusTracker {
    return new FocusTracker(element);
}

/**
 * Track focus on an element. Ensure tabIndex is set when an HTMLElement is not focusable by default
 */
class FocusTracker extends CompositeDisposable implements IFocusTracker {
    private readonly _onDidFocus = new Emitter<void>();
    public readonly onDidFocus: DockviewEvent<void> = this._onDidFocus.event;

    private readonly _onDidBlur = new Emitter<void>();
    public readonly onDidBlur: DockviewEvent<void> = this._onDidBlur.event;

    private readonly _refreshStateHandler: () => void;

    constructor(element: HTMLElement) {
        super();

        this.addDisposables(this._onDidFocus, this._onDidBlur);

        let hasFocus = isAncestor(
            getActiveElement(element),
            <HTMLElement>element
        );
        let loosingFocus = false;

        const onFocus = () => {
            loosingFocus = false;
            if (!hasFocus) {
                hasFocus = true;
                this._onDidFocus.fire();
            }
        };

        const onBlur = () => {
            if (hasFocus) {
                loosingFocus = true;
                globalThis.setTimeout(() => {
                    if (loosingFocus) {
                        loosingFocus = false;
                        hasFocus = false;
                        this._onDidBlur.fire();
                    }
                }, 0);
            }
        };

        this._refreshStateHandler = () => {
            const currentNodeHasFocus = isAncestor(
                getActiveElement(element),
                <HTMLElement>element
            );
            if (currentNodeHasFocus !== hasFocus) {
                if (hasFocus) {
                    onBlur();
                } else {
                    onFocus();
                }
            }
        };

        this.addDisposables(
            addDisposableListener(element, 'focus', onFocus, true)
        );
        this.addDisposables(
            addDisposableListener(element, 'blur', onBlur, true)
        );
    }

    refreshState(): void {
        this._refreshStateHandler();
    }
}

// quasi: apparently, but not really; seemingly
const QUASI_PREVENT_DEFAULT_KEY = 'dv-quasiPreventDefault';

// mark an event directly for other listeners to check
export function quasiPreventDefault(event: Event): void {
    (event as any)[QUASI_PREVENT_DEFAULT_KEY] = true;
}

// check if this event has been marked
export function quasiDefaultPrevented(event: Event): boolean {
    return (event as any)[QUASI_PREVENT_DEFAULT_KEY];
}

/** Whether the event originated within any of `elements`. Checks the
 *  composed path, so it also holds for elements inside a shadow root, which a
 *  window or document listener sees retargeted to the shadow host. */
export function isEventWithin(
    event: Event,
    elements: readonly Element[]
): boolean {
    const path = event.composedPath?.() ?? [];
    if (path.length > 0) {
        return elements.some((el) => path.includes(el));
    }
    const target = event.target;
    return target instanceof Node && elements.some((el) => el.contains(target));
}

/** Every shadow root between `element` and its document, innermost first. An
 *  element in a component nested inside another component sits in more than
 *  one, and an event is cut at each boundary. */
export function shadowRootsOf(node: Node): ShadowRoot[] {
    const roots: ShadowRoot[] = [];
    let root: Node = node.getRootNode();
    while (isShadowRoot(root)) {
        roots.push(root);
        root = root.host.getRootNode();
    }
    return roots;
}

/**
 * `element` as a listener rooted in `scope`'s tree sees it. A node in a shadow
 * root *below* that tree is retargeted to its host there, repeatedly for
 * nested roots; a node already in the same tree is returned unchanged. Omit
 * `scope` (or pass a node in the document) for the document-level view, which
 * is what a window listener gets.
 *
 * The scope matters: a layer living inside a shadow root must be able to tell
 * its own elements apart, and retargeting everything out to the document would
 * collapse them all onto the one host.
 */
export function retargetInto(element: Element, scope?: Node | null): Element {
    const scopeRoot = scope?.getRootNode();
    let current = element;
    let root: Node = current.getRootNode();
    while (root !== scopeRoot && isShadowRoot(root)) {
        current = root.host;
        root = current.getRootNode();
    }
    return current;
}

export type CspNonceProvider =
    | string
    | ((targetDocument: Document) => string | undefined);

export interface AddStylesOptions {
    nonce?: CspNonceProvider;
}

export function addStyles(
    document: Document,
    styleSheetList: StyleSheetList | readonly CSSStyleSheet[],
    options: AddStylesOptions = {}
) {
    const styleSheets = Array.from(styleSheetList);
    const { nonce } = options;
    const resolvedNonce = typeof nonce === 'function' ? nonce(document) : nonce;

    for (const styleSheet of styleSheets) {
        if (styleSheet.href) {
            const link = document.createElement('link');
            link.href = styleSheet.href;
            link.type = styleSheet.type;
            link.rel = 'stylesheet';
            // `style-src 'nonce-…'` covers external stylesheets too, so a
            // copied <link> needs the nonce just as a generated <style> does.
            if (resolvedNonce) {
                link.setAttribute('nonce', resolvedNonce);
            }
            document.head.appendChild(link);
            // The <link> will load and apply its rules in the target
            // document. Reading cssRules here would duplicate them
            // (and throws for cross-origin sheets).
            continue;
        }

        let cssTexts: string[] = [];

        try {
            if (styleSheet.cssRules) {
                cssTexts = Array.from(styleSheet.cssRules).map(
                    (rule) => rule.cssText
                );
            }
        } catch (err) {
            console.warn(
                'dockview: failed to access stylesheet rules due to security restrictions',
                err
            );
        }

        const fragment = document.createDocumentFragment();
        for (const rule of cssTexts) {
            const style = document.createElement('style');
            if (resolvedNonce) {
                style.setAttribute('nonce', resolvedNonce);
            }
            style.appendChild(document.createTextNode(rule));
            fragment.appendChild(style);
        }
        document.head.appendChild(fragment);
    }
}

export function getDomNodePagePosition(domNode: Element): {
    left: number;
    top: number;
    width: number;
    height: number;
} {
    const { left, top, width, height } = domNode.getBoundingClientRect();
    return {
        left: left + window.scrollX,
        top: top + window.scrollY,
        width: width,
        height: height,
    };
}

/**
 * Check whether an element is in the DOM (including the Shadow DOM)
 * @see https://terodox.tech/how-to-tell-if-an-element-is-in-the-dom-including-the-shadow-dom/
 */
export function isInDocument(element: Element): boolean {
    let currentElement: Element | ParentNode = element;

    while (currentElement?.parentNode) {
        if (currentElement.parentNode === document) {
            return true;
        } else if (currentElement.parentNode instanceof DocumentFragment) {
            // handle shadow DOMs
            currentElement = (currentElement.parentNode as ShadowRoot).host;
        } else {
            currentElement = currentElement.parentNode;
        }
    }

    return false;
}

/** Duck-typed so it holds for a shadow root from another window's realm. */
export function isShadowRoot(
    node: Node | null | undefined
): node is ShadowRoot {
    return (
        !!node &&
        node.nodeType === Node.DOCUMENT_FRAGMENT_NODE &&
        'host' in node &&
        !!(node as ShadowRoot).host
    );
}

/**
 * The document or shadow root to hit-test (`elementFromPoint` /
 * `elementsFromPoint`) against for `node`. Hit-testing on the document stops
 * at a shadow host, so when dockview is mounted in a shadow root it has to go
 * through that root to reach its own elements. Falls back to the owning
 * document (which may be a popout's) for a detached node.
 */
export function getHitTestRoot(node: Node): DocumentOrShadowRoot {
    const root = node.getRootNode();
    if (
        root !== node &&
        typeof (root as Partial<DocumentOrShadowRoot>).elementsFromPoint ===
            'function'
    ) {
        return root as unknown as DocumentOrShadowRoot;
    }
    return node.ownerDocument ?? document;
}

/**
 * The document an event was dispatched in, read from its target: a node's
 * owner document, a window's document, or the document itself. Duck-typed,
 * since `instanceof` fails for targets from another window (a popout).
 */
export function getEventDocument(event: Event): Document | null {
    const target = event.target;
    if (!target) {
        return null;
    }
    const node = target as Partial<Node>;
    if (node.nodeType === Node.DOCUMENT_NODE) {
        return target as Document;
    }
    return node.ownerDocument ?? (target as Partial<Window>).document ?? null;
}

export function addTestId(element: HTMLElement, id: string): void {
    element.dataset.testid = id;
}

/**
 * Should be more efficient than element.querySelectorAll("*") since there
 * is no need to store every element in-memory using this approach
 */
function allTagsNamesInclusiveOfShadowDoms(
    tagNames: string[],
    rootNode: ParentNode
) {
    const iframes: HTMLElement[] = [];

    function findIframesInNode(node: Element) {
        if (node.nodeType === Node.ELEMENT_NODE) {
            if (tagNames.includes(node.tagName)) {
                iframes.push(node as HTMLElement);
            }

            if (node.shadowRoot) {
                findIframesInNode(<any>node.shadowRoot);
            }

            for (const child of node.children) {
                findIframesInNode(child);
            }
        }
    }

    // Document → walk from its root element. Element → walk from itself.
    const startEl =
        rootNode instanceof Document
            ? rootNode.documentElement
            : (rootNode as Element);
    findIframesInNode(startEl);

    return iframes;
}

/**
 * Iframes held by an active `disableIframePointEvents` call, with how many
 * calls hold each one and the value to restore when the last one releases.
 *
 * Drags can overlap (two fingers on two sashes), and they end in the order
 * they started, not the reverse. Snapshotting per call would let the later
 * call restore the `none` the earlier one set, leaving the iframe dead.
 */
const iframeShields = new WeakMap<
    HTMLElement,
    { count: number; original: string }
>();

export function disableIframePointEvents(rootNode: ParentNode = document) {
    const iframes = allTagsNamesInclusiveOfShadowDoms(
        ['IFRAME', 'WEBVIEW'],
        rootNode
    );

    for (const iframe of iframes) {
        const shield = iframeShields.get(iframe);
        if (shield) {
            shield.count++;
        } else {
            iframeShields.set(iframe, {
                count: 1,
                original: iframe.style.pointerEvents,
            });
            iframe.style.pointerEvents = 'none';
        }
    }

    let released = false;

    return {
        release: () => {
            if (released) {
                return;
            }
            released = true;

            for (const iframe of iframes) {
                const shield = iframeShields.get(iframe);
                if (!shield || --shield.count > 0) {
                    continue;
                }
                iframeShields.delete(iframe);
                iframe.style.pointerEvents = shield.original;
            }
            iframes.splice(0, iframes.length); // don't hold onto HTMLElement references longer than required
        },
    };
}

/**
 * Documents held by an active `disableTextSelection` call, with how many calls
 * hold each one. The original style is restored, and the `selectstart`
 * listener removed, only when the last call releases, so overlapping drags
 * that end in the order they started don't leave `user-select: none` behind.
 */
const selectionShields = new WeakMap<
    Document,
    {
        count: number;
        previous: [string, string][];
        onSelectStart: (event: Event) => void;
    }
>();

// Set through `setProperty` so the prefixed form is a plain CSS property
// rather than the deprecated `style.webkitUserSelect` IDL attribute.
const USER_SELECT_PROPERTIES = ['user-select', '-webkit-user-select'];

/**
 * Suppress text selection for the duration of a pointer drag.
 *
 * A pointer drag is just a held button as far as the browser is concerned, so
 * it selects text under the cursor as it travels. HTML5 drag-and-drop is
 * exempt - the browser owns the gesture - which is why this is only needed on
 * the pointer backend.
 *
 * `user-select: none` alone is not enough on WebKit: it starts the selection
 * gesture from a mousedown on a `user-select: none` element unless that
 * element is also natively draggable, then extends it into whatever the
 * pointer crosses. Cancelling `selectstart` refuses that first extension,
 * which ends the gesture for the rest of the drag.
 *
 * An existing selection is left alone: a mousedown on a `user-select: none`
 * element does not clear one natively, and a pointer drag should not either.
 */
export function disableTextSelection(rootNode: ParentNode = document) {
    const doc =
        rootNode instanceof Document ? rootNode : rootNode.ownerDocument;
    const root = doc?.documentElement;

    if (!doc || !root) {
        return { release: () => undefined };
    }

    const existing = selectionShields.get(doc);
    if (existing) {
        existing.count++;
    } else {
        const previous = USER_SELECT_PROPERTIES.map(
            (name): [string, string] => [
                name,
                root.style.getPropertyValue(name),
            ]
        );

        for (const name of USER_SELECT_PROPERTIES) {
            root.style.setProperty(name, 'none');
        }

        const onSelectStart = (event: Event) => event.preventDefault();
        doc.addEventListener('selectstart', onSelectStart);

        selectionShields.set(doc, { count: 1, previous, onSelectStart });
    }

    let released = false;

    return {
        release: () => {
            if (released) {
                return;
            }
            released = true;

            const shield = selectionShields.get(doc);
            if (!shield || --shield.count > 0) {
                return;
            }
            selectionShields.delete(doc);

            doc.removeEventListener('selectstart', shield.onSelectStart);
            for (const [name, value] of shield.previous) {
                if (value) {
                    root.style.setProperty(name, value);
                } else {
                    root.style.removeProperty(name);
                }
            }
        },
    };
}

export function getDockviewTheme(element: HTMLElement): string | undefined {
    function toClassList(element: HTMLElement) {
        const list: string[] = [];

        for (let i = 0; i < element.classList.length; i++) {
            list.push(element.classList.item(i)!);
        }

        return list;
    }

    let theme: string | undefined = undefined;
    let parent: HTMLElement | null = element;

    while (parent !== null) {
        theme = toClassList(parent).find((cls) =>
            cls.startsWith('dockview-theme-')
        );
        if (typeof theme === 'string') {
            break;
        }
        // `parentElement` is null at a shadow boundary, so step out through
        // the host: a theme class set on the web component hosting the dock
        // still has to be found.
        if (parent.parentElement === null) {
            const root = parent.getRootNode();
            parent = isShadowRoot(root) ? (root.host as HTMLElement) : null;
            continue;
        }
        parent = parent.parentElement;
    }

    return theme;
}

export class Classnames {
    private _classNames: string[] = [];

    constructor(private readonly element: HTMLElement) {}

    setClassNames(classNames: string) {
        for (const className of this._classNames) {
            toggleClass(this.element, className, false);
        }

        this._classNames = classNames
            .split(' ')
            .filter((v) => v.trim().length > 0);

        for (const className of this._classNames) {
            toggleClass(this.element, className, true);
        }
    }
}

const DEBOUCE_DELAY = 100;

export function isChildEntirelyVisibleWithinParent(
    child: HTMLElement,
    parent: HTMLElement
): boolean {
    const childPosition = getDomNodePagePosition(child);
    const parentPosition = getDomNodePagePosition(parent);

    // Check horizontal visibility
    if (childPosition.left < parentPosition.left) {
        return false;
    }

    if (
        childPosition.left + childPosition.width >
        parentPosition.left + parentPosition.width
    ) {
        return false;
    }

    // Check vertical visibility
    if (childPosition.top < parentPosition.top) {
        return false;
    }

    if (
        childPosition.top + childPosition.height >
        parentPosition.top + parentPosition.height
    ) {
        return false;
    }

    return true;
}

export function onDidWindowMoveEnd(window: Window): Emitter<void> {
    const emitter = new Emitter<void>();

    let previousScreenX = window.screenX;
    let previousScreenY = window.screenY;

    let timeout: any;
    let rafHandle = 0;
    let stopped = false;

    const checkMovement = () => {
        if (stopped || window.closed) {
            return;
        }

        const currentScreenX = window.screenX;
        const currentScreenY = window.screenY;

        if (
            currentScreenX !== previousScreenX ||
            currentScreenY !== previousScreenY
        ) {
            clearTimeout(timeout);
            timeout = setTimeout(() => {
                emitter.fire();
            }, DEBOUCE_DELAY);

            previousScreenX = currentScreenX;
            previousScreenY = currentScreenY;
        }

        rafHandle = requestAnimationFrame(checkMovement);
    };

    checkMovement();

    // The rAF loop above polls `screenX`/`screenY` every frame. Stop it — and
    // the pending debounce — when the emitter is disposed, so re-docking a
    // popout whose window is reused (or tearing down the component) doesn't
    // leave the poll running forever.
    const disposeEmitter = emitter.dispose.bind(emitter);
    emitter.dispose = () => {
        if (!stopped) {
            stopped = true;
            cancelAnimationFrame(rafHandle);
            clearTimeout(timeout);
        }
        disposeEmitter();
    };

    return emitter;
}

export function onDidWindowResizeEnd(element: Window, cb: () => void) {
    let resizeTimeout: any;

    const disposable = new CompositeDisposable(
        addDisposableListener(element, 'resize', () => {
            clearTimeout(resizeTimeout);
            resizeTimeout = setTimeout(() => {
                cb();
            }, DEBOUCE_DELAY);
        }),
        // Cancel a pending callback so it cannot fire after a popout window
        // is closed and its `window` reference is gone.
        Disposable.from(() => clearTimeout(resizeTimeout))
    );

    return disposable;
}

export function shiftAbsoluteElementIntoView(
    element: HTMLElement,
    root: HTMLElement,
    options?: { buffer?: number }
) {
    const buffer = options?.buffer ?? 10;
    const rect = element.getBoundingClientRect();
    const rootRect = root.getBoundingClientRect();

    let translateX = 0;
    let translateY = 0;

    const left = rect.left - rootRect.left;
    const top = rect.top - rootRect.top;
    const bottom = rect.bottom - rootRect.bottom;
    const right = rect.right - rootRect.right;

    // Check horizontal overflow
    if (left < buffer) {
        translateX = buffer - left;
    } else if (right > buffer) {
        translateX = -buffer - right;
    }

    // Check vertical overflow
    if (top < buffer) {
        translateY = buffer - top;
    } else if (bottom > buffer) {
        translateY = -bottom - buffer;
    }

    // Apply the translation if needed
    if (translateX !== 0 || translateY !== 0) {
        element.style.transform = `translate(${translateX}px, ${translateY}px)`;
    }
}

export function findRelativeZIndexParent(el: HTMLElement): HTMLElement | null {
    let tmp: HTMLElement | null = el;

    while (tmp && (tmp.style.zIndex === 'auto' || tmp.style.zIndex === '')) {
        tmp = tmp.parentElement;
    }

    return tmp;
}

/** Whether `doc`'s window is showing: not minimised or in a background tab. */
export function isDocumentVisible(doc: Document): boolean {
    return doc.visibilityState !== 'hidden';
}

/** Calls `cb` with {@link isDocumentVisible} each time `doc` reports a change. */
export function onDidDocumentVisibilityChange(
    doc: Document,
    cb: (isVisible: boolean) => void
): IDisposable {
    return addDisposableListener(doc, 'visibilitychange', () =>
        cb(isDocumentVisible(doc))
    );
}

/**
 * Whether `target` is inside an interactive control (a button, link or form
 * field) nested in `container`'s content, rather than on `container` itself.
 * A control that wraps all of `container`'s content stands for `container`,
 * so a click on it is not a nested control's.
 */
export function isNestedControl(
    target: EventTarget | null,
    container: Element
): boolean {
    if (!(target instanceof Element) || !container.contains(target)) {
        return false;
    }
    const control = target.closest(
        // The last is the default tab's close control, which has no role.
        'button, a[href], input, select, textarea, [role="button"], .dv-default-tab-action'
    );
    if (!control || control === container || !container.contains(control)) {
        return false;
    }
    // Climb to the content root (`container`'s child): any wrapper on the way
    // that holds another element or non-blank text makes it nested. Comments
    // don't count: frameworks leave them as anchors (Vue `v-if`, Angular `@if`).
    let node = control;
    while (node.parentElement && node.parentElement !== container) {
        const parent: Element = node.parentElement;
        const child = node;
        const hasSibling = Array.from(parent.childNodes).some(
            (sibling) =>
                sibling !== child &&
                (sibling.nodeType === Node.ELEMENT_NODE ||
                    (sibling.nodeType === Node.TEXT_NODE &&
                        !!sibling.textContent?.trim()))
        );
        if (hasSibling) {
            return true;
        }
        node = parent;
    }
    return false;
}

/**
 * Detects a touch or pen double tap from `pointerdown`s, where `dblclick` is
 * not reliable (mobile Safari). A mouse double-click comes through
 * `dblclick`, so mouse presses are ignored.
 */
export class DoubleTapTracker {
    /** Two taps at most this many ms apart make a double tap. */
    static readonly TIME = 300;
    /** Two taps at most this many px apart make a double tap. */
    static readonly DISTANCE = 10;

    private last:
        | { target: EventTarget; time: number; x: number; y: number }
        | undefined;

    /**
     * Records a `pointerdown` on `target`.
     *
     * @returns whether it is the second tap of a double tap on `target`
     */
    tap(target: EventTarget, event: PointerEvent): boolean {
        if (event.pointerType !== 'touch' && event.pointerType !== 'pen') {
            return false;
        }

        const tap = {
            target,
            time: performance.now(),
            x: event.clientX,
            y: event.clientY,
        };
        const last = this.last;

        if (
            last?.target === target &&
            tap.time - last.time <= DoubleTapTracker.TIME &&
            Math.hypot(tap.x - last.x, tap.y - last.y) <=
                DoubleTapTracker.DISTANCE
        ) {
            this.last = undefined;
            return true;
        }

        this.last = tap;
        return false;
    }

    /**
     * Forgets the last tap, so the next one starts afresh; given a
     * `target`, only a tap on it.
     */
    reset(target?: EventTarget): void {
        if (target === undefined || this.last?.target === target) {
            this.last = undefined;
        }
    }
}

/** Whether the user has requested reduced motion: the JS counterpart to the
 *  `prefers-reduced-motion` media query, for animations driven in script. */
export function prefersReducedMotion(doc: Document = document): boolean {
    const mq = doc.defaultView?.matchMedia?.(
        '(prefers-reduced-motion: reduce)'
    );
    return !!mq?.matches;
}

/** The first opaque computed background colour walking up from `element` (the
 *  element itself, then its ancestors). Use to give a floating/overlapping
 *  surface a non-see-through backdrop derived from the live DOM. Returns `''`
 *  when nothing opaque is found (let the stylesheet decide). */
export function resolveOpaqueBackground(element: HTMLElement): string {
    const win = element.ownerDocument.defaultView;
    if (!win) {
        return '';
    }
    let el: HTMLElement | null = element;
    while (el) {
        const bg = win.getComputedStyle(el).backgroundColor;
        // Skip `transparent` and any fully-transparent colour. A computed
        // `rgba(…, 0)` (e.g. `rgba(255,255,255,0)`) is see-through regardless of
        // its RGB, so it isn't an opaque backdrop.
        if (bg && bg !== 'transparent' && !/,\s*0\)\s*$/.test(bg)) {
            return bg;
        }
        el = el.parentElement;
    }
    return '';
}

/** The focused element as seen from `node`'s own tree. Unlike
 *  `document.activeElement`, which is the shadow host when focus is inside a
 *  shadow root, this reaches into the root `node` lives in (and a popout's
 *  own document), while a web component nested inside that tree still
 *  resolves to its host there. */
export function getActiveElement(node: Node): Element | null {
    const root = node.getRootNode() as Node & Partial<DocumentOrShadowRoot>;
    // Every document keeps its `activeElement` while blurred, so a popout in
    // the background would still name a focused element and race the window
    // that really has focus — enough for `FocusTracker.refreshState` to fire
    // a spurious focus and hand it the active group.
    const doc =
        root.nodeType === Node.DOCUMENT_NODE
            ? (root as Document)
            : node.ownerDocument;
    if (doc && typeof doc.hasFocus === 'function' && !doc.hasFocus()) {
        return null;
    }
    return root.activeElement ?? null;
}

/**
 * Whether nothing holds focus in `root` or, for a shadow root, in the document
 * around it. A document whose focused element was removed or hidden reports its
 * `body`.
 */
export function isFocusLost(root: Document | ShadowRoot): boolean {
    const doc = isShadowRoot(root) ? root.ownerDocument : root;
    const isNone = (element: Element | null) =>
        !element || element === doc.body;
    return isNone(root.activeElement) && isNone(doc.activeElement);
}

/**
 * Focus `element` without scrolling to it, first making it focusable by script
 * if it isn't focusable at all.
 */
export function focusElement(element: HTMLElement): void {
    if (element.tabIndex < 0 && !element.hasAttribute('tabindex')) {
        element.tabIndex = -1;
    }
    element.focus({ preventScroll: true });
}

/** Where to append a floating element (e.g. a drag ghost) for `node`: its
 *  shadow root when it lives in one, so styles scoped there still apply,
 *  otherwise the body of its own document (which may be a popout's). */
export function getOverlayParent(node: Node): ParentNode {
    const root = node.getRootNode();
    if (isShadowRoot(root)) {
        return root;
    }
    return (node.ownerDocument ?? document).body;
}

/**
 * Whether an event target is an element. Not `instanceof`: an element created
 * in a popout window belongs to that window's classes.
 */
export function isElement(target: EventTarget | null): target is HTMLElement {
    return (target as Partial<Node> | null)?.nodeType === Node.ELEMENT_NODE;
}

/** Input types that take no typed text, so their keys stay free for the dock. */
const NON_TEXT_INPUT_TYPES = new Set([
    'button',
    'checkbox',
    'color',
    'file',
    'hidden',
    'image',
    'radio',
    'range',
    'reset',
    'submit',
]);

/**
 * Whether a key event comes from a field that takes typed text: a text-like
 * `input`, a `textarea`, a `select` or a contenteditable region. Reads the
 * innermost node of the composed path, so a field inside a shadow root in
 * panel content counts too. Must be called during dispatch.
 */
export function isEditableEvent(e: Event): boolean {
    const origin = (e.composedPath?.()[0] ?? e.target) as Element | null;
    if (!origin || typeof origin.closest !== 'function') {
        return false;
    }
    // Tag names rather than `instanceof`: a popout's nodes come from another
    // window's constructors.
    switch (origin.tagName) {
        case 'INPUT':
            return !NON_TEXT_INPUT_TYPES.has((origin as HTMLInputElement).type);
        case 'TEXTAREA':
        case 'SELECT':
            return true;
    }
    const host = origin.closest('[contenteditable]');
    return !!host && host.getAttribute('contenteditable') !== 'false';
}
