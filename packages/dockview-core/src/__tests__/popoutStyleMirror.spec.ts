import { DockviewComponent } from '../dockview/dockviewComponent';
import { PopoutStyleMirror } from '../popoutStyleMirror';

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

function addStyle(css: string, parent: Node = document.head, media?: string) {
    const el = document.createElement('style');
    if (media) el.setAttribute('media', media);
    el.textContent = css;
    parent.appendChild(el);
    return el;
}

function addLink(href: string, parent: Node = document.head) {
    const el = document.createElement('link');
    el.rel = 'stylesheet';
    el.href = href;
    parent.appendChild(el);
    return el;
}

function copies(doc: Document) {
    return Array.from(doc.head.querySelectorAll('style, link')).map((el) =>
        el.localName === 'link'
            ? `link:${(el as HTMLLinkElement).getAttribute('href')}`
            : `style:${el.textContent}`
    );
}

const newDoc = () => document.implementation.createHTMLDocument('popout');

function sheetOf(style: HTMLStyleElement): CSSStyleSheet {
    if (!style.sheet) {
        throw new Error('no sheet');
    }
    return style.sheet;
}

/** Stands in for `adoptedStyleSheets`, which jsdom doesn't implement. */
function adopt(root: Document | ShadowRoot, sheets: Partial<CSSStyleSheet>[]) {
    Object.defineProperty(root, 'adoptedStyleSheets', {
        get: () => sheets,
        configurable: true,
    });
    return () => {
        delete (root as { adoptedStyleSheets?: unknown }).adoptedStyleSheets;
    };
}

const rules = (...texts: string[]) =>
    texts.map((cssText) => ({ cssText })) as unknown as CSSRuleList;

describe('PopoutStyleMirror', () => {
    let mirror: PopoutStyleMirror;

    afterEach(() => {
        mirror?.dispose();
        document.head.innerHTML = '';
        document.body.innerHTML = '';
    });

    test('copies existing styles and links in document order, with media and nonce', () => {
        addStyle('.a { color: red; }');
        addLink('http://localhost/a.css'); // never loads in jsdom: no sheet
        addStyle('.p { color: blue; }', document.head, 'print');
        mirror = new PopoutStyleMirror({ nonce: 'n0' });
        const doc = newDoc();
        mirror.attach(doc);

        expect(copies(doc)).toEqual([
            'style:.a {color: red;}',
            'link:http://localhost/a.css',
            'style:.p {color: blue;}',
        ]);
        const els = Array.from(doc.head.querySelectorAll('style, link'));
        expect(els.map((e) => e.getAttribute('nonce'))).toEqual([
            'n0',
            'n0',
            'n0',
        ]);
        expect(els[2].getAttribute('media')).toBe('print');
    });

    test('a <style> with a non-CSS type is not copied', async () => {
        const css = addStyle('.css {}');
        css.setAttribute('type', 'Text/CSS');
        const less = addStyle('@w: 1px; .less { width: @w; }');
        less.setAttribute('type', 'text/less');
        mirror = new PopoutStyleMirror();
        const doc = newDoc();
        mirror.attach(doc);
        expect(copies(doc)).toEqual(['style:.css {}']);

        css.setAttribute('type', 'text/plain');
        await tick();
        expect(copies(doc)).toEqual([]);
        less.removeAttribute('type');
        await tick();
        expect(copies(doc)).toHaveLength(1);
    });

    test('a style added after attach is mirrored; removal removes the copy', async () => {
        mirror = new PopoutStyleMirror();
        const doc = newDoc();
        mirror.attach(doc);
        const late = addStyle('.late { color: red; }');
        await tick();
        expect(copies(doc)).toEqual(['style:.late {color: red;}']);
        late.remove();
        await tick();
        expect(copies(doc)).toEqual([]);
    });

    test('edited <style> text updates the same copy element in place', async () => {
        const style = addStyle('.a { color: red; }');
        mirror = new PopoutStyleMirror();
        const doc = newDoc();
        mirror.attach(doc);
        const copy = doc.head.firstElementChild;
        style.textContent = '.a { color: blue; }';
        await tick();
        expect(copies(doc)).toEqual(['style:.a {color: blue;}']);
        expect(doc.head.firstElementChild).toBe(copy);
        (style.firstChild as Text).data = '.a { color: green; }';
        await tick();
        expect(copies(doc)).toEqual(['style:.a {color: green;}']);
    });

    test('insertRule is invisible to the observer; refresh() picks it up', async () => {
        const style = addStyle('.a { color: red; }');
        mirror = new PopoutStyleMirror();
        const doc = newDoc();
        mirror.attach(doc);
        sheetOf(style).insertRule('.b { color: blue; }', 1);
        await tick();
        expect(copies(doc)).toEqual(['style:.a {color: red;}']);
        mirror.refresh();
        expect(copies(doc)).toEqual([
            'style:.a {color: red;}\n.b {color: blue;}',
        ]);
    });

    test('a style inserted before an existing one keeps cascade order', async () => {
        const second = addStyle('.second {}');
        mirror = new PopoutStyleMirror();
        const doc = newDoc();
        mirror.attach(doc);
        const first = document.createElement('style');
        first.textContent = '.first {}';
        document.head.insertBefore(first, second);
        await tick();
        expect(copies(doc)).toEqual(['style:.first {}', 'style:.second {}']);
    });

    test('copies are appended after the popout page’s own head content', () => {
        addStyle('.a {}');
        mirror = new PopoutStyleMirror();
        const doc = newDoc();
        const own = doc.createElement('style');
        own.textContent = '.own {}';
        doc.head.appendChild(own);
        mirror.attach(doc);
        expect(copies(doc)).toEqual(['style:.own {}', 'style:.a {}']);
    });

    test('a link added after attach, and a preload link switched to stylesheet', async () => {
        mirror = new PopoutStyleMirror();
        const doc = newDoc();
        mirror.attach(doc);
        addLink('http://localhost/late.css');
        const preload = document.createElement('link');
        preload.rel = 'preload';
        preload.href = 'http://localhost/pre.css';
        document.head.appendChild(preload);
        await tick();
        expect(copies(doc)).toEqual(['link:http://localhost/late.css']);
        preload.rel = 'stylesheet';
        await tick();
        expect(copies(doc)).toEqual([
            'link:http://localhost/late.css',
            'link:http://localhost/pre.css',
        ]);
    });

    test('replacing or adding the first source leaves the other link copies in place', async () => {
        const first = addLink('/a.css');
        addLink('/b.css');
        mirror = new PopoutStyleMirror();
        const doc = newDoc();
        mirror.attach(doc);
        const removed: string[] = [];
        const observer = new MutationObserver((records) => {
            for (const record of records) {
                for (const node of Array.from(record.removedNodes)) {
                    removed.push((node as Element).getAttribute('href') ?? '');
                }
            }
        });
        observer.observe(doc.head, { childList: true });

        first.href = '/a2.css';
        await tick();
        document.head.prepend(document.createElement('style'));
        await tick();
        observer.disconnect();

        expect(copies(doc)).toEqual([
            'style:',
            `link:${new URL('/a2.css', document.baseURI).href}`,
            `link:${new URL('/b.css', document.baseURI).href}`,
        ]);
        expect(removed).toEqual([new URL('/a.css', document.baseURI).href]);
    });

    test('changing a link href replaces its copy', async () => {
        const link = addLink('http://localhost/v1.css');
        mirror = new PopoutStyleMirror();
        const doc = newDoc();
        mirror.attach(doc);
        link.href = 'http://localhost/v2.css';
        await tick();
        expect(copies(doc)).toEqual(['link:http://localhost/v2.css']);
    });

    test('several popouts all follow; a detached one stops; last detach stops observing', async () => {
        mirror = new PopoutStyleMirror({ nonce: (d) => d.title });
        const a = newDoc();
        a.title = 'na';
        const b = newDoc();
        b.title = 'nb';
        const da = mirror.attach(a);
        const db = mirror.attach(b);
        expect(mirror.isObserving).toBe(true);
        addStyle('.x {}');
        await tick();
        expect(copies(a)).toEqual(['style:.x {}']);
        expect(copies(b)).toEqual(['style:.x {}']);
        expect(a.head.querySelector('style')?.getAttribute('nonce')).toBe('na');
        expect(b.head.querySelector('style')?.getAttribute('nonce')).toBe('nb');
        da.dispose();
        addStyle('.y {}');
        await tick();
        expect(copies(a)).toEqual(['style:.x {}']);
        expect(copies(b)).toEqual(['style:.x {}', 'style:.y {}']);
        db.dispose();
        expect(mirror.isObserving).toBe(false);
    });

    test('re-attaching after all detached resyncs from scratch', async () => {
        const s = addStyle('.a {}');
        mirror = new PopoutStyleMirror();
        mirror.attach(newDoc()).dispose();
        s.textContent = '.b {}'; // unobserved change
        await tick();
        const doc = newDoc();
        mirror.attach(doc);
        expect(copies(doc)).toEqual(['style:.b {}']);
    });

    test('styles in a shadow root the dock sits in: added and removed', async () => {
        const host = document.createElement('div');
        document.body.appendChild(host);
        const root = host.attachShadow({ mode: 'open' });
        const dock = document.createElement('div');
        root.appendChild(dock);
        addStyle('.doc {}');
        mirror = new PopoutStyleMirror({ styleRoot: () => dock.getRootNode() });
        const doc = newDoc();
        mirror.attach(doc);
        const shadowStyle = addStyle('.shadow {}', root);
        await tick();
        expect(copies(doc)).toEqual(['style:.doc {}', 'style:.shadow {}']);
        shadowStyle.textContent = '.shadow2 {}';
        await tick();
        expect(copies(doc)).toEqual(['style:.doc {}', 'style:.shadow2 {}']);
        shadowStyle.remove();
        await tick();
        expect(copies(doc)).toEqual(['style:.doc {}']);
    });

    test('dock DOM churn inside the shadow root / body does not trigger syncs', async () => {
        const host = document.createElement('div');
        document.body.appendChild(host);
        const root = host.attachShadow({ mode: 'open' });
        const dock = document.createElement('div');
        root.appendChild(dock);
        mirror = new PopoutStyleMirror({ styleRoot: () => dock.getRootNode() });
        mirror.attach(newDoc());
        const spy = jest.spyOn(mirror as unknown as { flush(): void }, 'flush');
        for (let i = 0; i < 50; i++) {
            const tab = document.createElement('div');
            tab.textContent = `tab ${i}`;
            dock.appendChild(tab);
            host.appendChild(document.createElement('span'));
        }
        await tick();
        expect(spy).not.toHaveBeenCalled();
    });

    test('a <style> nested deep in <body> is copied at attach and followed from then on', async () => {
        const wrapper = document.createElement('div');
        document.body.appendChild(wrapper);
        const deep = addStyle('.deep {}', wrapper);
        mirror = new PopoutStyleMirror();
        const doc = newDoc();
        mirror.attach(doc);
        expect(copies(doc)).toEqual(['style:.deep {}']);
        // tracked once seen, so its text edits are observed
        deep.textContent = '.deep2 {}';
        await tick();
        expect(copies(doc)).toEqual(['style:.deep2 {}']);
        // and so is its parent, so a sibling added there is too
        addStyle('.deep3 {}', wrapper);
        await tick();
        expect(copies(doc)).toEqual(['style:.deep2 {}', 'style:.deep3 {}']);
        // a new style in an element nothing tracks waits for the next sync
        const other = document.createElement('div');
        document.body.appendChild(other);
        const inner = document.createElement('div');
        other.appendChild(inner);
        await tick();
        addStyle('.deep4 {}', inner);
        await tick();
        expect(copies(doc)).toHaveLength(2);
        mirror.refresh();
        expect(copies(doc)).toHaveLength(3);
    });

    test('removing a nested <style>, or a wrapper around one, removes its copy', async () => {
        const outer = document.createElement('div');
        const inner = document.createElement('div');
        outer.appendChild(inner);
        document.body.appendChild(outer);
        const first = addStyle('.first {}', inner);
        addStyle('.second {}', inner);
        mirror = new PopoutStyleMirror();
        const doc = newDoc();
        mirror.attach(doc);
        expect(copies(doc)).toHaveLength(2);

        first.remove();
        await tick();
        expect(copies(doc)).toEqual(['style:.second {}']);

        outer.remove();
        await tick();
        expect(copies(doc)).toEqual([]);
    });

    test('a favicon swap in <head> does not trigger a sync', async () => {
        const icon = document.createElement('link');
        icon.rel = 'icon';
        icon.href = '/a.png';
        document.head.appendChild(icon);
        mirror = new PopoutStyleMirror();
        mirror.attach(newDoc());
        const spy = jest.spyOn(mirror as unknown as { flush(): void }, 'flush');

        icon.href = '/b.png';
        await tick();
        expect(spy).not.toHaveBeenCalled();
    });

    test('adoptedStyleSheets are copied at attach and re-read by refresh()', () => {
        const sheets: Partial<CSSStyleSheet>[] = [
            { cssRules: rules('.ad1 {}') },
        ];
        const restore = adopt(document, sheets);
        try {
            mirror = new PopoutStyleMirror();
            const doc = newDoc();
            mirror.attach(doc);
            expect(copies(doc)).toEqual(['style:.ad1 {}']);
            sheets.push({ cssRules: rules('.ad2 {}') });
            mirror.refresh();
            expect(copies(doc)).toEqual(['style:.ad1 {}\n.ad2 {}']);
        } finally {
            restore();
        }
    });

    test('a constructed sheet keeps its media and is left out while disabled', () => {
        const sheet = { cssRules: rules('.off {}'), disabled: true };
        const restore = adopt(document, [
            sheet,
            {
                cssRules: rules('.print {}'),
                media: { mediaText: 'print' } as MediaList,
            },
        ]);
        try {
            mirror = new PopoutStyleMirror();
            const doc = newDoc();
            mirror.attach(doc);
            expect(copies(doc)).toEqual(['style:@media print {\n.print {}\n}']);
            sheet.disabled = false;
            mirror.refresh();
            expect(copies(doc)).toEqual([
                'style:.off {}\n@media print {\n.print {}\n}',
            ]);
        } finally {
            restore();
        }
    });

    test('a style moved from <head> into <body> is still followed', async () => {
        const style = addStyle('.a {}');
        mirror = new PopoutStyleMirror();
        const doc = newDoc();
        mirror.attach(doc);
        document.body.appendChild(style);
        await tick();
        style.textContent = '.b {}';
        await tick();
        expect(copies(doc)).toEqual(['style:.b {}']);
    });

    test('a document that cannot be written to is not kept', () => {
        addStyle('.a {}');
        mirror = new PopoutStyleMirror();
        const doc = newDoc();
        doc.head.remove();
        expect(() => mirror.attach(doc)).toThrow();
        expect(mirror.isObserving).toBe(false);
    });

    test('a sheet whose rules cannot be read is skipped with a warning', () => {
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => {
            // silence
        });
        const blocked = {
            get cssRules(): CSSRuleList {
                throw new Error('SecurityError');
            },
        } as Partial<CSSStyleSheet>;
        const restore = adopt(document, [
            blocked,
            { cssRules: rules('.ok {}') },
        ]);
        try {
            mirror = new PopoutStyleMirror();
            const doc = newDoc();
            mirror.attach(doc);
            expect(copies(doc)).toEqual(['style:.ok {}']);
            expect(warn).toHaveBeenCalledWith(
                'dockview: failed to access stylesheet rules due to security restrictions',
                expect.any(Error)
            );
        } finally {
            restore();
            warn.mockRestore();
        }
    });

    test('no nonce attribute without a nonce option', () => {
        addStyle('.a {}');
        addLink('http://localhost/a.css');
        mirror = new PopoutStyleMirror();
        const doc = newDoc();
        mirror.attach(doc);
        const els = Array.from(doc.head.querySelectorAll('style, link'));
        expect(els).toHaveLength(2);
        expect(els.every((el) => !el.hasAttribute('nonce'))).toBe(true);
    });

    test('a link copy is left alone by refresh() when nothing changed', () => {
        addLink('http://localhost/a.css');
        mirror = new PopoutStyleMirror();
        const doc = newDoc();
        mirror.attach(doc);
        const copy = doc.head.querySelector('link');
        mirror.refresh();
        expect(doc.head.querySelector('link')).toBe(copy);
    });

    test('a link media change is followed', async () => {
        const link = addLink('http://localhost/a.css');
        mirror = new PopoutStyleMirror();
        const doc = newDoc();
        mirror.attach(doc);
        link.media = 'print';
        await tick();
        expect(doc.head.querySelector('link')?.getAttribute('media')).toBe(
            'print'
        );
    });

    test('dispose() stops observing and leaves the copies', async () => {
        addStyle('.a {}');
        mirror = new PopoutStyleMirror();
        const doc = newDoc();
        mirror.attach(doc);
        mirror.dispose();
        expect(mirror.isObserving).toBe(false);
        addStyle('.b {}');
        await tick();
        expect(copies(doc)).toEqual(['style:.a {}']);
    });

    test('a disabled <style> sheet stays disabled in the popout', () => {
        const style = addStyle('.a {}');
        sheetOf(style).disabled = true;
        mirror = new PopoutStyleMirror();
        // a createHTMLDocument document builds no sheets in jsdom; an iframe's does
        const iframe = document.createElement('iframe');
        document.body.appendChild(iframe);
        const doc = iframe.contentDocument;
        if (!doc) {
            throw new Error('no iframe document');
        }
        mirror.attach(doc);
        const copy = doc.head.querySelector('style') as HTMLStyleElement;
        expect(copy.sheet).toBeTruthy();
        expect(copy.sheet?.disabled).toBe(true);
        sheetOf(style).disabled = false;
        mirror.refresh();
        expect(copy.sheet?.disabled).toBe(false);
    });
});

describe('refreshPopoutStyles', () => {
    test('is a no-op without popouts', () => {
        const dockview = new DockviewComponent(document.createElement('div'), {
            createComponent: () => ({
                element: document.createElement('div'),
                init: () => {
                    // nothing to initialise
                },
            }),
        });
        expect(() => dockview.api.refreshPopoutStyles()).not.toThrow();
        dockview.dispose();
    });
});

describe('PopoutStyleMirror feedback guards', () => {
    test('attaching the main document itself is a no-op', async () => {
        const s = document.createElement('style');
        s.textContent = '.a {}';
        document.head.appendChild(s);
        const mirror = new PopoutStyleMirror();
        mirror.attach(document);
        document.head.appendChild(document.createElement('style'));
        await tick();
        expect(document.head.querySelectorAll('style')).toHaveLength(2);
        mirror.dispose();
        document.head.innerHTML = '';
    });
});
