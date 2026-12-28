import { DockviewComponent } from 'dockview-core';
import {
    layoutActions,
    layoutCells,
    mockPopoutWindows,
} from '../../../dockview-core/src/__tests__/__test_utils__/layoutActions';

/** Serialized, but not undo steps: undoing something else leaves them. */
const NOT_STEPS = [
    'switching tabs',
    'changing a title',
    'changing parameters',
    'changing the renderer',
    'making a panel lazy',
    'moving the header',
    'locking a group',
    'hiding the header',
    'changing auto-hide',
    'pinning a tab',
    'hiding an edge',
    'collapsing a group',
];

const CELLS = layoutCells({ isEnterprise: true });

/**
 * Each layout change in each place a group can be: it fires
 * `onDidLayoutChange`, can be saved and restored, and undo takes back exactly
 * the step it is for.
 */
describe('layout changes there and back', () => {
    const made: DockviewComponent[] = [];

    const make = () => {
        const container = document.createElement('div');
        document.body.append(container);
        const dockview = new DockviewComponent(container, {
            createComponent: () => ({
                element: document.createElement('div'),
                init: () => {},
            }),
            pinnedTabs: { enabled: true },
            layoutHistory: {
                enabled: true,
                undoableProgrammaticMutations: true,
                recordResize: true,
                coalesceMs: 0,
            },
        });
        dockview.layout(1000, 600);
        made.push(dockview);
        return { dockview, ...layoutActions(dockview) };
    };
    const read = (dockview: DockviewComponent) =>
        JSON.parse(JSON.stringify(dockview.toJSON()));

    beforeEach(() => mockPopoutWindows());

    afterEach(() => {
        for (const dockview of made.splice(0)) {
            dockview.dispose();
        }
        document.body.replaceChildren();
    });

    test.each(CELLS)('%s: %s fires the event', async (location, action) => {
        const { dockview, ACTIONS, setup, settle } = make();
        await setup(location, action);
        const before = read(dockview);
        let saved = before;
        dockview.onDidLayoutChange(() => {
            saved = read(dockview);
        });
        ACTIONS[action]();
        await settle();
        expect(read(dockview)).not.toEqual(before);
        expect(saved).toEqual(read(dockview));
    });

    test.each(CELLS)('%s: %s is restored', async (location, action) => {
        const { dockview, ACTIONS, setup, settle } = make();
        await setup(location, action);
        ACTIONS[action]();
        await settle();
        const saved = read(dockview);

        const { dockview: other } = make();
        other.fromJSON(saved);
        await other.popoutRestorationPromise;
        await settle();
        expect(read(other)).toEqual(saved);
    });

    test.each(
        CELLS.filter(([, action]) => !NOT_STEPS.includes(action))
    )('%s: %s is undone and redone', async (location, action) => {
        const { dockview, ACTIONS, setup, settle } = make();
        await setup(location, action);
        dockview.clearHistory();
        const before = read(dockview);
        ACTIONS[action]();
        await settle();
        const after = read(dockview);

        expect(dockview.canUndo).toBe(true);
        while (dockview.canUndo) {
            dockview.undo();
            await settle();
        }
        expect(read(dockview)).toEqual(before);
        while (dockview.canRedo) {
            dockview.redo();
            await settle();
        }
        expect(read(dockview)).toEqual(after);
    });

    test.each(
        CELLS.filter(([, action]) => NOT_STEPS.includes(action))
    )('%s: %s stays when a later step is undone', async (location, action) => {
        const { dockview, ACTIONS, setup, settle } = make();
        await setup(location, action);
        dockview.clearHistory();
        ACTIONS[action]();
        await settle();
        expect(dockview.canUndo).toBe(false);
        const before = read(dockview);

        ACTIONS['setSize on the first group']();
        await settle();
        expect(dockview.canUndo).toBe(true);
        dockview.undo();
        await settle();
        expect(read(dockview)).toEqual(before);
    });
});
