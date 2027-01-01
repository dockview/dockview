import { fromPartial } from '@total-typescript/shoehorn';
import { DockviewComponent } from '../../dockview/dockviewComponent';
import type { IContentRenderer } from '../../dockview/types';

class TestPanel implements IContentRenderer {
    element = document.createElement('div');
    init(): void {
        // noop
    }
    layout(): void {
        // noop
    }
    dispose(): void {
        // noop
    }
}

const POPOUT_URL = new URL('/popout.html', globalThis.location.href).href;

/** A fresh document that has finished loading the popout url. */
function popoutDocument(): Document {
    const doc = document.implementation.createHTMLDocument('popout');
    return new Proxy(doc, {
        get: (target, prop) => {
            if (prop === 'readyState') {
                return 'complete';
            }
            if (prop === 'URL') {
                return POPOUT_URL;
            }
            const value = Reflect.get(target, prop, target);
            return typeof value === 'function' ? value.bind(target) : value;
        },
        set: (target, prop, value) => Reflect.set(target, prop, value, target),
    });
}

function mockPopoutWindow(doc: Document): Window {
    return fromPartial<Window>({
        addEventListener: (type: string, listener: () => void) => {
            if (type === 'load') {
                listener();
            }
        },
        removeEventListener: () => undefined,
        document: doc,
        closed: false,
        close: () => undefined,
        moveTo: () => undefined,
        resizeTo: () => undefined,
        screenX: 0,
        screenY: 0,
        innerWidth: 500,
        innerHeight: 400,
    });
}

/** Lets the style observer's callback run. */
const flushObserver = () => new Promise((resolve) => setTimeout(resolve, 0));

/** The CSS text of every `<style>` in a document's `<head>`. */
function styleTexts(doc: Document): string[] {
    return Array.from(doc.head.querySelectorAll('style')).map(
        (el) => el.textContent ?? ''
    );
}

describe('disablePopoutStyleSync', () => {
    const originalOpen = window.open;
    let docs: Document[];
    let sources: HTMLStyleElement[];

    function addSourceStyle(css: string): void {
        const style = document.createElement('style');
        style.textContent = css;
        document.head.appendChild(style);
        sources.push(style);
    }

    function createComponent(disablePopoutStyleSync?: boolean) {
        const dockview = new DockviewComponent(document.createElement('div'), {
            createComponent: () => new TestPanel(),
            disablePopoutStyleSync,
        });
        dockview.layout(1000, 800);
        return dockview;
    }

    async function openPopout(dockview: DockviewComponent, id: string) {
        const panel = dockview.addPanel({ id, component: 'default' });
        await dockview.addPopoutGroup(panel);
        return docs[docs.length - 1];
    }

    beforeEach(() => {
        docs = [];
        sources = [];
        window.open = jest.fn(() => {
            const doc = popoutDocument();
            docs.push(doc);
            return mockPopoutWindow(doc);
        }) as typeof window.open;
        addSourceStyle('.early { color: red; }');
    });

    afterEach(() => {
        window.open = originalOpen;
        for (const style of sources) {
            style.remove();
        }
    });

    test('by default, page styles are copied and later ones follow', async () => {
        const dockview = createComponent();
        const doc = await openPopout(dockview, 'p1');
        expect(styleTexts(doc).join('\n')).toContain('.early');

        addSourceStyle('.late { color: blue; }');
        await flushObserver();
        expect(styleTexts(doc).join('\n')).toContain('.late');
        dockview.dispose();
    });

    test('when set, nothing is copied on open or afterwards', async () => {
        const dockview = createComponent(true);
        const doc = await openPopout(dockview, 'p1');
        expect(styleTexts(doc)).toEqual([]);

        addSourceStyle('.late { color: blue; }');
        await flushObserver();
        dockview.refreshPopoutStyles();
        expect(styleTexts(doc)).toEqual([]);
        expect(doc.head.querySelectorAll('link')).toHaveLength(0);
        dockview.dispose();
    });

    test('a change applies to the next popout; open ones keep their behaviour', async () => {
        const dockview = createComponent();
        const synced = await openPopout(dockview, 'p1');

        dockview.updateOptions({ disablePopoutStyleSync: true });
        const unsynced = await openPopout(dockview, 'p2');
        expect(styleTexts(unsynced)).toEqual([]);

        addSourceStyle('.late { color: blue; }');
        await flushObserver();
        expect(styleTexts(synced).join('\n')).toContain('.late');
        expect(styleTexts(unsynced)).toEqual([]);

        dockview.updateOptions({ disablePopoutStyleSync: false });
        const resynced = await openPopout(dockview, 'p3');
        expect(styleTexts(resynced).join('\n')).toContain('.late');
        dockview.dispose();
    });
});
