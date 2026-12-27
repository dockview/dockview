import { DockviewComponent } from '../../dockview/dockviewComponent';
import { DockviewApi } from '../../api/component.api';
import { DockviewGroupPanel } from '../../dockview/dockviewGroupPanel';
import { getGridLocation } from '../../gridview/gridview';

const overlayOf = (group: DockviewGroupPanel) =>
    group.element.closest('.dv-resize-container')!;

const isWindowHidden = (group: DockviewGroupPanel) =>
    overlayOf(group).classList.contains('dv-hidden');

function isLeafShown(
    dockview: DockviewComponent,
    group: DockviewGroupPanel
): boolean {
    return dockview
        .getGridviewForGroup(group)
        .isViewVisible(getGridLocation(group.element));
}

/**
 * G1, G2 and G3 in the grid, G2 hidden in a floating window of its own:
 * floated while hidden (`hiddenLeaf`), or floated and then hidden as the
 * window's anchor (`hiddenAnchor`).
 */
function setup(hidden: 'hiddenLeaf' | 'hiddenAnchor') {
    const container = document.createElement('div');
    const dockview = new DockviewComponent(container, {
        createComponent: () => ({
            element: document.createElement('div'),
            init: () => undefined,
        }),
    });
    const api = new DockviewApi(dockview);
    dockview.layout(1000, 1000);
    const panel1 = api.addPanel({ id: 'panel1', component: 'x' });
    const panel2 = api.addPanel({
        id: 'panel2',
        component: 'x',
        position: { referencePanel: panel1, direction: 'right' },
    });
    const panel3 = api.addPanel({
        id: 'panel3',
        component: 'x',
        position: { referencePanel: panel2, direction: 'right' },
    });
    const hiddenGroup = panel2.group;
    if (hidden === 'hiddenLeaf') {
        hiddenGroup.api.setVisible(false);
        api.addFloatingGroup(hiddenGroup);
    } else {
        api.addFloatingGroup(hiddenGroup);
        hiddenGroup.api.setVisible(false);
    }
    expect(hiddenGroup.api.isVisible).toBe(false);
    expect(isWindowHidden(hiddenGroup)).toBe(true);

    const events: boolean[] = [];
    hiddenGroup.api.onDidVisibilityChange((e) => events.push(e.isVisible));
    return { dockview, api, panel1, panel2, panel3, hiddenGroup, events };
}

type Setup = ReturnType<typeof setup>;

/** Each way a shown group can join the hidden group's window. */
const joins: [string, (s: Setup) => DockviewGroupPanel][] = [
    [
        'a grid group moved beside it',
        ({ panel3, hiddenGroup }) => {
            panel3.group.api.moveTo({ group: hiddenGroup, position: 'right' });
            return panel3.group;
        },
    ],
    [
        'a panel added beside it',
        ({ api, hiddenGroup }) =>
            api.addPanel({
                id: 'added',
                component: 'x',
                position: { referenceGroup: hiddenGroup, direction: 'right' },
            }).group,
    ],
    [
        'a group added beside it',
        ({ dockview, hiddenGroup }) =>
            dockview.addGroup({
                referenceGroup: hiddenGroup,
                direction: 'right',
            }),
    ],
    [
        'the only panel of a grid group moved beside it',
        ({ panel3, hiddenGroup }) => {
            panel3.api.moveTo({ group: hiddenGroup, position: 'right' });
            return panel3.group;
        },
    ],
    [
        'one of two panels of a grid group moved beside it',
        ({ api, panel3, hiddenGroup }) => {
            api.addPanel({
                id: 'panel4',
                component: 'x',
                position: { referencePanel: panel3, direction: 'within' },
            });
            panel3.api.moveTo({ group: hiddenGroup, position: 'right' });
            return panel3.group;
        },
    ],
];

describe('a shown group joining a hidden floating window', () => {
    describe.each([
        ['floated while hidden', 'hiddenLeaf'],
        ['hidden while floating', 'hiddenAnchor'],
    ] as const)('of a group %s', (_, hidden) => {
        test.each(joins)('%s is on screen', (_, join) => {
            const s = setup(hidden);
            const { dockview, hiddenGroup, events } = s;

            const joined = join(s);

            expect(joined.api.location.type).toBe('floating');
            expect(dockview.getFloatingWindowForGroup(joined)).toBe(
                dockview.getFloatingWindowForGroup(hiddenGroup)
            );
            expect(joined.api.isVisible).toBe(true);
            expect(isWindowHidden(joined)).toBe(false);
            expect(isLeafShown(dockview, joined)).toBe(true);
            // the shown group anchors the window
            expect(dockview.getFloatingWindowForGroup(joined)!.group).toBe(
                joined
            );
            // the hidden group stays hidden in the window's layout
            expect(hiddenGroup.api.isVisible).toBe(false);
            expect(isLeafShown(dockview, hiddenGroup)).toBe(false);
            expect(events).toEqual([]);

            hiddenGroup.api.setVisible(true);

            expect(hiddenGroup.api.isVisible).toBe(true);
            expect(isLeafShown(dockview, hiddenGroup)).toBe(true);
            expect(isWindowHidden(hiddenGroup)).toBe(false);
            expect(events).toEqual([true]);
            dockview.dispose();
        });
    });
});

test('a floating group hidden through its window can be hidden again after a group joins and it is shown', () => {
    const s = setup('hiddenAnchor');
    const { dockview, panel3, hiddenGroup } = s;
    panel3.group.api.moveTo({ group: hiddenGroup, position: 'right' });

    hiddenGroup.api.setVisible(true);
    expect(hiddenGroup.api.isVisible).toBe(true);

    hiddenGroup.api.setVisible(false);

    expect(hiddenGroup.api.isVisible).toBe(false);
    expect(isLeafShown(dockview, hiddenGroup)).toBe(false);
    expect(isWindowHidden(panel3.group)).toBe(false);
    expect(panel3.group.api.isVisible).toBe(true);
    dockview.dispose();
});
