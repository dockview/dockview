import type { IDisposable } from '../lifecycle';
import {
    bindDocumentListeners,
    bindShadowRootListeners,
    type DocumentListenerSpec,
    eventOrigin,
} from '../shadowDom';

/**
 * Minimal stand-in for the accessibility host that `bindDocumentListeners`
 * needs: a `rootElement` (whose `ownerDocument` is the main document),
 * `getPopoutWindows()` and `onDidChangePopouts()`. Emitting a change re-runs
 * every subscribed sync callback, mirroring popouts opening/closing.
 */
class FakeHost {
    readonly rootElement: HTMLElement;
    popouts: Window[] = [];
    private readonly listeners = new Set<() => void>();

    constructor(rootElement: HTMLElement = document.createElement('div')) {
        this.rootElement = rootElement;
    }

    getPopoutWindows(): Window[] {
        return this.popouts;
    }

    onDidChangePopouts(listener: () => void): IDisposable {
        this.listeners.add(listener);
        return { dispose: () => this.listeners.delete(listener) };
    }

    /** Number of live popout subscriptions (0 once disposed). */
    get subscriptionCount(): number {
        return this.listeners.size;
    }

    emitChange(): void {
        for (const l of Array.from(this.listeners)) {
            l();
        }
    }
}

/** Create a fresh jsdom `Document` and wrap it as a fake popout `Window`. */
function makePopoutWindow(): { win: Window; doc: Document } {
    const doc = document.implementation.createHTMLDocument('popout');
    const win = { document: doc } as unknown as Window;
    return { win, doc };
}

function makeSpecs(): DocumentListenerSpec[] {
    return [
        { type: 'keydown', handler: jest.fn(), capture: true },
        { type: 'keyup', handler: jest.fn(), capture: false },
    ];
}

describe('shadowDom helpers', () => {
    let shadowHost: HTMLElement;
    let shadow: ShadowRoot;

    const keydownAtDocument = (
        from: Element,
        anchor: Node
    ): { target: EventTarget | null; origin: EventTarget | null } => {
        const seen = {
            target: null as EventTarget | null,
            origin: null as EventTarget | null,
        };
        const listener = (e: Event): void => {
            seen.target = e.target;
            seen.origin = eventOrigin(e, anchor);
        };
        document.addEventListener('keydown', listener, true);
        from.dispatchEvent(
            new KeyboardEvent('keydown', { bubbles: true, composed: true })
        );
        document.removeEventListener('keydown', listener, true);
        return seen;
    };

    beforeEach(() => {
        shadowHost = document.createElement('div');
        document.body.appendChild(shadowHost);
        shadow = shadowHost.attachShadow({ mode: 'open' });
    });

    afterEach(() => {
        shadowHost.remove();
    });

    test('eventOrigin resolves a retargeted event to the node in the anchor tree', () => {
        const anchor = document.createElement('div');
        const button = document.createElement('button');
        anchor.appendChild(button);
        shadow.appendChild(anchor);

        const seen = keydownAtDocument(button, anchor);
        expect(seen.target).toBe(shadowHost); // retargeted at the document
        expect(seen.origin).toBe(button);
    });

    test('eventOrigin keeps a shadow root nested under the anchor retargeted', () => {
        const anchor = document.createElement('div');
        const inner = document.createElement('div');
        anchor.appendChild(inner);
        shadow.appendChild(anchor);
        const innerButton = document.createElement('button');
        inner.attachShadow({ mode: 'open' }).appendChild(innerButton);

        // The anchor's tree only sees the nested host, as with a plain target.
        expect(keydownAtDocument(innerButton, anchor).origin).toBe(inner);
    });

    test('eventOrigin falls back to the target outside dispatch', () => {
        const e = new Event('keydown');
        expect(eventOrigin(e, document.body)).toBe(e.target);
    });

    describe('bindShadowRootListeners', () => {
        test('sees focus moves within the root that the document misses', () => {
            const a = document.createElement('button');
            const b = document.createElement('button');
            shadow.append(a, b);
            const onRoot = jest.fn();
            const onDoc = jest.fn();
            const sub = bindShadowRootListeners(
                () => a,
                [{ type: 'focusin', handler: onRoot, capture: true }]
            );
            document.addEventListener('focusin', onDoc, true);

            a.focus(); // entering from outside: both see it
            b.focus(); // intra-root: only the root sees it

            document.removeEventListener('focusin', onDoc, true);
            expect(onDoc).toHaveBeenCalledTimes(1);
            expect(onRoot).toHaveBeenCalledTimes(2);

            sub.dispose();
            a.focus();
            expect(onRoot).toHaveBeenCalledTimes(2);
        });

        test('binds nothing in the light DOM and rebinds on sync', () => {
            const anchor = document.createElement('div');
            document.body.appendChild(anchor);
            const button = document.createElement('button');
            anchor.appendChild(button);
            const handler = jest.fn();
            const sub = bindShadowRootListeners(
                () => anchor,
                [{ type: 'focusin', handler, capture: true }]
            );

            shadow.appendChild(anchor);
            button.focus();
            expect(handler).not.toHaveBeenCalled(); // not yet synced

            sub.sync();
            button.blur();
            button.focus();
            expect(handler).toHaveBeenCalledTimes(1);

            sub.dispose();
        });
    });
});

describe('bindDocumentListeners', () => {
    let mainDoc: Document;

    beforeEach(() => {
        mainDoc = document.body.ownerDocument;
    });

    test('attaches every spec to the main document on bind', () => {
        const host = new FakeHost(document.body);
        const specs = makeSpecs();
        const add = jest.spyOn(mainDoc, 'addEventListener');

        const disposable = bindDocumentListeners(host, specs);

        expect(add).toHaveBeenCalledWith('keydown', specs[0].handler, true);
        expect(add).toHaveBeenCalledWith('keyup', specs[1].handler, false);

        add.mockRestore();
        disposable.dispose();
    });

    test('attaches listeners to a popout document added via sync', () => {
        const host = new FakeHost(document.body);
        const specs = makeSpecs();
        const disposable = bindDocumentListeners(host, specs);

        const { win, doc } = makePopoutWindow();
        const add = jest.spyOn(doc, 'addEventListener');

        host.popouts = [win];
        host.emitChange();

        expect(add).toHaveBeenCalledTimes(specs.length);
        expect(add).toHaveBeenCalledWith('keydown', specs[0].handler, true);
        expect(add).toHaveBeenCalledWith('keyup', specs[1].handler, false);

        disposable.dispose();
    });

    test('detaches listeners when a popout document is removed', () => {
        const host = new FakeHost(document.body);
        const specs = makeSpecs();
        const disposable = bindDocumentListeners(host, specs);

        const { win, doc } = makePopoutWindow();
        host.popouts = [win];
        host.emitChange();

        const remove = jest.spyOn(doc, 'removeEventListener');

        // popout closed
        host.popouts = [];
        host.emitChange();

        expect(remove).toHaveBeenCalledTimes(specs.length);
        expect(remove).toHaveBeenCalledWith('keydown', specs[0].handler, true);
        expect(remove).toHaveBeenCalledWith('keyup', specs[1].handler, false);

        disposable.dispose();
    });

    test('is idempotent: an unchanged popout set does not re-add listeners', () => {
        const host = new FakeHost(document.body);
        const specs = makeSpecs();
        const disposable = bindDocumentListeners(host, specs);

        const { win, doc } = makePopoutWindow();
        host.popouts = [win];
        host.emitChange();

        const add = jest.spyOn(doc, 'addEventListener');
        // fire more sync events without changing the popout set
        host.emitChange();
        host.emitChange();

        expect(add).not.toHaveBeenCalled();

        disposable.dispose();
    });

    test('skips a popout that shares the main document (no double listeners)', () => {
        const host = new FakeHost(document.body);
        const specs = makeSpecs();
        const disposable = bindDocumentListeners(host, specs);

        const add = jest.spyOn(mainDoc, 'addEventListener');
        // a popout window that reuses the jsdom main document
        const sharedWin = { document: mainDoc } as unknown as Window;
        host.popouts = [sharedWin];
        host.emitChange();

        expect(add).not.toHaveBeenCalled();

        add.mockRestore();
        disposable.dispose();
    });

    test('dispose removes every listener and unsubscribes from popout changes', () => {
        const host = new FakeHost(document.body);
        const specs = makeSpecs();
        const disposable = bindDocumentListeners(host, specs);

        const { win: winA, doc: docA } = makePopoutWindow();
        const { win: winB, doc: docB } = makePopoutWindow();
        host.popouts = [winA, winB];
        host.emitChange();

        const removeMain = jest.spyOn(mainDoc, 'removeEventListener');
        const removeA = jest.spyOn(docA, 'removeEventListener');
        const removeB = jest.spyOn(docB, 'removeEventListener');

        expect(host.subscriptionCount).toBe(1);
        disposable.dispose();

        expect(host.subscriptionCount).toBe(0);
        expect(removeMain).toHaveBeenCalledTimes(specs.length);
        expect(removeA).toHaveBeenCalledTimes(specs.length);
        expect(removeB).toHaveBeenCalledTimes(specs.length);

        removeMain.mockRestore();
    });

    test('keeps unchanged popouts attached while adding a new one', () => {
        const host = new FakeHost(document.body);
        const specs = makeSpecs();
        const disposable = bindDocumentListeners(host, specs);

        const { win: winA, doc: docA } = makePopoutWindow();
        host.popouts = [winA];
        host.emitChange();

        const addA = jest.spyOn(docA, 'addEventListener');
        const { win: winB, doc: docB } = makePopoutWindow();
        const addB = jest.spyOn(docB, 'addEventListener');

        host.popouts = [winA, winB];
        host.emitChange();

        // existing popout untouched, new popout attached
        expect(addA).not.toHaveBeenCalled();
        expect(addB).toHaveBeenCalledTimes(specs.length);

        disposable.dispose();
    });
});
