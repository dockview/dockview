import { DockviewComponent } from '../../dockview/dockviewComponent';
import type { DockviewGroupPanel } from '../../dockview/dockviewGroupPanel';
import type { IDockviewPanel } from '../../dockview/dockviewPanel';
import type {
    GroupPanelPartInitParameters,
    GroupviewPanelState,
    IContentRenderer,
} from '../../dockview/types';
import { Orientation } from '../../splitview/splitview';

/**
 * `seen[id]` is what a renderer observes: `isVisible` at `init()`, then every
 * `onDidVisibilityChange`.
 */
let seen: Record<string, boolean[]> = {};

class RecordingRenderer implements IContentRenderer {
    readonly element = document.createElement('div');

    constructor(private readonly id: string) {}

    init(params: GroupPanelPartInitParameters): void {
        seen[this.id] = [params.api.isVisible];
        params.api.onDidVisibilityChange((event) => {
            seen[this.id].push(event.isVisible);
        });
    }
}

function create(): DockviewComponent {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const dockview = new DockviewComponent(container, {
        createComponent: (options) => new RecordingRenderer(options.id),
    });
    dockview.layout(1000, 800);
    return dockview;
}

function panelsState(ids: string[]): Record<string, GroupviewPanelState> {
    const panels: Record<string, GroupviewPanelState> = {};
    for (const id of ids) {
        panels[id] = { id, contentComponent: 'x', title: id };
    }
    return panels;
}

function rowOf(groups: { id: string; views: string[]; activeView: string }[]) {
    return {
        root: {
            type: 'branch' as const,
            data: groups.map((data) => ({
                type: 'leaf' as const,
                data,
                size: 1000 / groups.length,
            })),
            size: 800,
        },
        width: 1000,
        height: 800,
        orientation: Orientation.HORIZONTAL,
    };
}

describe('panel isVisible at init (DV-122)', () => {
    let dockview: DockviewComponent;

    beforeEach(() => {
        seen = {};
        dockview = create();
    });

    afterEach(() => {
        dockview.dispose();
    });

    test('fromJSON: every panel inits hidden, and only the shown panels get one true', () => {
        dockview.fromJSON({
            activeGroup: 'g2',
            grid: rowOf([
                { id: 'g1', views: ['a1', 'a2', 'a3', 'a4'], activeView: 'a2' },
                { id: 'g2', views: ['b1', 'b2', 'b3', 'b4'], activeView: 'b3' },
            ]),
            panels: panelsState([
                'a1',
                'a2',
                'a3',
                'a4',
                'b1',
                'b2',
                'b3',
                'b4',
            ]),
        });

        expect(seen).toEqual({
            a1: [false],
            a2: [false, true],
            a3: [false],
            a4: [false],
            b1: [false],
            b2: [false],
            b3: [false, true],
            b4: [false],
        });
    });

    test('fromJSON: the active panel of a hidden group inits hidden and fires nothing', () => {
        dockview.addPanel({ id: 'p1', component: 'x' });
        dockview.addPanel({
            id: 'p2',
            component: 'x',
            position: { referencePanel: 'p1', direction: 'right' },
        });
        const hiddenGroup = dockview.getGroupPanel('p2')?.group;
        if (!hiddenGroup) {
            throw new Error('no group for p2');
        }
        hiddenGroup.api.setVisible(false);
        const json = dockview.toJSON();

        seen = {};
        const restored = create();
        // the value when the group is added, then each event
        const groupValues: boolean[] = [];
        restored.onDidAddGroup((group) => {
            if (group.id === hiddenGroup.id) {
                groupValues.push(group.api.isVisible);
                group.api.onDidVisibilityChange((event) => {
                    groupValues.push(event.isVisible);
                });
            }
        });
        restored.fromJSON(json);

        expect(restored.getGroupPanel('p2')?.api.isVisible).toBe(false);
        expect(seen.p2).toEqual([false]);
        expect(seen.p1).toEqual([false, true]);
        expect(groupValues).toEqual([false]);
        restored.dispose();
    });

    test('addPanel: each panel is shown once, then hidden by the next', () => {
        dockview.addPanel({ id: 'p1', component: 'x' });
        for (const id of ['p2', 'p3']) {
            dockview.addPanel({
                id,
                component: 'x',
                position: { referencePanel: 'p1', direction: 'within' },
            });
        }

        expect(seen).toEqual({
            p1: [false, true, false],
            p2: [false, true, false],
            p3: [false, true],
        });
    });

    test('addPanel with inactive: the inactive panels get no events', () => {
        dockview.addPanel({ id: 'p1', component: 'x' });
        for (const id of ['p2', 'p3']) {
            dockview.addPanel({
                id,
                component: 'x',
                inactive: true,
                position: { referencePanel: 'p1', direction: 'within' },
            });
        }

        expect(seen).toEqual({
            p1: [false, true],
            p2: [false],
            p3: [false],
        });
    });

    test('moving the shown panel to another group fires nothing', () => {
        dockview.addPanel({ id: 'p1', component: 'x' });
        dockview.addPanel({
            id: 'p2',
            component: 'x',
            position: { referencePanel: 'p1', direction: 'right' },
        });
        const p1 = dockview.getGroupPanel('p1');
        const p2 = dockview.getGroupPanel('p2');
        seen.p1 = [];

        p1?.api.moveTo({ group: p2?.group });

        expect(p1?.api.isVisible).toBe(true);
        expect(seen.p1).toEqual([]);
    });

    test('moving the active panel to another group keeps it active without events', () => {
        dockview.addPanel({ id: 'p1', component: 'x' });
        dockview.addPanel({
            id: 'p2',
            component: 'x',
            position: { referencePanel: 'p1', direction: 'right' },
        });
        const p1 = dockview.getGroupPanel('p1');
        const p2 = dockview.getGroupPanel('p2');
        if (!p1 || !p2) {
            throw new Error('panels missing');
        }
        p1.api.setActive();
        const active: boolean[] = [];
        p1.api.onDidActiveChange((event) => active.push(event.isActive));

        p1.api.moveTo({ group: p2.group });

        expect(p1.api.isActive).toBe(true);
        expect(active).toEqual([]);
    });

    test('moving the active panel beside another group keeps it active without events', () => {
        dockview.addPanel({ id: 'p1', component: 'x' });
        dockview.addPanel({
            id: 'p3',
            component: 'x',
            position: { referencePanel: 'p1', direction: 'within' },
        });
        dockview.addPanel({
            id: 'p2',
            component: 'x',
            position: { referencePanel: 'p1', direction: 'right' },
        });
        const p1 = dockview.getGroupPanel('p1');
        const p2 = dockview.getGroupPanel('p2');
        if (!p1 || !p2) {
            throw new Error('panels missing');
        }
        p1.api.setActive();
        const active: boolean[] = [];
        p1.api.onDidActiveChange((event) => active.push(event.isActive));
        const activeGroups: unknown[] = [];
        dockview.onDidActiveGroupChange((group) => activeGroups.push(group));

        p1.api.moveTo({ group: p2.group, position: 'right' });

        expect(p1.api.isActive).toBe(true);
        expect(active).toEqual([]);
        expect(activeGroups).toEqual([p1.group]);
    });

    test('moving the active panel into a group where it is not active reports it inactive', () => {
        dockview.addPanel({ id: 'p1', component: 'x' });
        dockview.addPanel({
            id: 'p2',
            component: 'x',
            position: { referencePanel: 'p1', direction: 'right' },
        });
        const p1 = dockview.getGroupPanel('p1');
        const p2 = dockview.getGroupPanel('p2');
        if (!p1 || !p2) {
            throw new Error('panels missing');
        }
        p1.api.setActive();
        const active: boolean[] = [];
        p1.api.onDidActiveChange((event) => active.push(event.isActive));

        p1.api.moveTo({ group: p2.group, skipSetActive: true });

        expect(p1.api.isActive).toBe(false);
        expect(active).toEqual([false]);
    });

    test("reopening a group's still-active panel corrects its active state", () => {
        dockview.addPanel({ id: 'p1', component: 'x' });
        dockview.addPanel({
            id: 'p2',
            component: 'x',
            position: { referencePanel: 'p1', direction: 'right' },
        });
        dockview.addPanel({
            id: 'p3',
            component: 'x',
            inactive: true,
            position: { referencePanel: 'p1', direction: 'within' },
        });
        const p1 = dockview.getGroupPanel('p1');
        const p2 = dockview.getGroupPanel('p2');
        if (!p1 || !p2) {
            throw new Error('panels missing');
        }
        const group = p1.group;
        p1.api.setActive();

        // removed under skipSetActive from a group that keeps other panels,
        // p1 stays the group's active panel; deactivating the group then
        // leaves p1.api.isActive stale
        group.model.removePanel(p1, {
            skipSetActive: true,
            skipSetActiveGroup: true,
        });
        p2.api.setActive();
        expect(p1.api.isActive).toBe(true);

        const active: boolean[] = [];
        p1.api.onDidActiveChange((event) => active.push(event.isActive));
        group.model.openPanel(p1, { skipSetGroupActive: true });

        expect(group.activePanel).toBe(p1);
        expect(p1.api.isActive).toBe(false);
        expect(active).toEqual([false]);
    });

    test('hiding and showing a group still hides and shows its active panel', () => {
        dockview.addPanel({ id: 'p1', component: 'x' });
        dockview.addPanel({
            id: 'p2',
            component: 'x',
            position: { referencePanel: 'p1', direction: 'right' },
        });
        const p1 = dockview.getGroupPanel('p1');

        p1?.group.api.setVisible(false);
        expect(p1?.api.isVisible).toBe(false);
        p1?.group.api.setVisible(true);
        expect(p1?.api.isVisible).toBe(true);

        expect(seen.p1).toEqual([false, true, false, true]);
    });

    test('a group hidden by a maximized group hides its panel until the maximize ends', () => {
        dockview.addPanel({ id: 'p1', component: 'x' });
        dockview.addPanel({
            id: 'p2',
            component: 'x',
            position: { referencePanel: 'p1', direction: 'right' },
        });
        const p1 = dockview.getGroupPanel('p1');
        const p2 = dockview.getGroupPanel('p2');
        seen.p2 = [];

        p1?.group.api.maximize();
        expect(p2?.api.isVisible).toBe(false);
        expect(seen.p2).toEqual([false]);

        p1?.group.api.exitMaximized();
        expect(p2?.api.isVisible).toBe(true);
        expect(seen.p2).toEqual([false, true]);
    });

    test('fromJSON of a maximized layout: the groups behind it never report visible', () => {
        dockview.fromJSON({
            activeGroup: 'g2',
            grid: {
                ...rowOf([
                    { id: 'g1', views: ['a1', 'a2'], activeView: 'a1' },
                    { id: 'g2', views: ['b1'], activeView: 'b1' },
                ]),
                maximizedNode: { location: [1] },
            },
            panels: panelsState(['a1', 'a2', 'b1']),
        });

        expect(dockview.hasMaximizedGroup()).toBe(true);
        expect(seen).toEqual({ a1: [false], a2: [false], b1: [false, true] });

        dockview.exitMaximizedGroup();
        expect(seen.a1).toEqual([false, true]);
        expect(dockview.getGroupPanel('a1')?.group.api.isVisible).toBe(true);
    });

    test('fromJSON of a maximized layout: a leaf saved visible behind it never reports visible', () => {
        const grid = rowOf([
            { id: 'g1', views: ['a1'], activeView: 'a1' },
            { id: 'g2', views: ['b1'], activeView: 'b1' },
            { id: 'g3', views: ['c1'], activeView: 'c1' },
        ]);
        grid.root.data[0] = { ...grid.root.data[0], visible: true };
        grid.root.data[1] = { ...grid.root.data[1], visible: true };

        dockview.fromJSON({
            activeGroup: 'g2',
            grid: { ...grid, maximizedNode: { location: [1] } },
            panels: panelsState(['a1', 'b1', 'c1']),
        });

        expect(dockview.hasMaximizedGroup()).toBe(true);
        expect(seen).toEqual({ a1: [false], b1: [false, true], c1: [false] });

        dockview.exitMaximizedGroup();
        expect(seen.a1).toEqual([false, true]);
        expect(seen.c1).toEqual([false, true]);
    });

    test('fromJSON with a maximizedNode that names no group shows every group', () => {
        dockview.fromJSON({
            activeGroup: 'g2',
            grid: {
                ...rowOf([
                    { id: 'g1', views: ['a1'], activeView: 'a1' },
                    { id: 'g2', views: ['b1'], activeView: 'b1' },
                ]),
                maximizedNode: { location: [] },
            },
            panels: panelsState(['a1', 'b1']),
        });

        expect(dockview.hasMaximizedGroup()).toBe(false);
        expect(seen).toEqual({ a1: [false, true], b1: [false, true] });
    });

    test('clear while maximized: the panels behind the maximized group never report visible', () => {
        dockview.fromJSON({
            activeGroup: 'g1',
            grid: {
                ...rowOf([
                    { id: 'g1', views: ['a1'], activeView: 'a1' },
                    { id: 'g2', views: ['b1', 'b2'], activeView: 'b1' },
                ]),
                maximizedNode: { location: [0] },
            },
            panels: panelsState(['a1', 'b1', 'b2']),
        });
        const removed: string[] = [];
        dockview.onDidRemovePanel((panel) => removed.push(panel.id));

        dockview.clear();

        expect(seen).toEqual({ a1: [false, true], b1: [false], b2: [false] });
        expect(removed.sort()).toEqual(['a1', 'b1', 'b2']);
        expect(dockview.groups).toEqual([]);
    });

    test('a panel made active in a hidden group stays hidden', () => {
        dockview.addPanel({ id: 'p1', component: 'x' });
        dockview.addPanel({
            id: 'p2',
            component: 'x',
            position: { referencePanel: 'p1', direction: 'right' },
        });
        dockview.addPanel({
            id: 'p3',
            component: 'x',
            inactive: true,
            position: { referencePanel: 'p1', direction: 'within' },
        });
        const p3 = dockview.getGroupPanel('p3');
        p3?.group.api.setVisible(false);

        p3?.api.setActive();
        expect(p3?.api.isVisible).toBe(false);
        expect(seen.p3).toEqual([false]);

        p3?.group.api.setVisible(true);
        expect(p3?.api.isVisible).toBe(true);
        expect(seen.p3).toEqual([false, true]);
    });
});

describe('edge group collapse and peek visibility (DV-121)', () => {
    let dockview: DockviewComponent;

    function panel(id: string): IDockviewPanel {
        const found = dockview.getGroupPanel(id);
        if (!found) {
            throw new Error(`no panel ${id}`);
        }
        return found;
    }

    function leftEdge(): DockviewGroupPanel {
        const found = dockview.getEdgeGroupPanel('left');
        if (!found) {
            throw new Error('no left edge group');
        }
        return found;
    }

    function withLeftEdge(ids: string[]): void {
        dockview.addPanel({ id: 'c1', component: 'x' });
        dockview.addEdgeGroup('left', { id: 'edge', initialSize: 200 });
        for (const id of ids) {
            dockview.addPanel({
                id,
                component: 'x',
                position: { referenceGroup: 'edge', direction: 'within' },
            });
        }
    }

    beforeEach(() => {
        seen = {};
        dockview = create();
    });

    afterEach(() => {
        dockview.dispose();
    });

    test('collapse hides the active panel and the group, and expand shows them', () => {
        withLeftEdge(['e1', 'e2']);
        const edge = leftEdge();
        seen.e1 = [];
        seen.e2 = [];

        edge.api.collapse();
        expect(panel('e2').api.isVisible).toBe(false);
        expect(edge.api.isVisible).toBe(false);

        edge.api.expand();
        expect(panel('e2').api.isVisible).toBe(true);
        expect(edge.api.isVisible).toBe(true);

        expect(seen.e2).toEqual([false, true]);
        expect(seen.e1).toEqual([]);
    });

    test('switching tabs in a collapsed edge group keeps the panel hidden', () => {
        withLeftEdge(['e1', 'e2']);
        leftEdge().api.collapse();
        seen.e1 = [];

        panel('e1').api.setActive();
        expect(panel('e1').api.isVisible).toBe(false);
        expect(seen.e1).toEqual([]);
    });

    test('fromJSON with a collapsed edge group: nothing in it reports visible', () => {
        dockview.fromJSON({
            activeGroup: 'center',
            grid: rowOf([{ id: 'center', views: ['c1'], activeView: 'c1' }]),
            panels: panelsState(['c1', 'e1', 'e2', 'e3']),
            edgeGroups: {
                left: {
                    size: 200,
                    visible: true,
                    collapsed: true,
                    group: {
                        id: 'left-group',
                        views: ['e1', 'e2', 'e3'],
                        activeView: 'e2',
                    },
                },
            },
        });
        const edge = leftEdge();
        expect(edge.api.isCollapsed()).toBe(true);
        expect(edge.api.isVisible).toBe(false);
        expect(panel('e2').api.isVisible).toBe(false);
        expect(seen.e2).toEqual([false]);
        expect(seen.c1).toEqual([false, true]);
    });

    test('fromJSON collapsing a live edge group fires onDidCollapsedChange', () => {
        withLeftEdge(['e1']);
        const json = dockview.toJSON();
        const left = json.edgeGroups?.left;
        if (!left) {
            throw new Error('no serialized left edge group');
        }
        left.collapsed = true;
        const edge = leftEdge();
        const events: boolean[] = [];
        edge.api.onDidCollapsedChange((event) => {
            events.push(event.isCollapsed);
        });

        dockview.fromJSON(json);
        expect(leftEdge()).toBe(edge);
        expect(edge.api.isCollapsed()).toBe(true);
        expect(events).toEqual([true]);
    });

    test('fromJSON creating a collapsed edge group fires onDidCollapsedChange', () => {
        const events: boolean[] = [];
        dockview.onDidAddGroup((group) => {
            group.api.onDidCollapsedChange((event) => {
                events.push(event.isCollapsed);
            });
        });

        dockview.fromJSON({
            grid: rowOf([{ id: 'center', views: ['c1'], activeView: 'c1' }]),
            panels: panelsState(['c1', 'e1']),
            edgeGroups: {
                left: {
                    size: 200,
                    visible: true,
                    collapsed: true,
                    group: {
                        id: 'left-group',
                        views: ['e1'],
                        activeView: 'e1',
                    },
                },
            },
        });
        expect(leftEdge().api.isCollapsed()).toBe(true);
        expect(events).toEqual([true]);
    });

    test('fromJSON restoring an expanded edge group over a live one ends expanded', () => {
        withLeftEdge(['e1']);
        const json = dockview.toJSON();
        const edge = leftEdge();
        const events: boolean[] = [];
        edge.api.onDidCollapsedChange((event) => {
            events.push(event.isCollapsed);
        });

        dockview.fromJSON(json);
        expect(leftEdge()).toBe(edge);
        expect(edge.api.isCollapsed()).toBe(false);
        expect(events[events.length - 1] ?? false).toBe(false);
        expect(panel('e1').api.isVisible).toBe(true);
    });

    test('moving a panel from a collapsed edge group to the grid shows it, and moving it back hides it', () => {
        withLeftEdge(['e1', 'e2']);
        const edge = leftEdge();
        edge.api.collapse();
        const e2 = panel('e2');

        e2.api.moveTo({ group: panel('c1').group });
        expect(e2.api.isVisible).toBe(true);

        e2.api.moveTo({ group: edge });
        expect(e2.api.isVisible).toBe(false);
    });

    test('peek shows the active panel, and tab switches and closing follow it', () => {
        withLeftEdge(['e1', 'e2']);
        const edge = leftEdge();
        edge.api.collapse();
        seen.e1 = [];
        seen.e2 = [];

        dockview.setEdgeGroupPeeking(edge, true);
        expect(panel('e2').api.isVisible).toBe(true);

        panel('e1').api.setActive();
        expect(panel('e1').api.isVisible).toBe(true);
        expect(panel('e2').api.isVisible).toBe(false);

        dockview.setEdgeGroupPeeking(edge, false);
        expect(panel('e1').api.isVisible).toBe(false);

        expect(seen.e2).toEqual([true, false]);
        expect(seen.e1).toEqual([true, false]);
    });

    test('hiding a peeking edge group hides its panel, and showing it again shows it', () => {
        withLeftEdge(['e1']);
        const edge = leftEdge();
        edge.api.collapse();
        dockview.setEdgeGroupPeeking(edge, true);
        seen.e1 = [];

        dockview.setEdgeGroupVisible('left', false);
        expect(panel('e1').api.isVisible).toBe(false);

        dockview.setEdgeGroupVisible('left', true);
        expect(panel('e1').api.isVisible).toBe(true);
        expect(seen.e1).toEqual([false, true]);
    });

    test('hiding an edge group hides its panel and the group', () => {
        withLeftEdge(['e1']);
        const edge = leftEdge();

        dockview.setEdgeGroupVisible('left', false);
        expect(edge.api.isVisible).toBe(false);
        expect(panel('e1').api.isVisible).toBe(false);

        dockview.setEdgeGroupVisible('left', true);
        expect(edge.api.isVisible).toBe(true);
        expect(panel('e1').api.isVisible).toBe(true);
    });
});
