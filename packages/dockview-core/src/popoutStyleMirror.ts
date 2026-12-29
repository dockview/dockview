import { CspNonceProvider, isShadowRoot } from './dom';
import { Disposable, IDisposable } from './lifecycle';

export interface PopoutStyleMirrorOptions {
    /** The dock's root node, read on every sync; shadow roots are walked out. */
    styleRoot?: () => Node;
    nonce?: CspNonceProvider;
}

type StyleRoot = Document | ShadowRoot;
type SourceElement = HTMLStyleElement | HTMLLinkElement;
/** Key for the constructed sheets of one root. */
interface AdoptedKey {
    readonly adopted: StyleRoot;
}
type SourceKey = SourceElement | AdoptedKey;

interface CopySpec {
    readonly tag: 'style' | 'link';
    readonly attributes: ReadonlyArray<readonly [string, string]>;
    readonly text?: string;
    readonly disabled: boolean;
}

interface Target {
    readonly doc: Document;
    readonly nonce: string | undefined;
    readonly copies: Map<SourceKey, { el: HTMLElement; spec: CopySpec }>;
}

const STYLE_SELECTOR = 'style, link[rel]';
/** The `<link>` attributes a copy takes as they are, beside `rel` and `href`. */
const COPIED_LINK_ATTRIBUTES = [
    'media',
    'type',
    'title',
    'crossorigin',
    'referrerpolicy',
    'integrity',
];
const WATCHED_ATTRIBUTES = [
    'rel',
    'href',
    'disabled',
    ...COPIED_LINK_ATTRIBUTES,
];

function isStylesheetLink(el: Element): el is HTMLLinkElement {
    return (
        el.localName === 'link' &&
        (el.getAttribute('rel') ?? '')
            .toLowerCase()
            .split(/\s+/)
            .includes('stylesheet')
    );
}

/** A `<style>` is CSS only without a `type`, or with `text/css`. */
function isCssStyle(el: Element): el is HTMLStyleElement {
    if (el.localName !== 'style') {
        return false;
    }
    const type = el.getAttribute('type')?.trim().toLowerCase();
    return !type || type === 'text/css';
}

/** Whether `node` holds a source element below it. */
function containsSource(node: Node): boolean {
    return (
        node.nodeType === Node.ELEMENT_NODE &&
        Array.from((node as Element).querySelectorAll(STYLE_SELECTOR)).some(
            isSourceElement
        )
    );
}

function isSourceElement(node: Node): node is SourceElement {
    return (
        node.nodeType === Node.ELEMENT_NODE &&
        (isCssStyle(node as Element) || isStylesheetLink(node as Element))
    );
}

function serializeRules(sheets: readonly CSSStyleSheet[]): string {
    const out: string[] = [];
    for (const sheet of sheets) {
        try {
            for (const rule of Array.from(sheet.cssRules ?? [])) {
                out.push(rule.cssText);
            }
        } catch (err) {
            console.warn(
                'dockview: failed to access stylesheet rules due to security restrictions',
                err
            );
        }
    }
    return out.join('\n');
}

/**
 * The rules of the constructed sheets that apply. They share one `<style>`,
 * so each one's `media` and disabled state is expressed in the text.
 */
function serializeAdopted(sheets: readonly CSSStyleSheet[]): string {
    return sheets
        .filter((sheet) => !sheet.disabled)
        .map((sheet) => {
            const text = serializeRules([sheet]);
            const media = sheet.media?.mediaText;
            return text && media ? `@media ${media} {\n${text}\n}` : text;
        })
        .filter((text) => text !== '')
        .join('\n');
}

function specEquals(a: CopySpec, b: CopySpec): boolean {
    return (
        a.tag === b.tag &&
        a.text === b.text &&
        a.disabled === b.disabled &&
        a.attributes.length === b.attributes.length &&
        a.attributes.every(
            ([k, v], i) => b.attributes[i][0] === k && b.attributes[i][1] === v
        )
    );
}

/**
 * Mirrors the stylesheets of the main document, and of the shadow roots the
 * dock sits under, into every attached popout document. Observes only while
 * at least one is attached.
 *
 * Copies are keyed by source element, not by `CSSStyleSheet`: a `<style>`
 * whose text changes gets a new sheet, and a `<link>` still loading has none.
 *
 * - `<link rel~=stylesheet>` gets a `<link>` copy. Its `cssRules` are never
 *   read, so cross-origin sheets work and rules aren't duplicated.
 * - `<style>` gets a `<style>` copy holding its serialized `cssRules`, so
 *   earlier `insertRule` calls are included.
 * - constructed sheets (`adoptedStyleSheets`) get one `<style>` per root.
 *
 * The observer sees elements added or removed in `<head>`, as direct
 * children of `<body>` or a shadow root, or under the parent of a tracked
 * element; text edits of a tracked `<style>`; and changes to the watched
 * attributes. `insertRule`/`deleteRule`, `sheet.disabled` and
 * `adoptedStyleSheets` changes need {@link refresh}.
 */
export class PopoutStyleMirror implements IDisposable {
    private readonly _targets = new Set<Target>();
    private _observer: MutationObserver | undefined;
    private _observed = new WeakSet<Node>();
    /** Sources whose spec must be recomputed at the next sync. */
    private readonly _dirty = new Set<SourceKey>();
    private readonly _specs = new Map<SourceKey, CopySpec>();
    private readonly _adoptedKeys = new WeakMap<StyleRoot, AdoptedKey>();

    constructor(private readonly options: PopoutStyleMirrorOptions = {}) {}

    get isObserving(): boolean {
        return this._observer !== undefined;
    }

    /**
     * Copy every current stylesheet into `doc` and keep it in step until the
     * returned disposable runs.
     */
    attach(doc: Document): IDisposable {
        if (doc === document) {
            // Copying the page into itself would feed the observer its own
            // copies.
            return Disposable.NONE;
        }
        const { nonce } = this.options;
        const target: Target = {
            doc,
            nonce: typeof nonce === 'function' ? nonce(doc) : nonce,
            copies: new Map(),
        };
        if (this._targets.size === 0) {
            this.startObserving();
        }
        this._targets.add(target);
        const attachment = Disposable.from(() => {
            if (this._targets.delete(target) && this._targets.size === 0) {
                this.stopObserving();
            }
        });
        try {
            this.syncTarget(target, this.collect());
        } catch (err) {
            // the caller never gets the disposable, so detach here
            attachment.dispose();
            throw err;
        }
        return attachment;
    }

    /**
     * Re-read every source, `cssRules` included, and update the copies that
     * differ. For `insertRule`, `sheet.disabled` and `adoptedStyleSheets`
     * changes, which no DOM mutation reports.
     */
    refresh(): void {
        if (this._targets.size === 0) {
            return;
        }
        this._specs.clear();
        this.flush();
    }

    dispose(): void {
        this._targets.clear();
        this.stopObserving();
    }

    private roots(): StyleRoot[] {
        const roots: StyleRoot[] = [document];
        for (
            let root = this.options.styleRoot?.();
            isShadowRoot(root);
            root = root.host.getRootNode()
        ) {
            roots.push(root);
        }
        return roots;
    }

    private adoptedKey(root: StyleRoot): AdoptedKey {
        let key = this._adoptedKeys.get(root);
        if (!key) {
            key = { adopted: root };
            this._adoptedKeys.set(root, key);
        }
        return key;
    }

    /** Every source in cascade order, with its spec. */
    private collect(): Array<[SourceKey, CopySpec]> {
        const result: Array<[SourceKey, CopySpec]> = [];
        for (const root of this.roots()) {
            if (isShadowRoot(root) && !this._observed.has(root)) {
                // a root the dock moved under since observing started
                this._observed.add(root);
                this._observer?.observe(root, { childList: true });
            }
            for (const el of Array.from(
                root.querySelectorAll<SourceElement>(STYLE_SELECTOR)
            )) {
                if (!isSourceElement(el)) {
                    continue;
                }
                this.observeElement(el);
                result.push([el, this.specOf(el)]);
            }
            const adopted = root.adoptedStyleSheets ?? [];
            if (adopted.length > 0) {
                const key = this.adoptedKey(root);
                result.push([key, this.specOf(key)]);
            }
        }
        return result;
    }

    private specOf(key: SourceKey): CopySpec {
        let spec = this._dirty.has(key) ? undefined : this._specs.get(key);
        if (!spec) {
            spec = this.computeSpec(key);
            this._specs.set(key, spec);
            this._dirty.delete(key);
        }
        return spec;
    }

    private computeSpec(key: SourceKey): CopySpec {
        if ('adopted' in key) {
            return {
                tag: 'style',
                attributes: [],
                text: serializeAdopted(key.adopted.adoptedStyleSheets ?? []),
                disabled: false,
            };
        }
        if (key.localName === 'link') {
            const link = key as HTMLLinkElement;
            const attributes: Array<[string, string]> = [
                ['rel', link.getAttribute('rel') ?? 'stylesheet'],
                // resolved against the main document, as `href` reads
                ['href', link.href],
            ];
            for (const name of COPIED_LINK_ATTRIBUTES) {
                const value = link.getAttribute(name);
                if (value !== null) {
                    attributes.push([name, value]);
                }
            }
            return {
                tag: 'link',
                attributes,
                disabled: link.disabled || !!link.sheet?.disabled,
            };
        }
        const style = key as HTMLStyleElement;
        const attributes: Array<[string, string]> = [];
        const media = style.getAttribute('media');
        if (media !== null) {
            attributes.push(['media', media]);
        }
        return {
            tag: 'style',
            attributes,
            text: style.sheet
                ? serializeRules([style.sheet])
                : (style.textContent ?? ''),
            disabled: !!style.sheet?.disabled,
        };
    }

    private syncTarget(
        target: Target,
        sources: Array<[SourceKey, CopySpec]>
    ): void {
        const { doc, copies } = target;
        const live = new Set<SourceKey>();
        let previous: HTMLElement | undefined;

        for (const [key, spec] of sources) {
            live.add(key);
            const el = this.copyFor(target, key, spec);
            // Keep copies in source order: the cascade depends on it. A copy
            // already in place stays put, since moving a <link> reloads it.
            if (previous) {
                if (previous.nextSibling !== el) {
                    previous.after(el);
                }
            } else if (!el.isConnected) {
                const firstCopy = sources
                    .map(([source]) => copies.get(source)?.el)
                    .find((copy) => copy?.isConnected);
                if (firstCopy) {
                    firstCopy.before(el);
                } else {
                    doc.head.appendChild(el);
                }
            }
            this.applyDisabled(el, spec);
            previous = el;
        }

        for (const [key, entry] of copies) {
            if (!live.has(key)) {
                entry.el.remove();
                copies.delete(key);
            }
        }
    }

    /** The target's up-to-date copy of `key`, created or replaced as needed. */
    private copyFor(
        target: Target,
        key: SourceKey,
        spec: CopySpec
    ): HTMLElement {
        const entry = target.copies.get(key);
        if (entry && specEquals(entry.spec, spec)) {
            return entry.el;
        }
        if (entry?.spec.tag === 'style' && spec.tag === 'style') {
            // Update in place: keeps position, no flash.
            this.applySpec(entry.el, spec, target);
            entry.spec = spec;
            return entry.el;
        }
        entry?.el.remove();
        const el = target.doc.createElement(spec.tag);
        target.copies.set(key, { el, spec });
        this.applySpec(el, spec, target);
        return el;
    }

    private applySpec(el: HTMLElement, spec: CopySpec, target: Target): void {
        for (const attr of Array.from(el.attributes)) {
            el.removeAttribute(attr.name);
        }
        for (const [name, value] of spec.attributes) {
            el.setAttribute(name, value);
        }
        if (target.nonce) {
            el.setAttribute('nonce', target.nonce);
        }
        if (spec.tag === 'style') {
            el.textContent = spec.text ?? '';
        }
    }

    private applyDisabled(el: HTMLElement, spec: CopySpec): void {
        if (spec.tag === 'link') {
            (el as HTMLLinkElement).disabled = spec.disabled;
        }
        const sheet = (el as HTMLStyleElement | HTMLLinkElement).sheet;
        if (sheet && sheet.disabled !== spec.disabled) {
            sheet.disabled = spec.disabled;
        }
    }

    private flush(): void {
        const sources = this.collect();
        const live = new Set(sources.map(([key]) => key));
        for (const key of this._specs.keys()) {
            if (!live.has(key)) {
                this._specs.delete(key);
                this._dirty.delete(key);
            }
        }
        for (const target of this._targets) {
            this.syncTarget(target, sources);
        }
        // collect() recomputed every live source; what is left is gone
        this._dirty.clear();
    }

    private startObserving(): void {
        this._observer = new MutationObserver((records) => {
            let relevant = false;
            for (const record of records) {
                const marked =
                    record.type === 'childList'
                        ? this.markChildList(record)
                        : this.markChange(record);
                relevant = marked || relevant;
            }
            if (relevant) {
                this.flush();
            }
        });
        this.observeContainers();
    }

    /**
     * Marks style elements a childList record touches, or that were added
     * or removed inside another element; true if any.
     */
    private markChildList(record: MutationRecord): boolean {
        const container = record.target;
        if (isSourceElement(container)) {
            this._dirty.add(container);
            return true;
        }
        let relevant = false;
        for (const node of [
            ...Array.from(record.addedNodes),
            ...Array.from(record.removedNodes),
        ]) {
            if (isSourceElement(node)) {
                this._dirty.add(node);
                relevant = true;
            } else if (containsSource(node)) {
                relevant = true;
            }
        }
        return relevant;
    }

    /**
     * Marks the style element behind a characterData or attribute record
     * (text inside a `<style>`, or a `<link>` attribute); true if it matters.
     */
    private markChange(record: MutationRecord): boolean {
        let el: Node | null = record.target;
        while (el && !isSourceElement(el)) {
            el = el.parentNode;
        }
        if (el) {
            this._dirty.add(el);
            return true;
        }
        // an element that stopped being a source (a <link> whose rel or a
        // <style> whose type changed): only one already copied matters, not
        // a favicon swap or the like
        if (this._specs.has(record.target as SourceElement)) {
            this._dirty.add(record.target as SourceElement);
            return true;
        }
        return false;
    }

    private observeContainers(): void {
        const observer = this._observer;
        if (!observer) {
            return;
        }
        // <head> is small: watch it all, including link rel/href switches.
        observer.observe(document.head, {
            childList: true,
            subtree: true,
            characterData: true,
            attributes: true,
            attributeFilter: WATCHED_ATTRIBUTES,
        });
        // <body> and shadow roots hold the whole app/dock: only direct
        // children, plus each style element found there (observeElement).
        observer.observe(document.body, { childList: true });
        // shadow roots are registered by collect(), which walks them anyway
    }

    private observeElement(el: SourceElement): void {
        const observer = this._observer;
        if (!observer || el.parentNode === document.head) {
            return; // <head> is observed as a whole
        }
        if (!this._observed.has(el)) {
            this._observed.add(el);
            observer.observe(el, {
                childList: true,
                subtree: true,
                characterData: true,
                attributes: true,
                attributeFilter: WATCHED_ATTRIBUTES,
            });
        }
        // Its ancestors up to <body> or the shadow root, so that removing
        // it, or a wrapper around it, is seen. Walked on every sync, since
        // the element or a wrapper may have moved.
        for (
            let node = el.parentNode;
            node && node !== document.body && !isShadowRoot(node);
            node = node.parentNode
        ) {
            if (!this._observed.has(node)) {
                this._observed.add(node);
                observer.observe(node, { childList: true });
            }
        }
    }

    private stopObserving(): void {
        this._observer?.disconnect();
        this._observer = undefined;
        // A fresh observer must re-register every element, and nothing is
        // observed while detached, so every spec is recomputed on attach.
        this._observed = new WeakSet();
        this._specs.clear();
        this._dirty.clear();
    }
}
