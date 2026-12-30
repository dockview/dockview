import { DockviewComponent } from 'dockview-core';
import {
    layoutActions,
    mockPopoutWindows,
} from '../../../dockview-core/src/__tests__/__test_utils__/layoutActions';
import { dropAtLayoutEdge } from './__test_utils__/dockviewFuzz';

const EDGES = ['left', 'right', 'top', 'bottom'] as const;
const PLACES = ['grid', 'floating', 'popout', 'edge'];

/** What is dragged out of the group of `a` and `a2`. */
const DRAGGED: Record<
    string,
    (dockview: DockviewComponent) => {
        groupId: string;
        panelId?: string;
        tabGroupId?: string;
    }
> = {
    'one of two tabs': (d) => ({
        groupId: d.getGroupPanel('a')!.group.id,
        panelId: 'a2',
    }),
    'the only tab of a group': (d) => {
        d.getGroupPanel('a2')!.api.close();
        return { groupId: d.getGroupPanel('a')!.group.id, panelId: 'a' };
    },
    'a group': (d) => ({ groupId: d.getGroupPanel('a')!.group.id }),
    'a tab group': (d) => {
        const { id: groupId } = d.getGroupPanel('a')!.group;
        const { id: tabGroupId } = d.api.createTabGroup({ groupId });
        d.api.addPanelToTabGroup({ groupId, tabGroupId, panelId: 'a' });
        return { groupId, tabGroupId };
    },
};

describe('undoing drops', () => {
    let dockview: DockviewComponent;
    let actions: ReturnType<typeof layoutActions>;
    const read = () => JSON.parse(JSON.stringify(dockview.toJSON()));

    beforeEach(() => {
        mockPopoutWindows();
        const container = document.createElement('div');
        document.body.append(container);
        dockview = new DockviewComponent(container, {
            createComponent: () => ({
                element: document.createElement('div'),
                init: () => {},
            }),
            layoutHistory: {
                enabled: true,
                undoableProgrammaticMutations: true,
                coalesceMs: 0,
            },
        });
        dockview.layout(1000, 600);
        actions = layoutActions(dockview);
    });

    afterEach(() => {
        dockview.dispose();
        document.body.replaceChildren();
    });

    const CELLS = PLACES.flatMap((place) =>
        Object.keys(DRAGGED).flatMap((dragged) =>
            EDGES.map((edge) => [place, dragged, edge] as const)
        )
    );

    test.each(
        CELLS
    )('%s: %s dropped at the %s of the layout is one step', async (place, dragged, edge) => {
        await actions.setup(place, '');
        const data = DRAGGED[dragged](dockview);
        await actions.settle();
        dockview.clearHistory();
        const before = read();

        dropAtLayoutEdge(dockview, edge, data);
        await actions.settle();
        const after = read();
        expect(after).not.toEqual(before);

        dockview.undo();
        await actions.settle();
        expect(read()).toEqual(before);
        expect(dockview.canUndo).toBe(false);

        dockview.redo();
        await actions.settle();
        expect(read()).toEqual(after);
        expect(dockview.canRedo).toBe(false);
    });

    test('a tab dropped back where it was is no step, and keeps what can be redone', async () => {
        await actions.setup('grid', '');
        dockview.api.addPanel({
            id: 'c',
            component: 'default',
            position: { referencePanel: 'b', direction: 'below' },
        });
        dockview.clearHistory();
        dockview.getGroupPanel('a2')!.api.close();
        dockview.undo();
        await actions.settle();
        const before = read();

        const changed = jest.fn();
        dockview.onDidChangeHistory(changed);
        dockview.getGroupPanel('c')!.api.setActive();
        dockview.moveGroupOrPanel({
            from: {
                groupId: dockview.getGroupPanel('c')!.group.id,
                panelId: 'c',
            },
            to: {
                group: dockview.getGroupPanel('b')!.group,
                position: 'bottom',
            },
        });
        expect({ ...read(), activeGroup: '' }).toEqual({
            ...before,
            activeGroup: '',
        });
        expect(changed).not.toHaveBeenCalled();
        expect(dockview.canUndo).toBe(false);
        expect(dockview.canRedo).toBe(true);
    });
});
