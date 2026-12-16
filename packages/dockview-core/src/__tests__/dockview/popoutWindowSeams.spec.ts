import { fromPartial } from '@total-typescript/shoehorn';
import { DockviewComponent } from '../../dockview/dockviewComponent';
import { IContentRenderer } from '../../dockview/types';
import { PopoutWindowOpenRequest } from '../../popoutWindow';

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

/**
 * The jsdom document, reporting `readyState: 'loading'`: a window whose
 * navigation is still in flight, so the pipeline must wait for `load`.
 */
function loadingDocument(): Document {
    return new Proxy(document, {
        get: (target, prop) => {
            if (prop === 'readyState') {
                return 'loading';
            }
            const value = Reflect.get(target, prop, target);
            return typeof value === 'function' ? value.bind(target) : value;
        },
        set: (target, prop, value) => Reflect.set(target, prop, value, target),
    });
}

/** Where jsdom's default popout url resolves to. */
const POPOUT_URL = new URL('/popout.html', globalThis.location.href).href;

/**
 * A fresh document reporting `readyState: 'complete'` at `url`: a window that
 * has finished loading that page.
 */
function loadedDocumentAt(url: string): Document {
    const doc = document.implementation.createHTMLDocument('popout');
    return new Proxy(doc, {
        get: (target, prop) => {
            if (prop === 'readyState') {
                return 'complete';
            }
            if (prop === 'URL') {
                return url;
            }
            const value = Reflect.get(target, prop, target);
            return typeof value === 'function' ? value.bind(target) : value;
        },
        set: (target, prop, value) => Reflect.set(target, prop, value, target),
    });
}

type MockPopoutWindow = Window & {
    /**
     * Replace the document, as a finished navigation does. A navigation away
     * from a loaded page gives the browsing context a new Window object, so
     * listeners added to the old one are dropped and never see its `load`;
     * only a fresh window's first navigation from about:blank
     * (`fromInitialBlank`) keeps them and fires `load` on them.
     */
    navigate(doc: Document, options?: { fromInitialBlank?: boolean }): void;
};

/**
 * Minimal popout window mock: fires `load` on registration (the popout
 * pipeline resolves inside the load handler) and honours `close()` →
 * `beforeunload` so teardown mirrors a real window. `loaded` hands over a
 * document that has already finished loading the popout url, as a pre-opened
 * window would; `document` hands over a specific one.
 */
function mockPopoutWindow(
    init: { autoLoad?: boolean; loaded?: boolean; document?: Document } = {}
): MockPopoutWindow {
    const listeners: Record<string, (() => void)[]> = {};
    const win = fromPartial<MockPopoutWindow>({
        addEventListener: (type: string, listener: () => void) => {
            (listeners[type] ??= []).push(listener);
            if (type === 'load' && init.autoLoad !== false) {
                listener();
            }
        },
        removeEventListener: () => undefined,
        document:
            init.document ??
            (init.loaded ? loadedDocumentAt(POPOUT_URL) : loadingDocument()),
        closed: false,
        close: jest.fn(() => {
            listeners['beforeunload']?.forEach((f) => f());
        }),
        moveTo: () => undefined,
        resizeTo: () => undefined,
        screenX: 0,
        screenY: 0,
        innerWidth: 500,
        innerHeight: 400,
        navigate: (doc: Document, options = {}) => {
            listeners['beforeunload']?.forEach((f) => f());
            if (!options.fromInitialBlank) {
                for (const type of Object.keys(listeners)) {
                    delete listeners[type];
                }
            }
            (win as { document: Document }).document = doc;
            listeners['load']?.forEach((f) => f());
        },
    });
    return win;
}

function parseFeatures(features: string): Record<string, string> {
    return Object.fromEntries(
        features.split(',').map((entry) => entry.split('=') as [string, string])
    );
}

describe('popout window seams', () => {
    const originalOpen = window.open;
    let openSpy: jest.Mock;

    function createComponent(extra: Record<string, unknown> = {}) {
        const container = document.createElement('div');
        const dockview = new DockviewComponent(container, {
            createComponent: () => new TestPanel(),
            ...extra,
        } as never);
        dockview.layout(1000, 800);
        return dockview;
    }

    beforeEach(() => {
        openSpy = jest.fn(() => mockPopoutWindow());
        window.open = openSpy as typeof window.open;
    });

    afterEach(() => {
        window.open = originalOpen;
        // A failed or timed-out test never reaches its own mockRestore();
        // restore here so its console spy can't skew later tests' counts.
        jest.restoreAllMocks();
    });

    describe('extraWindowFeatures', () => {
        test('appends entries to the features string; booleans as 1/0', async () => {
            const dockview = createComponent();
            const panel = dockview.addPanel({ id: 'p1', component: 'default' });
            await dockview.addPopoutGroup(panel, {
                extraWindowFeatures: {
                    dockviewPopout: true,
                    frame: false,
                    tag: 'main',
                },
            });

            const features = parseFeatures(openSpy.mock.calls[0][2]);
            expect(features).toMatchObject({
                dockviewPopout: '1',
                frame: '0',
                tag: 'main',
            });
            dockview.dispose();
        });

        test('absent: the features string is unchanged', async () => {
            const dockview = createComponent();
            const panel = dockview.addPanel({ id: 'p1', component: 'default' });
            await dockview.addPopoutGroup(panel);

            expect(
                Object.keys(parseFeatures(openSpy.mock.calls[0][2]))
            ).toEqual(['top', 'left', 'width', 'height']);
            dockview.dispose();
        });
    });

    describe('popoutWindowFactory', () => {
        test('factory supplies the window; window.open is never called', async () => {
            const requests: PopoutWindowOpenRequest[] = [];
            const dockview = createComponent({
                popoutWindowFactory: (request: PopoutWindowOpenRequest) => {
                    requests.push(request);
                    return mockPopoutWindow();
                },
            });

            const panel = dockview.addPanel({ id: 'p1', component: 'default' });
            await expect(dockview.addPopoutGroup(panel)).resolves.toBe(true);

            expect(openSpy).not.toHaveBeenCalled();
            expect(panel.api.location.type).toBe('popout');
            expect(dockview.getPopouts()).toHaveLength(1);

            expect(requests).toHaveLength(1);
            const request = requests[0];
            expect(request.id).toContain(dockview.id);
            // resolved absolute, so a factory forwarding the request to
            // another process gets a usable URL
            expect(request.url).toBe(`${window.location.origin}/popout.html`);
            // jsdom rects are 0x0 at 0,0 → the request box and features agree
            expect(request.box).toEqual({
                top: 0,
                left: 0,
                width: 0,
                height: 0,
            });
            expect(parseFeatures(request.features)).toMatchObject({
                top: '0',
                left: '0',
                width: '0',
                height: '0',
            });
            dockview.dispose();
        });

        test('async factory: the popout waits for the promised window', async () => {
            const dockview = createComponent({
                popoutWindowFactory: () =>
                    new Promise((resolve) =>
                        setTimeout(() => resolve(mockPopoutWindow()), 0)
                    ),
            });

            const panel = dockview.addPanel({ id: 'p1', component: 'default' });
            await expect(dockview.addPopoutGroup(panel)).resolves.toBe(true);
            expect(openSpy).not.toHaveBeenCalled();
            expect(panel.api.location.type).toBe('popout');
            dockview.dispose();
        });

        test('factory returning null runs the blocked-popout recovery', async () => {
            // the recovery path logs its usual popup-blocked diagnostic
            const consoleError = jest
                .spyOn(console, 'error')
                .mockImplementation(() => undefined);
            const dockview = createComponent({
                popoutWindowFactory: () => null,
            });
            const failures = jest.fn();
            dockview.onDidOpenPopoutWindowFail(failures);

            const panel = dockview.addPanel({ id: 'p1', component: 'default' });
            await expect(dockview.addPopoutGroup(panel)).resolves.toBe(false);

            expect(failures).toHaveBeenCalledTimes(1);
            expect(panel.api.location.type).toBe('grid');
            expect(dockview.getPopouts()).toHaveLength(0);
            dockview.dispose();
            consoleError.mockRestore();
        });

        test('a throwing factory runs the blocked-popout recovery', async () => {
            const consoleError = jest
                .spyOn(console, 'error')
                .mockImplementation(() => undefined);
            const dockview = createComponent({
                popoutWindowFactory: () => {
                    throw new Error('ipc down');
                },
            });
            const failures = jest.fn();
            dockview.onDidOpenPopoutWindowFail(failures);

            const panel = dockview.addPanel({ id: 'p1', component: 'default' });
            await expect(dockview.addPopoutGroup(panel)).resolves.toBe(false);

            expect(failures).toHaveBeenCalledTimes(1);
            expect(failures.mock.calls[0][0]).toMatchObject({
                reason: 'blocked',
                error: expect.any(Error),
            });
            expect(panel.api.location.type).toBe('grid');
            dockview.dispose();
            consoleError.mockRestore();
        });

        test('a pre-opened, already-loaded window works: no hang waiting for load', async () => {
            // load never re-fires on an already-loaded window; the pipeline
            // must attach immediately instead of waiting forever.
            const dockview = createComponent({
                popoutWindowFactory: () =>
                    mockPopoutWindow({ autoLoad: false, loaded: true }),
            });

            const panel = dockview.addPanel({ id: 'p1', component: 'default' });
            await expect(dockview.addPopoutGroup(panel)).resolves.toBe(true);
            expect(panel.api.location.type).toBe('popout');
            dockview.dispose();
        });

        test('a reused window navigating from another page is attached once the popout url has loaded, though its load listener is lost', async () => {
            // The factory points a reused window at request.url and returns
            // at once; the old page still reports 'complete'. Attaching there
            // would put the group into a document about to be replaced.
            const oldDocument = loadedDocumentAt(
                new URL('/previous.html', globalThis.location.href).href
            );
            const newDocument = loadedDocumentAt(POPOUT_URL);
            const win = mockPopoutWindow({
                autoLoad: false,
                document: oldDocument,
            });
            const dockview = createComponent({
                popoutWindowFactory: () => win,
            });

            const panel = dockview.addPanel({ id: 'p1', component: 'default' });
            const opened = dockview.addPopoutGroup(panel);
            await new Promise((resolve) => setTimeout(resolve, 0));

            expect(oldDocument.body.children).toHaveLength(0);
            expect(win.close).not.toHaveBeenCalled();

            win.navigate(newDocument);

            await expect(opened).resolves.toBe(true);
            expect(panel.api.location.type).toBe('popout');
            expect(newDocument.body.contains(panel.group.element)).toBe(true);
            expect(oldDocument.body.children).toHaveLength(0);
            dockview.dispose();
        });

        test('a factory that reloads a window already at the popout url and waits for the new page: the group lands in it', async () => {
            // The documented contract for reloading in place: the old page
            // reports 'complete' at the same url until the reload commits,
            // so the factory resolves once a new document has loaded. It
            // checks the document, as the docs show, because the reload
            // drops any load listener added before it.
            const oldDocument = loadedDocumentAt(POPOUT_URL);
            const newDocument = loadedDocumentAt(POPOUT_URL);
            const win = mockPopoutWindow({
                autoLoad: false,
                document: oldDocument,
            });
            const dockview = createComponent({
                popoutWindowFactory: async () => {
                    const previous = win.document;
                    setTimeout(() => win.navigate(newDocument), 0);
                    while (
                        win.document === previous ||
                        win.document.readyState !== 'complete'
                    ) {
                        await new Promise((resolve) => setTimeout(resolve, 5));
                    }
                    return win;
                },
            });

            const panel = dockview.addPanel({ id: 'p1', component: 'default' });
            await expect(dockview.addPopoutGroup(panel)).resolves.toBe(true);

            expect(panel.api.location.type).toBe('popout');
            expect(newDocument.body.contains(panel.group.element)).toBe(true);
            expect(oldDocument.body.children).toHaveLength(0);
            expect(win.close).not.toHaveBeenCalled();
            dockview.dispose();
        });

        describe('a factory window still waiting for load', () => {
            beforeEach(() => {
                jest.useFakeTimers();
            });

            afterEach(() => {
                jest.useRealTimers();
            });

            test('warns once after 10s when a pre-opened window is at a slightly different url, and still opens when it loads', async () => {
                const consoleWarn = jest
                    .spyOn(console, 'warn')
                    .mockImplementation(() => undefined);
                const preOpenedUrl = `${POPOUT_URL}?x=1`;
                const win = mockPopoutWindow({
                    autoLoad: false,
                    document: loadedDocumentAt(preOpenedUrl),
                });
                const dockview = createComponent({
                    popoutWindowFactory: () => win,
                });
                const panel = dockview.addPanel({
                    id: 'p1',
                    component: 'default',
                });
                const opened = dockview.addPopoutGroup(panel);

                await jest.advanceTimersByTimeAsync(9_999);
                expect(consoleWarn).not.toHaveBeenCalled();

                await jest.advanceTimersByTimeAsync(1);
                expect(consoleWarn).toHaveBeenCalledTimes(1);
                const message: string = consoleWarn.mock.calls[0][0];
                expect(message).toContain(POPOUT_URL);
                expect(message).toContain(preOpenedUrl);

                await jest.advanceTimersByTimeAsync(10_000);
                expect(consoleWarn).toHaveBeenCalledTimes(1);

                win.navigate(loadedDocumentAt(POPOUT_URL));
                await jest.advanceTimersByTimeAsync(100);
                await expect(opened).resolves.toBe(true);
                expect(panel.api.location.type).toBe('popout');
                dockview.dispose();
                consoleWarn.mockRestore();
            });

            test('no warning when the window loads in time, or is closed first', async () => {
                const consoleWarn = jest
                    .spyOn(console, 'warn')
                    .mockImplementation(() => undefined);
                const loading = mockPopoutWindow({ autoLoad: false });
                const abandoned = mockPopoutWindow({ autoLoad: false });
                const windows = [loading, abandoned];
                const dockview = createComponent({
                    popoutWindowFactory: () => windows.shift() ?? null,
                });

                const p1 = dockview.addPanel({
                    id: 'p1',
                    component: 'default',
                });
                const opened = dockview.addPopoutGroup(p1);
                await jest.advanceTimersByTimeAsync(2_000);
                // A fresh window's first navigation keeps its listeners.
                loading.navigate(loadedDocumentAt(POPOUT_URL), {
                    fromInitialBlank: true,
                });
                await expect(opened).resolves.toBe(true);

                const p2 = dockview.addPanel({
                    id: 'p2',
                    component: 'default',
                    position: { direction: 'right' },
                });
                const cancelled = dockview.addPopoutGroup(p2);
                await jest.advanceTimersByTimeAsync(2_000);
                // The user closes it: the closed poll settles the open.
                (abandoned as { closed: boolean }).closed = true;
                await jest.advanceTimersByTimeAsync(500);
                await expect(cancelled).resolves.toBe(false);

                await jest.advanceTimersByTimeAsync(10_000);
                expect(consoleWarn).not.toHaveBeenCalled();
                dockview.dispose();
                consoleWarn.mockRestore();
            });
        });

        test('disposed while an async factory is pending: the window is closed, never attached', async () => {
            let settle!: (win: Window) => void;
            const win = mockPopoutWindow({ autoLoad: false });
            const onDidOpen = jest.fn();
            const dockview = createComponent({
                popoutWindowFactory: () =>
                    new Promise<Window>((resolve) => {
                        settle = resolve;
                    }),
            });

            const panel = dockview.addPanel({ id: 'p1', component: 'default' });
            const opened = dockview.addPopoutGroup(panel, { onDidOpen });
            await Promise.resolve();

            dockview.dispose();
            settle(win);

            await expect(opened).resolves.toBe(false);
            expect(win.close).toHaveBeenCalledTimes(1);
            expect(onDidOpen).not.toHaveBeenCalled();
        });

        test('honoured live: a factory set via updateOptions intercepts the next popout', async () => {
            const dockview = createComponent();
            const factory = jest.fn(() => mockPopoutWindow());
            dockview.updateOptions({ popoutWindowFactory: factory });

            const panel = dockview.addPanel({ id: 'p1', component: 'default' });
            await expect(dockview.addPopoutGroup(panel)).resolves.toBe(true);

            expect(factory).toHaveBeenCalledTimes(1);
            expect(openSpy).not.toHaveBeenCalled();
            dockview.dispose();
        });

        test('composes with extraWindowFeatures: entries reach the request features string', async () => {
            const requests: PopoutWindowOpenRequest[] = [];
            const dockview = createComponent({
                popoutWindowFactory: (request: PopoutWindowOpenRequest) => {
                    requests.push(request);
                    return mockPopoutWindow();
                },
            });

            const panel = dockview.addPanel({ id: 'p1', component: 'default' });
            await dockview.addPopoutGroup(panel, {
                extraWindowFeatures: { dockviewPopout: true },
            });

            expect(parseFeatures(requests[0].features)).toMatchObject({
                dockviewPopout: '1',
            });
            dockview.dispose();
        });
    });

    describe('feature sanitisation', () => {
        test('geometry overrides and delimiter-carrying values are ignored with a warning', async () => {
            const consoleWarn = jest
                .spyOn(console, 'warn')
                .mockImplementation(() => undefined);
            const dockview = createComponent();
            const panel = dockview.addPanel({ id: 'p1', component: 'default' });
            await dockview.addPopoutGroup(panel, {
                extraWindowFeatures: {
                    width: 9999,
                    evil: 'a,popup=yes',
                    ok: 'fine',
                },
            });

            const features: string = openSpy.mock.calls[0][2];
            const parsed = parseFeatures(features);
            expect(parsed.ok).toBe('fine');
            expect(features).not.toContain('9999');
            expect(features).not.toContain('popup=yes');
            expect(consoleWarn).toHaveBeenCalledTimes(2);
            dockview.dispose();
            consoleWarn.mockRestore();
        });

        test('geometry aliases and other letter cases are ignored with a warning: the browser maps them onto the box', async () => {
            const consoleWarn = jest
                .spyOn(console, 'warn')
                .mockImplementation(() => undefined);
            const dockview = createComponent();
            const panel = dockview.addPanel({ id: 'p1', component: 'default' });
            await dockview.addPopoutGroup(panel, {
                extraWindowFeatures: {
                    Width: 9999,
                    HEIGHT: 9999,
                    screenX: 9999,
                    screenY: 9999,
                    innerWidth: 9999,
                    innerheight: 9999,
                    ok: 'fine',
                },
            });

            const features: string = openSpy.mock.calls[0][2];
            expect(features).not.toContain('9999');
            expect(Object.keys(parseFeatures(features))).toEqual([
                'top',
                'left',
                'width',
                'height',
                'ok',
            ]);
            expect(consoleWarn).toHaveBeenCalledTimes(6);
            dockview.dispose();
            consoleWarn.mockRestore();
        });

        test('noopener and noreferrer are ignored with a warning: the popout opens instead of reading as blocked', async () => {
            const consoleWarn = jest
                .spyOn(console, 'warn')
                .mockImplementation(() => undefined);
            // window.open returns null when the features ask for noopener or
            // noreferrer, as browsers do.
            openSpy.mockImplementation(
                (_url: string, _target: string, features: string) =>
                    /(^|,)(noopener|noreferrer)(=|,|$)/i.test(features)
                        ? null
                        : mockPopoutWindow()
            );
            const onFail = jest.fn();
            const dockview = createComponent();
            dockview.onDidOpenPopoutWindowFail(onFail);
            const panel = dockview.addPanel({ id: 'p1', component: 'default' });

            await expect(
                dockview.addPopoutGroup(panel, {
                    extraWindowFeatures: {
                        noopener: true,
                        NoReferrer: 1,
                        ok: 'fine',
                    },
                })
            ).resolves.toBe(true);

            const features: string = openSpy.mock.calls[0][2];
            expect(features).not.toMatch(/noopener|noreferrer/i);
            expect(parseFeatures(features).ok).toBe('fine');
            expect(panel.api.location.type).toBe('popout');
            expect(onFail).not.toHaveBeenCalled();
            expect(consoleWarn).toHaveBeenCalledTimes(2);
            dockview.dispose();
            consoleWarn.mockRestore();
        });

        test('whitespace in a key or value is ignored with a warning: the browser splits on it', async () => {
            const consoleWarn = jest
                .spyOn(console, 'warn')
                .mockImplementation(() => undefined);
            const dockview = createComponent();
            const panel = dockview.addPanel({ id: 'p1', component: 'default' });
            await dockview.addPopoutGroup(panel, {
                extraWindowFeatures: {
                    tag: 'my app',
                    marker: '1 noopener',
                    tabbed: 'a\tb',
                    newline: 'a\nb',
                    'bad key': 1,
                    ok: 'fine',
                },
            });

            const features: string = openSpy.mock.calls[0][2];
            expect(parseFeatures(features).ok).toBe('fine');
            expect(features).not.toMatch(/[\t\n\f\r ]/);
            expect(features).not.toContain('noopener');
            expect(Object.keys(parseFeatures(features))).toEqual([
                'top',
                'left',
                'width',
                'height',
                'ok',
            ]);
            expect(consoleWarn).toHaveBeenCalledTimes(5);
            dockview.dispose();
            consoleWarn.mockRestore();
        });
    });

    describe('popoutWindowFeatures (component-level)', () => {
        test('applies to every popout; per-call entries merge over it', async () => {
            const dockview = createComponent({
                popoutWindowFeatures: { dockviewPopout: true, frame: true },
            });
            const panel = dockview.addPanel({ id: 'p1', component: 'default' });
            await dockview.addPopoutGroup(panel, {
                extraWindowFeatures: { frame: false },
            });

            expect(parseFeatures(openSpy.mock.calls[0][2])).toMatchObject({
                dockviewPopout: '1',
                frame: '0',
            });
            dockview.dispose();
        });

        test('is replayed on fromJSON restore, unlike per-call features', async () => {
            const dockview = createComponent({
                popoutWindowFeatures: { dockviewPopout: true },
            });
            const panel = dockview.addPanel({ id: 'p1', component: 'default' });
            await dockview.addPopoutGroup(panel);
            const layout = dockview.toJSON();
            dockview.dispose();

            openSpy.mockClear();
            const restored = createComponent({
                popoutWindowFeatures: { dockviewPopout: true },
            });
            restored.fromJSON(layout);
            await new Promise<void>((resolve) => setTimeout(resolve, 0));

            expect(openSpy).toHaveBeenCalledTimes(1);
            expect(parseFeatures(openSpy.mock.calls[0][2])).toMatchObject({
                dockviewPopout: '1',
            });
            restored.dispose();
        });
    });
});
