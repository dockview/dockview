import { fireEvent } from '@testing-library/dom';
import { DockviewComponent } from '../../dockview/dockviewComponent';
import type { DockviewComponentOptions } from '../../dockview/options';
import type { IContentRenderer } from '../../dockview/types';
import { setupMockWindow } from '../__mocks__/mockWindow';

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

function createDockview(options: Partial<DockviewComponentOptions> = {}) {
    const container = document.createElement('div');
    const dockview = new DockviewComponent(container, {
        createComponent: () => new TestPanel(),
        ...options,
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

function group(dockview: DockviewComponent, panelId: string) {
    const panel = dockview.getGroupPanel(panelId);
    if (!panel) {
        throw new Error(`no panel ${panelId}`);
    }
    return panel.group;
}

function sashesOf(element: Element): HTMLElement[] {
    return Array.from(
        element.querySelectorAll('.dv-grid-view .dv-sash')
    ) as HTMLElement[];
}

describe('dockview sash double-click', () => {
    const originalOpen = window.open;

    afterEach(() => {
        window.open = originalOpen;
    });

    test('evens the groups beside a grid sash', () => {
        const dockview = createDockview();
        group(dockview, 'p1').api.setSize({ width: 200 });

        fireEvent.dblClick(sashesOf(dockview.gridview.element)[0]);

        expect(group(dockview, 'p1').api.width).toBe(500);
        expect(group(dockview, 'p2').api.width).toBe(500);
        dockview.dispose();
    });

    test('a locked dock ignores it', () => {
        const dockview = createDockview({ locked: true });
        group(dockview, 'p1').api.setSize({ width: 200 });

        fireEvent.dblClick(sashesOf(dockview.gridview.element)[0]);

        expect(group(dockview, 'p1').api.width).toBe(200);
        dockview.dispose();
    });

    test('the option, and updateOptions at runtime', () => {
        const dockview = createDockview({ disableSashDoubleClick: true });
        group(dockview, 'p1').api.setSize({ width: 200 });
        const sash = () => sashesOf(dockview.gridview.element)[0];

        fireEvent.dblClick(sash());
        expect(group(dockview, 'p1').api.width).toBe(200);

        dockview.updateOptions({ disableSashDoubleClick: false });
        fireEvent.dblClick(sash());
        expect(group(dockview, 'p1').api.width).toBe(500);
        dockview.dispose();
    });

    test('a floating window follows the option, at creation and at runtime', () => {
        const dockview = createDockview({ disableSashDoubleClick: true });
        dockview.addPanel({
            id: 'f1',
            component: 'default',
            floating: { width: 400, height: 300 },
        });
        dockview.addPanel({
            id: 'f2',
            component: 'default',
            position: { referencePanel: 'f1', direction: 'right' },
        });
        const floating = dockview.floatingGroups[0].gridview;
        expect(floating.sashSettings).toBe(dockview.gridview.sashSettings);
        group(dockview, 'f1').api.setSize({ width: 100 });
        const before = group(dockview, 'f1').api.width;
        const sash = () => sashesOf(floating.element)[0];

        fireEvent.dblClick(sash());
        expect(group(dockview, 'f1').api.width).toBe(before);

        dockview.updateOptions({ disableSashDoubleClick: false });
        fireEvent.dblClick(sash());
        expect(group(dockview, 'f1').api.width).toBe(
            group(dockview, 'f2').api.width
        );
        dockview.dispose();
    });

    test('a popout window shares the setting', async () => {
        window.open = () => setupMockWindow();
        const dockview = createDockview({ disableSashDoubleClick: true });

        await dockview.addPopoutGroup(group(dockview, 'p2'));
        const popout = dockview.getGridviewForGroup(group(dockview, 'p2'));

        expect(popout).not.toBe(dockview.gridview);
        expect(popout.sashSettings).toBe(dockview.gridview.sashSettings);
        expect(popout.disableSashDoubleClick).toBe(true);
        dockview.updateOptions({ disableSashDoubleClick: false });
        expect(popout.disableSashDoubleClick).toBe(false);
        dockview.dispose();
    });

    test('an edge group sash ignores it', () => {
        const dockview = createDockview();
        dockview.addEdgeGroup('left', { id: 'edge-left', initialSize: 200 });
        dockview.addPanel({
            id: 'e1',
            component: 'default',
            position: { referenceGroup: 'edge-left', direction: 'within' },
        });
        const outer = (
            dockview as unknown as {
                _shellManager: {
                    _outerSplitview: {
                        getViewSize(index: number): number;
                        disableSashDoubleClick: boolean;
                    };
                };
            }
        )._shellManager._outerSplitview;
        const before = outer.getViewSize(0);
        expect(before).toBe(200);

        const shellSashes = (
            Array.from(
                dockview.rootElement.querySelectorAll('.dv-sash')
            ) as HTMLElement[]
        ).filter((sash) => !sash.closest('.dv-grid-view'));
        expect(shellSashes.length).toBeGreaterThan(0);
        for (const sash of shellSashes) {
            fireEvent.dblClick(sash);
        }
        expect(outer.getViewSize(0)).toBe(before);

        // control: the same double-clicks would move the edge sash if the
        // shell didn't turn it off
        outer.disableSashDoubleClick = false;
        for (const sash of shellSashes) {
            fireEvent.dblClick(sash);
        }
        expect(outer.getViewSize(0)).not.toBe(before);
        dockview.dispose();
    });
});
