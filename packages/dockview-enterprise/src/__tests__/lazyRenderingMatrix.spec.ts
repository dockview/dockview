import {
    DockviewComponent,
    type DockviewGroupLocation,
    type DockviewGroupPanel,
    type GroupPanelPartInitParameters,
    type IContentRenderer,
    type IDockviewPanel,
} from 'dockview';
import { setupMockWindow } from '../../../dockview-core/src/__tests__/__mocks__/mockWindow';

/**
 * Lazy rendering invariants for each place a group can be, under each
 * operation that rebuilds, moves or re-shows groups:
 *
 * (a) content is created during the operation only for a panel it leaves
 *     visible, and none of it is disposed again;
 * (b) a panel visible after the operation has content, and a panel kept
 *     across it was not released on the way;
 * (c) `releaseAfterMs` releases neither a visible panel nor one held behind
 *     a maximised group.
 *
 * Every state starts from G1 [a, b, c] (`a` active, `b` shown once, `c`
 * never shown) and G2 [m, n] to its right (`n` never shown), then adds its
 * own groups. The restored maximised state rebuilds that layout from
 * `toJSON`, so its hidden panels start with no content.
 */

const RELEASE_AFTER_MS = 1000;

let parts: Part[] = [];

class Part implements IContentRenderer {
    readonly element = document.createElement('div');
    disposed = false;

    constructor(readonly id: string) {
        parts.push(this);
    }
    init(_params: GroupPanelPartInitParameters): void {
        // noop
    }
    dispose(): void {
        this.disposed = true;
    }
}

type Setup = (dockview: DockviewComponent) => void | Promise<void>;
type Operation = (dockview: DockviewComponent) => void | Promise<void>;

function panel(dockview: DockviewComponent, id: string): IDockviewPanel {
    const found = dockview.getGroupPanel(id);
    if (!found) {
        throw new Error(`no panel ${id}`);
    }
    return found;
}

function group(dockview: DockviewComponent, id: string): DockviewGroupPanel {
    return panel(dockview, id).group;
}

/** Panels `ids` added to one place, the first one active. */
function addTabs(
    dockview: DockviewComponent,
    ids: string[],
    position: Parameters<DockviewComponent['addPanel']>[0]['position']
): void {
    dockview.addPanel({ id: ids[0], component: 'x', position });
    for (const id of ids.slice(1)) {
        dockview.addPanel({
            id,
            component: 'x',
            inactive: true,
            position: { referencePanel: ids[0], direction: 'within' },
        });
    }
}

function edgeGroup(dockview: DockviewComponent): void {
    dockview.addEdgeGroup('left', { id: 'edge', initialSize: 200 });
    addTabs(dockview, ['x', 'y'], { referenceGroup: 'edge' });
}

/** A state's setup, and where its shown panels are once it has run. */
type State = [
    name: string,
    setup: Setup,
    shown: Record<string, DockviewGroupLocation['type']>,
];

const states: State[] = [
    ['normal', () => undefined, { a: 'grid', m: 'grid' }],
    [
        'a grid group maximised',
        (d) => group(d, 'm').api.maximize(),
        { m: 'grid' },
    ],
    [
        'a restored layout with its first group maximised',
        (d) => {
            group(d, 'a').api.maximize();
            d.fromJSON(d.toJSON());
        },
        { a: 'grid' },
    ],
    [
        'an edge group collapsed',
        (d) => {
            edgeGroup(d);
            d.getEdgeGroup('left')?.collapse();
        },
        { a: 'grid', m: 'grid' },
    ],
    [
        'an edge group peeking',
        (d) => {
            d.updateOptions({ autoHideEdgeGroups: true });
            edgeGroup(d);
            d.autoHideEdgeGroup('left');
            d.api.peekEdgeGroup('left', true);
        },
        { a: 'grid', m: 'grid', x: 'edge' },
    ],
    [
        'a panel in a floating group',
        (d) => {
            addTabs(d, ['f', 'g'], { referencePanel: 'm', direction: 'below' });
            d.addFloatingGroup(group(d, 'f'));
        },
        { a: 'grid', m: 'grid', f: 'floating' },
    ],
    [
        'a panel in a popout group',
        async (d) => {
            addTabs(d, ['p', 'q'], { referencePanel: 'm', direction: 'below' });
            await d.addPopoutGroup(group(d, 'p'));
        },
        { a: 'grid', m: 'grid', p: 'popout' },
    ],
];

const operations: [string, Operation][] = [
    ['toJSON', (d) => void d.toJSON()],
    ['fromJSON', (d) => d.fromJSON(d.toJSON())],
    [
        'fromJSON with reuseExistingPanels',
        (d) => d.fromJSON(d.toJSON(), { reuseExistingPanels: true }),
    ],
    [
        'undo then redo',
        (d) => {
            d.undo();
            d.redo();
        },
    ],
    ['clear', (d) => d.clear()],
    [
        'moving a group',
        (d) =>
            d.moveGroupOrPanel({
                from: { groupId: group(d, 'a').id },
                to: { group: group(d, 'm'), position: 'bottom' },
            }),
    ],
    [
        'maximising or exiting',
        (d) => {
            if (d.hasMaximizedGroup()) {
                d.exitMaximizedGroup();
            } else {
                group(d, 'm').api.maximize();
            }
        },
    ],
];

async function build(setup: Setup): Promise<DockviewComponent> {
    const dockview = new DockviewComponent(document.createElement('div'), {
        createComponent: (o) => new Part(o.id),
        defaultRenderer: 'lazy',
        lazyRendering: { releaseAfterMs: RELEASE_AFTER_MS },
        layoutHistory: { enabled: true, undoableProgrammaticMutations: true },
    });
    dockview.layout(1000, 800);
    addTabs(dockview, ['a', 'b', 'c'], undefined);
    panel(dockview, 'b').api.setActive();
    panel(dockview, 'a').api.setActive();
    addTabs(dockview, ['m', 'n'], { referencePanel: 'a', direction: 'right' });
    await setup(dockview);
    await Promise.resolve();
    return dockview;
}

const settle = () => Promise.resolve();

/**
 * Advance fake timers in steps, running microtasks between them as the
 * event loop would, so a timer callback's follow-up microtask runs before
 * a later timer is due.
 */
async function passTime(ms: number): Promise<void> {
    const step = RELEASE_AFTER_MS / 10;
    for (let elapsed = 0; elapsed < ms; elapsed += step) {
        jest.advanceTimersByTime(step);
        await settle();
    }
}

beforeEach(() => {
    parts = [];
    jest.useFakeTimers();
    window.open = () =>
        Object.assign(setupMockWindow(), {
            focus: () => {
                // noop
            },
        });
});

afterEach(() => {
    jest.useRealTimers();
});

describe.each(states)('lazy rendering with %s', (_, setup, shown) => {
    test('the setup shows the panels it says, where it says', async () => {
        const dockview = await build(setup);

        expect(
            Object.fromEntries(
                dockview.panels
                    .filter((p) => p.api.isVisible)
                    .map((p) => [p.id, p.api.location.type])
            )
        ).toEqual(shown);
        dockview.dispose();
    });

    test.each(operations)('%s', async (_, run) => {
        const dockview = await build(setup);
        const before = new Map(dockview.panels.map((p) => [p.id, p]));
        const partsBefore = new Set(parts);
        const liveBefore = parts.filter((p) => !p.disposed);

        await run(dockview);
        await settle();

        const releasedDuring = (id: string) =>
            liveBefore.some((p) => p.id === id && p.disposed);
        const isHeld = (p: IDockviewPanel) =>
            dockview.hasMaximizedGroup() &&
            !dockview.isMaximizedGroup(p.api.group);
        const visible = dockview.panels.filter((p) => p.api.isVisible);

        // (a)
        expect(
            parts
                .filter(
                    (p) =>
                        !partsBefore.has(p) &&
                        (p.disposed ||
                            !dockview.getGroupPanel(p.id)?.api.isVisible)
                )
                .map((p) => p.id)
        ).toEqual([]);

        // (b)
        expect(
            visible
                .filter(
                    (p) =>
                        !p.api.isContentCreated ||
                        (before.get(p.id) === p && releasedDuring(p.id))
                )
                .map((p) => p.id)
        ).toEqual([]);

        // (c)
        const kept = dockview.panels.filter(
            (p) => (p.api.isVisible || isHeld(p)) && p.api.isContentCreated
        );
        await passTime(RELEASE_AFTER_MS * 10);
        expect(
            kept.filter((p) => !p.api.isContentCreated).map((p) => p.id)
        ).toEqual([]);

        dockview.dispose();
    });
});
