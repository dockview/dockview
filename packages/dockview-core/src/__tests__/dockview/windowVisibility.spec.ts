import { DockviewComponent } from '../../dockview/dockviewComponent';
import type { IContentRenderer } from '../../dockview/types';
import type { IDockviewPanel } from '../../dockview/dockviewPanel';
import { setupMockWindow } from '../__mocks__/mockWindow';
import { Orientation } from '../../splitview/splitview';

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

const hidden = new WeakMap<Document, boolean>();

/** Set `visibilityState` on a document and fire `visibilitychange`. */
function setHidden(doc: Document, isHidden: boolean): void {
    if (!hidden.has(doc)) {
        Object.defineProperty(doc, 'visibilityState', {
            configurable: true,
            get: () => (hidden.get(doc) ? 'hidden' : 'visible'),
        });
    }
    hidden.set(doc, isHidden);
    doc.dispatchEvent(new Event('visibilitychange'));
}

/** A popout window with a document of its own. */
function popoutWindowWith(doc: Document): Window {
    const popout = setupMockWindow();
    Object.defineProperty(popout, 'document', { value: doc });
    Object.defineProperty(popout, 'focus', { value: () => undefined });
    return popout;
}

function events(panel: IDockviewPanel): boolean[] {
    const fired: boolean[] = [];
    panel.api.onDidWindowVisibilityChange((e) => fired.push(e.isWindowVisible));
    return fired;
}

describe('panel window visibility', () => {
    let dockview: DockviewComponent;
    let popoutDoc: Document;

    beforeEach(() => {
        popoutDoc = document.implementation.createHTMLDocument();
        window.open = () => popoutWindowWith(popoutDoc);
        dockview = new DockviewComponent(document.createElement('div'), {
            createComponent: () => new TestPanel(),
        });
        dockview.layout(1000, 800);
    });

    afterEach(() => {
        dockview.dispose();
        setHidden(document, false);
    });

    test('follows the main window being hidden and shown', () => {
        const panel = dockview.addPanel({ id: 'p1', component: 'default' });
        const fired = events(panel);
        expect(panel.api.isWindowVisible).toBe(true);

        setHidden(document, true);
        expect(panel.api.isWindowVisible).toBe(false);

        setHidden(document, false);
        expect(panel.api.isWindowVisible).toBe(true);
        expect(fired).toEqual([false, true]);
    });

    test('a panel added while the window is hidden starts hidden', () => {
        setHidden(document, true);

        const panel = dockview.addPanel({ id: 'p1', component: 'default' });

        expect(panel.api.isWindowVisible).toBe(false);
    });

    test('a panel in a popout follows the popout window', async () => {
        dockview.addPanel({ id: 'p1', component: 'default' });
        const panel = dockview.addPanel({ id: 'p2', component: 'default' });
        await dockview.addPopoutGroup(panel);
        const fired = events(panel);

        setHidden(document, true);
        expect(panel.api.isWindowVisible).toBe(true);

        setHidden(popoutDoc, true);
        expect(panel.api.isWindowVisible).toBe(false);
        expect(fired).toEqual([false]);
    });

    test('moving into and out of a popout fires when the windows differ', async () => {
        const first = dockview.addPanel({ id: 'p1', component: 'default' });
        const panel = dockview.addPanel({ id: 'p2', component: 'default' });
        setHidden(popoutDoc, true);
        const fired = events(panel);

        await dockview.addPopoutGroup(panel);
        expect(panel.api.isWindowVisible).toBe(false);

        panel.api.moveTo({ group: first.group, position: 'center' });
        expect(panel.api.isWindowVisible).toBe(true);
        expect(fired).toEqual([false, true]);
    });

    test('moving between windows in the same state does not fire', async () => {
        dockview.addPanel({ id: 'p1', component: 'default' });
        const panel = dockview.addPanel({ id: 'p2', component: 'default' });
        const fired = events(panel);

        await dockview.addPopoutGroup(panel);

        expect(panel.api.isWindowVisible).toBe(true);
        expect(fired).toEqual([]);
    });

    test('a panel waiting for fromJSON to reopen its popout follows the main window', async () => {
        dockview.addPanel({ id: 'p1', component: 'default' });
        const p2 = dockview.addPanel({ id: 'p2', component: 'default' });
        await dockview.addPopoutGroup(p2);
        const saved = dockview.toJSON();
        dockview.dispose();
        setHidden(document, true);
        dockview = new DockviewComponent(document.createElement('div'), {
            createComponent: () => new TestPanel(),
        });
        dockview.layout(1000, 800);

        dockview.fromJSON(saved);
        const panel = dockview.getGroupPanel('p2');
        expect(panel?.api.isWindowVisible).toBe(false);

        await dockview.popoutRestorationPromise;
        expect(panel?.api.isWindowVisible).toBe(true);

        // closing the restored popout puts its group back in the main grid
        setHidden(document, false);
        panel?.api.getWindow().close();
        setHidden(popoutDoc, true);
        expect(panel?.api.location.type).toBe('grid');
        expect(panel?.api.isWindowVisible).toBe(true);
    });

    test('a panel back from a closed popout follows the main window', async () => {
        dockview.addPanel({ id: 'p1', component: 'default' });
        const p2 = dockview.addPanel({ id: 'p2', component: 'default' });
        const p3 = dockview.addPanel({ id: 'p3', component: 'default' });
        await dockview.addPopoutGroup(p2);
        p3.api.moveTo({ group: p2.group, position: 'right' });
        const popout = p2.api.getWindow();

        popout.close();
        setHidden(popoutDoc, true);

        for (const panel of [p2, p3]) {
            expect(panel.api.location.type).toBe('grid');
            expect(panel.api.isWindowVisible).toBe(true);
        }
        setHidden(document, true);
        expect(p2.api.isWindowVisible).toBe(false);
        expect(p3.api.isWindowVisible).toBe(false);
    });

    test('the last group in a closed popout follows the main window', async () => {
        const p1 = dockview.addPanel({ id: 'p1', component: 'default' });
        const p2 = dockview.addPanel({ id: 'p2', component: 'default' });
        const p3 = dockview.addPanel({ id: 'p3', component: 'default' });
        await dockview.addPopoutGroup(p2);
        p3.api.moveTo({ group: p2.group, position: 'right' });
        const popout = p2.api.getWindow();
        // p3's group is left alone in the window, still in its document
        p2.group.api.moveTo({ group: p1.group, position: 'right' });

        popout.close();
        setHidden(popoutDoc, true);

        expect(p3.api.location.type).toBe('grid');
        expect(p3.api.isWindowVisible).toBe(true);
        setHidden(document, true);
        expect(p3.api.isWindowVisible).toBe(false);
    });

    test('a restored popout closed without a reference group follows the main window', async () => {
        const p1 = dockview.addPanel({ id: 'p1', component: 'default' });
        const p2 = dockview.addPanel({ id: 'p2', component: 'default' });
        await dockview.addPopoutGroup(p2);
        const saved = dockview.toJSON();
        delete saved.popoutGroups![0].gridReferenceGroup;
        dockview.fromJSON(saved);
        await dockview.popoutRestorationPromise;
        const panel = dockview.getGroupPanel('p2')!;
        expect(panel.group).not.toBe(dockview.getGroupPanel('p1')!.group);

        panel.api.getWindow().close();
        setHidden(popoutDoc, true);

        expect(panel.api.location.type).toBe('grid');
        expect(panel.api.isWindowVisible).toBe(true);
        const fired = events(panel);
        setHidden(document, true);
        expect(panel.api.isWindowVisible).toBe(false);
        expect(fired).toEqual([false]);
        expect(p1.api.location.type).toBe('grid');
    });

    describe('closing a popout into an empty main grid', () => {
        const watermarks = (): number =>
            dockview.element.querySelectorAll('.dv-watermark-container').length;

        test('the last group in the window docks without the watermark', async () => {
            const p1 = dockview.addPanel({ id: 'p1', component: 'default' });
            const p2 = dockview.addPanel({
                id: 'p2',
                component: 'default',
                position: { direction: 'right' },
            });
            await dockview.addPopoutGroup(p1.group);
            p2.group.api.moveTo({ group: p1.group, position: 'right' });
            const popout = p1.api.getWindow();
            // the window's anchor group empties, leaving p2's group alone
            p1.api.moveTo({ group: p2.group, position: 'center' });

            popout.close();
            setHidden(popoutDoc, true);

            expect(p2.api.location.type).toBe('grid');
            expect(p2.group.api.isVisible).toBe(true);
            expect(watermarks()).toBe(0);
            expect(p2.api.isWindowVisible).toBe(true);
            setHidden(document, true);
            expect(p2.api.isWindowVisible).toBe(false);
        });

        test('a restored window with no reference group docks without the watermark', async () => {
            dockview.fromJSON({
                grid: {
                    root: { type: 'branch', data: [] },
                    height: 800,
                    width: 1000,
                    orientation: Orientation.HORIZONTAL,
                },
                panels: {
                    p1: { id: 'p1', contentComponent: 'default', title: 'p1' },
                },
                popoutGroups: [
                    {
                        data: { views: ['p1'], id: 'g1', activeView: 'p1' },
                        position: null,
                    },
                ],
            });
            await dockview.popoutRestorationPromise;
            const panel = dockview.getGroupPanel('p1')!;

            panel.api.getWindow().close();
            setHidden(popoutDoc, true);

            expect(panel.api.location.type).toBe('grid');
            expect(watermarks()).toBe(0);
            expect(panel.api.isWindowVisible).toBe(true);
            setHidden(document, true);
            expect(panel.api.isWindowVisible).toBe(false);
        });
    });

    test('a closed panel removes its listener', () => {
        const panel = dockview.addPanel({ id: 'p1', component: 'default' });
        const remove = jest.spyOn(document, 'removeEventListener');
        try {
            panel.api.close();

            expect(remove).toHaveBeenCalledWith(
                'visibilitychange',
                expect.any(Function),
                undefined
            );
        } finally {
            remove.mockRestore();
        }
    });

    test('a dock mounted in another document follows that document, after fromJSON too', () => {
        const otherDoc = document.implementation.createHTMLDocument();
        const container = otherDoc.createElement('div');
        otherDoc.body.appendChild(container);
        const other = new DockviewComponent(container, {
            createComponent: () => new TestPanel(),
        });
        other.layout(1000, 800);
        other.addPanel({ id: 'p1', component: 'default' });
        other.fromJSON(other.toJSON());
        const panel = other.getGroupPanel('p1');

        setHidden(document, true);
        expect(panel?.api.isWindowVisible).toBe(true);

        setHidden(otherDoc, true);
        expect(panel?.api.isWindowVisible).toBe(false);
        other.dispose();
    });
});
