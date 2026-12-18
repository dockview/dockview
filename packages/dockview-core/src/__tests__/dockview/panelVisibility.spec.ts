import { DockviewComponent } from '../../dockview/dockviewComponent';
import { Orientation } from '../../splitview/splitview';
import {
    GroupPanelPartInitParameters,
    IContentRenderer,
} from '../../dockview/types';

/**
 * DV-121 / DV-122: what `panel.api.isVisible` reports, at a renderer's
 * `init()` and through every later `onDidVisibilityChange`.
 *
 * `seen[id]` is the visibility sequence a renderer observes: the value at
 * `init()` followed by every event.
 */
let seen: Record<string, boolean[]> = {};

class RecordingRenderer implements IContentRenderer {
    readonly element = document.createElement('div');
    constructor(private readonly id: string) {}
    init(params: GroupPanelPartInitParameters): void {
        seen[this.id] = [params.api.isVisible];
        params.api.onDidVisibilityChange((e) =>
            seen[this.id].push(e.isVisible)
        );
    }
    layout(): void {}
    dispose(): void {}
}

function create(): DockviewComponent {
    const c = document.createElement('div');
    document.body.appendChild(c);
    const dv = new DockviewComponent(c, {
        createComponent: (o) => new RecordingRenderer(o.id),
    });
    dv.layout(1000, 800);
    return dv;
}

function panelsState(ids: string[]) {
    const r: Record<string, any> = {};
    for (const id of ids) r[id] = { id, contentComponent: 'x', title: id };
    return r;
}

function grid(groups: { id: string; views: string[]; activeView: string }[]) {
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

function visible(dv: DockviewComponent, id: string): boolean {
    return dv.getGroupPanel(id)!.api.isVisible;
}

function withLeftEdge(dv: DockviewComponent, ids: string[]): void {
    dv.addPanel({ id: 'c1', component: 'x' });
    dv.addEdgeGroup('left', { id: 'edge', initialSize: 200 });
    for (const id of ids) {
        dv.addPanel({
            id,
            component: 'x',
            position: { referenceGroup: 'edge', direction: 'within' },
        });
    }
}

beforeEach(() => {
    seen = {};
});

describe('DV-122: isVisible at init and during batches', () => {
    test('fromJSON 2 groups x 4 panels: init sees false, only the shown panels get one true', () => {
        const dv = create();
        dv.fromJSON({
            activeGroup: 'g2',
            grid: grid([
                { id: 'g1', views: ['a1', 'a2', 'a3', 'a4'], activeView: 'a2' },
                { id: 'g2', views: ['b1', 'b2', 'b3', 'b4'], activeView: 'b3' },
            ]),
            panels: panelsState(['a1', 'a2', 'a3', 'a4', 'b1', 'b2', 'b3', 'b4']),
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
        dv.dispose();
    });

    test('addPanel batch without inactive: each panel goes false -> true once, no flicker', () => {
        const dv = create();
        dv.addPanel({ id: 'p1', component: 'x' });
        for (const id of ['p2', 'p3']) {
            dv.addPanel({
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
        dv.dispose();
    });

    test('addPanel batch with inactive: inactive panels see no events at all', () => {
        const dv = create();
        dv.addPanel({ id: 'p1', component: 'x' });
        for (const id of ['p2', 'p3']) {
            dv.addPanel({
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
        dv.dispose();
    });

    test('moving the visible panel to another group does not flicker', () => {
        const dv = create();
        dv.addPanel({ id: 'p1', component: 'x' });
        dv.addPanel({
            id: 'p2',
            component: 'x',
            position: { referencePanel: 'p1', direction: 'right' },
        });
        seen.p1 = [];
        dv.getGroupPanel('p1')!.api.moveTo({
            group: dv.getGroupPanel('p2')!.group,
        });
        expect(dv.getGroupPanel('p1')!.api.isVisible).toBe(true);
        expect(seen.p1).toEqual([]);
        dv.dispose();
    });

    test('regression: hiding a grid group hides its active panel', () => {
        const dv = create();
        dv.addPanel({ id: 'p1', component: 'x' });
        dv.addPanel({
            id: 'p2',
            component: 'x',
            position: { referencePanel: 'p1', direction: 'right' },
        });
        dv.getGroupPanel('p1')!.group.api.setVisible(false);
        expect(visible(dv, 'p1')).toBe(false);
        dv.getGroupPanel('p1')!.group.api.setVisible(true);
        expect(visible(dv, 'p1')).toBe(true);
        expect(seen.p1).toEqual([false, true, false, true]);
        dv.dispose();
    });
});

describe('group visibility counts for newly active panels', () => {
    // On master this reports true: runEvents ignored group visibility.
    test('activating a panel inside a hidden grid group keeps it hidden', () => {
        const dv = create();
        dv.addPanel({ id: 'p1', component: 'x' });
        dv.addPanel({
            id: 'p2',
            component: 'x',
            position: { referencePanel: 'p1', direction: 'right' },
        });
        dv.addPanel({
            id: 'p3',
            component: 'x',
            inactive: true,
            position: { referencePanel: 'p1', direction: 'within' },
        });
        dv.getGroupPanel('p1')!.group.api.setVisible(false);
        dv.getGroupPanel('p3')!.api.setActive();
        expect(visible(dv, 'p3')).toBe(false);
        dv.dispose();
    });
});

describe('DV-121: edge group collapse and peek', () => {
    test('collapse hides the active panel and the group; expand shows them', () => {
        const dv = create();
        withLeftEdge(dv, ['e1', 'e2']);
        const edge = dv.getEdgeGroupPanel('left')!;
        seen.e1 = [];
        seen.e2 = [];

        edge.api.collapse();
        expect(edge.api.isCollapsed()).toBe(true);
        expect(visible(dv, 'e2')).toBe(false);
        expect(edge.api.isVisible).toBe(false);

        edge.api.expand();
        expect(visible(dv, 'e2')).toBe(true);
        expect(edge.api.isVisible).toBe(true);

        expect(seen.e2).toEqual([false, true]);
        expect(seen.e1).toEqual([]); // inactive: nothing to report
        dv.dispose();
    });

    test('switching tabs inside a collapsed edge group keeps both hidden', () => {
        const dv = create();
        withLeftEdge(dv, ['e1', 'e2']);
        dv.getEdgeGroupPanel('left')!.api.collapse();
        seen.e1 = [];
        dv.getGroupPanel('e1')!.api.setActive();
        expect(visible(dv, 'e1')).toBe(false);
        expect(seen.e1).toEqual([]);
        dv.dispose();
    });

    test('fromJSON with a collapsed edge group: nothing in it reports visible', () => {
        const dv = create();
        dv.fromJSON({
            activeGroup: 'center',
            grid: grid([{ id: 'center', views: ['c1'], activeView: 'c1' }]),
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
        } as any);
        const left = dv.getEdgeGroupPanel('left')!;
        expect(left.api.isCollapsed()).toBe(true);
        expect(left.api.isVisible).toBe(false);
        expect(visible(dv, 'e2')).toBe(false);
        expect(seen.e2).toEqual([false]);
        expect(seen.c1).toEqual([false, true]);
        dv.dispose();
    });

    test('fromJSON collapse fires onDidCollapsedChange', () => {
        const dv = create();
        withLeftEdge(dv, ['e1']);
        const json = dv.toJSON();
        (json as any).edgeGroups.left.collapsed = true;
        const edge = dv.getEdgeGroupPanel('left')!;
        const events: boolean[] = [];
        edge.api.onDidCollapsedChange((e) => events.push(e.isCollapsed));
        dv.fromJSON(json);
        // the edge group is structural and survives fromJSON
        expect(dv.getEdgeGroupPanel('left')).toBe(edge);
        expect(edge.api.isCollapsed()).toBe(true);
        expect(events).toEqual([true]);
        dv.dispose();
    });

    test('fromJSON creating a collapsed edge group fires onDidCollapsedChange', () => {
        const dv = create();
        const collapsedEvents: boolean[] = [];
        dv.onDidAddGroup((g) =>
            g.api.onDidCollapsedChange((e) =>
                collapsedEvents.push(e.isCollapsed)
            )
        );
        dv.fromJSON({
            grid: grid([{ id: 'center', views: ['c1'], activeView: 'c1' }]),
            panels: panelsState(['c1', 'e1']),
            edgeGroups: {
                left: {
                    size: 200,
                    visible: true,
                    collapsed: true,
                    group: { id: 'left-group', views: ['e1'], activeView: 'e1' },
                },
            },
        } as any);
        expect(dv.getEdgeGroupPanel('left')!.api.isCollapsed()).toBe(true);
        expect(collapsedEvents).toEqual([true]);
        dv.dispose();
    });

    test('fromJSON restoring an expanded edge group over a live one reports the expand', () => {
        const dv = create();
        withLeftEdge(dv, ['e1']);
        const json = dv.toJSON(); // expanded
        const edge = dv.getEdgeGroupPanel('left')!;
        const events: boolean[] = [];
        edge.api.onDidCollapsedChange((e) => events.push(e.isCollapsed));
        dv.fromJSON(json);
        expect(dv.getEdgeGroupPanel('left')).toBe(edge);
        expect(edge.api.isCollapsed()).toBe(false);
        // whatever fired in between, the last event must match the state
        // (on master: [true], from the clear emptying the edge group)
        expect(events.length === 0 || events[events.length - 1] === false).toBe(
            true
        );
        expect(visible(dv, 'e1')).toBe(true);
        dv.dispose();
    });

    test('moving a panel from a collapsed edge group to the grid shows it, and back hides it', () => {
        const dv = create();
        withLeftEdge(dv, ['e1', 'e2']);
        dv.getEdgeGroupPanel('left')!.api.collapse();
        const e2 = dv.getGroupPanel('e2')!;
        const center = dv.getGroupPanel('c1')!.group;

        e2.api.moveTo({ group: center });
        expect(e2.api.isVisible).toBe(true);

        e2.api.moveTo({ group: dv.getEdgeGroupPanel('left')! });
        expect(e2.api.isVisible).toBe(false);
        dv.dispose();
    });

    test('peek shows the active panel; switching peeked tab and closing follow', () => {
        const dv = create();
        withLeftEdge(dv, ['e1', 'e2']);
        const edge = dv.getEdgeGroupPanel('left')!;
        edge.api.collapse();
        seen.e1 = [];
        seen.e2 = [];

        // the auto-hide module (enterprise) drives this host seam
        dv.setEdgeGroupPeeking(edge, true);
        expect(visible(dv, 'e2')).toBe(true);

        dv.getGroupPanel('e1')!.api.setActive();
        expect(visible(dv, 'e1')).toBe(true);
        expect(visible(dv, 'e2')).toBe(false);

        dv.setEdgeGroupPeeking(edge, false);
        expect(visible(dv, 'e1')).toBe(false);

        expect(seen.e2).toEqual([true, false]);
        expect(seen.e1).toEqual([true, false]);
        dv.dispose();
    });

    test('hiding an edge group (setEdgeGroupVisible false) hides its panel and the group', () => {
        const dv = create();
        withLeftEdge(dv, ['e1']);
        const edge = dv.getEdgeGroupPanel('left')!;
        dv.setEdgeGroupVisible('left', false);
        expect(edge.api.isVisible).toBe(false);
        expect(visible(dv, 'e1')).toBe(false);
        dv.setEdgeGroupVisible('left', true);
        expect(edge.api.isVisible).toBe(true);
        expect(visible(dv, 'e1')).toBe(true);
        dv.dispose();
    });
});
