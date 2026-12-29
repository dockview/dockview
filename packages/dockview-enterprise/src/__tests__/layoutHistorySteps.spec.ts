import { fireEvent } from '@testing-library/dom';
import { DockviewComponent } from 'dockview-core';
import {
    layoutActions,
    mockPopoutWindows,
} from '../../../dockview-core/src/__tests__/__test_utils__/layoutActions';

type Act = (dockview: DockviewComponent) => void;

const panelOf = (dockview: DockviewComponent, id: string) =>
    dockview.getGroupPanel(id)!;

const pick =
    (label: string): Act =>
    (dockview) => {
        fireEvent.contextMenu(
            panelOf(dockview, 'a').group.element.querySelector('.dv-tab')!
        );
        const item = [
            ...document.querySelectorAll('.dv-context-menu-item'),
        ].find((element) => element.textContent === label)!;
        fireEvent.click(item);
    };

const NOT_STEPS: Record<string, Act> = {
    'group.api.setConstraints': (d) =>
        panelOf(d, 'a').group.api.setConstraints({ maximumWidth: 200 }),
    'switching to a tab with other limits': (d) =>
        panelOf(d, 'wide').api.setActive(),
    'panel.api.setHidden': (d) => panelOf(d, 'wide').api.setHidden(true),
};

const STEPS: Record<string, Act> = {
    'the Close item': pick('Close'),
    'the Maximize item': pick('Maximize'),
    'the Float item': pick('Float'),
    'the Open in New Window item': pick('Open in New Window'),
    'group.api.setSize': (d) =>
        panelOf(d, 'a').group.api.setSize({ width: 200 }),
    'group.api.maximize': (d) => panelOf(d, 'a').group.api.maximize(),
    'a sash drag': (d) => layoutActions(d).ACTIONS['a sash drag'](),
};

describe('undo steps in the main grid', () => {
    let dockview: DockviewComponent;
    let settle: () => Promise<unknown>;

    beforeEach(async () => {
        mockPopoutWindows();
        const container = document.createElement('div');
        document.body.append(container);
        dockview = new DockviewComponent(container, {
            createComponent: () => ({
                element: document.createElement('div'),
                init: () => {},
            }),
            getTabContextMenuItems: () => [
                'close',
                'maximize',
                'float',
                'popout',
            ],
            layoutHistory: { enabled: true, coalesceMs: 0 },
        });
        dockview.layout(1000, 600);
        const actions = layoutActions(dockview);
        settle = actions.settle;
        await actions.setup('grid', 'a sash drag');
        dockview.addPanel({
            id: 'wide',
            component: 'default',
            minimumWidth: 700,
            position: { referencePanel: 'a' },
        });
        panelOf(dockview, 'a').api.setActive();
        await settle();
        dockview.clearHistory();
    });

    afterEach(() => {
        dockview.dispose();
        document.body.replaceChildren();
    });

    async function changedBy(act: Act): Promise<boolean> {
        const before = JSON.stringify(dockview.toJSON());
        act(dockview);
        await settle();
        return JSON.stringify(dockview.toJSON()) !== before;
    }

    test.each(Object.entries(NOT_STEPS))('%s: none', async (_, act) => {
        expect(await changedBy(act)).toBe(true);
        expect(dockview.canUndo).toBe(false);
    });

    test.each(Object.entries(STEPS))('%s: one', async (_, act) => {
        expect(await changedBy(act)).toBe(true);
        expect(dockview.canUndo).toBe(true);
        dockview.undo();
        expect(dockview.canUndo).toBe(false);
    });
});

describe('undo steps with an auto-revealed edge group', () => {
    let dockview: DockviewComponent;
    const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

    beforeEach(async () => {
        dockview = new DockviewComponent(document.createElement('div'), {
            createComponent: () => ({
                element: document.createElement('div'),
                init: () => {},
            }),
            layoutHistory: { enabled: true, coalesceMs: 0 },
        });
        dockview.layout(1000, 600);
        for (const id of ['a', 'b']) {
            dockview.addPanel({ id, component: 'default' });
        }
        dockview.api.revealEdgeGroupWithData('left', {
            groupId: panelOf(dockview, 'b').group.id,
            panelId: 'b',
        });
        await settle();
        dockview.api.clearHistory();
    });

    afterEach(() => dockview.dispose());

    test('emptying it is one step, which undo reverts', async () => {
        panelOf(dockview, 'b').api.close();
        await settle();
        expect(dockview.api.getEdgeGroup('left')).toBeUndefined();

        dockview.api.undo();
        await settle();

        expect(panelOf(dockview, 'b').api.location.type).toBe('edge');
        expect(dockview.api.canUndo).toBe(false);
    });

    test('clearing the layout leaves nothing to undo', async () => {
        dockview.api.clear();
        await settle();

        expect(dockview.api.canUndo).toBe(false);
    });
});
