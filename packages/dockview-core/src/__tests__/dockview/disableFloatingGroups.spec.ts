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

function makeDock(disableFloatingGroups?: boolean) {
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
        const dockview = makeDock(true);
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
        const dockview = makeDock();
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

    test('addPanel ignores floating and warns', () => {
        const dockview = makeDock(true);
        dockview.addPanel({ id: 'p1', component: 'default' });

        const panel = dockview.addPanel({
            id: 'p2',
            component: 'default',
            floating: { width: 200, height: 100 },
        });

        expect(dockview.floatingGroups).toHaveLength(0);
        expect(panel.api.location.type).toBe('grid');
        expect(warn).toHaveBeenCalledWith(
            'dockview: addPanel ignores floating while disableFloatingGroups is set'
        );
        dockview.dispose();
    });

    test('addPanel with both position and floating still throws', () => {
        const dockview = makeDock(true);
        dockview.addPanel({ id: 'p1', component: 'default' });
        const options = {
            id: 'p2',
            component: 'default',
            position: { referencePanel: 'p1' },
            floating: true,
        } as unknown as Parameters<DockviewComponent['addPanel']>[0];

        expect(() => dockview.addPanel(options)).toThrow(
            'dockview: you can only provide one of: position, floating'
        );
        dockview.dispose();
    });

    test('floatPanel (keyboard move) throws a dockview error', () => {
        const dockview = makeDock(true);
        const panel = dockview.addPanel({ id: 'p1', component: 'default' });

        expect(() => dockview.floatPanel(panel)).toThrow(
            'dockview: floating groups are disabled'
        );
        expect(dockview.floatingGroups).toHaveLength(0);
        dockview.dispose();
    });

    test('fromJSON still restores saved floating groups', () => {
        const source = makeDock();
        const panel = source.addPanel({ id: 'p1', component: 'default' });
        source.addPanel({ id: 'p2', component: 'default' });
        source.api.addFloatingGroup(panel);
        const saved = source.toJSON();
        source.dispose();

        const dockview = makeDock(true);
        dockview.fromJSON(saved);

        expect(dockview.floatingGroups).toHaveLength(1);
        expect(dockview.getGroupPanel('p1')?.api.location.type).toBe(
            'floating'
        );
        expect(warn).not.toHaveBeenCalled();
        dockview.dispose();
    });
});
