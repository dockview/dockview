import { DockviewComponent } from '../../dockview/dockviewComponent';
import type {
    GroupPanelPartInitParameters,
    IContentRenderer,
} from '../../dockview/types';
import type { GroupviewPanelState } from '../../dockview/types';
import { Orientation } from '../../splitview/splitview';

/**
 * DV-122: a dockview panel's `isVisible` starts `false`, so a renderer's
 * `init()` sees `false`, and only a panel that is shown gets a `true`.
 *
 * `seen[id]` is what a renderer observes: the value at `init()`, then every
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
