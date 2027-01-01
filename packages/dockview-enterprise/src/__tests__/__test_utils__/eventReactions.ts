// Apps change the layout from inside its events, while the operation that
// fired them may still be going on. Every operation is run with a listener of
// each event it fires, doing each thing an app is likely to do there, the
// first time the event fires and, if it does so more than once, the last, for
// `eventReactionMatrix.<n>.spec.ts`. Afterwards everything must agree about
// the layout, as after each step of the fuzz tests.
import { DockviewComponent, type DockviewGroupPanel } from 'dockview-core';
import { mockPopoutWindows } from '../../../../dockview-core/src/__tests__/__test_utils__/layoutActions';
import {
    create,
    findProblems,
    Listener,
    mockFloatingSizes,
    restored,
    settle,
} from './dockviewFuzz';

type Dockview = DockviewComponent;

const panel = ({ api }: Dockview, id: string) => api.getPanel(id)!;
const group = (dockview: Dockview, id: string) =>
    panel(dockview, id).group as DockviewGroupPanel;
const popout = (dockview: Dockview, id: string) =>
    dockview.api.addPopoutGroup(group(dockview, id));
const closeWindow = ({ api }: Dockview, id: string) =>
    api
        .getPopouts()
        .find((entry) => entry.group === api.getPanel(id)?.group)
        ?.window.close();

/**
 * `a` and `b` share a group, `c` and `other` have one each in the grid, `edge`
 * is in an edge group, `float` in a floating window and `popped` in a popout.
 */
async function arrange(): Promise<Dockview> {
    const dockview = create();
    const add = (id: string, options: object = {}) =>
        dockview.api.addPanel({ id, component: 'default', ...options });
    add('a');
    add('b');
    add('c', { position: { direction: 'right' } });
    add('float', { floating: { width: 300, height: 200 } });
    dockview.api.addEdgeGroup('left', { id: 'edge-group' });
    add('edge', { position: { referenceGroup: 'edge-group' } });
    add('popped', { position: { direction: 'right' } });
    await popout(dockview, 'popped');
    panel(dockview, 'a').api.setActive();
    return dockview;
}

type Run = (dockview: Dockview) => unknown;

const popOutA: Run = (dockview) => popout(dockview, 'a');
const popOutFloat: Run = (dockview) => popout(dockview, 'float');
const move =
    (id: string, position: 'center' | 'right', to = 'c'): Run =>
    (dockview) =>
        group(dockview, id).api.moveTo({
            group: group(dockview, to),
            position,
        });

const groupTab: Run = (dockview) => {
    const { model } = group(dockview, 'a');
    const { id } = model.createTabGroup({ label: 'tabs' });
    model.addPanelToTabGroup(id, 'a');
    model.addPanelToTabGroup(id, 'b');
};
const moveTabGroup =
    (position: 'center' | 'right'): Run =>
    (dockview) => {
        const { id: groupId, model } = group(dockview, 'a');
        dockview.moveGroupOrPanel({
            from: { groupId, tabGroupId: model.getTabGroups()[0].id },
            to: { group: group(dockview, 'c'), position },
        });
    };

/** Each operation, and what is done before it. */
const OPERATIONS: Record<string, { before?: Run; run: Run }> = {
    'add a panel': {
        run: ({ api }) => api.addPanel({ id: 'new', component: 'default' }),
    },
    'close a panel': { run: (d) => panel(d, 'a').api.close() },
    'close a group': { run: (d) => group(d, 'a').api.close() },
    'close a floating panel': { run: (d) => panel(d, 'float').api.close() },
    'close a popped out group': {
        before: popOutA,
        run: (d) => group(d, 'a').api.close(),
    },
    clear: { before: popOutA, run: ({ api }) => api.clear() },
    'move a panel': {
        run: (d) => panel(d, 'a').api.moveTo({ group: group(d, 'c') }),
    },
    'move the only panel of a group': {
        run: (d) => panel(d, 'c').api.moveTo({ group: group(d, 'a') }),
    },
    'split off a panel': {
        run: (d) =>
            panel(d, 'a').api.moveTo({
                group: group(d, 'c'),
                position: 'bottom',
            }),
    },
    'merge a group': { run: move('a', 'center') },
    'merge a popped out group': {
        before: popOutA,
        run: move('a', 'center'),
    },
    'merge a group into an edge group': {
        run: move('a', 'center', 'edge'),
    },
    'merge a tab group': {
        before: groupTab,
        run: moveTabGroup('center'),
    },
    'split off a tab group': {
        before: groupTab,
        run: moveTabGroup('right'),
    },
    'split off a popped out panel': {
        run: (d) =>
            panel(d, 'popped').api.moveTo({
                group: group(d, 'c'),
                position: 'right',
            }),
    },
    'merge a popped out panel': {
        run: (d) => panel(d, 'popped').api.moveTo({ group: group(d, 'c') }),
    },
    'split off a floating panel': {
        run: (d) =>
            panel(d, 'float').api.moveTo({
                group: group(d, 'c'),
                position: 'right',
            }),
    },
    'split off an edge panel': {
        run: (d) =>
            panel(d, 'edge').api.moveTo({
                group: group(d, 'c'),
                position: 'right',
            }),
    },
    'dock an edge group': { run: move('edge', 'right') },
    'dock a floating group': { run: move('float', 'right') },
    'dock a popped out group': { before: popOutA, run: move('a', 'right') },
    'float a panel': {
        run: (d) => d.api.addFloatingGroup(panel(d, 'a')),
    },
    'float a group': {
        run: (d) => d.api.addFloatingGroup(group(d, 'a')),
    },
    'float a popped out group': {
        before: popOutA,
        run: (d) => d.api.addFloatingGroup(group(d, 'a')),
    },
    'pop out a panel': {
        run: (d) => d.api.addPopoutGroup(panel(d, 'a')),
    },
    'pop out a group': { run: popOutA },
    'pop out a floating group': { run: popOutFloat },
    'pop out a group again': { before: popOutA, run: popOutA },
    'pop out a panel of a popout': {
        before: popOutA,
        run: (d) => d.api.addPopoutGroup(panel(d, 'a')),
    },
    'close a popout window': {
        before: popOutA,
        run: (d) => closeWindow(d, 'a'),
    },
    'close the popout window of a floating group': {
        before: popOutFloat,
        run: (d) => closeWindow(d, 'float'),
    },
    'load a layout': {
        before: popOutA,
        run: ({ api }) =>
            api.fromJSON(JSON.parse(JSON.stringify(api.toJSON()))),
    },
    'undo a move': {
        before: (d) => panel(d, 'a').api.moveTo({ group: group(d, 'c') }),
        run: ({ api }) => api.undo(),
    },
    'undo a popout': { before: popOutA, run: ({ api }) => api.undo() },
    maximise: { run: (d) => panel(d, 'a').api.maximize() },
    'exit maximise': {
        before: (d) => panel(d, 'a').api.maximize(),
        run: ({ api }) => api.exitMaximizedGroup(),
    },
    'hide a group': { run: (d) => group(d, 'a').api.setVisible(false) },
    'hide a panel': { run: (d) => panel(d, 'a').api.setHidden(true) },
    'show a panel': {
        before: (d) => panel(d, 'a').api.setHidden(true),
        run: (d) => panel(d, 'a').api.setHidden(false),
    },
    'activate a panel': { run: (d) => panel(d, 'c').api.setActive() },
};

/** Those that are to remove what a listener adds part way. */
const REPLACES_LAYOUT = new Set([
    'clear',
    'load a layout',
    'undo a move',
    'undo a popout',
]);

/** What the listener does, unless what it does it to has gone. */
const REACTIONS: Record<string, Run> = {
    'adds a panel': ({ api }) =>
        api.addPanel({ id: 'extra', component: 'default' }),
    'adds an inactive panel': ({ api }) =>
        api.addPanel({ id: 'extra', component: 'default', inactive: true }),
    'closes a panel': ({ api }) => api.getPanel('a')?.api.close(),
    'moves a panel': ({ api }) => {
        const to = api.getPanel('float')?.group;
        const moved = api.getPanel('c');
        if (to && moved && moved.group !== to) {
            moved.api.moveTo({ group: to });
        }
    },
    'closes the group a move is to': ({ api }) =>
        api.getPanel('c')?.group.api.close(),
    'activates a panel': ({ api }) => api.getPanel('c')?.api.setActive(),
    'hides a panel': ({ api }) => api.getPanel('b')?.api.setHidden(true),
    'closes another window': (dockview) => closeWindow(dockview, 'popped'),
};

const EVENTS = [
    'onDidAddPanel',
    'onDidRemovePanel',
    'onDidMovePanel',
    'onDidAddGroup',
    'onDidRemoveGroup',
    'onDidActivePanelChange',
    'onDidActiveGroupChange',
    'onDidMaximizedGroupChange',
    'onDidAddPopoutGroup',
    'onWillClosePopoutWindow',
    'onDidRemovePopoutGroup',
    'onDidMutateLayout',
    'onDidLayoutChange',
    'onDidPanelHiddenChange',
] as const;

type Event = (typeof EVENTS)[number];

/** What the listener of `event` does the `nth` time that it fires. */
type Reaction = { event: Event; nth: number; name: string };

/** The popout windows an app that listens for them thinks are open. */
function trackPopouts({ api }: Dockview) {
    const ids = () => api.getPopouts().map((entry) => entry.group.id);
    const heard = new Set(ids());
    const problems: string[] = [];
    api.onDidAddPopoutGroup(({ group: { id } }) => {
        if (heard.has(id)) {
            problems.push(`popout ${id} added twice`);
        }
        heard.add(id);
    });
    api.onDidRemovePopoutGroup(({ group: { id } }) => {
        if (!heard.delete(id)) {
            problems.push(`popout ${id} removed but never added`);
        }
    });
    return () => {
        const [known, open] = [[...heard], ids()].map((all) =>
            all.sort().join()
        );
        return known === open
            ? problems
            : [...problems, `popouts heard of: ${known} but should be ${open}`];
    };
}

/** Runs an operation. Resolves to the events it fired and what went wrong. */
async function run(operation: string, reaction?: Reaction) {
    mockPopoutWindows();
    mockFloatingSizes();
    const dockview = await arrange();
    const fired = new Map<Event, number>();
    const { before, run: act } = OPERATIONS[operation];
    try {
        await before?.(dockview);
        await settle();
        const listener = new Listener(dockview);
        dockview.panels.forEach(({ id }) => listener.panels.add(id));
        dockview.groups.forEach(({ id }) => listener.groups.add(id));
        const popoutProblems = trackPopouts(dockview);
        let isReacting = false;
        let hasAdded = false;
        for (const event of EVENTS) {
            (dockview[event] as (listener: () => void) => unknown)(() => {
                if (!isReacting) {
                    return;
                }
                const count = (fired.get(event) ?? 0) + 1;
                fired.set(event, count);
                if (event === reaction?.event && count === reaction.nth) {
                    isReacting = false;
                    REACTIONS[reaction.name](dockview);
                    hasAdded = reaction.name.startsWith('adds');
                }
            });
        }
        // some events replay the last one to a new listener
        isReacting = true;
        await act(dockview);
        await settle();
        await restored(dockview);
        isReacting = false;
        const problems = () => [
            ...findProblems(dockview, listener),
            ...popoutProblems(),
        ];
        const found = problems();
        if (
            hasAdded &&
            !REPLACES_LAYOUT.has(operation) &&
            !dockview.api.getPanel('extra')
        ) {
            found.push('the panel added by the listener is gone');
        }
        if (!found.length) {
            // nothing is left over for the next change to trip on
            dockview.api.addPanel({ id: 'later', component: 'default' });
            panel(dockview, 'later').api.close();
            found.push(...problems().map((problem) => `later, ${problem}`));
        }
        return { fired, problem: found[0] };
    } catch (error) {
        return { fired, problem: `threw ${(error as Error).stack}` };
    } finally {
        dockview.dispose();
        document.body.replaceChildren();
        jest.restoreAllMocks();
    }
}

/** Every reaction to every event of an operation: what went wrong, by case. */
export async function findReactionProblems(
    operation: string
): Promise<string[]> {
    const { fired, problem } = await run(operation);
    expect(fired.size).toBeGreaterThan(0);
    const found = problem ? [`nothing: ${problem}`] : [];
    for (const [event, count] of fired) {
        for (const nth of new Set([1, count])) {
            for (const name of Object.keys(REACTIONS)) {
                const result = await run(operation, { event, nth, name });
                if (result.problem) {
                    found.push(`${event} ${nth}, ${name}: ${result.problem}`);
                }
            }
        }
    }
    return found;
}

/** One spec file's share of the matrix, for jest to run them side by side. */
export function eventReactionShard(shard: number, shards: number) {
    return {
        title: `${shard} of ${shards}`,
        operations: Object.keys(OPERATIONS).filter(
            (_, index) => index % shards === shard - 1
        ),
    };
}
