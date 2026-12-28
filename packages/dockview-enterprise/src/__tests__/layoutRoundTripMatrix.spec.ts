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
    'updating a panel',
    'changing the renderer',
    'making a panel lazy',
    'moving the header',
    'locking a group',
    'hiding the header',
    'changing auto-hide',
    'pinning a tab',
    'hiding a panel',
    'hiding an edge',
    'collapsing a group',
];

/** Creating the tab group is a step, and so is adding the tab to it. */
const TWO_STEPS = ['grouping tabs'];

/** These start the undo history again. */
const RESETS = ['loading a layout', 'clearing'];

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
        await ACTIONS[action]();
        await settle();
        expect(read(dockview)).not.toEqual(before);
        expect(saved).toEqual(read(dockview));
    });

    test.each(CELLS)('%s: %s is restored', async (location, action) => {
        const { dockview, ACTIONS, setup, settle } = make();
        await setup(location, action);
        await ACTIONS[action]();
        await settle();
        const saved = read(dockview);

        const { dockview: other } = make();
        other.fromJSON(saved);
        await other.popoutRestorationPromise;
        await settle();
        expect(read(other)).toEqual(saved);
    });

    test.each(
        CELLS.filter(
            ([, action]) => ![...NOT_STEPS, ...RESETS].includes(action)
        )
    )('%s: %s is undone and redone', async (location, action) => {
        const { dockview, ACTIONS, setup, settle } = make();
        await setup(location, action);
        dockview.clearHistory();
        const before = read(dockview);
        await ACTIONS[action]();
        await settle();
        const after = read(dockview);

        const steps = TWO_STEPS.includes(action) ? 2 : 1;
        for (let step = 0; step < steps; step++) {
            expect(dockview.canUndo).toBe(true);
            dockview.undo();
            await settle();
        }
        expect(dockview.canUndo).toBe(false);
        expect(read(dockview)).toEqual(before);
        for (let step = 0; step < steps; step++) {
            expect(dockview.canRedo).toBe(true);
            dockview.redo();
            await settle();
        }
        expect(dockview.canRedo).toBe(false);
        expect(read(dockview)).toEqual(after);
    });

    test.each(
        CELLS.filter(([, action]) => RESETS.includes(action))
    )('%s: %s starts the undo history again', async (location, action) => {
        const { dockview, ACTIONS, setup, settle } = make();
        await setup(location, action);
        expect(dockview.canUndo).toBe(true);
        await ACTIONS[action]();
        await settle();
        expect(dockview.canUndo).toBe(false);
    });

    test.each(
        CELLS.filter(
            ([, action]) =>
                NOT_STEPS.includes(action) &&
                // a step goes back to the tab that was active
                action !== 'switching tabs'
        )
    )('%s: %s stays when an earlier step is undone', async (location, action) => {
        const { dockview, ACTIONS, setup, settle } = make();
        await setup(location, action);
        dockview.clearHistory();
        dockview.addPanel({
            id: 'step',
            component: 'default',
            position: { referencePanel: 'b' },
            inactive: true,
        });
        await settle();
        await ACTIONS[action]();
        await settle();
        const after = read(dockview);

        const alone = make();
        await alone.setup(location, action);
        await alone.ACTIONS[action]();
        await settle();

        dockview.undo();
        await settle();
        expect(read(dockview)).toEqual(read(alone.dockview));
        dockview.redo();
        await settle();
        expect(read(dockview)).toEqual(after);
    });

    test.each(
        CELLS.filter(([, action]) => NOT_STEPS.includes(action))
    )('%s: %s stays when a later step is undone', async (location, action) => {
        const { dockview, ACTIONS, setup, settle } = make();
        await setup(location, action);
        dockview.clearHistory();
        await ACTIONS[action]();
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
