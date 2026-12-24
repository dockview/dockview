import {
    DockviewComponent,
    type SerializedDockview,
} from '../../dockview/dockviewComponent';
import type { DockviewGroupPanel } from '../../dockview/dockviewGroupPanel';
import type { IContentRenderer } from '../../dockview/types';
import type { ISerializedLeafNode } from '../../gridview/gridview';

class Part implements IContentRenderer {
    readonly element = document.createElement('div');
    init(): void {
        // noop
    }
}

/**
 * `fromJSON` with `reuseExistingPanels` stages reused panels in temporary
 * groups that never enter the layout. Hidden panels share one, the first
 * staged active in it. None of them may become the active group, whether a
 * panel is reclaimed from one or left unreferenced in one, or whatever the
 * saved layout says about the active group.
 */
describe('reuseExistingPanels staging groups never become active', () => {
    let dockview: DockviewComponent;
    let reported: (DockviewGroupPanel | undefined)[];

    beforeEach(() => {
        dockview = new DockviewComponent(document.createElement('div'), {
            createComponent: () => new Part(),
        });
        dockview.layout(1000, 800);
        // G1 [a, b, c] and G2 [m, n]: b, c and n are hidden
        addTabs(['a', 'b', 'c'], undefined);
        addTabs(['m', 'n'], { referencePanel: 'a', direction: 'right' });
        dockview.getGroupPanel('a')!.api.setActive();
        reported = [];
    });

    afterEach(() => {
        dockview.dispose();
    });

    function addTabs(
        ids: string[],
        position: Parameters<DockviewComponent['addPanel']>[0]['position']
    ): void {
        dockview.addPanel({ id: ids[0], component: 'x', position });
        for (const id of ids.slice(1)) {
            dockview.addPanel({
                id,
                component: 'x',
                inactive: true,
                position: { referencePanel: ids[0], direction: 'within' },
            });
        }
    }

    /** Restore `json`, recording every group made active on the way. */
    function restore(json: SerializedDockview): void {
        const spy = jest
            .spyOn(dockview, 'doSetGroupActive')
            .mockImplementation(function (
                this: DockviewComponent,
                group: DockviewGroupPanel | undefined
            ) {
                reported.push(group);
                return DockviewComponent.prototype.doSetGroupActive.call(
                    this,
                    group
                );
            });
        dockview.fromJSON(json, { reuseExistingPanels: true });
        spy.mockRestore();
    }

    function expectOnlyLiveGroupsActive(): void {
        const live = (group: DockviewGroupPanel | undefined) =>
            group === undefined || dockview.groups.includes(group);
        expect(reported.filter((group) => !live(group)).length).toBe(0);
        expect(live(dockview.activeGroup)).toBe(true);
        const d = dockview.addPanel({ id: 'd', component: 'x' });
        expect(dockview.groups).toContain(d.group);
    }

    function leafOf(json: SerializedDockview, panelId: string) {
        const id = dockview.getGroupPanel(panelId)!.group.id;
        return (
            json.grid.root.data as ISerializedLeafNode<{
                id: string;
                views: string[];
            }>[]
        ).find((node) => node.data.id === id)!;
    }

    test('a layout with no active group restores none', () => {
        const json = dockview.toJSON();
        delete json.activeGroup;

        restore(json);

        expect(dockview.activeGroup).toBeUndefined();
        expectOnlyLiveGroupsActive();
    });

    test('a layout whose active group names no group restores none', () => {
        const json = dockview.toJSON();
        json.activeGroup = 'missing';

        restore(json);

        expect(dockview.activeGroup).toBeUndefined();
        expectOnlyLiveGroupsActive();
    });

    test('staged panels no group references leave the active group as saved', () => {
        const json = dockview.toJSON();
        leafOf(json, 'a').data.views = ['a'];

        restore(json);

        expect(dockview.activeGroup?.id).toBe(json.activeGroup);
        expect(dockview.getGroupPanel('b')).toBeUndefined();
        expect(dockview.getGroupPanel('c')).toBeUndefined();
        expectOnlyLiveGroupsActive();
    });

    test('a maximised layout with no active group stays maximised', () => {
        dockview.getGroupPanel('a')!.group.api.maximize();
        const json = dockview.toJSON();
        delete json.activeGroup;

        restore(json);

        expect(dockview.hasMaximizedGroup()).toBe(true);
        expect(
            dockview.isMaximizedGroup(dockview.getGroupPanel('a')!.group)
        ).toBe(true);
        expectOnlyLiveGroupsActive();
    });

    test('hidden panels from floating and edge groups are reclaimed the same way', () => {
        addTabs(['f', 'g'], { referencePanel: 'm', direction: 'below' });
        dockview.addFloatingGroup(dockview.getGroupPanel('f')!.group);
        dockview.addEdgeGroup('left', { id: 'edge', initialSize: 200 });
        addTabs(['x', 'y'], { referenceGroup: 'edge' });
        dockview.getGroupPanel('a')!.api.setActive();
        const json = dockview.toJSON();
        json.activeGroup = 'missing';

        restore(json);

        expect(dockview.getGroupPanel('g')?.api.location.type).toBe('floating');
        expect(dockview.getGroupPanel('y')?.api.location.type).toBe('edge');
        expectOnlyLiveGroupsActive();
    });
});
