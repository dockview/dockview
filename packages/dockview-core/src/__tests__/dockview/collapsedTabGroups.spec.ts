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

    /** Each way the active tab, beside the collapsed tab group, can go. */
    const WAYS_TO_GO: [string, (id: string) => void][] = [
        ['closing', (id) => dockview.getGroupPanel(id)!.api.close()],
        [
            'moving',
            (id) =>
                dockview
                    .getGroupPanel(id)!
                    .api.moveTo({ group: api.addGroup() }),
        ],
        [
            'floating',
            (id) => dockview.addFloatingGroup(dockview.getGroupPanel(id)!),
        ],
    ];

    const goneCells = Object.keys(LOCATIONS).flatMap((location) =>
        WAYS_TO_GO.map((way): [string, ...(typeof WAYS_TO_GO)[number]] => [
            location,
            ...way,
        ])
    );

    test.each(
        goneCells
    )('%s: %s the last visible tab shows nothing', (location, _, act) => {
        const tabGroup = setup(location);
        add('c', { position: { referencePanel: 'a' } });
        // the hidden tabs were active before it
        expect(group.activePanel?.id).toBe('c');

        act('c');

        expect(group.activePanel).toBeUndefined();
        expect(isShown('a') || isShown('b')).toBe(false);
        expect(tabGroup.collapsed).toBe(true);
        expect(dockview.getGroupPanel('b')!.api.isActive).toBe(false);
    });

    test.each(
        goneCells
    )('%s: %s the active tab shows a visible one', (location, _, act) => {
        setup(location);
        add('c', { position: { referencePanel: 'a' } });
        add('d', { position: { referencePanel: 'a' } });
        const members = group.model.getTabGroups()[0];
        members.expand();
        dockview.getGroupPanel('c')!.api.setActive();
        dockview.getGroupPanel('b')!.api.setActive();
        dockview.getGroupPanel('d')!.api.setActive();
        members.collapse();

        act('d');

        expect(group.activePanel?.id).toBe('c');
        expect(isShown('c')).toBe(true);
    });

    test.each(
        Object.keys(LOCATIONS)
    )('%s: activating a tab in it expands it', (location) => {
        const tabGroup = setup(location);
        add('c', { position: { referencePanel: 'a' } });

        dockview.getGroupPanel('b')!.api.setActive();

        expect(group.activePanel?.id).toBe('b');
        expect(isShown('b')).toBe(true);
        expect(tabGroup.collapsed).toBe(false);
    });

    test('the group keeps to the limits of its panels once it is expanded', () => {
        add('a', { maximumWidth: 300 });
        add('b', { position: { referencePanel: 'a', direction: 'right' } });
        group = dockview.getGroupPanel('a')!.group as DockviewGroupPanel;
        const tabGroup = group.model.createTabGroup({ label: 'one' });
        group.model.addPanelToTabGroup(tabGroup.id, 'a');
        expect(group.api.width).toBe(300);

        tabGroup.collapse();
        // no panel is shown, so none limits the group
        group.api.setSize({ width: 500 });
        expect(group.api.width).toBe(500);

        tabGroup.expand();
        expect(group.api.width).toBe(300);
    });

    test('a layout with no active view shows a tab outside it', () => {
        setup('grid');
        add('c', { position: { referencePanel: 'a' } });
        const layout = JSON.parse(JSON.stringify(dockview.toJSON()));
        delete layout.grid.root.data[0].data.activeView;

        dockview.fromJSON(layout);

        expect(dockview.getGroupPanel('a')!.group.activePanel?.id).toBe('c');
    });

    describe('the active panel is reported', () => {
        let reported: (string | undefined)[];

        const collectReports = () => {
            reported = [];
            api.onDidActivePanelChange(({ panel }) => reported.push(panel?.id));
            // the current panel is reported on subscribing
            reported.length = 0;
        };

        test.each(
            Object.keys(LOCATIONS)
        )('%s: as none once collapsing leaves none, and again on expanding', (location) => {
            const tabGroup = setup(location);
            tabGroup.expand();
            expect(api.activePanel?.id).toBe('a');
            collectReports();

            tabGroup.collapse();

            expect(api.activePanel).toBeUndefined();
            expect(reported).toStrictEqual([undefined]);
            const late = jest.fn();
            api.onDidActivePanelChange(({ panel }) => late(panel));
            expect(late.mock.calls).toStrictEqual([[undefined]]);

            tabGroup.expand();
            expect(reported).toStrictEqual([undefined, 'a']);
        });

        test('as none once the last panel outside it is closed', () => {
            add('other');
            add('a', { position: { direction: 'right' } });
            add('c', { position: { referencePanel: 'a' } });
            const { model } = dockview.getGroupPanel('a')!.group;
            const tabGroup = model.createTabGroup({ collapsed: true });
            model.addPanelToTabGroup(tabGroup.id, 'a');
            collectReports();

            api.getPanel('c')!.api.close();

            expect(api.activePanel).toBeUndefined();
            expect(reported).toStrictEqual([undefined]);
        });

        test('only for the active group', () => {
            const tabGroup = setup('grid');
            tabGroup.expand();
            add('c', { position: { direction: 'right' } });
            collectReports();

            tabGroup.collapse();

            expect(reported).toStrictEqual([]);
            expect(api.activePanel?.id).toBe('c');
        });
    });

    test.each([
        ['grid', 'top'],
        ['grid', 'right'],
        ['floating', 'top'],
        ['edge', 'top'],
    ] as const)('%s: a panel moved to the %s of another is shown', (location, position) => {
        LOCATIONS[location]();
        add('beside', { position: { direction: 'right' } });
        const target = dockview.getGroupPanel('beside')!.group;
        const tabGroup = api.getPanel('a')!.group.model.createTabGroup();
        api.getPanel('a')!.group.model.addPanelToTabGroup(tabGroup.id, 'a');
        tabGroup.collapse();

        api.getPanel('a')!.api.moveTo({ group: target, position });

        group = dockview.getGroupPanel('a')!.group as DockviewGroupPanel;
        expect(group).not.toBe(target);
        expect(group.activePanel?.id).toBe('a');
        expect(isShown('a')).toBe(true);
    });
});
