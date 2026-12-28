import { DockviewComponent } from '../../dockview/dockviewComponent';
import {
    layoutActions,
    layoutCells,
    mockPopoutWindows,
} from '../__test_utils__/layoutActions';

/**
 * An app saves its layout on `onDidLayoutChange`, so whatever changes what
 * `toJSON` returns has to fire it, wherever the group is.
 */
describe('onDidLayoutChange fires for every change toJSON sees', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;

    beforeEach(() => {
        mockPopoutWindows();
        container = document.createElement('div');
        document.body.append(container);
        dockview = new DockviewComponent(container, {
            createComponent: () => ({
                element: document.createElement('div'),
                init: () => {},
            }),
        });
        dockview.layout(1000, 600);
    });

    afterEach(() => {
        dockview.dispose();
        container.remove();
    });

    test.each(layoutCells())('%s: %s', async (location, action) => {
        const { ACTIONS, setup, settle } = layoutActions(dockview);
        await setup(location, action);
        const read = () => JSON.stringify(dockview.toJSON());
        const before = read();
        let saved = before;
        dockview.onDidLayoutChange(() => {
            saved = read();
        });

        await ACTIONS[action]();
        await settle();

        expect(read()).not.toBe(before);
        expect(saved).toBe(read());
    });

    describe('with no panels', () => {
        const cases: [string, () => void, () => unknown][] = [
            [
                'floating the only group',
                () => dockview.addGroup(),
                () => dockview.addFloatingGroup(dockview.groups[0]),
            ],
            [
                'popping out the only group',
                () => dockview.addGroup(),
                () => dockview.addPopoutGroup(dockview.groups[0]),
            ],
            [
                'moving the only group into a window',
                () => {
                    dockview.addFloatingGroup(dockview.addGroup());
                    dockview.addGroup();
                },
                () => {
                    const [floating, grid] = dockview.groups;
                    grid.api.moveTo({ group: floating, position: 'right' });
                },
            ],
            [
                'closing the only group',
                () => dockview.addGroup(),
                () => dockview.groups[0].api.close(),
            ],
            [
                'loading another edge size',
                () => dockview.addEdgeGroup('left', { id: 'edge' }),
                () => {
                    const layout = JSON.parse(
                        JSON.stringify(dockview.toJSON())
                    );
                    layout.edgeGroups.left.size += 20;
                    dockview.fromJSON(layout);
                },
            ],
            [
                'removing an edge group',
                () => dockview.addEdgeGroup('left', { id: 'edge' }),
                () => dockview.removeEdgeGroup('left'),
            ],
        ];

        test.each(cases)('%s', async (_, setup, act) => {
            const { settle } = layoutActions(dockview);
            setup();
            await settle();
            const read = () => JSON.stringify(dockview.toJSON());
            const before = read();
            let saved = before;
            dockview.onDidLayoutChange(() => {
                saved = read();
            });

            await act();
            await settle();

            expect(read()).not.toBe(before);
            expect(saved).toBe(read());
        });
    });
});
