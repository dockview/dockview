import { DockviewComponent } from '../../dockview/dockviewComponent';
import { DockviewGroupPanel } from '../../dockview/dockviewGroupPanel';
import { DockviewApi } from '../../api/component.api';

describe('a group whose tabs are all in a collapsed tab group', () => {
    let dockview: DockviewComponent;
    let api: DockviewApi;
    let group: DockviewGroupPanel;

    const LOCATIONS: Record<string, () => void> = {
        grid: () => add('a'),
        floating: () => add('a', { floating: { width: 300, height: 200 } }),
        edge: () => {
            api.addEdgeGroup('left', { id: 'edge', initialSize: 200 });
            add('a', { position: { referenceGroup: 'edge' } });
        },
    };

    const add = (id: string, options: object = {}) => {
        dockview.addPanel({ id, component: 'default', ...options });
    };
    const isShown = (id: string) =>
        !!group.element.querySelector(
            `.dv-content-container [data-id="${id}"]`
        );

    const setup = (location: string) => {
        LOCATIONS[location]();
        group = dockview.getGroupPanel('a')!.group as DockviewGroupPanel;
        add('b', { position: { referencePanel: 'a' } });
        const tabGroup = group.model.createTabGroup({ label: 'one' });
        group.model.addPanelToTabGroup(tabGroup.id, 'a');
        group.model.addPanelToTabGroup(tabGroup.id, 'b');
        tabGroup.collapse();
        expect(group.activePanel).toBeUndefined();
        return tabGroup;
    };

    beforeEach(() => {
        const container = document.createElement('div');
        document.body.replaceChildren(container);
        dockview = new DockviewComponent(container, {
            createComponent: ({ id }) => {
                const element = document.createElement('div');
                element.dataset.id = id;
                return { element, init: () => {} };
            },
        });
        api = new DockviewApi(dockview);
        dockview.layout(1000, 600);
    });

    afterEach(() => dockview.dispose());

    /** Each way a tab can come out of the tab group, and what then shows. */
    const WAYS_OUT: [string, string, (tabGroup: { id: string }) => void][] = [
        ['expanding', 'a', () => group.model.getTabGroups()[0].expand()],
        ['dissolving it', 'a', ({ id }) => group.model.dissolveTabGroup(id)],
        ['disposing it', 'a', () => group.model.getTabGroups()[0].dispose()],
        [
            'removing a tab from it',
            'b',
            () => group.model.removePanelFromTabGroup('b'),
        ],
        [
            'moving a tab to another tab group',
            'b',
            () => {
                const other = group.model.createTabGroup({ label: 'two' });
                group.model.movePanelBetweenGroups('b', other.id);
            },
        ],
        [
            'adding a tab to another tab group',
            'b',
            () => {
                const other = group.model.createTabGroup({ label: 'two' });
                group.model.addPanelToTabGroup(other.id, 'b');
            },
        ],
        [
            'moving a tab beside it',
            'b',
            () => dockview.getGroupPanel('b')!.api.moveTo({ index: 0 }),
        ],
    ];

    const cells = Object.keys(LOCATIONS).flatMap((location) =>
        WAYS_OUT.map((way): [string, ...(typeof WAYS_OUT)[number]] => [
            location,
            ...way,
        ])
    );

    test.each(cells)('%s: %s shows %s', (location, _, shown, act) => {
        act(setup(location));

        expect(group.activePanel?.id).toBe(shown);
        expect(isShown(shown)).toBe(true);
    });

    test.each(
        Object.keys(LOCATIONS)
    )('%s: it stays collapsed, with nothing shown, when loaded', (location) => {
        setup(location);
        const layout = JSON.parse(JSON.stringify(dockview.toJSON()));

        dockview.fromJSON(layout);

        group = dockview.getGroupPanel('a')!.group as DockviewGroupPanel;
        expect(group.activePanel).toBeUndefined();
        expect(isShown('a') || isShown('b')).toBe(false);
        expect(dockview.toJSON()).toEqual(layout);
    });

    test('a layout with no active view shows a tab outside it', () => {
        setup('grid');
        add('c', { position: { referencePanel: 'a' } });
        const layout = JSON.parse(JSON.stringify(dockview.toJSON()));
        delete layout.grid.root.data[0].data.activeView;

        dockview.fromJSON(layout);

        expect(dockview.getGroupPanel('a')!.group.activePanel?.id).toBe('c');
    });
});
