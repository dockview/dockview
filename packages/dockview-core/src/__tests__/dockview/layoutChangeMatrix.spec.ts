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
});
