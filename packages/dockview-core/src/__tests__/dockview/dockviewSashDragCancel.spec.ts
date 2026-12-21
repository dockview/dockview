import { fireEvent } from '@testing-library/dom';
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

function createDockview() {
    const container = document.createElement('div');
    const dockview = new DockviewComponent(container, {
        createComponent: () => new TestPanel(),
    });
    dockview.layout(1000, 500);
    dockview.addPanel({ id: 'p1', component: 'default' });
    dockview.addPanel({
        id: 'p2',
        component: 'default',
        position: { referencePanel: 'p1', direction: 'right' },
    });
    return dockview;
}

function width(dockview: DockviewComponent, panelId: string): number {
    const panel = dockview.getGroupPanel(panelId);
    if (!panel) {
        throw new Error(`no panel ${panelId}`);
    }
    return panel.group.api.width;
}

describe('cancelling a dockview sash drag', () => {
    beforeEach(() => {
        // frames run at once, so each move is applied as it happens
        jest.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
            cb(performance.now());
            return 0;
        });
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    test.each([
        [
            'Escape',
            () =>
                document.body.dispatchEvent(
                    new KeyboardEvent('keydown', {
                        key: 'Escape',
                        bubbles: true,
                    })
                ),
        ],
        [
            'pointercancel',
            () => fireEvent(document, new MouseEvent('pointercancel')),
        ],
    ])('%s restores the groups and reports no layout change', async (_, cancel) => {
        const dockview = createDockview();
        const sash = dockview.gridview.element.querySelector(
            '.dv-sash'
        ) as HTMLElement;
        let changes = 0;
        dockview.onDidLayoutChange(() => changes++);

        fireEvent(
            sash,
            new MouseEvent('pointerdown', { clientX: 500, clientY: 0 })
        );
        fireEvent(
            document,
            new MouseEvent('pointermove', { clientX: 300, clientY: 0 })
        );
        expect(width(dockview, 'p1')).toBe(300);

        cancel();

        expect(width(dockview, 'p1')).toBe(500);
        expect(width(dockview, 'p2')).toBe(500);

        // layout changes are reported on a microtask
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(changes).toBe(0);
        dockview.dispose();
    });

    test('a released drag does report a layout change', async () => {
        const dockview = createDockview();
        const sash = dockview.gridview.element.querySelector(
            '.dv-sash'
        ) as HTMLElement;
        let changes = 0;
        dockview.onDidLayoutChange(() => changes++);

        fireEvent(
            sash,
            new MouseEvent('pointerdown', { clientX: 500, clientY: 0 })
        );
        fireEvent(
            document,
            new MouseEvent('pointermove', { clientX: 300, clientY: 0 })
        );
        fireEvent(
            document,
            new MouseEvent('pointerup', { clientX: 300, clientY: 0 })
        );

        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(width(dockview, 'p1')).toBe(300);
        expect(changes).toBe(1);
        dockview.dispose();
    });
});
