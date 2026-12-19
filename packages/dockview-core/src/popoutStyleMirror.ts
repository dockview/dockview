import { CspNonceProvider, isShadowRoot } from './dom';
import { IDisposable } from './lifecycle';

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

function isSourceElement(node: Node): node is SourceElement {
    return (
        node.nodeType === Node.ELEMENT_NODE &&
        (isCssStyle(node as Element) || isStylesheetLink(node as Element))
    );
}

const WATCHED_ATTRIBUTES = ['rel', 'href', 'media', 'disabled', 'type'];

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
 * Keeps the stylesheets of the main document, and of the shadow roots the
 * dock sits under, mirrored into every attached popout document. Observes
 * only while at least one is attached.
 *
 * Mirrored per *source element*, not per `CSSStyleSheet`: a `<style>` whose
 * text changes gets a new sheet object, and a `<link>` still loading has no
 * sheet at all, so neither can key the map.
 *
 * - `<link rel~=stylesheet>` → a `<link>` copy (href, media, disabled,
 *   crossorigin, referrerpolicy, title, rel). Never reads `cssRules`, so
 *   cross-origin sheets work and the rules aren't duplicated.
 * - `<style>` → one `<style>` copy holding the serialized `cssRules`, so rules
 *   added with `insertRule` before the copy is made are included; `media` and
 *   `disabled` are carried over.
 * - constructed sheets (`adoptedStyleSheets`) → one `<style>` per root.
 *
 * Seen by the observer: elements added/removed in `<head>`, as direct
 * children of `<body>` or of a style shadow root; text edits of a tracked
 * `<style>`; `type` and `media` changes of a `<style>`;
 * `href`/`media`/`rel`/`disabled` changes of a `<link>`. Not seen,
 * left to {@link refresh}: `insertRule`/`deleteRule`, `sheet.disabled`,
 * `adoptedStyleSheets` changes.
 */
export class PopoutStyleMirror implements IDisposable {
    private readonly _targets = new Set<Target>();
    private _observer: MutationObserver | undefined;
    private _observed = new WeakSet<Node>();
    /** Elements this mirror created, never treated as sources. */
    private readonly _ownCopies = new WeakSet<Node>();
    /** Sources whose spec must be recomputed at the next sync. */
    private readonly _dirty = new Set<SourceKey>();
    private readonly _specs = new Map<SourceKey, CopySpec>();
    private readonly _adoptedKeys = new Map<StyleRoot, AdoptedKey>();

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
            // output; test mocks hand back the main document as the popout's.
            return { dispose: () => {} };
        }
        const { nonce } = this.options;
        const target: Target = {
            doc,
            nonce: typeof nonce === 'function' ? nonce(doc) : nonce,
            copies: new Map(),
        };
        if (this._targets.size === 0) {
            // Nothing was observed while detached: recompute everything.
            this._specs.clear();
            this._dirty.clear();
            this.startObserving();
        }
        this._targets.add(target);
        this.syncTarget(target, this.collect());

        return {
            dispose: () => {
                if (!this._targets.delete(target)) {
                    return;
                }
                if (this._targets.size === 0) {
                    this.stopObserving();
                }
            },
        };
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
                if (!isSourceElement(el) || this._ownCopies.has(el)) {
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
                text: serializeRules(key.adopted.adoptedStyleSheets ?? []),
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
            for (const name of [
                'media',
                'type',
                'title',
                'crossorigin',
                'referrerpolicy',
                'integrity',
            ]) {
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
            // Keep copies in source order: the cascade depends on it.
            if (previous) {
                if (previous.nextSibling !== el) {
                    previous.after(el);
                }
            } else if (!el.isConnected) {
                doc.head.appendChild(el);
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
        if (entry && entry.spec.tag === 'style' && spec.tag === 'style') {
            // Update in place: keeps position, no flash.
            this.applySpec(entry.el, spec, target);
            entry.spec = spec;
            return entry.el;
        }
        entry?.el.remove();
        const el = target.doc.createElement(spec.tag);
        this._ownCopies.add(el);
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
    }

    private startObserving(): void {
        if (typeof MutationObserver === 'undefined') {
            return;
        }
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

    /** Marks style elements a childList record touches; true if any. */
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
            if (isSourceElement(node) && !this._ownCopies.has(node)) {
                this._dirty.add(node);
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
        // e.g. a preload <link> switching rel to stylesheet
        return record.type === 'attributes';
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
        if (!observer || this._observed.has(el)) {
            return;
        }
        this._observed.add(el);
        if (el.parentNode === document.head) {
            return; // covered by the <head> subtree observation
        }
        observer.observe(el, {
            childList: true,
            subtree: true,
            characterData: true,
            attributes: true,
            attributeFilter: WATCHED_ATTRIBUTES,
        });
    }

    private stopObserving(): void {
        this._observer?.disconnect();
        this._observer = undefined;
        // A fresh observer must re-register every element.
        this._observed = new WeakSet();
    }
}
