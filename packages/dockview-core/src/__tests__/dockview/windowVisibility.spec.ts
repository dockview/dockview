import { DockviewComponent } from '../../dockview/dockviewComponent';
import { IContentRenderer } from '../../dockview/types';
import { setupMockWindow } from '../__mocks__/mockWindow';

/**
 * DV-130: `panel.api.isWindowVisible` follows the `visibilityState` of the
 * document the panel lives in: the main document, or its popout window's.
 */
class TestPanel implements IContentRenderer {
    element = document.createElement('div');
    init(): void {}
    layout(): void {}
    dispose(): void {}
}

function setVisibility(doc: Document, state: 'visible' | 'hidden'): void {
    Object.defineProperty(doc, 'visibilityState', {
        configurable: true,
        get: () => state,
    });
    doc.dispatchEvent(new Event('visibilitychange'));
}

describe('window visibility (DV-130)', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;
    let popoutDoc: Document;

    beforeEach(() => {
        popoutDoc = document.implementation.createHTMLDocument('popout');
        window.open = () => {
            const w = setupMockWindow() as any;
            w.document = popoutDoc;
            return w;
        };
        container = document.createElement('div');
        document.body.appendChild(container);
        dockview = new DockviewComponent(container, {
            createComponent: () => new TestPanel(),
        });
        dockview.layout(1000, 1000);
    });

    afterEach(() => {
        dockview.dispose();
        container.remove();
        setVisibility(document, 'visible');
    });

    test('follows the main document', () => {
        const panel = dockview.addPanel({ id: 'p1', component: 'x' });
        const events: boolean[] = [];
        panel.api.onDidWindowVisibilityChange((e) =>
            events.push(e.isWindowVisible)
        );
        expect(panel.api.isWindowVisible).toBe(true);

        setVisibility(document, 'hidden');
        expect(panel.api.isWindowVisible).toBe(false);
        // layout visibility is untouched by the browser tab being hidden
        expect(panel.api.isVisible).toBe(true);

        setVisibility(document, 'visible');
        expect(events).toEqual([false, true]);
    });

    test('a popped-out panel follows its popout window, not the main document', async () => {
        dockview.addPanel({ id: 'p0', component: 'x' });
        const panel = dockview.addPanel({ id: 'p1', component: 'x' });
        await dockview.addPopoutGroup(panel);
        expect(panel.api.location.type).toBe('popout');
        expect(panel.group.element.ownerDocument).toBe(popoutDoc);

        const events: boolean[] = [];
        panel.api.onDidWindowVisibilityChange((e) =>
            events.push(e.isWindowVisible)
        );

        setVisibility(document, 'hidden'); // main hidden: no effect
        expect(panel.api.isWindowVisible).toBe(true);
        setVisibility(document, 'visible');

        setVisibility(popoutDoc, 'hidden'); // popout minimised
        expect(panel.api.isWindowVisible).toBe(false);
        expect(dockview.getGroupPanel('p0')!.api.isWindowVisible).toBe(true);
        expect(events).toEqual([false]);
    });

    test('moving into a hidden popout and back to a visible main window fires each crossing', async () => {
        const p0 = dockview.addPanel({ id: 'p0', component: 'x' });
        const p1 = dockview.addPanel({ id: 'p1', component: 'x' });
        const p2 = dockview.addPanel({ id: 'p2', component: 'x' });
        await dockview.addPopoutGroup(p0);
        setVisibility(popoutDoc, 'hidden');
        const mainGroup = p2.group;

        const events: boolean[] = [];
        p1.api.onDidWindowVisibilityChange((e) =>
            events.push(e.isWindowVisible)
        );

        p1.api.moveTo({ group: p0.group }); // into the hidden popout
        expect(p1.api.location.type).toBe('popout');
        expect(p1.api.isWindowVisible).toBe(false);

        p1.api.moveTo({ group: mainGroup });
        expect(p1.api.location.type).toBe('grid');
        expect(p1.api.isWindowVisible).toBe(true);
        expect(events).toEqual([false, true]);
    });

    test('closing the popout returns the panel to the main window state', async () => {
        const p0 = dockview.addPanel({ id: 'p0', component: 'x' });
        dockview.addPanel({ id: 'p1', component: 'x' });
        await dockview.addPopoutGroup(p0);
        setVisibility(popoutDoc, 'hidden');
        expect(p0.api.isWindowVisible).toBe(false);

        dockview.getPopouts()[0].window.close();
        const back = dockview.getGroupPanel('p0')!;
        expect(back.api.location.type).toBe('grid');
        expect(back.api.isWindowVisible).toBe(true);
    });
});
