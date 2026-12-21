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

function createComponent(disableFloatingGroups?: boolean) {
    const dockview = new DockviewComponent(document.createElement('div'), {
        createComponent: () => new TestPanel(),
        disableFloatingGroups,
    });
    dockview.layout(1000, 800);
    return dockview;
}

describe('disableFloatingGroups', () => {
    let warn: jest.SpyInstance;

    beforeEach(() => {
        warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    });

    afterEach(() => {
        warn.mockRestore();
    });

    test('api.addFloatingGroup does nothing and warns', () => {
        const dockview = createComponent(true);
        const panel = dockview.addPanel({ id: 'p1', component: 'default' });

        dockview.api.addFloatingGroup(panel);

        expect(dockview.floatingGroups).toHaveLength(0);
        expect(panel.api.location.type).toBe('grid');
        expect(warn).toHaveBeenCalledWith(
            'dockview: addFloatingGroup is ignored while disableFloatingGroups is set'
        );
        dockview.dispose();
    });

    test('updateOptions applies to the next call', () => {
        const dockview = createComponent();
        const p1 = dockview.addPanel({ id: 'p1', component: 'default' });
        const p2 = dockview.addPanel({ id: 'p2', component: 'default' });

        dockview.updateOptions({ disableFloatingGroups: true });
        dockview.api.addFloatingGroup(p1);
        expect(dockview.floatingGroups).toHaveLength(0);

        dockview.updateOptions({ disableFloatingGroups: false });
        warn.mockClear();
        dockview.api.addFloatingGroup(p2);
        expect(dockview.floatingGroups).toHaveLength(1);
        expect(warn).not.toHaveBeenCalled();
        dockview.dispose();
    });

    test('addPanel with floating adds the panel to the grid and warns', () => {
        const dockview = createComponent(true);
        dockview.addPanel({ id: 'p1', component: 'default' });

        const panel = dockview.addPanel({
            id: 'p2',
            component: 'default',
            floating: { width: 200, height: 100 },
        });

        expect(dockview.floatingGroups).toHaveLength(0);
        expect(panel.api.location.type).toBe('grid');
        expect(warn).toHaveBeenCalledWith(
            'dockview: addPanel puts the panel in the grid while disableFloatingGroups is set'
        );
        dockview.dispose();
    });

    test('floatPanel (keyboard move) throws a dockview error', () => {
        const dockview = createComponent(true);
        const panel = dockview.addPanel({ id: 'p1', component: 'default' });

        expect(() => dockview.floatPanel(panel)).toThrow(
            'dockview: floating groups are disabled'
        );
        expect(dockview.floatingGroups).toHaveLength(0);
        dockview.dispose();
    });

    test('fromJSON still restores saved floating groups', () => {
        const source = createComponent();
        const panel = source.addPanel({ id: 'p1', component: 'default' });
        source.addPanel({ id: 'p2', component: 'default' });
        source.api.addFloatingGroup(panel);
        const saved = source.toJSON();
        source.dispose();

        const dockview = createComponent(true);
        dockview.fromJSON(saved);

        expect(dockview.floatingGroups).toHaveLength(1);
        expect(dockview.getGroupPanel('p1')?.api.location.type).toBe(
            'floating'
        );
        expect(warn).not.toHaveBeenCalled();
        dockview.dispose();
    });
});
