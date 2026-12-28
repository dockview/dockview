import { DockviewComponent } from '../../dockview/dockviewComponent';
import { fromPartial } from '@total-typescript/shoehorn';
import { setupMockWindow } from '../__mocks__/mockWindow';

/**
 * Floating a popout takes its own panels only, wherever they were popped out
 * of. What was left behind stays where it is.
 */
describe('floating a popout', () => {
    let dockview: DockviewComponent;

    beforeEach(() => {
        window.open = () =>
            fromPartial<Window>({ ...setupMockWindow(), focus: () => {} });
        const container = document.createElement('div');
        document.body.replaceChildren(container);
        dockview = new DockviewComponent(container, {
            createComponent: () => ({
                element: document.createElement('div'),
                init: () => {},
            }),
        });
        dockview.layout(1000, 600);
    });

    afterEach(() => dockview.dispose());

    const add = (id: string, options: object = {}) =>
        dockview.addPanel({ id, component: 'default', ...options });
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

    const PLACES: Record<string, () => void> = {
        grid: () => {
            add('a');
            add('b', { position: { direction: 'right' } });
        },
        floating: () => {
            add('b');
            add('a', { floating: true });
        },
        edge: () => {
            add('b');
            dockview.addEdgeGroup('left', { id: 'edge' });
            add('a', { position: { referenceGroup: 'edge' } });
            dockview.getPanel('edge')!.api.expand();
        },
    };

    const cells = Object.keys(PLACES).flatMap((place) =>
        [1, 2].flatMap((tabs) =>
            ['panel', 'group'].map((what) => [place, tabs, what] as const)
        )
    );

    test.each(
        cells
    )('from a %s group of %i: the %s', async (place, tabs, what) => {
        PLACES[place]();
        const source = dockview.getGroupPanel('a')!.group;
        if (tabs === 2) {
            add('stays', {
                position: { referencePanel: 'a' },
                inactive: true,
            });
        }
        const popped =
            what === 'panel' ? ['a'] : [...source.panels].map((p) => p.id);
        const isOpened = await dockview.addPopoutGroup(
            what === 'panel' ? dockview.getGroupPanel('a')! : source
        );
        if (!isOpened) {
            // an edge group itself cannot leave its edge
            expect([place, what]).toEqual(['edge', 'group']);
            return;
        }
        await settle();
        const { group } = dockview.getGroupPanel('a')!;
        expect(group.api.location.type).toBe('popout');
        const moved: string[] = [];
        dockview.onDidMovePanel(({ panel }) => moved.push(panel.id));

        dockview.addFloatingGroup(group);
        await settle();

        const layout = dockview.toJSON();
        expect(layout.popoutGroups ?? []).toHaveLength(0);
        expect(moved.sort()).toEqual([...popped].sort());
        const floated = dockview.getGroupPanel('a')!.group;
        expect(floated.api.location.type).toBe('floating');
        expect(floated.api.isVisible).toBe(true);
        expect(floated.panels.map((p) => p.id).sort()).toEqual(
            [...popped].sort()
        );
        for (const panel of dockview.panels) {
            if (!popped.includes(panel.id)) {
                expect(panel.api.location.type).toBe(
                    panel.id === 'stays' ? place : 'grid'
                );
                expect(panel.group.api.isVisible).toBe(true);
            }
        }
        // each panel is saved once
        const views = [
            ...JSON.stringify(layout).matchAll(/"views":\[(.*?)\]/g),
        ].flatMap(([, ids]) => (ids ? ids.split(',') : []));
        expect(views).toHaveLength(dockview.panels.length);
    });
});
