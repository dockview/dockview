import {
    DockviewComponent,
    type DockviewGroupPanel,
    type DockviewPanelApi,
    type GroupPanelPartInitParameters,
    type IContentRenderer,
    type IDockviewPanel,
    type SerializedDockview,
} from 'dockview';
import { setupMockWindow } from '../../../dockview-core/src/__tests__/__mocks__/mockWindow';

/**
 * Visibility invariants for each place a group can be, under each operation
 * that adds, moves, rebuilds or re-shows groups. After every step of every
 * operation:
 *
 * (a) `api.isVisible` of each panel and group matches what is on screen,
 *     read from the DOM: a group is on screen when its element is in the
 *     dock or its popout window, under no hidden splitview view, floating
 *     overlay or collapsed edge; a panel when its content is in a group on
 *     screen or in an open peek. A peeking edge group shows its active panel
 *     while the group itself reports `false`;
 * (b) `onDidVisibilityChange` never repeats a value, and its last value
 *     (or the value tracking started with) equals `api.isVisible`;
 * (c) nothing reports `true` and then `false` within one step, leaving out
 *     events fired inside `toJSON` (DV-159, see `Track.inToJSON`);
 * (d) `isWindowVisible` follows the window the panel's group is in, and
 *     `onDidWindowVisibilityChange` never repeats a value, fires nothing for
 *     a panel whose window didn't change (but see `Step.reopensPopouts` for
 *     panels in a popout window), and ends on `isWindowVisible`;
 * (e) a floating window on screen holds a group on screen;
 * (f) each group's `api.location.type` names where its element is: an edge
 *     group, the popout window, a floating overlay or the dock's grid.
 *
 * Steps marked `Step.tearsDown` dispose groups along with the floating
 * windows they are in: (g) none of those groups reports `'floating'`, the
 * location the floating window hands back to its groups when it is disposed.
 * After a failed `fromJSON` (a), (b), (e) and (f) hold for the groups left
 * ((c) does not: the restore shows what it built before it fails); after
 * `dispose` there is no layout left to check them against, so only (g)
 * applies. (Groups in a popout window keep reporting `'popout'` once the
 * component is disposed: its windows close without handing them back.)
 *
 * The popout window has a document of its own, hidden, so a panel tracking
 * the wrong window reports the wrong `isWindowVisible`.
 *
 * Every state starts from G1 [a, b, c] (`a` active) and G2 [m, n] to its
 * right, then adds the group under test: the state's `target`.
 */

interface Track {
    readonly label: string;
    readonly isVisible: () => boolean;
    /** The value tracking started with, then each event with its step. */
    readonly values: [step: number, isVisible: boolean][];
    /**
     * Indexes in `values` of events fired inside `toJSON`, which exits a
     * maximise and enters it again while it serialises (DV-159), so the
     * groups behind it and their active panels report `true` then `false`.
     * (c) leaves these out; (a) and (b) still hold. This lets through the
     * maximised states' fromJSON and reuseExistingPanels cells (their save
     * step) and undo then redo (history serialises on each change).
     */
    readonly inToJSON: Set<number>;
}

interface PanelTrack extends Track {
    readonly api: DockviewPanelApi;
    readonly windowValues: [step: number, isWindowVisible: boolean][];
}

let step = 0;
let serialising = 0;
let popoutDoc: Document;
let panelTracks: Map<DockviewPanelApi, PanelTrack>;
let groupTracks: Map<DockviewGroupPanel, Track>;
let contents: Map<DockviewPanelApi, HTMLElement>;

function record(
    track: Track,
    values: [number, boolean][],
    value: boolean
): void {
    if (serialising > 0 && values === track.values) {
        track.inToJSON.add(values.length);
    }
    values.push([step, value]);
}

class Part implements IContentRenderer {
    readonly element = document.createElement('div');

    init(params: GroupPanelPartInitParameters): void {
        const api = params.api;
        const track: PanelTrack = {
            label: `panel ${api.id}`,
            api,
            isVisible: () => api.isVisible,
            values: [[step, api.isVisible]],
            inToJSON: new Set(),
            windowValues: [[step, api.isWindowVisible]],
        };
        panelTracks.set(api, track);
        contents.set(api, this.element);
        api.onDidVisibilityChange((e) =>
            record(track, track.values, e.isVisible)
        );
        api.onDidWindowVisibilityChange((e) =>
            record(track, track.windowValues, e.isWindowVisible)
        );
    }
}

function trackGroup(group: DockviewGroupPanel): void {
    if (groupTracks.has(group)) {
        return;
    }
    const track: Track = {
        label: `group ${group.id}`,
        isVisible: () => group.api.isVisible,
        values: [[step, group.api.isVisible]],
        inToJSON: new Set(),
    };
    groupTracks.set(group, track);
    group.api.onDidVisibilityChange((e) =>
        record(track, track.values, e.isVisible)
    );
}

function setHidden(doc: Document): void {
    Object.defineProperty(doc, 'visibilityState', {
        configurable: true,
        get: () => 'hidden',
    });
}

function popoutWindow(): Window {
    const popout = setupMockWindow();
    Object.defineProperty(popout, 'document', { value: popoutDoc });
    Object.defineProperty(popout, 'focus', { value: () => undefined });
    return popout;
}

function panel(d: DockviewComponent, id: string): IDockviewPanel {
    const found = d.getGroupPanel(id);
    if (!found) {
        throw new Error(`no panel ${id}`);
    }
    return found;
}

function group(d: DockviewComponent, id: string): DockviewGroupPanel {
    return panel(d, id).group;
}

function edge(d: DockviewComponent) {
    const api = d.getEdgeGroup('left');
    if (!api) {
        throw new Error('no edge group');
    }
    return api;
}

/** Panels `ids` added to one place, the first one active. */
function addTabs(
    d: DockviewComponent,
    ids: string[],
    position: Parameters<DockviewComponent['addPanel']>[0]['position']
): void {
    d.addPanel({ id: ids[0], component: 'x', position });
    for (const id of ids.slice(1)) {
        d.addPanel({
            id,
            component: 'x',
            inactive: true,
            position: { referencePanel: ids[0], direction: 'within' },
        });
    }
}

function floating(d: DockviewComponent): void {
    addTabs(d, ['f', 'g'], { referencePanel: 'm', direction: 'below' });
    d.addFloatingGroup(group(d, 'f'));
}

async function popout(d: DockviewComponent): Promise<void> {
    addTabs(d, ['p', 'q'], { referencePanel: 'm', direction: 'below' });
    await d.addPopoutGroup(group(d, 'p'));
}

function edgeGroup(d: DockviewComponent, autoHide: boolean): void {
    d.updateOptions({ autoHideEdgeGroups: autoHide });
    d.addEdgeGroup('left', { id: 'edge', initialSize: 200 });
    addTabs(d, ['x', 'y'], { referenceGroup: 'edge' });
}

const maximiseG2 = (d: DockviewComponent) => group(d, 'm').api.maximize();

/** Hides G2 and moves it beside the group of panel `id`, into its window. */
function hideBeside(d: DockviewComponent, id: string): void {
    const g2 = group(d, 'm');
    g2.api.setVisible(false);
    g2.api.moveTo({ group: group(d, id), position: 'right' });
    expect(g2.api.location.type).toBe(group(d, id).api.location.type);
}

type Kind = 'grid' | 'maximised' | 'floating' | 'popout' | 'edge';

interface State {
    readonly name: string;
    readonly kinds: Kind[];
    readonly autoHide?: boolean;
    readonly setup: (d: DockviewComponent) => void | Promise<void>;
    readonly target: (d: DockviewComponent) => DockviewGroupPanel;
    /** The target is G1, so moves between it and G1 don't apply. */
    readonly targetIsG1?: boolean;
    /** A panel of the other group in the target's floating or popout window. */
    readonly windowMate?: string;
    /** Popout windows open during setup; every later `window.open` fails. */
    readonly blocked?: true;
}

const states: State[] = [
    {
        name: 'grid',
        kinds: ['grid'],
        setup: () => undefined,
        target: (d) => group(d, 'm'),
    },
    {
        name: 'a grid group maximised',
        kinds: ['maximised'],
        setup: maximiseG2,
        target: (d) => group(d, 'm'),
    },
    {
        name: 'a grid group hidden',
        kinds: ['grid'],
        setup: (d) => group(d, 'm').api.setVisible(false),
        target: (d) => group(d, 'm'),
    },
    {
        name: 'floating',
        kinds: ['floating'],
        setup: floating,
        target: (d) => group(d, 'f'),
    },
    {
        name: 'popout',
        kinds: ['popout'],
        setup: popout,
        target: (d) => group(d, 'p'),
    },
    {
        name: 'a hidden group in a floating window',
        kinds: ['floating'],
        setup: (d) => {
            floating(d);
            hideBeside(d, 'f');
        },
        target: (d) => group(d, 'm'),
        windowMate: 'f',
    },
    {
        // the target anchors the window
        name: 'a floating window of shown groups',
        kinds: ['floating'],
        setup: (d) => {
            floating(d);
            group(d, 'm').api.moveTo({
                group: group(d, 'f'),
                position: 'right',
            });
            expect(d.getFloatingWindowForGroup(group(d, 'f'))?.group).toBe(
                group(d, 'f')
            );
        },
        target: (d) => group(d, 'f'),
        windowMate: 'm',
    },
    {
        name: 'a floating window of hidden groups',
        kinds: ['floating'],
        setup: (d) => {
            group(d, 'm').api.setVisible(false);
            d.addFloatingGroup(group(d, 'm'));
        },
        target: (d) => group(d, 'm'),
    },
    {
        name: 'a hidden group in a popout window',
        kinds: ['popout'],
        setup: async (d) => {
            await popout(d);
            hideBeside(d, 'p');
        },
        target: (d) => group(d, 'm'),
        windowMate: 'p',
    },
    {
        name: 'a popout window of a hidden group',
        kinds: ['popout'],
        setup: async (d) => {
            await popout(d);
            hideBeside(d, 'p');
            d.moveGroupOrPanel({
                from: { groupId: group(d, 'p').id },
                to: { group: group(d, 'a'), position: 'bottom' },
            });
            expect(group(d, 'm').api.location.type).toBe('popout');
        },
        target: (d) => group(d, 'm'),
    },
    {
        // popped out of a floating window, so the window has no grid group
        // to return to
        name: 'a popout window of a hidden group, from a floating window',
        kinds: ['popout'],
        setup: async (d) => {
            floating(d);
            await d.addPopoutGroup(group(d, 'f'));
            hideBeside(d, 'f');
            d.moveGroupOrPanel({
                from: { groupId: group(d, 'f').id },
                to: { group: group(d, 'a'), position: 'bottom' },
            });
            expect(group(d, 'm').api.location.type).toBe('popout');
            expect(
                d.toJSON().popoutGroups?.[0].gridReferenceGroup
            ).toBeUndefined();
        },
        target: (d) => group(d, 'm'),
    },
    {
        name: 'edge group collapsed',
        kinds: ['edge'],
        setup: (d) => {
            edgeGroup(d, false);
            edge(d).collapse();
        },
        target: (d) => group(d, 'x'),
    },
    {
        name: 'edge group peeking',
        kinds: ['edge'],
        autoHide: true,
        setup: (d) => {
            edgeGroup(d, true);
            d.autoHideEdgeGroup('left');
            d.peekEdgeGroup('left', true);
        },
        target: (d) => group(d, 'x'),
    },
    {
        name: 'edge group pinned',
        kinds: ['edge'],
        autoHide: true,
        setup: (d) => {
            edgeGroup(d, true);
            d.autoHideEdgeGroup('left');
            d.pinEdgeGroup('left');
        },
        target: (d) => group(d, 'x'),
    },
    {
        name: 'maximised with a floating group',
        kinds: ['maximised', 'floating'],
        setup: (d) => {
            floating(d);
            maximiseG2(d);
        },
        target: (d) => group(d, 'f'),
    },
    {
        name: 'maximised with a popout group',
        kinds: ['maximised', 'popout'],
        setup: async (d) => {
            await popout(d);
            maximiseG2(d);
        },
        target: (d) => group(d, 'p'),
    },
    {
        name: 'maximised with an edge group',
        kinds: ['maximised', 'edge'],
        setup: (d) => {
            edgeGroup(d, false);
            maximiseG2(d);
        },
        target: (d) => group(d, 'x'),
    },
    {
        // G2's panels are restored without ever being shown
        name: 'a restored layout with G1 maximised',
        kinds: ['maximised'],
        setup: (d) => {
            group(d, 'a').api.maximize();
            d.fromJSON(d.toJSON());
        },
        target: (d) => group(d, 'a'),
        targetIsG1: true,
    },
];

// the popout states again, with popout windows blocked once set up, so a
// reload or undo restores their groups to the grid
states.push(
    ...states
        .filter((s) => s.kinds.includes('popout'))
        .map((s) => ({
            ...s,
            name: `${s.name}, popouts blocked`,
            blocked: true as const,
        }))
);

type Step = ((d: DockviewComponent) => void | Promise<void>) & {
    /**
     * Reloads a layout with popout groups, whose reused panels wait in the
     * main window until the popout reopens: one round trip through the main
     * window is a real change.
     */
    readonly reopensPopouts?: true;
    /** Disposes the component or the groups `torn` picks, for (g). */
    readonly tearsDown?: Teardown;
};

interface Teardown {
    /** The component is disposed, so only (g) is checked. */
    readonly disposesComponent: boolean;
    /** The groups the step disposes, given the step's number. */
    readonly torn: (
        d: DockviewComponent,
        current: number
    ) => DockviewGroupPanel[];
}

const reopensPopouts = (run: Step): Step =>
    Object.assign(run, { reopensPopouts: true as const });

const tearsDown = (teardown: Teardown, run: Step): Step =>
    Object.assign(run, { tearsDown: teardown });

/** Groups first seen in step `current`: those a failed restore built. */
const builtIn = (current: number): DockviewGroupPanel[] =>
    [...groupTracks.entries()]
        .filter(([, track]) => track.values[0][0] === current)
        .map(([g]) => g);

/**
 * `saved` with a popout window appended whose panel fails to render: its
 * restore throws after every grid, edge and floating group is built.
 */
function withFailingPopout(saved: SerializedDockview): SerializedDockview {
    return {
        ...saved,
        panels: {
            ...saved.panels,
            broken: { id: 'broken', contentComponent: 'broken' },
        },
        popoutGroups: [
            ...(saved.popoutGroups ?? []),
            {
                data: {
                    id: 'broken-group',
                    views: ['broken'],
                    activeView: 'broken',
                },
                position: null,
            },
        ],
    };
}

interface Operation {
    readonly name: string;
    /** Run with layout history on: it serialises the layout on each change. */
    readonly history?: true;
    /** The steps to run in `state`, or why the operation doesn't apply. */
    readonly steps: (state: State) => Step[] | string;
}

const has = (state: State, kind: Kind) => state.kinds.includes(kind);

const inGrid = (state: State) =>
    !has(state, 'floating') && !has(state, 'popout') && !has(state, 'edge');

/** The id of a panel's active panel, to find it again after a move. */
function activeId(g: DockviewGroupPanel): string {
    const active = g.activePanel;
    if (!active) {
        throw new Error(`no active panel in group ${g.id}`);
    }
    return active.id;
}

/** `api.isVisible` of each panel by id. */
const panelsShown = (d: DockviewComponent): Record<string, boolean> =>
    Object.fromEntries(d.panels.map((p) => [p.id, p.api.isVisible]));

/**
 * Save, then `restore` the saved layout, then check that every panel is shown
 * or hidden as it was saved, popout windows included, also when one cannot
 * open and its groups return to the grid. That last check is left out for an
 * open peek, which is not saved. A window that cannot open beside a
 * maximised group returns its groups behind it: its panels are hidden, and
 * shown as saved once the maximise ends.
 */
function restoreSteps(
    s: State,
    restore: (d: DockviewComponent, saved: SerializedDockview) => void,
    /** `Step.reopensPopouts` for the restore. */
    reopens = false
): Step[] {
    let saved: SerializedDockview;
    let shown: Record<string, boolean>;
    let inPopouts: string[];
    const save: Step = (d) => {
        saved = d.toJSON();
        shown = panelsShown(d);
        inPopouts = d.panels
            .filter((p) => p.api.location.type === 'popout')
            .map((p) => p.id);
    };
    const load: Step = (d) => restore(d, saved);
    const run = reopens ? reopensPopouts(load) : load;
    const keepsShown: Step = (d) => expect(panelsShown(d)).toEqual(shown);
    const returnsBehindMaximise: Step = (d) => {
        expect(d.hasMaximizedGroup()).toBe(true);
        expect(panelsShown(d)).toEqual({
            ...shown,
            ...Object.fromEntries(inPopouts.map((id) => [id, false])),
        });
        d.exitMaximizedGroup();
        for (const id of inPopouts) {
            expect(panel(d, id).api.isVisible).toBe(shown[id]);
        }
    };
    if (s.name === 'edge group peeking') {
        return [save, run];
    }
    if (s.blocked && has(s, 'maximised') && has(s, 'popout')) {
        return [save, run, returnsBehindMaximise];
    }
    return [save, run, keepsShown];
}

const operations: Operation[] = [
    {
        name: 'addPanel',
        steps: (s) => [
            (d) => {
                const target = s.target(d);
                d.addPanel({
                    id: 'new',
                    component: 'x',
                    position: { referenceGroup: target },
                });
                expect(panel(d, 'new').group).toBe(target);
            },
        ],
    },
    {
        name: 'move a panel into the group',
        steps: (s) => [
            (d) => {
                const target = s.target(d);
                panel(d, 'c').api.moveTo({ group: target, position: 'center' });
                expect(panel(d, 'c').group).toBe(target);
            },
        ],
    },
    {
        name: 'move a panel out of the group',
        steps: (s) =>
            s.targetIsG1
                ? 'the target is G1'
                : [
                      (d) => {
                          const id = activeId(s.target(d));
                          const g1 = group(d, 'a');
                          panel(d, id).api.moveTo({
                              group: g1,
                              position: 'center',
                          });
                          expect(panel(d, id).group).toBe(g1);
                      },
                  ],
    },
    {
        name: 'move the group into the grid',
        steps: (s) =>
            s.targetIsG1
                ? 'the target is G1'
                : [
                      (d) => {
                          const id = activeId(s.target(d));
                          d.moveGroupOrPanel({
                              from: { groupId: s.target(d).id },
                              to: { group: group(d, 'a'), position: 'bottom' },
                          });
                          expect(panel(d, id).api.location.type).toBe('grid');
                      },
                  ],
    },
    {
        name: 'float the group',
        steps: (s) =>
            inGrid(s)
                ? [
                      (d) => {
                          const id = activeId(s.target(d));
                          d.addFloatingGroup(s.target(d));
                          expect(panel(d, id).api.location.type).toBe(
                              'floating'
                          );
                      },
                  ]
                : 'the group is not in the grid',
    },
    {
        name: 'pop out the group',
        steps: (s) =>
            inGrid(s)
                ? [
                      async (d) => {
                          const id = activeId(s.target(d));
                          await d.addPopoutGroup(s.target(d));
                          expect(panel(d, id).api.location.type).toBe('popout');
                      },
                  ]
                : 'the group is not in the grid',
    },
    {
        name: 'move a grid group into the group',
        steps: (s) =>
            s.targetIsG1
                ? 'the target is G1'
                : [
                      (d) => {
                          const target = s.target(d);
                          d.moveGroupOrPanel({
                              from: { groupId: group(d, 'a').id },
                              to: { group: target, position: 'center' },
                          });
                          expect(panel(d, 'a').group).toBe(target);
                      },
                  ],
    },
    {
        name: 'move a grid group beside the group',
        steps: (s) => {
            if (s.targetIsG1) {
                return 'the target is G1';
            }
            if (has(s, 'edge')) {
                return 'an edge group cannot be split';
            }
            return [
                (d) => {
                    const target = s.target(d);
                    group(d, 'a').api.moveTo({
                        group: target,
                        position: 'right',
                    });
                    expect(panel(d, 'a').api.location.type).toBe(
                        target.api.location.type
                    );
                },
            ];
        },
    },
    {
        name: 'add a panel beside the group',
        steps: (s) =>
            has(s, 'edge')
                ? 'an edge group cannot be split'
                : [
                      (d) => {
                          const target = s.target(d);
                          d.addPanel({
                              id: 'new',
                              component: 'x',
                              position: {
                                  referenceGroup: target,
                                  direction: 'right',
                              },
                          });
                          expect(panel(d, 'new').group).not.toBe(target);
                          expect(panel(d, 'new').api.location.type).toBe(
                              target.api.location.type
                          );
                      },
                  ],
    },
    {
        name: "move the window's other group into the grid",
        steps: (s) => {
            const mate = s.windowMate;
            return mate
                ? [
                      (d) => {
                          const type = s.target(d).api.location.type;
                          d.moveGroupOrPanel({
                              from: { groupId: group(d, mate).id },
                              to: { group: group(d, 'a'), position: 'bottom' },
                          });
                          expect(panel(d, mate).api.location.type).toBe('grid');
                          expect(s.target(d).api.location.type).toBe(type);
                      },
                  ]
                : 'no other group in the window';
        },
    },
    {
        name: 'fromJSON',
        steps: (s) =>
            restoreSteps(s, (d, saved) => {
                const before = d.panels;
                d.fromJSON(saved);
                expect(d.panels.some((p) => before.includes(p))).toBe(false);
            }),
    },
    {
        name: 'fromJSON with reuseExistingPanels',
        steps: (s) =>
            restoreSteps(
                s,
                (d, saved) => {
                    const before = d.panels;
                    d.fromJSON(saved, { reuseExistingPanels: true });
                    expect(d.panels.every((p) => before.includes(p))).toBe(
                        true
                    );
                },
                true
            ),
    },
    {
        name: 'undo then redo',
        history: true,
        steps: () => [
            (d) => {
                d.addPanel({
                    id: 'h',
                    component: 'x',
                    inactive: true,
                    position: { referencePanel: 'a', direction: 'within' },
                });
                expect(d.canUndo).toBe(true);
            },
            reopensPopouts((d) => {
                d.undo();
                expect(d.getGroupPanel('h')).toBeUndefined();
                expect(d.canRedo).toBe(true);
            }),
            reopensPopouts((d) => {
                d.redo();
                expect(d.getGroupPanel('h')).toBeDefined();
            }),
        ],
    },
    {
        name: 'show then hide the group',
        steps: (s) => {
            if (has(s, 'edge')) {
                return 'edge groups are shown and hidden by setEdgeGroupVisible';
            }
            return [
                (d) => {
                    s.target(d).api.setVisible(true);
                    expect(s.target(d).api.isVisible).toBe(true);
                },
                (d) => {
                    s.target(d).api.setVisible(false);
                    // a group in a popout window cannot be hidden
                    expect(s.target(d).api.isVisible).toBe(has(s, 'popout'));
                },
            ];
        },
    },
    {
        name: "hide then show the window's other group",
        steps: (s) => {
            const mate = s.windowMate;
            return mate && !has(s, 'popout')
                ? [
                      (d) => {
                          const visible = s.target(d).api.isVisible;
                          group(d, mate).api.setVisible(false);
                          expect(group(d, mate).api.isVisible).toBe(false);
                          expect(s.target(d).api.isVisible).toBe(visible);
                      },
                      (d) => {
                          const visible = s.target(d).api.isVisible;
                          group(d, mate).api.setVisible(true);
                          expect(group(d, mate).api.isVisible).toBe(true);
                          expect(s.target(d).api.isVisible).toBe(visible);
                      },
                  ]
                : 'no other group in a floating window';
        },
    },
    {
        name: 'dispose',
        steps: () => [
            tearsDown(
                {
                    disposesComponent: true,
                    torn: () => [...groupTracks.keys()],
                },
                (d) => d.dispose()
            ),
        ],
    },
    {
        name: 'a fromJSON that fails',
        steps: () => [
            tearsDown(
                {
                    disposesComponent: false,
                    torn: (_, current) => builtIn(current),
                },
                (d) => {
                    allowConsoleErrors(
                        /^dockview: failed to (deserialize layout|create popout)\b/
                    );
                    const failing = withFailingPopout(d.toJSON());
                    expect(() => d.fromJSON(failing)).toThrow('broken');
                    expect(d.panels).toEqual([]);
                }
            ),
        ],
    },
    {
        name: 'clear',
        steps: () => [
            (d) => {
                d.clear();
                expect(d.panels).toEqual([]);
            },
        ],
    },
    {
        name: 'maximise G1 then exit',
        steps: () => [
            (d) => group(d, 'a').api.maximize(),
            (d) => {
                expect(d.hasMaximizedGroup()).toBe(true);
                d.exitMaximizedGroup();
            },
        ],
    },
    {
        name: 'close the popout window',
        steps: (s) =>
            has(s, 'popout')
                ? [
                      (d) => {
                          const [entry] = d.getPopouts();
                          entry.window.close();
                          expect(d.getPopouts()).toEqual([]);
                      },
                  ]
                : 'no popout',
    },
    {
        name: 'peek then close the peek',
        steps: (s) => {
            if (!has(s, 'edge')) {
                return 'no edge group';
            }
            if (!s.autoHide) {
                return 'peeking needs autoHideEdgeGroups';
            }
            const peek = (open: boolean) => (d: DockviewComponent) => {
                d.peekEdgeGroup('left', open);
                expect(edge(d).isPeeking()).toBe(open);
            };
            return s.name === 'edge group peeking'
                ? [peek(false), peek(true)]
                : [(d) => d.autoHideEdgeGroup('left'), peek(true), peek(false)];
        },
    },
    {
        name: 'collapse and expand the edge group',
        steps: (s) => {
            if (!has(s, 'edge')) {
                return 'no edge group';
            }
            const toggle = (d: DockviewComponent) => {
                const api = edge(d);
                const collapsed = api.isCollapsed();
                if (collapsed) {
                    api.expand();
                } else {
                    api.collapse();
                }
                expect(api.isCollapsed()).toBe(!collapsed);
            };
            return [toggle, toggle];
        },
    },
];

/** Whether `element` is under no hidden splitview view or floating overlay. */
function isShownInTree(element: HTMLElement): boolean {
    for (
        let node: HTMLElement | null = element;
        node;
        node = node.parentElement
    ) {
        if (
            node.classList.contains('dv-view') &&
            !node.classList.contains('visible')
        ) {
            return false;
        }
        if (
            node.classList.contains('dv-resize-container') &&
            node.classList.contains('dv-hidden')
        ) {
            return false;
        }
    }
    return true;
}

function isGroupOnScreen(g: DockviewGroupPanel): boolean {
    const element = g.element;
    if (!element.isConnected) {
        return false;
    }
    if (element.classList.contains('dv-edge-collapsed')) {
        return false;
    }
    return isShownInTree(element);
}

function isPanelOnScreen(p: IDockviewPanel): boolean {
    const content = contents.get(p.api);
    if (!content?.isConnected) {
        return false;
    }
    if (content.closest('.dv-edge-peek')) {
        return true;
    }
    return p.group.element.contains(content) && isGroupOnScreen(p.group);
}

/** Where a group's element is, as `api.location.type` names it. */
function placeOf(g: DockviewGroupPanel): string {
    const element = g.element;
    if (element.classList.contains('dv-edge-group')) {
        return 'edge';
    }
    if (element.ownerDocument === popoutDoc) {
        return 'popout';
    }
    if (element.closest('.dv-resize-container')) {
        return 'floating';
    }
    return container.contains(element) ? 'grid' : 'nowhere';
}

/** Problems with (f). */
function checkLocations(d: DockviewComponent): string[] {
    return d.groups
        .filter((g) => g.api.location.type !== placeOf(g))
        .map(
            (g) =>
                `(f) group ${g.id} reports ${g.api.location.type}, is in ${placeOf(g)}`
        );
}

/** Problems with (g) after a step that tears groups down. */
function checkTeardown(
    d: DockviewComponent,
    current: number,
    teardown: Teardown
): string[] {
    return teardown
        .torn(d, current)
        .filter((g) => g.api.location.type === 'floating')
        .map((g) => `(g) disposed group ${g.id} reports floating`);
}

/** Values as a sequence of strings for readable failures. */
const format = (values: [number, boolean][]) =>
    values.map(([s, v]) => `${s}:${v}`).join(' ');

function repeats(values: [number, boolean][]): boolean {
    return values.some((v, i) => i > 0 && values[i - 1][1] === v[1]);
}

/** The window each panel was in before a step. */
type Windows = Map<DockviewPanelApi, Document>;

const windowsOf = (d: DockviewComponent): Windows =>
    new Map(d.panels.map((p) => [p.api, p.group.element.ownerDocument]));

/**
 * Problems with invariants (a) to (d) after step `current`. Without `before`
 * (a setup of several operations) (c) and the per-step part of (d) are left
 * out.
 */
function check(
    d: DockviewComponent,
    current: number,
    before?: Windows,
    run?: Step
): string[] {
    const problems: string[] = [];
    const livePanels = new Set(d.panels.map((p) => p.api));
    const liveGroups = new Set(d.groups);

    for (const p of d.panels) {
        const onScreen = isPanelOnScreen(p);
        if (p.api.isVisible !== onScreen) {
            problems.push(
                `(a) panel ${p.id} isVisible ${p.api.isVisible}, on screen ${onScreen}`
            );
        }
    }
    for (const g of d.groups) {
        const onScreen = isGroupOnScreen(g);
        if (g.api.isVisible !== onScreen) {
            problems.push(
                `(a) group ${g.id} (${g.api.location.type}) isVisible ${g.api.isVisible}, on screen ${onScreen}`
            );
        }
    }

    const tracks: [Track, boolean][] = [
        ...[...panelTracks.values()].map(
            (t) => [t, livePanels.has(t.api)] as [Track, boolean]
        ),
        ...[...groupTracks.entries()].map(
            ([g, t]) => [t, liveGroups.has(g)] as [Track, boolean]
        ),
    ];
    for (const [track, live] of tracks) {
        if (!live) {
            continue;
        }
        const last = track.values[track.values.length - 1][1];
        if (repeats(track.values) || last !== track.isVisible()) {
            problems.push(
                `(b) ${track.label} fired ${format(track.values)}, isVisible ${track.isVisible()}`
            );
        }
        if (!before) {
            continue;
        }
        const during = track.values.filter(
            ([s], i) => s === current && !track.inToJSON.has(i)
        );
        const flicker = during.some(
            ([, v], i) => v && during.slice(i + 1).some(([, w]) => !w)
        );
        if (flicker) {
            problems.push(`(c) ${track.label} fired ${format(during)}`);
        }
    }

    for (const p of d.panels) {
        const track = panelTracks.get(p.api);
        if (!track) {
            continue;
        }
        const doc = p.group.element.ownerDocument;
        const expected = doc !== popoutDoc;
        const values = track.windowValues;
        const during = values.filter(([s]) => s === current);
        const stayed = before?.get(p.api) === doc;
        if (
            p.api.isWindowVisible !== expected ||
            repeats(values) ||
            values[values.length - 1][1] !== p.api.isWindowVisible ||
            (stayed &&
                during.length > 0 &&
                !(
                    run?.reopensPopouts &&
                    doc === popoutDoc &&
                    during.length === 2
                ))
        ) {
            problems.push(
                `(d) panel ${p.id} in ${doc === popoutDoc ? 'popout' : 'main'} window, isWindowVisible ${p.api.isWindowVisible}, fired ${format(values)}`
            );
        }
    }

    for (const overlay of container.querySelectorAll<HTMLElement>(
        '.dv-resize-container'
    )) {
        if (
            isShownInTree(overlay) &&
            !d.groups.some(
                (g) => overlay.contains(g.element) && isGroupOnScreen(g)
            )
        ) {
            problems.push('(e) a floating window is on screen with no group');
        }
    }

    problems.push(...checkLocations(d));

    return problems;
}

async function settle(d: DockviewComponent): Promise<void> {
    await d.popoutRestorationPromise;
    await new Promise((resolve) => setTimeout(resolve, 0));
}

/** `console.error` calls no `allowConsoleErrors` pattern matched. */
let unexpectedErrors: unknown[][];

/**
 * Silences `console.error` calls whose message matches `expected`; any other
 * call is kept and fails the test.
 */
function allowConsoleErrors(expected: RegExp): void {
    jest.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
        if (typeof args[0] !== 'string' || !expected.test(args[0])) {
            unexpectedErrors.push(args);
        }
    });
}

let container: HTMLElement;

async function build(
    state: State,
    history = false
): Promise<DockviewComponent> {
    const d = new DockviewComponent(container, {
        createComponent: ({ name }) => {
            if (name === 'broken') {
                throw new Error('broken');
            }
            return new Part();
        },
        layoutHistory: {
            enabled: history,
            undoableProgrammaticMutations: true,
        },
    });
    d.onDidAddGroup(trackGroup);
    const toJSON = d.toJSON.bind(d);
    d.toJSON = () => {
        serialising++;
        try {
            return toJSON();
        } finally {
            serialising--;
        }
    };
    d.layout(1000, 800);
    addTabs(d, ['a', 'b', 'c'], undefined);
    addTabs(d, ['m', 'n'], { referencePanel: 'a', direction: 'right' });
    await state.setup(d);
    await settle(d);
    if (state.blocked) {
        allowConsoleErrors(/^dockview: failed to create popout\b/);
        window.open = () => null;
    }
    return d;
}

beforeEach(() => {
    step = 0;
    unexpectedErrors = [];
    serialising = 0;
    panelTracks = new Map();
    groupTracks = new Map();
    contents = new Map();
    popoutDoc = document.implementation.createHTMLDocument();
    setHidden(popoutDoc);
    window.open = popoutWindow;
    container = document.createElement('div');
    document.body.appendChild(container);
});

afterEach(() => {
    jest.restoreAllMocks();
    container.remove();
    expect(unexpectedErrors).toEqual([]);
});

describe.each(
    states.map((s) => [s.name, s] as const)
)('visibility with %s', (_, state) => {
    test('the setup holds the invariants', async () => {
        const d = await build(state);
        d.groups.forEach(trackGroup);
        expect(check(d, step)).toEqual([]);
        d.dispose();
    });

    for (const op of operations) {
        const steps = op.steps(state);
        // the reason the operation doesn't apply to this state
        if (typeof steps === 'string') {
            continue;
        }
        test(op.name, async () => {
            const d = await build(state, op.history);
            d.groups.forEach(trackGroup);

            const problems: string[] = [];
            for (const run of steps) {
                const before = windowsOf(d);
                step++;
                await run(d);
                await settle(d);
                const found = run.tearsDown
                    ? checkTeardown(d, step, run.tearsDown)
                    : [];
                if (!run.tearsDown?.disposesComponent) {
                    d.groups.forEach(trackGroup);
                    found.push(
                        ...check(
                            d,
                            step,
                            run.tearsDown ? undefined : before,
                            run
                        )
                    );
                }
                problems.push(...found.map((p) => `step ${step}: ${p}`));
            }
            expect(problems).toEqual([]);
            d.dispose();
        });
    }
});
