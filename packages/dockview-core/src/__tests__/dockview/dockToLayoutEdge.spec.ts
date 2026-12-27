import { LocalSelectionTransfer, PanelTransfer } from '../../dnd/dataTransfer';
import { DockviewComponent } from '../../dockview/dockviewComponent';

describe('docking a tab group to an edge', () => {
    const setup = () => {
        const dockview = new DockviewComponent(document.createElement('div'), {
            createComponent: () => ({
                element: document.createElement('div'),
                init: () => {},
            }),
        });
        dockview.layout(1000, 600);
        for (const id of ['a', 'b', 'c']) {
            dockview.addPanel({ id, component: 'default' });
        }
        const groupId = dockview.groups[0].id;
        const { id: tabGroupId } = dockview.api.createTabGroup({ groupId });
        for (const panelId of ['a', 'b']) {
            dockview.api.addPanelToTabGroup({ groupId, tabGroupId, panelId });
        }
        return { dockview, groupId, tabGroupId };
    };
    const panelIds = (dockview: DockviewComponent) =>
        dockview.groups.map((group) => group.panels.map((p) => p.id));

    test('a drop on the layout edge leaves the other tabs behind', () => {
        const { dockview, groupId, tabGroupId } = setup();
        const transfer = LocalSelectionTransfer.getInstance<PanelTransfer>();
        transfer.setData(
            [new PanelTransfer(dockview.id, groupId, null, tabGroupId)],
            PanelTransfer.prototype
        );
        dockview.dockToLayoutEdge(new MouseEvent('drop') as DragEvent, 'right');
        transfer.clearData(PanelTransfer.prototype);

        expect(panelIds(dockview)).toEqual([['c'], ['a', 'b']]);
        dockview.dispose();
    });

    test('revealing an edge group with it leaves the other tabs behind', () => {
        const { dockview, groupId, tabGroupId } = setup();
        dockview.revealEdgeGroupWithData('left', {
            groupId,
            panelId: null,
            tabGroupId,
        });

        expect(panelIds(dockview)).toEqual([['c'], ['a', 'b']]);
        expect(
            dockview.getEdgeGroupPanel('left')?.model.getTabGroups()
        ).toHaveLength(1);
        dockview.dispose();
    });
});
