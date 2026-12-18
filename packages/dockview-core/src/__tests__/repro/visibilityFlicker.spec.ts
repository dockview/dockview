import { DockviewComponent } from '../../dockview/dockviewComponent';
import { Orientation } from '../../splitview/splitview';
import {
    GroupPanelPartInitParameters,
    IContentRenderer,
} from '../../dockview/types';

/**
 * Repro: what a lazy content renderer observes during fromJSON / addPanel
 * batches. Records api.isVisible/isActive at init() and every visibility /
 * active event, per panel, into one global ordered log.
 */
type Entry = string;
let log: Entry[] = [];

class RecordingRenderer implements IContentRenderer {
    readonly element = document.createElement('div');
    constructor(private readonly id: string) {}
    init(params: GroupPanelPartInitParameters): void {
        const api = params.api;
        log.push(
            `${this.id} init isVisible=${api.isVisible} isActive=${api.isActive} groupVisible=${api.group?.api.isVisible}`
        );
        api.onDidVisibilityChange((e) =>
            log.push(`${this.id} vis=${e.isVisible}`)
        );
        api.onDidActiveChange((e) => log.push(`${this.id} active=${e.isActive}`));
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

function dump(name: string, dv: DockviewComponent) {
    const finalState = dv.panels
        .map((p) => `${p.id}:${p.api.isVisible ? 'V' : '-'}`)
        .join(' ');
    // eslint-disable-next-line no-console
    console.log(`=== ${name} ===\n${log.join('\n')}\nFINAL ${finalState}`);
}

beforeEach(() => {
    log = [];
});

test('a. fromJSON 2 groups x 4 panels', () => {
    const dv = create();
    const g1 = ['a1', 'a2', 'a3', 'a4'];
    const g2 = ['b1', 'b2', 'b3', 'b4'];
    dv.fromJSON({
        activeGroup: 'g2',
        grid: {
            root: {
                type: 'branch',
                data: [
                    {
                        type: 'leaf',
                        data: { id: 'g1', views: g1, activeView: 'a2' },
                        size: 500,
                    },
                    {
                        type: 'leaf',
                        data: { id: 'g2', views: g2, activeView: 'b3' },
                        size: 500,
                    },
                ],
                size: 800,
            },
            width: 1000,
            height: 800,
            orientation: Orientation.HORIZONTAL,
        },
        panels: panelsState([...g1, ...g2]),
    });
    dump('a. fromJSON', dv);
    dv.dispose();
});

test('b. five addPanel calls, no inactive', () => {
    const dv = create();
    dv.addPanel({ id: 'p1', component: 'x' });
    for (const id of ['p2', 'p3', 'p4', 'p5']) {
        dv.addPanel({
            id,
            component: 'x',
            position: { referencePanel: 'p1', direction: 'within' },
        });
    }
    dump('b. addPanel x5', dv);
    dv.dispose();
});

test('c. five addPanel calls, inactive on all but first', () => {
    const dv = create();
    dv.addPanel({ id: 'p1', component: 'x' });
    for (const id of ['p2', 'p3', 'p4', 'p5']) {
        dv.addPanel({
            id,
            component: 'x',
            inactive: true,
            position: { referencePanel: 'p1', direction: 'within' },
        });
    }
    dump('c. addPanel x5 inactive', dv);
    dv.dispose();
});

test('d. fromJSON with collapsed left edge group', () => {
    const dv = create();
    dv.fromJSON({
        activeGroup: 'center',
        grid: {
            root: {
                type: 'branch',
                data: [
                    {
                        type: 'leaf',
                        data: { id: 'center', views: ['c1'], activeView: 'c1' },
                        size: 1000,
                    },
                ],
                size: 800,
            },
            width: 1000,
            height: 800,
            orientation: Orientation.HORIZONTAL,
        },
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
    log.push(
        `edge collapsed=${(dv as any)._shellManager?.isEdgeGroupCollapsed('left')} leftGroup.api.isVisible=${left.api.isVisible}`
    );
    dump('d. fromJSON collapsed edge', dv);
    dv.dispose();
});
