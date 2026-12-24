import {
    DockviewComponent,
    type DockviewGroupLocation,
    type DockviewGroupPanel,
    getGridLocation,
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
 * own groups. The restored maximised states rebuild that layout from
 * `toJSON`, so their hidden panels start with no content.
 *
 * Each operation checks that it did its work, and every operation but
 * `clear` leaves the panels a state shows in the places it shows them, and
 * a maximise as the state left it unless the operation maximises, exits or
 * moves a grid group, with any popout window the operation restores open
 * before the checks.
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

function floatingGroup(dockview: DockviewComponent): void {
    addTabs(dockview, ['f', 'g'], { referencePanel: 'm', direction: 'below' });
    dockview.addFloatingGroup(group(dockview, 'f'));
}

async function popoutGroup(dockview: DockviewComponent): Promise<void> {
    addTabs(dockview, ['p', 'q'], { referencePanel: 'm', direction: 'below' });
    await dockview.addPopoutGroup(group(dockview, 'p'));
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
        floatingGroup,
        { a: 'grid', m: 'grid', f: 'floating' },
    ],
    [
        'a panel in a popout group',
        popoutGroup,
        { a: 'grid', m: 'grid', p: 'popout' },
    ],
    [
        'a grid group maximised and a floating group',
        (d) => {
            floatingGroup(d);
            group(d, 'm').api.maximize();
        },
        { m: 'grid', f: 'floating' },
    ],
    [
        'a grid group maximised and a popout group',
        async (d) => {
            await popoutGroup(d);
            group(d, 'm').api.maximize();
        },
        { m: 'grid', p: 'popout' },
    ],
    [
        'a grid group maximised and an edge group collapsed',
        (d) => {
            edgeGroup(d);
            d.getEdgeGroup('left')?.collapse();
            group(d, 'm').api.maximize();
        },
        { m: 'grid' },
    ],
    [
        'a grid group maximised and an edge group peeking',
        (d) => {
            d.updateOptions({ autoHideEdgeGroups: true });
            edgeGroup(d);
            d.autoHideEdgeGroup('left');
            group(d, 'm').api.maximize();
            d.api.peekEdgeGroup('left', true);
        },
        { m: 'grid', x: 'edge' },
    ],
    [
        'a restored layout maximised with an edge group collapsed',
        (d) => {
            edgeGroup(d);
            d.getEdgeGroup('left')?.collapse();
            group(d, 'a').api.maximize();
            d.fromJSON(d.toJSON());
        },
        { a: 'grid' },
    ],
    [
        'a restored layout maximised with a floating group',
        (d) => {
            floatingGroup(d);
            group(d, 'a').api.maximize();
            d.fromJSON(d.toJSON());
        },
        { a: 'grid', f: 'floating' },
    ],
    [
        'a restored layout maximised with a popout group',
        async (d) => {
            await popoutGroup(d);
            group(d, 'a').api.maximize();
            d.fromJSON(d.toJSON());
            await popoutsRestored(d);
        },
        { a: 'grid', p: 'popout' },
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
            // a step that shows nothing, so undo restores the state itself
            d.addPanel({
                id: 'z',
                component: 'x',
                inactive: true,
                position: { referencePanel: 'a', direction: 'within' },
            });
            expect(d.canUndo).toBe(true);
            d.undo();
            expect(d.getGroupPanel('z')).toBeUndefined();
            expect(d.canRedo).toBe(true);
            d.redo();
            expect(d.canRedo).toBe(false);
            expect(d.getGroupPanel('z')?.api.isVisible).toBe(false);
        },
    ],
    [
        'clear',
        (d) => {
            d.clear();
            expect(d.panels).toEqual([]);
        },
    ],
    [
        'moving a group',
        (d) => {
            const from = getGridLocation(group(d, 'a').element);
            d.moveGroupOrPanel({
                from: { groupId: group(d, 'a').id },
                to: { group: group(d, 'm'), position: 'bottom' },
            });
            expect(getGridLocation(group(d, 'a').element)).not.toEqual(from);
        },
    ],
    [
        'maximising or exiting',
        (d) => {
            const maximised = d.hasMaximizedGroup();
            if (maximised) {
                d.exitMaximizedGroup();
            } else {
                group(d, 'm').api.maximize();
            }
            expect(d.hasMaximizedGroup()).toBe(!maximised);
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
 * Let the popout windows a restore schedules open: `fromJSON` opens each on
 * a timer and `popoutRestorationPromise` settles once they have loaded.
 */
async function popoutsRestored(dockview: DockviewComponent): Promise<void> {
    const restored = dockview.popoutRestorationPromise;
    jest.advanceTimersByTime(0);
    await restored;
    await settle();
}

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

    test.each(operations)('%s', async (name, run) => {
        const dockview = await build(setup);
        const before = new Map(dockview.panels.map((p) => [p.id, p]));
        const partsBefore = new Set(parts);
        const liveBefore = parts.filter((p) => !p.disposed);
        const maximised = dockview.hasMaximizedGroup();

        await run(dockview);
        await popoutsRestored(dockview);

        if (name !== 'clear') {
            expect(
                Object.keys(shown).map((id) => [
                    id,
                    dockview.getGroupPanel(id)?.api.location.type,
                ])
            ).toEqual(Object.entries(shown));
        }
        if (name === 'moving a group') {
            // a move in the grid ends a maximise
            expect(dockview.hasMaximizedGroup()).toBe(false);
        } else if (name !== 'clear' && name !== 'maximising or exiting') {
            expect(dockview.hasMaximizedGroup()).toBe(maximised);
        }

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
