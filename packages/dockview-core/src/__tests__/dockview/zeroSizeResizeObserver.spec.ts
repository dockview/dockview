import { DockviewComponent } from '../../dockview/dockviewComponent';

/**
 * Zero sizes through the shell's ResizeObserver: a container that is visible but
 * collapses to 0x0 (a flex/grid parent, a zero-height slot) reports 0x0 with
 * an offsetParent. Changes made then must end up as they would at full size,
 * the same as calling `layout(0, 0)` by hand (zeroSizeFirstLayout.spec.ts).
 */
class TestPanel {
    readonly element = document.createElement('div');
    init(): void {
        /* noop */
    }
    layout(): void {
        /* noop */
    }
    dispose(): void {
        /* noop */
    }
}

type FakeEntry = {
    contentRect: { width: number; height: number };
    target: Element;
};

describe('zero-size ResizeObserver entries', () => {
    let container: HTMLElement;
    let observers: Array<{ el: Element; cb: (entries: FakeEntry[]) => void }>;
    let rAFCallbacks: FrameRequestCallback[];
    let originalResizeObserver: typeof window.ResizeObserver;

    beforeEach(() => {
        observers = [];
        rAFCallbacks = [];

        originalResizeObserver = window.ResizeObserver;
        (window as unknown as { ResizeObserver: unknown }).ResizeObserver =
            class {
                private readonly _cb: (entries: FakeEntry[]) => void;
                constructor(cb: (entries: FakeEntry[]) => void) {
                    this._cb = cb;
                }
                observe(el: Element): void {
                    observers.push({ el, cb: this._cb });
                }
                unobserve(): void {
                    /* noop */
                }
                disconnect(): void {
                    /* noop */
                }
            };

        jest.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
            rAFCallbacks.push(cb);
            return rAFCallbacks.length;
        });

        container = document.createElement('div');
        document.body.appendChild(container);
    });

    afterEach(() => {
        window.ResizeObserver = originalResizeObserver;
        jest.restoreAllMocks();
        container.remove();
    });

    function flushRAF(): void {
        const pending = [...rAFCallbacks];
        rAFCallbacks = [];
        for (const cb of pending) {
            cb(performance.now());
        }
    }

    // Fire a resize only for the observer watching `el` (the shell installs its
    // own observer on the shell element; other observers must not be triggered).
    function fireResizeFor(el: Element, width: number, height: number): void {
        for (const entry of observers) {
            if (entry.el === el) {
                entry.cb([{ contentRect: { width, height }, target: el }]);
            }
        }
        flushRAF();
    }

    function setOffsetParent(el: HTMLElement, value: Element | null): void {
        // jsdom always reports null; drive it so the guard sees the shell as
        // visible (an element) or hidden by an ancestor's display:none (null).
        Object.defineProperty(el, 'offsetParent', {
            configurable: true,
            get: () => value,
        });
    }

    function build(dockview: DockviewComponent): void {
        dockview.addPanel({ id: 'A', component: 'default' });
        dockview.addPanel({
            id: 'B',
            component: 'default',
            position: { referencePanel: 'A', direction: 'right' },
        });
        dockview.getGroupPanel('A')?.group.api.setSize({ width: 700 });
    }

    function sizes(dockview: DockviewComponent): string {
        return dockview.groups
            .map((g) => `${g.id}:${g.api.width}x${g.api.height}`)
            .join(' ');
    }

    test('a visible 0x0 entry does not lose splits made meanwhile', () => {
        const control = new DockviewComponent(document.createElement('div'), {
            createComponent: () => new TestPanel(),
        });
        control.layout(1000, 800);
        build(control);
        control.addPanel({
            id: 'C',
            component: 'default',
            position: { referencePanel: 'A', direction: 'below' },
        });

        const dockview = new DockviewComponent(container, {
            createComponent: () => new TestPanel(),
        });
        const shell = dockview.rootElement;
        setOffsetParent(shell, document.body);
        fireResizeFor(shell, 1000, 800);
        build(dockview);
        expect(sizes(dockview)).toBe('1:700x800 2:300x800');

        // visible, in the document, but collapsed to nothing
        fireResizeFor(shell, 0, 0);
        dockview.addPanel({
            id: 'C',
            component: 'default',
            position: { referencePanel: 'A', direction: 'below' },
        });
        fireResizeFor(shell, 1000, 800);

        expect(sizes(dockview)).toBe(sizes(control));

        control.dispose();
        dockview.dispose();
    });

    test('a zero on one axis is no size either', () => {
        const dockview = new DockviewComponent(container, {
            createComponent: () => new TestPanel(),
        });
        const shell = dockview.rootElement;
        setOffsetParent(shell, document.body);
        fireResizeFor(shell, 1000, 800);
        build(dockview);

        fireResizeFor(shell, 1000, 0);
        expect(dockview.height).toBe(800);
        fireResizeFor(shell, 1000, 800);
        expect(sizes(dockview)).toBe('1:700x800 2:300x800');

        dockview.dispose();
    });

    test('matches calling layout(0, 0) by hand', () => {
        const manual = new DockviewComponent(document.createElement('div'), {
            createComponent: () => new TestPanel(),
        });
        manual.layout(1000, 800);
        build(manual);
        manual.layout(0, 0);
        manual.addPanel({
            id: 'C',
            component: 'default',
            position: { referencePanel: 'B', direction: 'below' },
        });
        manual.layout(1000, 800);

        const dockview = new DockviewComponent(container, {
            createComponent: () => new TestPanel(),
        });
        const shell = dockview.rootElement;
        setOffsetParent(shell, document.body);
        fireResizeFor(shell, 1000, 800);
        build(dockview);
        fireResizeFor(shell, 0, 0);
        dockview.addPanel({
            id: 'C',
            component: 'default',
            position: { referencePanel: 'B', direction: 'below' },
        });
        fireResizeFor(shell, 1000, 800);

        expect(sizes(dockview)).toBe(sizes(manual));

        manual.dispose();
        dockview.dispose();
    });
    test('fromJSON after the observer gave a size restores at that size', () => {
        const saved = new DockviewComponent(document.createElement('div'), {
            createComponent: () => new TestPanel(),
        });
        saved.layout(1920, 1080);
        build(saved);
        const json = saved.toJSON();

        const dockview = new DockviewComponent(container, {
            createComponent: () => new TestPanel(),
        });
        const shell = dockview.rootElement;
        setOffsetParent(shell, document.body);
        fireResizeFor(shell, 1000, 800);
        dockview.fromJSON(json);

        expect([dockview.width, dockview.height]).toEqual([1000, 800]);
        expect(sizes(dockview)).toBe('1:365x800 2:635x800');

        saved.dispose();
        dockview.dispose();
    });

    test('layout(0, 0) by hand after the observer gave a size keeps it', () => {
        const dockview = new DockviewComponent(container, {
            createComponent: () => new TestPanel(),
        });
        const shell = dockview.rootElement;
        setOffsetParent(shell, document.body);
        fireResizeFor(shell, 1000, 800);
        build(dockview);

        dockview.layout(0, 0);
        expect([dockview.width, dockview.height]).toEqual([1000, 800]);
        expect(sizes(dockview)).toBe('1:700x800 2:300x800');

        dockview.dispose();
    });
});
