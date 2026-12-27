import { DockviewComponent } from '../../dockview/dockviewComponent';
import { DockviewApi } from '../../api/component.api';
import { DockviewGroupPanel } from '../../dockview/dockviewGroupPanel';
import { getGridLocation } from '../../gridview/gridview';
import { setupMockWindow } from '../__mocks__/mockWindow';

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

function create() {
    const container = document.createElement('div');
    const dockview = new DockviewComponent(container, {
        createComponent: () => ({
            element: document.createElement('div'),
            init: () => undefined,
        }),
    });
    dockview.layout(1000, 1000);
    return { dockview, api: new DockviewApi(dockview) };
}

/**
 * G1 [panel1] in the grid and a floating window holding G2 [panel2], its
 * anchor, and G3 [panel3] beside it, both shown.
 */
function setup() {
    const { dockview, api } = create();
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
    const g2 = panel2.group;
    const g3 = panel3.group;
    api.addFloatingGroup(g2);
    g3.api.moveTo({ group: g2, position: 'right' });
    const window = dockview.getFloatingWindowForGroup(g2)!;
    expect(window.group).toBe(g2);
    expect(dockview.getFloatingWindowForGroup(g3)).toBe(window);

    const events = new Map<DockviewGroupPanel, boolean[]>();
    for (const group of [g2, g3]) {
        const values: boolean[] = [];
        events.set(group, values);
        group.api.onDidVisibilityChange((e) => values.push(e.isVisible));
    }
    return { dockview, api, g2, g3, window, events };
}

describe('a floating window of several shown groups', () => {
    test('hiding its anchor hides only the anchor, and a shown group anchors the window', () => {
        const { dockview, g2, g3, window, events } = setup();

        g2.api.setVisible(false);

        expect(g2.api.isVisible).toBe(false);
        expect(isLeafShown(dockview, g2)).toBe(false);
        expect(isWindowHidden(g3)).toBe(false);
        expect(g3.api.isVisible).toBe(true);
        expect(g3.api.width).toBeGreaterThan(0);
        expect(window.group).toBe(g3);
        expect(events.get(g2)).toEqual([false]);
        expect(events.get(g3)).toEqual([]);

        g2.api.setVisible(true);

        expect(g2.api.isVisible).toBe(true);
        expect(isLeafShown(dockview, g2)).toBe(true);
        expect(window.group).toBe(g3);
        expect(events.get(g2)).toEqual([false, true]);
        dockview.dispose();
    });

    test('hiding a group that is not its anchor hides only that group', () => {
        const { dockview, g2, g3, window, events } = setup();

        g3.api.setVisible(false);

        expect(g3.api.isVisible).toBe(false);
        expect(isLeafShown(dockview, g3)).toBe(false);
        expect(isWindowHidden(g2)).toBe(false);
        expect(g2.api.isVisible).toBe(true);
        expect(window.group).toBe(g2);
        expect(events.get(g3)).toEqual([false]);
        expect(events.get(g2)).toEqual([]);

        g3.api.setVisible(true);

        expect(g3.api.isVisible).toBe(true);
        expect(isLeafShown(dockview, g3)).toBe(true);
        expect(events.get(g3)).toEqual([false, true]);
        dockview.dispose();
    });

    test.each([
        ['the anchor first', true],
        ['the other group first', false],
    ])('hiding every group, %s, hides the window, and showing one shows only it', (_, anchorFirst) => {
        const { dockview, g2, g3, window, events } = setup();
        const [first, second] = anchorFirst ? [g2, g3] : [g3, g2];

        first.api.setVisible(false);
        second.api.setVisible(false);

        expect(isWindowHidden(g2)).toBe(true);
        expect(g2.api.isVisible).toBe(false);
        expect(g3.api.isVisible).toBe(false);

        const windowShownWhenReported: boolean[] = [];
        first.api.onDidVisibilityChange(() =>
            windowShownWhenReported.push(!isWindowHidden(first))
        );
        first.api.setVisible(true);

        expect(isWindowHidden(first)).toBe(false);
        expect(first.api.isVisible).toBe(true);
        expect(windowShownWhenReported).toEqual([true]);
        expect(second.api.isVisible).toBe(false);
        expect(isLeafShown(dockview, second)).toBe(false);
        expect(window.group).toBe(first);
        expect(events.get(first)).toEqual([false, true]);
        expect(events.get(second)).toEqual([false]);
        dockview.dispose();
    });
});

describe('a floating window whose anchor is hidden', () => {
    test.each([
        [
            'floated',
            (s: ReturnType<typeof setup>) => s.api.addFloatingGroup(s.g3),
        ],
        [
            'popped out',
            async (s: ReturnType<typeof setup>) => {
                window.open = () => setupMockWindow();
                await s.api.addPopoutGroup(s.g3);
            },
        ],
        [
            'moved into the grid',
            (s: ReturnType<typeof setup>) =>
                s.g3.api.moveTo({
                    group: s.dockview.getGroupPanel('panel1')!.group,
                    position: 'right',
                }),
        ],
    ])('keeps it hidden in a hidden window when its shown group is %s', async (_, leave) => {
        const s = setup();
        const { dockview, g2, g3, window } = s;
        g2.api.setVisible(false);
        expect(window.group).toBe(g3);

        await leave(s);

        expect(g3.api.isVisible).toBe(true);
        expect(g2.api.location.type).toBe('floating');
        expect(g2.api.isVisible).toBe(false);
        expect(isWindowHidden(g2)).toBe(true);
        expect(dockview.getFloatingWindowForGroup(g2)!.group).toBe(g2);

        g2.api.setVisible(true);

        expect(g2.api.isVisible).toBe(true);
        expect(isWindowHidden(g2)).toBe(false);
        expect(g2.api.width).toBeGreaterThan(0);
        dockview.dispose();
    });
});

describe('saving and restoring a floating window with hidden groups', () => {
    /** Each group's visibility and whether its window is shown. */
    function snapshot(dockview: DockviewComponent) {
        return ['panel1', 'panel2', 'panel3']
            .map((id) => dockview.getGroupPanel(id)?.group)
            .filter((group): group is DockviewGroupPanel => !!group)
            .map((group) => ({
                id: group.activePanel!.id,
                location: group.api.location.type,
                visible: group.api.isVisible,
                windowShown:
                    group.api.location.type === 'floating'
                        ? !isWindowHidden(group)
                        : undefined,
            }));
    }

    test.each(
        [
            ['its anchor hidden', ['panel2']],
            ['its other group hidden', ['panel3']],
            ['both groups hidden', ['panel2', 'panel3']],
        ].flatMap(([name, hidden]) => [
            [name, hidden, false],
            [name, hidden, true],
        ]) as [string, string[], boolean][]
    )('a window of two groups with %s round trips (reuseExistingPanels: %s)', (_, hidden, reuseExistingPanels) => {
        const { dockview } = setup();
        for (const id of hidden) {
            dockview.getGroupPanel(id)!.group.api.setVisible(false);
        }
        const before = snapshot(dockview);

        dockview.fromJSON(dockview.toJSON(), { reuseExistingPanels });

        expect(snapshot(dockview)).toEqual(before);
        dockview.dispose();
    });

    test.each([
        ['hidden while floating', false],
        ['floated while hidden', true],
    ])('a window of one group %s round trips hidden', (_, hideFirst) => {
        const { dockview, api } = create();
        api.addPanel({ id: 'panel1', component: 'x' });
        const panel2 = api.addPanel({
            id: 'panel2',
            component: 'x',
            position: { referencePanel: 'panel1', direction: 'right' },
        });
        if (hideFirst) {
            panel2.group.api.setVisible(false);
            api.addFloatingGroup(panel2.group);
        } else {
            api.addFloatingGroup(panel2.group);
            panel2.group.api.setVisible(false);
        }
        expect(panel2.group.api.isVisible).toBe(false);
        expect(isWindowHidden(panel2.group)).toBe(true);

        dockview.fromJSON(dockview.toJSON());

        const group = dockview.getGroupPanel('panel2')!.group;
        expect(group.api.location.type).toBe('floating');
        expect(group.api.isVisible).toBe(false);
        expect(isWindowHidden(group)).toBe(true);

        group.api.setVisible(true);

        expect(group.api.isVisible).toBe(true);
        expect(isWindowHidden(group)).toBe(false);
        expect(group.api.width).toBeGreaterThan(0);
        dockview.dispose();
    });

    test('a shown window of one group keeps the single-group format', () => {
        const { dockview, api } = create();
        const panel1 = api.addPanel({ id: 'panel1', component: 'x' });
        api.addFloatingGroup(panel1.group);

        const [saved] = dockview.toJSON().floatingGroups!;

        expect(saved.data).toBeDefined();
        expect(saved.grid).toBeUndefined();
        dockview.dispose();
    });
});
