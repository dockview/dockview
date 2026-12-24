import {
    DockviewComponent,
    type DockviewGroupPanel,
    type DockviewHeaderPosition,
    type DockviewPanelApi,
    type EdgeGroupPosition,
    type EdgeGroupSet,
    type GroupPanelPartInitParameters,
    type IContentRenderer,
    type IDockviewPanel,
    type SerializedDockview,
} from 'dockview';
import { setupMockWindow } from '../../../dockview-core/src/__tests__/__mocks__/mockWindow';

/**
 * Invariants of one edge group, in each mode on each edge, alongside each
 * other place a group can be, under each operation that reaches it. After
 * every step of every operation:
 *
 * (a) `toJSON` restored into a new dock gives back the same edge group:
 *     auto-hide flag, collapsed (a peek restores closed), sizes, panels,
 *     active panel, header and pinned tab position. Operations that restore
 *     a layout check the same against the state they saved;
 * (b) a peeking group's active panel is laid out at the peek's content size,
 *     which is the group's expanded size across (less the title bar). Each
 *     panel in the edge group before or after a step that is shown after it
 *     was last laid out at its group's content box (the peek's content size
 *     while peeking; outside a peek, the group's size less its title bar),
 *     and during the step it is laid out only at that size:
 *     exactly once if the box differs from its size before the step, at most
 *     once otherwise. A hidden panel laid out during the step is laid out at
 *     one size. Layouts inside `toJSON` (DV-159: it exits a maximise and
 *     enters it again) are not counted, layouts at 0x0 (a restored panel
 *     before it has room) are left out, and so are the known extra layouts
 *     `knownLayouts` describes;
 * (c) an auto-hide group keeps its strip on its own edge, and while pinned
 *     its tabs at the bottom or, with `pinnedTabPosition: 'edge'`, on its
 *     edge (DV-119). It has one title bar while pinned or peeking and none
 *     otherwise, and no title bar has a Close button (DV-120). A group that
 *     doesn't auto-hide has no title bar;
 * (d) `api.isVisible` of each group and panel matches what is on screen,
 *     read from the DOM. A peeking group reports `false` while its active
 *     panel, shown in the peek, reports `true`.
 *
 * Every state starts from G1 [a, b, c] and G2 [m, n] to its right, adds the
 * state's companion, then the edge group [x, y] (`x` active) at 200px, in
 * the state's mode.
 */

type Mode = 'collapsed' | 'peeking' | 'pinned' | 'expanded';
type Companion = 'maximised' | 'floating' | 'popout';

interface State {
    readonly name: string;
    readonly position: EdgeGroupPosition;
    readonly autoHide: boolean;
    readonly mode: Mode;
    readonly companion?: Companion;
}

const EDGES: EdgeGroupPosition[] = ['left', 'right', 'top', 'bottom'];
const MODES: [autoHide: boolean, mode: Mode][] = [
    [true, 'collapsed'],
    [true, 'peeking'],
    [true, 'pinned'],
    [false, 'collapsed'],
    [false, 'expanded'],
];
const COMPANIONS: Companion[] = ['maximised', 'floating', 'popout'];
const EXPANDED = 200;
/** The auto-hide title bar's height. */
const TITLE_BAR = 28;
const WIDTH = 1000;
const HEIGHT = 800;

const stateName = (
    position: EdgeGroupPosition,
    autoHide: boolean,
    mode: Mode,
    companion?: Companion
) =>
    `${position} ${autoHide ? 'auto-hide' : 'plain'} ${mode}` +
    (companion ? ` with a ${companion} group` : '');

/**
 * Every mode on every edge alone. With a companion, each mode once, the edge
 * turning with the mode so each companion meets every edge.
 */
const states: State[] = [
    ...EDGES.flatMap((position) =>
        MODES.map(([autoHide, mode]) => ({
            name: stateName(position, autoHide, mode),
            position,
            autoHide,
            mode,
        }))
    ),
    ...COMPANIONS.flatMap((companion, c) =>
        MODES.map(([autoHide, mode], m) => {
            const position = EDGES[(m + c) % EDGES.length];
            return {
                name: stateName(position, autoHide, mode, companion),
                position,
                autoHide,
                mode,
                companion,
            };
        })
    ),
];

/** Left and top groups keep their pinned tabs on their edge. */
const ownTabPosition = (position: EdgeGroupPosition) =>
    position === 'left' || position === 'top' ? 'edge' : undefined;

interface Layout {
    readonly width: number;
    readonly height: number;
    readonly step: number;
    readonly inToJSON: boolean;
}

let step = 0;
let serialising = 0;
let parts: Map<DockviewPanelApi, Part>;

class Part implements IContentRenderer {
    readonly element = document.createElement('div');
    readonly layouts: Layout[] = [];

    init(params: GroupPanelPartInitParameters): void {
        parts.set(params.api, this);
    }

    layout(width: number, height: number): void {
        this.layouts.push({
            width,
            height,
            step,
            inToJSON: serialising > 0,
        });
    }
}

/** The dock under test; operations that restore into a new dock replace it. */
interface Context {
    d: DockviewComponent;
    readonly state: State;
    width: number;
    height: number;
}

/** The dock under test, for the geometry mock. */
let current: Context | undefined;
let container: HTMLElement;
let docks: Set<DockviewComponent>;

function popoutWindow(): Window {
    const popout = setupMockWindow();
    const doc = document.implementation.createHTMLDocument();
    Object.defineProperty(popout, 'document', { value: doc });
    Object.defineProperty(popout, 'focus', { value: () => undefined });
    return popout;
}

function createDock(
    ctx: Pick<Context, 'width' | 'height'>,
    history = false,
    autoHideEdgeGroups?: EdgeGroupSet
): DockviewComponent {
    const d = new DockviewComponent(container, {
        createComponent: () => new Part(),
        autoHideEdgeGroups,
        layoutHistory: {
            enabled: history,
            undoableProgrammaticMutations: true,
        },
    });
    docks.add(d);
    const toJSON = d.toJSON.bind(d);
    d.toJSON = () => {
        serialising++;
        try {
            return toJSON();
        } finally {
            serialising--;
        }
    };
    d.layout(ctx.width, ctx.height);
    return d;
}

function panel(d: DockviewComponent, id: string): IDockviewPanel {
    const found = d.getGroupPanel(id);
    if (!found) {
        throw new Error(`no panel ${id}`);
    }
    return found;
}

const group = (d: DockviewComponent, id: string) => panel(d, id).group;

function edge(ctx: Context): DockviewGroupPanel {
    const found = ctx.d.getEdgeGroupPanel(ctx.state.position);
    if (!found) {
        throw new Error(`no ${ctx.state.position} edge group`);
    }
    return found;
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

async function addCompanion(
    d: DockviewComponent,
    companion: Companion
): Promise<void> {
    switch (companion) {
        case 'maximised':
            group(d, 'm').api.maximize();
            expect(d.hasMaximizedGroup()).toBe(true);
            break;
        case 'floating':
            addTabs(d, ['f', 'g'], { referencePanel: 'm', direction: 'below' });
            d.addFloatingGroup(group(d, 'f'));
            expect(group(d, 'f').api.location.type).toBe('floating');
            break;
        case 'popout':
            addTabs(d, ['p', 'q'], { referencePanel: 'm', direction: 'below' });
            await d.addPopoutGroup(group(d, 'p'));
            expect(group(d, 'p').api.location.type).toBe('popout');
            break;
    }
}

function addEdge(ctx: Context): void {
    const { d, state } = ctx;
    d.addEdgeGroup(state.position, {
        id: 'edge',
        initialSize: EXPANDED,
        autoHide: state.autoHide,
        pinnedTabPosition: ownTabPosition(state.position),
    });
    addTabs(d, ['x', 'y'], { referenceGroup: 'edge', direction: 'within' });
    switch (state.mode) {
        case 'collapsed':
            if (state.autoHide) {
                d.autoHideEdgeGroup(state.position);
            } else {
                edge(ctx).api.collapse();
            }
            break;
        case 'peeking':
            d.autoHideEdgeGroup(state.position);
            d.peekEdgeGroup(state.position, true);
            break;
        case 'pinned':
            d.autoHideEdgeGroup(state.position);
            d.pinEdgeGroup(state.position);
            break;
        case 'expanded':
            break;
    }
}

/** The mode the edge group is in, read from its api. */
function modeOf(g: DockviewGroupPanel): Mode {
    if (g.api.isPeeking()) {
        return 'peeking';
    }
    if (g.api.isCollapsed()) {
        return 'collapsed';
    }
    return g.api.isAutoHide() ? 'pinned' : 'expanded';
}

async function settle(d: DockviewComponent): Promise<void> {
    await d.popoutRestorationPromise;
    await new Promise((resolve) => setTimeout(resolve, 0));
}

async function build(state: State, history = false): Promise<Context> {
    const ctx: Context = {
        d: undefined as unknown as DockviewComponent,
        state,
        width: WIDTH,
        height: HEIGHT,
    };
    ctx.d = createDock(ctx, history);
    current = ctx;
    addTabs(ctx.d, ['a', 'b', 'c'], undefined);
    addTabs(ctx.d, ['m', 'n'], { referencePanel: 'a', direction: 'right' });
    if (state.companion) {
        await addCompanion(ctx.d, state.companion);
    }
    addEdge(ctx);
    await settle(ctx.d);
    expect(modeOf(edge(ctx))).toBe(state.mode);
    expect(edge(ctx).api.isAutoHide()).toBe(state.autoHide);
    return ctx;
}

// --- what is checked ---

interface EdgeSnapshot {
    autoHide: boolean;
    mode: Mode;
    visible: boolean;
    width: number;
    height: number;
    expandedSize: number;
    panels: string[];
    active: string | undefined;
    headerPosition: DockviewHeaderPosition;
    pinnedTabPosition: string;
    maximised: boolean;
    floating: number;
    popouts: number;
}

/** The edge group as a layout would restore it: a peek restores closed. */
function snapshot(ctx: Context): EdgeSnapshot {
    const g = edge(ctx);
    const mode = modeOf(g);
    return {
        autoHide: g.api.isAutoHide(),
        mode: mode === 'peeking' ? 'collapsed' : mode,
        visible: ctx.d.isEdgeGroupVisible(ctx.state.position),
        width: g.width,
        height: g.height,
        expandedSize: ctx.d.getEdgeGroupExpandedSize(ctx.state.position),
        panels: g.panels.map((p) => p.id),
        active: g.activePanel?.id,
        headerPosition: g.api.getHeaderPosition(),
        pinnedTabPosition: g.api.getPinnedTabPosition(),
        maximised: ctx.d.hasMaximizedGroup(),
        floating: ctx.d.floatingGroups.length,
        popouts: ctx.d.getPopouts().length,
    };
}

/**
 * (a): the layout restored into a new dock with the same `autoHideEdgeGroups`
 * matches the dock under test.
 */
async function checkRoundTrip(ctx: Context): Promise<string[]> {
    const saved = ctx.d.toJSON();
    const expected = snapshot(ctx);
    const copy: Context = {
        ...ctx,
        d: createDock(ctx, false, ctx.d.options.autoHideEdgeGroups),
    };
    copy.d.fromJSON(saved);
    await settle(copy.d);
    const problems: string[] = [];
    const actual = snapshot(copy);
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        problems.push(
            `(a) restored ${JSON.stringify(actual)}, saved ${JSON.stringify(expected)}`
        );
    }
    const position = ctx.state.position;
    const again = JSON.stringify(copy.d.toJSON().edgeGroups?.[position]);
    if (again !== JSON.stringify(saved.edgeGroups?.[position])) {
        problems.push(
            `(a) restored ${again}, saved ${JSON.stringify(saved.edgeGroups?.[position])}`
        );
    }
    copy.d.dispose();
    docks.delete(copy.d);
    return problems;
}

function peekContentSize(): { width: number; height: number } | undefined {
    const clip = document.querySelector<HTMLElement>('.dv-edge-peek-clip');
    if (!clip) {
        return undefined;
    }
    return {
        width: Number.parseFloat(clip.style.width),
        height: Number.parseFloat(clip.style.height),
    };
}

const isHorizontal = (position: EdgeGroupPosition) =>
    position === 'left' || position === 'right';

const sizeText = (s: { width: number; height: number }) =>
    `${s.width}x${s.height}`;

const edgePanelIds = (ctx: Context) => edge(ctx).panels.map((p) => p.id);

/**
 * The box the group gives its active panel: its content box less header and
 * title bar, or the peek's content size while peeking.
 */
function contentBox(
    g: DockviewGroupPanel
): { width: number; height: number } | undefined {
    return (
        g.model as unknown as {
            contentContainer: {
                dimensions?: { width: number; height: number };
            };
        }
    ).contentContainer.dimensions;
}

/**
 * (b): the peek's size, and each panel of the edge group at the start or
 * end of the step: a shown one last laid out at its content box, and laid
 * out once in the step if that box differs from its size before it.
 */
function checkLayouts(
    ctx: Context,
    current: number,
    edgePanelsBefore: string[],
    known?: KnownLayouts
): string[] {
    const problems: string[] = [];
    const g = edge(ctx);
    if (g.api.isPeeking()) {
        const active = g.activePanel;
        const peek = peekContentSize();
        const last = active && parts.get(active.api)?.layouts.at(-1);
        const across = isHorizontal(ctx.state.position)
            ? peek?.width
            : peek && peek.height + TITLE_BAR;
        if (
            !peek ||
            !last ||
            across !== ctx.d.getEdgeGroupExpandedSize(ctx.state.position) ||
            last.width !== peek.width ||
            last.height !== peek.height
        ) {
            problems.push(
                `(b) peek ${peek && sizeText(peek)}, expanded size ${ctx.d.getEdgeGroupExpandedSize(ctx.state.position)}, ${active?.id} last laid out at ${last && sizeText(last)}`
            );
        }
    }
    let excused = false;
    const ids = new Set([...edgePanelsBefore, ...edgePanelIds(ctx)]);
    for (const p of ctx.d.panels.filter((p) => ids.has(p.id))) {
        const all = (parts.get(p.api)?.layouts ?? []).filter(
            (l) => l.width > 0 || l.height > 0
        );
        const layouts = all.filter((l) => l.step === current && !l.inToJSON);
        const box = p.api.isVisible ? contentBox(p.group) : undefined;
        if (box && !p.group.api.isPeeking()) {
            // the group's size less its title bar (jsdom lays the header
            // out at 0)
            const expected = {
                width: p.group.width,
                height:
                    p.group.height -
                    (modeOf(p.group) === 'pinned' ? TITLE_BAR : 0),
            };
            if (
                box.width !== expected.width ||
                box.height !== expected.height
            ) {
                problems.push(
                    `(b) panel ${p.id} content box ${sizeText(box)}, group less title bar ${sizeText(expected)}`
                );
                continue;
            }
        }
        if (box) {
            const size = all.at(-1);
            if (
                !size ||
                size.width !== box.width ||
                size.height !== box.height
            ) {
                problems.push(
                    `(b) panel ${p.id} last laid out at ${size && sizeText(size)}, content box ${sizeText(box)}`
                );
                continue;
            }
        } else if (layouts.length === 0) {
            continue;
        }
        const final = box ?? layouts[layouts.length - 1];
        const earlier = all.filter((l) => l.step < current).at(-1);
        const changed =
            !!box &&
            (earlier?.width !== box.width || earlier?.height !== box.height);
        if (known && p === g.activePanel) {
            const expected = [
                ...(known.stale
                    ? [
                          {
                              width: final.width,
                              height:
                                  final.height +
                                  (known.stale === 'pin'
                                      ? TITLE_BAR
                                      : -TITLE_BAR),
                          },
                      ]
                    : []),
                final,
                ...(known.repeated ? [final] : []),
            ];
            if (
                layouts.length === expected.length &&
                layouts.every(
                    (l, i) =>
                        l.width === expected[i].width &&
                        l.height === expected[i].height
                )
            ) {
                excused = true;
                continue;
            }
        }
        if (
            (changed ? layouts.length !== 1 : layouts.length > 1) ||
            layouts.some(
                (l) => l.width !== final.width || l.height !== final.height
            )
        ) {
            problems.push(
                `(b) panel ${p.id} laid out at ${layouts.map(sizeText).join(', ') || 'nothing'}, ${box ? `content box ${sizeText(box)}${changed ? ' (changed)' : ''}` : `final size ${sizeText(final)}`}`
            );
        }
    }
    if (known && !excused) {
        problems.push(
            `(b) ${g.activePanel?.id} is no longer laid out as knownLayouts describes (${JSON.stringify(known)}): update knownLayouts`
        );
    }
    return problems;
}

/** Where an auto-hide group's tabs belong in its current mode. */
function expectedHeader(ctx: Context): DockviewHeaderPosition {
    const g = edge(ctx);
    if (modeOf(g) !== 'pinned') {
        return ctx.state.position;
    }
    return g.api.getPinnedTabPosition() === 'edge'
        ? ctx.state.position
        : 'bottom';
}

/** (c): tab position and title bars. */
function checkChrome(ctx: Context): string[] {
    const problems: string[] = [];
    const g = edge(ctx);
    const mode = modeOf(g);
    const bars = Array.from(
        ctx.d.rootElement.querySelectorAll<HTMLElement>('.dv-edge-peek-header')
    );
    const docked = bars.filter((bar) => g.element.contains(bar));
    const peek = bars.filter((bar) => !g.element.contains(bar));
    const expected = g.api.isAutoHide()
        ? {
              docked: mode === 'pinned' ? 1 : 0,
              peek: mode === 'peeking' ? 1 : 0,
          }
        : { docked: 0, peek: 0 };
    if (docked.length !== expected.docked || peek.length !== expected.peek) {
        problems.push(
            `(c) ${mode} group has ${docked.length} docked and ${peek.length} peek title bars`
        );
    }
    for (const bar of bars) {
        const buttons = Array.from(bar.querySelectorAll('button'));
        if (buttons.some((b) => !b.classList.contains('dv-edge-peek-pin'))) {
            problems.push('(c) a title bar has a button other than the pin');
        }
    }
    if (g.api.isAutoHide()) {
        const header = expectedHeader(ctx);
        if (g.api.getHeaderPosition() !== header) {
            problems.push(
                `(c) ${mode} group has its tabs at ${g.api.getHeaderPosition()}, expected ${header}`
            );
        }
    }
    return problems;
}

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
    return (
        g.element.isConnected &&
        !g.element.classList.contains('dv-edge-collapsed') &&
        isShownInTree(g.element)
    );
}

function isPanelOnScreen(p: IDockviewPanel): boolean {
    const content = parts.get(p.api)?.element;
    if (!content?.isConnected) {
        return false;
    }
    if (content.closest('.dv-edge-peek')) {
        return true;
    }
    return p.group.element.contains(content) && isGroupOnScreen(p.group);
}

/** (d): `isVisible` against the DOM. */
function checkVisibility(ctx: Context): string[] {
    const problems: string[] = [];
    for (const p of ctx.d.panels) {
        const onScreen = isPanelOnScreen(p);
        if (p.api.isVisible !== onScreen) {
            problems.push(
                `(d) panel ${p.id} isVisible ${p.api.isVisible}, on screen ${onScreen}`
            );
        }
    }
    for (const g of ctx.d.groups) {
        const onScreen = isGroupOnScreen(g);
        if (g.api.isVisible !== onScreen) {
            problems.push(
                `(d) group ${g.id} (${g.api.location.type}) isVisible ${g.api.isVisible}, on screen ${onScreen}`
            );
        }
    }
    return problems;
}

async function check(
    ctx: Context,
    current: number,
    edgePanelsBefore?: string[],
    known?: KnownLayouts
): Promise<string[]> {
    return [
        ...(edgePanelsBefore
            ? checkLayouts(ctx, current, edgePanelsBefore, known)
            : []),
        ...checkChrome(ctx),
        ...checkVisibility(ctx),
        ...(await checkRoundTrip(ctx)),
    ];
}

// --- operations ---

type Step = (ctx: Context) => void | Promise<void>;

interface Operation {
    readonly name: string;
    /** Run with layout history on. */
    readonly history?: true;
    /** The steps to run in `state`, or why the operation doesn't apply. */
    readonly steps: (state: State) => Step[] | string;
}

const peek =
    (open: boolean): Step =>
    (ctx) => {
        ctx.d.peekEdgeGroup(ctx.state.position, open);
        expect(edge(ctx).api.isPeeking()).toBe(open);
    };

const pin: Step = (ctx) => {
    ctx.d.pinEdgeGroup(ctx.state.position);
    expect(edge(ctx).api.isCollapsed()).toBe(false);
};

const unpin: Step = (ctx) => {
    ctx.d.autoHideEdgeGroup(ctx.state.position);
    expect(edge(ctx).api.isCollapsed()).toBe(true);
};

const setAutoHide =
    (on: boolean): Step =>
    (ctx) => {
        edge(ctx).api.setAutoHide(on);
        expect(edge(ctx).api.isAutoHide()).toBe(on);
    };

const autoHideOn = setAutoHide(true);
const autoHideOff = setAutoHide(false);

/** Set the `autoHideEdgeGroups` option; the group follows it or keeps its own flag. */
const setOption =
    (on: boolean, follows: boolean): Step =>
    (ctx) => {
        const before = edge(ctx).api.isAutoHide();
        ctx.d.updateOptions({ autoHideEdgeGroups: on });
        expect(edge(ctx).api.isAutoHide()).toBe(follows ? on : before);
    };

const optionOn = setOption(true, true);
const optionOff = setOption(false, true);

/** Clear the group's own flag, with the option set to the same value. */
const inheritOption: Step = (ctx) => {
    const autoHide = edge(ctx).api.isAutoHide();
    ctx.d.updateOptions({ autoHideEdgeGroups: autoHide });
    edge(ctx).api.setAutoHide(undefined);
    expect(edge(ctx).api.isAutoHide()).toBe(autoHide);
};

/** The steps that resize the dock. */
const dockResizes = new Set<Step>();

/** A layout saved by one step and restored by a later one. */
function saveAndRestore(
    restore: (ctx: Context, saved: SerializedDockview) => Promise<void> | void
): Step[] {
    let saved: SerializedDockview;
    let expected: EdgeSnapshot;
    return [
        (ctx) => {
            saved = ctx.d.toJSON();
            expected = snapshot(ctx);
        },
        async (ctx) => {
            await restore(ctx, saved);
            await settle(ctx.d);
            expect(snapshot(ctx)).toEqual(expected);
        },
    ];
}

const otherHeader = (position: EdgeGroupPosition): DockviewHeaderPosition =>
    isHorizontal(position) ? 'top' : 'left';

const operations: Operation[] = [
    {
        name: 'peek then close the peek',
        steps: (s) => {
            if (!s.autoHide) {
                return 'peeking needs auto-hide';
            }
            switch (s.mode) {
                case 'peeking':
                    return [peek(false), peek(true)];
                case 'pinned':
                    return [unpin, peek(true), peek(false), pin];
                default:
                    return [peek(true), peek(false)];
            }
        },
    },
    {
        name: 'pin then unpin',
        steps: (s) =>
            s.mode === 'pinned' || s.mode === 'expanded'
                ? [unpin, pin]
                : [pin, unpin],
    },
    {
        name: 'turn auto-hide on and off',
        steps: (s) =>
            s.autoHide ? [autoHideOff, autoHideOn] : [autoHideOn, autoHideOff],
    },
    {
        name: 'toggle the autoHideEdgeGroups option',
        steps: (s) => [
            inheritOption,
            ...(s.autoHide ? [optionOff, optionOn] : [optionOn, optionOff]),
        ],
    },
    {
        name: 'toggle the autoHideEdgeGroups option over the group flag',
        steps: (s) => [
            setOption(!s.autoHide, false),
            setOption(s.autoHide, false),
        ],
    },
    {
        name: 'fromJSON',
        steps: () =>
            saveAndRestore((ctx, saved) => {
                const before = ctx.d.panels;
                ctx.d.fromJSON(saved);
                expect(ctx.d.panels.some((p) => before.includes(p))).toBe(
                    false
                );
            }),
    },
    {
        name: 'fromJSON with reuseExistingPanels',
        steps: () =>
            saveAndRestore((ctx, saved) => {
                const before = ctx.d.panels;
                ctx.d.fromJSON(saved, { reuseExistingPanels: true });
                expect(ctx.d.panels.every((p) => before.includes(p))).toBe(
                    true
                );
            }),
    },
    {
        // DV-138: the edge group exists, with other settings, a panel of its
        // own and another size, before the layout is restored
        name: 'fromJSON onto an edge group added first',
        steps: (s) =>
            saveAndRestore(async (ctx, saved) => {
                ctx.d.dispose();
                ctx.d = createDock(ctx);
                ctx.d.addEdgeGroup(s.position, {
                    id: 'edge',
                    initialSize: EXPANDED + 100,
                    autoHide: !s.autoHide,
                    pinnedTabPosition: ownTabPosition(s.position)
                        ? undefined
                        : 'edge',
                });
                addTabs(ctx.d, ['z'], { referenceGroup: 'edge' });
                if (s.mode === 'collapsed' || s.mode === 'peeking') {
                    edge(ctx).api.expand();
                } else {
                    edge(ctx).api.collapse();
                }
                await settle(ctx.d);
                ctx.d.fromJSON(saved);
                expect(ctx.d.getGroupPanel('z')).toBeUndefined();
            }),
    },
    {
        name: 'undo then redo',
        history: true,
        steps: () => {
            let before: EdgeSnapshot;
            let after: EdgeSnapshot;
            return [
                (ctx) => {
                    before = snapshot(ctx);
                    ctx.d.addPanel({
                        id: 'h',
                        component: 'x',
                        inactive: true,
                        position: { referenceGroup: 'edge' },
                    });
                    expect(panel(ctx.d, 'h').group).toBe(edge(ctx));
                    expect(ctx.d.canUndo).toBe(true);
                    after = snapshot(ctx);
                },
                async (ctx) => {
                    ctx.d.undo();
                    await settle(ctx.d);
                    expect(ctx.d.getGroupPanel('h')).toBeUndefined();
                    expect(snapshot(ctx)).toEqual(before);
                },
                async (ctx) => {
                    ctx.d.redo();
                    await settle(ctx.d);
                    expect(ctx.d.getGroupPanel('h')).toBeDefined();
                    expect(snapshot(ctx)).toEqual(after);
                },
            ];
        },
    },
    {
        name: 'move a panel into and out of the edge group',
        steps: () => [
            (ctx) => {
                panel(ctx.d, 'c').api.moveTo({
                    group: edge(ctx),
                    position: 'center',
                });
                expect(panel(ctx.d, 'c').group).toBe(edge(ctx));
            },
            (ctx) => {
                const g1 = group(ctx.d, 'a');
                panel(ctx.d, 'c').api.moveTo({ group: g1, position: 'center' });
                expect(panel(ctx.d, 'c').group).toBe(g1);
            },
        ],
    },
    {
        name: 'add then remove a panel',
        steps: () => [
            (ctx) => {
                ctx.d.addPanel({
                    id: 'new',
                    component: 'x',
                    position: { referenceGroup: 'edge' },
                });
                expect(panel(ctx.d, 'new').group).toBe(edge(ctx));
            },
            (ctx) => {
                ctx.d.removePanel(panel(ctx.d, 'new'));
                expect(ctx.d.getGroupPanel('new')).toBeUndefined();
            },
        ],
    },
    {
        name: 'resize the dock',
        steps: () => {
            const resize = (width: number, height: number): Step => {
                const step: Step = (ctx) => {
                    ctx.width = width;
                    ctx.height = height;
                    ctx.d.layout(width, height);
                    const g = edge(ctx);
                    expect(
                        isHorizontal(ctx.state.position) ? g.height : g.width
                    ).toBe(isHorizontal(ctx.state.position) ? height : width);
                };
                dockResizes.add(step);
                return step;
            };
            return [resize(900, 700), resize(WIDTH, HEIGHT)];
        },
    },
    {
        name: 'resize the edge group',
        steps: (s) => [
            (ctx) => {
                const size = EXPANDED + 60;
                edge(ctx).api.setSize(
                    isHorizontal(s.position)
                        ? { width: size }
                        : { height: size }
                );
                expect(ctx.d.getEdgeGroupExpandedSize(s.position)).toBe(size);
            },
        ],
    },
    {
        name: 'change the header position',
        steps: (s) => {
            if (s.autoHide) {
                return [
                    (ctx) => {
                        const own = ownTabPosition(s.position);
                        edge(ctx).api.setPinnedTabPosition(
                            own ? 'bottom' : 'edge'
                        );
                        expect(edge(ctx).api.getPinnedTabPosition()).toBe(
                            own ? 'bottom' : 'edge'
                        );
                    },
                ];
            }
            const set =
                (position: DockviewHeaderPosition): Step =>
                (ctx) => {
                    edge(ctx).api.setHeaderPosition(position);
                    expect(edge(ctx).api.getHeaderPosition()).toBe(position);
                };
            return [set(otherHeader(s.position)), set(s.position)];
        },
    },
];

// --- geometry ---

/**
 * jsdom has no layout. Edge strips take their laid-out size against their
 * edge of a dock at the origin, and the peek's clip frame and title bar the
 * box the peek gives them, so the peek is sized as in a browser and focus
 * outside it closes it. Everything else is off screen.
 */
function mockGeometry(ctxs: () => Context | undefined): void {
    jest.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
        function (this: Element) {
            const ctx = ctxs();
            if (!ctx) {
                return new DOMRect(-100, -100, 0, 0);
            }
            if (this === ctx.d.rootElement) {
                return new DOMRect(0, 0, ctx.width, ctx.height);
            }
            const g = ctx.d.getEdgeGroupPanel(ctx.state.position);
            if (g && this === g.element) {
                const { width, height } = g;
                switch (ctx.state.position) {
                    case 'left':
                    case 'top':
                        return new DOMRect(0, 0, width, height);
                    case 'right':
                        return new DOMRect(ctx.width - width, 0, width, height);
                    case 'bottom':
                        return new DOMRect(
                            0,
                            ctx.height - height,
                            width,
                            height
                        );
                }
            }
            const box = this.closest<HTMLElement>(
                '.dv-edge-peek-clip, .dv-edge-peek-header'
            );
            if (box) {
                const px = (v: string) => Number.parseFloat(v) || 0;
                return new DOMRect(
                    px(box.style.left),
                    px(box.style.top),
                    px(box.style.width),
                    px(box.style.height)
                );
            }
            return new DOMRect(-100, -100, 0, 0);
        }
    );
}

beforeEach(() => {
    step = 0;
    serialising = 0;
    parts = new Map();
    docks = new Set();
    current = undefined;
    window.open = popoutWindow;
    // run each slide-in to its end on the next task
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation(
        (callback) =>
            setTimeout(
                () => callback(performance.now() + 1000),
                0
            ) as unknown as number
    );
    mockGeometry(() => current);
    container = document.createElement('div');
    document.body.appendChild(container);
});

afterEach(() => {
    for (const d of docks) {
        d.dispose();
    }
    jest.restoreAllMocks();
    container.remove();
});

/** Extra layouts of the edge group's active panel in one step. */
interface KnownLayouts {
    /** It is laid out first at its new size with the old title bar. */
    readonly stale?: 'pin' | 'unpin';
    /** It is laid out a second time at its final size. */
    readonly repeated?: true;
}

/**
 * The exceptions to (b) on the code as it is, for `run` in `state`. (b)
 * excuses exactly these layouts of the active panel and requires them, so
 * an exception fails once its cause is fixed; every other check still
 * applies.
 *
 * - Pinning and unpinning an auto-hide group: the shell resizes the group
 *   before the collapse change mounts or removes the title bar and moves
 *   the tabs, so the panel is first laid out with the old chrome at the new
 *   size (200x800 then 200x772 on pinning a left group; 35x772 then 35x800
 *   on unpinning it). Removing the chrome needs to happen before the shell
 *   lays the group out.
 * - Unpinning, or turning auto-hide off (for the group or through the
 *   option), when the pinned tabs already sit
 *   on the strip's edge (`pinnedTabPosition: 'edge'`, or a bottom group):
 *   `_teardownDocked` lays the panel out when it removes the title bar, as
 *   the tabs don't move, then `setHeaderPosition` with the unchanged edge
 *   lays it out again at the same size.
 * - Resizing the dock while peeking: the group's `onDidDimensionsChange`
 *   fires before it lays its content out, and the peek's new size override
 *   lays the panel out; the group's layout then lays it out again at the
 *   same size.
 */
function knownLayouts(state: State, run: Step): KnownLayouts | undefined {
    const tabsOnStrip =
        ownTabPosition(state.position) === 'edge' ||
        state.position === 'bottom';
    if (state.autoHide && run === pin) {
        return { stale: 'pin' };
    }
    if (state.autoHide && run === unpin) {
        return tabsOnStrip
            ? { stale: 'unpin', repeated: true }
            : { stale: 'unpin' };
    }
    if (
        (run === autoHideOff || run === optionOff) &&
        (state.mode === 'pinned' || state.mode === 'expanded') &&
        tabsOnStrip
    ) {
        return { repeated: true };
    }
    if (state.mode === 'peeking' && dockResizes.has(run)) {
        return { repeated: true };
    }
    return undefined;
}

describe.each(
    states.map((s) => [s.name, s] as const)
)('edge group %s', (_, state) => {
    test('the setup holds the invariants', async () => {
        expect(await check(await build(state), step)).toEqual([]);
    });

    for (const op of operations) {
        const steps = op.steps(state);
        if (typeof steps === 'string') {
            test.skip(`${op.name} (${steps})`, () => undefined);
            continue;
        }
        test(op.name, async () => {
            const ctx = await build(state, op.history);
            const problems: string[] = [];
            for (const run of steps) {
                const before = edgePanelIds(ctx);
                step++;
                await run(ctx);
                await settle(ctx.d);
                problems.push(
                    ...(
                        await check(ctx, step, before, knownLayouts(state, run))
                    ).map((p) => `step ${step}: ${p}`)
                );
            }
            expect(problems).toEqual([]);
        });
    }
});
