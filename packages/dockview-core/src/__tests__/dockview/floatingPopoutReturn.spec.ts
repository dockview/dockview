import { DockviewComponent } from '../../dockview/dockviewComponent';
import { DockviewApi } from '../../api/component.api';
import { setupMockWindow } from '../__mocks__/mockWindow';

/**
 * G1 [panel1] in the grid and a floating window holding G2 [panel2], its
 * anchor, and G3 [panel3] beside it.
 */
function setup() {
    const container = document.createElement('div');
    const dockview = new DockviewComponent(container, {
        createComponent: () => ({
            element: document.createElement('div'),
            init: () => undefined,
        }),
    });
    dockview.layout(1000, 1000);
    const api = new DockviewApi(dockview);
    const panel1 = api.addPanel({ id: 'panel1', component: 'x' });
    const panel2 = api.addPanel({
        id: 'panel2',
        component: 'x',
        position: { referencePanel: panel1, direction: 'right' },
    });
    const panel3 = api.addPanel({
        id: 'panel3',
        component: 'x',
        position: { referencePanel: panel2, direction: 'right' },
    });
    api.addFloatingGroup(panel2.group, {
        position: { left: 50, top: 60 },
        width: 400,
        height: 300,
    });
    panel3.group.api.moveTo({ group: panel2.group, position: 'right' });
    expect(dockview.getFloatingWindowForGroup(panel2.group)!.group).toBe(
        panel2.group
    );
    return { dockview, api };
}

describe('closing the popout of a group popped out of a floating window', () => {
    beforeEach(() => {
        window.open = () => setupMockWindow();
    });

    test.each([
        ['its anchor', 'panel2'],
        ['a group that is not its anchor', 'panel3'],
    ])('floats %s again in the box of its window', async (_, panelId) => {
        const { dockview, api } = setup();
        const box = dockview
            .getFloatingWindowForGroup(dockview.getGroupPanel(panelId)!.group)!
            .overlay.toJSON();

        await api.addPopoutGroup(dockview.getGroupPanel(panelId)!.group);
        dockview.getPopouts()[0].window.close();

        const group = dockview.getGroupPanel(panelId)!.group;
        expect(group.api.location.type).toBe('floating');
        expect(
            dockview.getFloatingWindowForGroup(group)!.overlay.toJSON()
        ).toEqual(box);
        dockview.dispose();
    });
});
