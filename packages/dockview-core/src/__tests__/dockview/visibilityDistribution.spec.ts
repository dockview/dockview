import { DockviewComponent } from '../../dockview/dockviewComponent';
import { IContentRenderer } from '../../dockview/types';
import type { VisibilityDistribution } from '../../splitview/splitview';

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
 * `visibilityDistribution` decides how the room a group frees when hidden,
 * and needs again when shown, is shared out among the visible groups of its
 * row or column: by the last group alone, which is what VS Code does, or by
 * every group in proportion to its size.
 */
describe('dockview visibilityDistribution option', () => {
    function createDockview(
        visibilityDistribution: VisibilityDistribution | undefined
    ): DockviewComponent {
        const container = document.createElement('div');
        const dockview = new DockviewComponent(container, {
            createComponent: () => new TestPanel(),
            ...(visibilityDistribution === undefined
                ? {}
                : { visibilityDistribution }),
        });

        dockview.layout(900, 300);

        dockview.addPanel({ id: 'panel_1', component: 'default' });
        dockview.addPanel({
            id: 'panel_2',
            component: 'default',
            position: { referencePanel: 'panel_1', direction: 'right' },
        });
        dockview.addPanel({
            id: 'panel_3',
            component: 'default',
            position: { referencePanel: 'panel_2', direction: 'right' },
        });

        return dockview;
    }

    function group(dockview: DockviewComponent, id: string) {
        const panel = dockview.getGroupPanel(id);
        if (!panel) {
            throw new Error(`no panel ${id}`);
        }
        return panel.group;
    }

    function widths(dockview: DockviewComponent): number[] {
        return ['panel_1', 'panel_2', 'panel_3'].map(
            (id) => group(dockview, id).api.width
        );
    }

    test('defaults to the last group paying for a hidden or shown group', () => {
        const dockview = createDockview(undefined);
        expect(widths(dockview)).toEqual([300, 300, 300]);

        group(dockview, 'panel_1').api.setVisible(false);
        expect(widths(dockview)).toEqual([0, 300, 600]);

        group(dockview, 'panel_1').api.setVisible(true);
        expect(widths(dockview)).toEqual([300, 300, 300]);

        dockview.dispose();
    });

    test('proportional shares the room among the visible groups by size', () => {
        const dockview = createDockview('proportional');
        group(dockview, 'panel_2').api.setSize({ width: 400 });
        expect(widths(dockview)).toEqual([300, 400, 200]);

        group(dockview, 'panel_1').api.setVisible(false);
        expect(widths(dockview)).toEqual([0, 600, 300]);

        group(dockview, 'panel_1').api.setVisible(true);
        expect(widths(dockview)).toEqual([300, 400, 200]);

        dockview.dispose();
    });

    test('a shown group does not squeeze its neighbour to its minimum', () => {
        const dockview = createDockview('proportional');

        group(dockview, 'panel_2').api.setVisible(false);
        dockview.layout(450, 300);
        expect(widths(dockview)).toEqual([225, 0, 225]);

        // the hidden group comes back at its share, 150, taken from both
        // neighbours; the default would take it all from panel_3
        group(dockview, 'panel_2').api.setVisible(true);
        expect(widths(dockview)).toEqual([150, 150, 150]);

        dockview.dispose();
    });

    test('a panel dropped onto a hidden group takes its room from every neighbour by size', () => {
        const dockview = createDockview('proportional');

        group(dockview, 'panel_2').api.setVisible(false);
        expect(widths(dockview)).toEqual([450, 0, 450]);

        // the new group fills the hidden group's column at the width it
        // kept, taken from both neighbours; the default would take it all
        // from panel_3
        dockview.addPanel({
            id: 'panel_4',
            component: 'default',
            position: { referencePanel: 'panel_2', direction: 'above' },
        });
        expect(
            ['panel_1', 'panel_4', 'panel_3'].map(
                (id) => group(dockview, id).api.width
            )
        ).toEqual([300, 300, 300]);

        dockview.dispose();
    });

    test('updateOptions changes the behaviour at runtime, and undefined restores the default', () => {
        const dockview = createDockview(undefined);

        dockview.updateOptions({ visibilityDistribution: 'proportional' });
        group(dockview, 'panel_1').api.setVisible(false);
        expect(widths(dockview)).toEqual([0, 450, 450]);
        group(dockview, 'panel_1').api.setVisible(true);

        dockview.updateOptions({ visibilityDistribution: undefined });
        group(dockview, 'panel_1').api.setVisible(false);
        expect(widths(dockview)).toEqual([0, 300, 600]);

        dockview.dispose();
    });

    function heights(dockview: DockviewComponent, ids: string[]): number[] {
        return ids.map((id) => group(dockview, id).api.height);
    }

    function addColumnUnder(dockview: DockviewComponent): void {
        dockview.addPanel({
            id: 'panel_4',
            component: 'default',
            position: { referencePanel: 'panel_2', direction: 'below' },
        });
        dockview.addPanel({
            id: 'panel_5',
            component: 'default',
            position: { referencePanel: 'panel_4', direction: 'below' },
        });
    }

    test('reaches nested rows and columns, not just the root', () => {
        const dockview = createDockview('proportional');
        addColumnUnder(dockview);
        const column = ['panel_2', 'panel_4', 'panel_5'];
        expect(heights(dockview, column)).toEqual([100, 100, 100]);

        group(dockview, 'panel_2').api.setVisible(false);
        expect(heights(dockview, column)).toEqual([0, 150, 150]);

        dockview.dispose();
    });

    test('a branch created after a runtime change picks up the new value', () => {
        const dockview = createDockview(undefined);
        dockview.updateOptions({ visibilityDistribution: 'proportional' });
        addColumnUnder(dockview);
        const column = ['panel_2', 'panel_4', 'panel_5'];

        group(dockview, 'panel_2').api.setVisible(false);
        expect(heights(dockview, column)).toEqual([0, 150, 150]);

        dockview.dispose();
    });

    describe('floating windows', () => {
        test('a floating window follows the option, at creation and at runtime', () => {
            const container = document.createElement('div');
            const dockview = new DockviewComponent(container, {
                createComponent: () => new TestPanel(),
                visibilityDistribution: 'proportional',
            });
            dockview.layout(1000, 500);

            dockview.addPanel({ id: 'panel_1', component: 'default' });
            const panel2 = dockview.addPanel({
                id: 'panel_2',
                component: 'default',
                floating: true,
            });
            const gridview = dockview.getGridviewForGroup(panel2.group);
            expect(gridview).toBe(dockview.floatingGroups[0].gridview);
            expect(gridview.visibilityDistribution).toBe('proportional');

            dockview.updateOptions({ visibilityDistribution: 'last' });
            expect(dockview.gridview.visibilityDistribution).toBe('last');
            expect(gridview.visibilityDistribution).toBe('last');

            dockview.dispose();
        });
    });
});
