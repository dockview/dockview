import { DockviewApi, DockviewComponent } from 'dockview-core';

test.each([
    'shrink',
    'separate-row',
] as const)('pinning a tab of a collapsed tab group shows its panel (%s)', (mode) => {
    const container = document.createElement('div');
    document.body.replaceChildren(container);
    const dockview = new DockviewComponent(container, {
        createComponent: () => ({
            element: document.createElement('div'),
            init: () => {},
        }),
        pinnedTabs: { enabled: true, mode },
    });
    dockview.layout(1000, 600);
    const api = new DockviewApi(dockview);
    const a = api.addPanel({ id: 'a', component: 'default' });
    const b = api.addPanel({ id: 'b', component: 'default' });
    const groupId = a.group.id;
    const tabGroup = api.createTabGroup({ groupId });
    for (const { id: panelId } of [a, b]) {
        api.addPanelToTabGroup({
            groupId,
            tabGroupId: tabGroup.id,
            panelId,
        });
    }
    tabGroup.collapse();
    expect(a.group.activePanel).toBeUndefined();

    b.api.setPinned(true);

    expect(a.group.activePanel?.id).toBe('b');
    expect(b.api.isVisible).toBe(true);
    dockview.dispose();
});
