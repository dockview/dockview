// Random sequences of everything an app can do through the API, for
// `dockview.fuzz.<n>.spec.ts`. After each action the panels, groups, tabs,
// events and saved layout must agree with each other, and the layout must
// survive a reload and undoing and redoing every step.
import {
    DockviewComponent,
    LocalSelectionTransfer,
    PanelTransfer,
    SerializedDockview,
    themeLight,
    type DockviewComponentOptions,
} from 'dockview-core';
import {
    fuzzShard,
    mulberry32,
} from '../../../../dockview-core/src/__tests__/__test_utils__/gridviewFuzz';
import { checkGridviewInvariants } from '../../../../dockview-core/src/__tests__/__test_utils__/gridviewInvariants';
import { mockPopoutWindows } from '../../../../dockview-core/src/__tests__/__test_utils__/layoutActions';

export const DOCKVIEW_FUZZ_SEEDS = 600;
const LENGTH = 16;

export type Step = {
    action: string;
    /** Decide what the action applies to, and how. Each is in [0, 1). */
    random: [number, number, number];
    id: number;
};

const EDGES = ['left', 'right', 'top', 'bottom'] as const;
const POSITIONS = ['center', 'top', 'bottom', 'left', 'right'] as const;
const DIRECTIONS = ['within', 'above', 'below', 'left', 'right'] as const;
const RENDERERS = ['always', 'onlyWhenVisible', 'lazy'] as const;
const LOCKS = [true, false, 'no-drop-target'] as const;
const PINNED_TABS = ['top', 'bottom', 'side', undefined] as const;

const pick = <T>(list: readonly T[], random: number): T =>
    list[Math.floor(random * list.length)];

/** What an action works on: any of the panels, groups and edges there are. */
class Context {
    constructor(
        readonly dockview: DockviewComponent,
        readonly random: Step['random'],
        readonly id: number
    ) {}

    get api() {
        return this.dockview.api;
    }
    /** `undefined` when there is none. */
    panel(index = 0) {
        return this.api.panels.length
            ? pick(this.api.panels, this.random[index])
            : undefined;
    }
    group(index = 0) {
        return this.api.groups.length
            ? pick(this.api.groups, this.random[index])
            : undefined;
    }
    edge() {
        return pick(EDGES, this.random[0]);
    }
    existingEdge() {
        const edges = EDGES.filter((edge) => this.api.getEdgeGroup(edge));
        return edges.length ? pick(edges, this.random[0]) : undefined;
    }
    tabGroup(index = 0) {
        const all = this.api.groups.flatMap((group) =>
            this.api
                .getTabGroups({ groupId: group.id })
                .map((tabGroup) => ({ groupId: group.id, tabGroup }))
        );
        return all.length ? pick(all, this.random[index]) : undefined;
    }
    is(index: number) {
        return this.random[index] < 0.5;
    }
    size(index: number) {
        return Math.round(100 + this.random[index] * 400);
    }
}

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));

/** Drops what is dragged at an edge of the whole layout. */
export function dropAtLayoutEdge(
    dockview: DockviewComponent,
    edge: (typeof EDGES)[number],
    dragged: { groupId: string; panelId?: string; tabGroupId?: string }
): void {
    const transfer = LocalSelectionTransfer.getInstance<PanelTransfer>();
    transfer.setData(
        [
            new PanelTransfer(
                dockview.id,
                dragged.groupId,
                dragged.panelId ?? null,
                dragged.tabGroupId
            ),
        ],
        PanelTransfer.prototype
    );
    try {
        dockview.dockToLayoutEdge(new MouseEvent('drop') as DragEvent, edge);
    } finally {
        transfer.clearData(PanelTransfer.prototype);
    }
}

/**
 * Every way to change a layout. `dockviewFuzzCoverage.spec.ts` checks that they
 * call every method of the API.
 */
export const ACTIONS: Record<string, (c: Context) => unknown> = {
    addPanel: (c) => {
        const reference = c.panel(0);
        c.api.addPanel({
            id: `p${c.id}`,
            component: 'default',
            inactive: c.random[2] > 0.7,
            ...(c.random[2] < 0.2 && {
                maximumWidth: 200 + Math.round(c.random[2] * 1000),
            }),
            ...(c.random[2] > 0.9 && { minimumHeight: 150 }),
            ...(reference && {
                position: {
                    referencePanel: reference.id,
                    direction: pick(DIRECTIONS, c.random[1]),
                },
            }),
        });
    },
    addFloatingPanel: (c) =>
        c.api.addPanel({
            id: `p${c.id}`,
            component: 'default',
            floating: { width: 400, height: 300 },
        }),
    addPanelFromJSON: (c) =>
        c.api.addPanelFromJSON({
            id: `p${c.id}`,
            contentComponent: 'default',
            title: `title ${c.id}`,
            params: { id: c.id },
        }),
    addGroup: (c) => {
        const referenceGroup = c.group(0);
        c.api.addGroup(
            referenceGroup && {
                referenceGroup,
                direction: pick(DIRECTIONS, c.random[1]),
            }
        );
    },
    addGroupFromJSON: (c) => {
        const group = c.group(0);
        if (!group) {
            return;
        }
        const data = copy(c.api.serializeGroup(group));
        c.api.removeGroup(group);
        c.api.addGroupFromJSON(data);
    },
    addEdgeGroup: (c) => {
        const edge = c.edge();
        if (!c.api.getEdgeGroup(edge)) {
            c.api.addEdgeGroup(edge, { id: `e${c.id}`, initialSize: 150 });
        }
    },
    removeEdgeGroup: (c) => {
        const edge = c.existingEdge();
        if (edge) {
            c.api.removeEdgeGroup(edge);
        }
    },
    setEdgeGroupVisible: (c) => c.api.setEdgeGroupVisible(c.edge(), c.is(1)),
    autoHideEdgeGroup: (c) => c.api.autoHideEdgeGroup(c.edge()),
    pinEdgeGroup: (c) => c.api.pinEdgeGroup(c.edge()),
    peekEdgeGroup: (c) => c.api.peekEdgeGroup(c.edge(), c.is(1)),
    revealEdgeGroupWithData: (c) => {
        const panel = c.panel(1);
        if (panel) {
            c.api.revealEdgeGroupWithData(c.edge(), {
                groupId: panel.group.id,
                panelId: c.is(2) ? panel.id : null,
            });
        }
    },
    closePanel: (c) => c.panel()?.api.close(),
    removePanel: (c) => {
        const panel = c.panel();
        if (panel) {
            c.api.removePanel(panel);
        }
    },
    closeGroup: (c) => c.group()?.api.close(),
    movePanel: (c) => {
        const group = c.group(1);
        if (group) {
            c.panel(0)?.api.moveTo({
                group,
                position: pick(POSITIONS, c.random[2]),
            });
        }
    },
    moveTab: (c) => {
        const panel = c.panel(0);
        panel?.api.moveTo({
            index: Math.floor(c.random[1] * panel.group.panels.length),
        });
    },
    moveGroup: (c) => {
        const group = c.group(1);
        if (group) {
            c.group(0)?.api.moveTo({
                group,
                position: pick(POSITIONS, c.random[2]),
            });
        }
    },
    dropPanelAtLayoutEdge: (c) => {
        const panel = c.panel(1);
        if (panel) {
            dropAtLayoutEdge(c.dockview, c.edge(), {
                groupId: panel.group.id,
                panelId: panel.id,
            });
        }
    },
    dropGroupAtLayoutEdge: (c) => {
        const group = c.group(1);
        if (group) {
            dropAtLayoutEdge(c.dockview, c.edge(), { groupId: group.id });
        }
    },
    dropTabGroupAtLayoutEdge: (c) => {
        const found = c.tabGroup(1);
        if (found) {
            dropAtLayoutEdge(c.dockview, c.edge(), {
                groupId: found.groupId,
                tabGroupId: found.tabGroup.id,
            });
        }
    },
    floatPanel: (c) => {
        const panel = c.panel();
        if (panel) {
            c.api.addFloatingGroup(panel, { width: 300, height: 200 });
        }
    },
    floatGroup: (c) => {
        const group = c.group();
        if (group) {
            c.api.addFloatingGroup(group, { width: 300, height: 200 });
        }
    },
    popoutPanel: (c) => {
        const panel = c.panel();
        return panel && c.api.addPopoutGroup(panel);
    },
    popoutGroup: (c) => {
        const group = c.group();
        return group && c.api.addPopoutGroup(group);
    },
    activatePanel: (c) => c.panel()?.api.setActive(),
    activateGroup: (c) => c.group()?.api.setActive(),
    activateNext: (c) => c.api.activateNext({ includePanel: c.is(0) }),
    activatePrevious: (c) => c.api.activatePrevious({ includePanel: c.is(0) }),
    moveToNext: (c) => c.api.moveToNext({ includePanel: c.is(0) }),
    moveToPrevious: (c) => c.api.moveToPrevious({ includePanel: c.is(0) }),
    maximize: (c) => c.panel()?.api.maximize(),
    maximizeGroup: (c) => {
        const group = c.group();
        if (c.is(1)) {
            group?.api.maximize();
        } else if (group?.activePanel && group.api.location.type === 'grid') {
            c.api.maximizeGroup(group.activePanel);
        }
    },
    exitMaximized: (c) => c.api.exitMaximizedGroup(),
    exitMaximizedFrom: (c) =>
        (c.is(1) ? c.panel() : c.group())?.api.exitMaximized(),
    hideGroup: (c) => c.group()?.api.setVisible(false),
    showGroup: (c) => c.group()?.api.setVisible(true),
    setPanelVisible: (c) => c.panel()?.api.setVisible(c.is(1)),
    setSize: (c) =>
        c
            .group()
            ?.api.setSize(
                c.is(1) ? { width: c.size(2) } : { height: c.size(2) }
            ),
    setPanelSize: (c) =>
        c
            .panel()
            ?.api.setSize(
                c.is(1) ? { width: c.size(2) } : { height: c.size(2) }
            ),
    setPanelConstraints: (c) =>
        c.panel()?.api.setConstraints({
            minimumWidth: 50 + c.random[1] * 150,
            minimumHeight: 50 + c.random[2] * 100,
        }),
    setConstraints: (c) =>
        c.group()?.api.setConstraints({
            minimumWidth: 50 + c.random[1] * 150,
            minimumHeight: 50 + c.random[2] * 100,
            ...(c.id % 2 && { maximumWidth: 200 + c.random[2] * 200 }),
        }),
    collapse: (c) => c.group()?.api.collapse(),
    expand: (c) => c.group()?.api.expand(),
    setAutoHide: (c) => c.group()?.api.setAutoHide(c.is(1)),
    setPinnedTabPosition: (c) =>
        c.group()?.api.setPinnedTabPosition(pick(PINNED_TABS, c.random[1])),
    setPinned: (c) => c.panel()?.api.setPinned(c.random[1] > 0.4),
    setHidden: (c) => c.panel()?.api.setHidden(c.random[1] > 0.6),
    setRenderer: (c) =>
        c.panel()?.api.setRenderer(pick(RENDERERS, c.random[1])),
    setHeaderPosition: (c) =>
        c.group()?.api.setHeaderPosition(pick(EDGES, c.random[1])),
    hideHeader: (c) => {
        const group = c.group();
        if (group) {
            group.header.hidden = c.is(1);
        }
    },
    lock: (c) => {
        const group = c.group();
        if (group) {
            group.api.locked = pick(LOCKS, c.random[1]);
        }
    },
    setTitle: (c) => c.panel()?.api.setTitle(`title ${c.id}`),
    updateParameters: (c) => c.panel()?.api.updateParameters({ id: c.id }),
    addPanelToTabGroup: (c) => {
        const panel = c.panel(0);
        if (!panel) {
            return;
        }
        const groupId = panel.group.id;
        const existing = c.api.getTabGroups({ groupId });
        const { id: tabGroupId } =
            c.is(1) && existing.length
                ? pick(existing, c.random[2])
                : c.api.createTabGroup({ groupId });
        c.api.addPanelToTabGroup({ groupId, tabGroupId, panelId: panel.id });
    },
    removePanelFromTabGroup: (c) => {
        const panel = c.panel();
        if (panel) {
            c.api.removePanelFromTabGroup({
                groupId: panel.group.id,
                panelId: panel.id,
            });
        }
    },
    moveTabGroup: (c) => {
        const found = c.tabGroup();
        if (found) {
            c.api.moveTabGroup({
                groupId: found.groupId,
                tabGroupId: found.tabGroup.id,
                index: Math.floor(
                    c.random[1] * c.api.getGroup(found.groupId)!.panels.length
                ),
            });
        }
    },
    dissolveTabGroup: (c) => {
        const found = c.tabGroup();
        if (found) {
            c.api.dissolveTabGroup({
                groupId: found.groupId,
                tabGroupId: found.tabGroup.id,
            });
        }
    },
    toggleTabGroup: (c) => c.tabGroup()?.tabGroup.toggle(),
    collapseTabGroup: (c) => c.tabGroup()?.tabGroup.collapse(),
    expandTabGroup: (c) => c.tabGroup()?.tabGroup.expand(),
    describeTabGroup: (c) => {
        const tabGroup = c.tabGroup()?.tabGroup;
        tabGroup?.setLabel(`label ${c.id}`);
        tabGroup?.setColor(c.is(1) ? 'blue' : undefined);
        tabGroup?.setComponentParams({ id: c.id });
    },
    layout: (c) =>
        layout(
            c.dockview,
            Math.round(600 + c.random[0] * 800),
            Math.round(400 + c.random[1] * 500)
        ),
    undo: (c) => c.api.undo(),
    redo: (c) => c.api.redo(),
    reload: (c) =>
        c.api.fromJSON(copy(c.api.toJSON()), { reuseExistingPanels: c.is(0) }),
    clear: (c) => c.api.clear(),
    closeAllGroups: (c) => c.api.closeAllGroups(),
};
/** Empty the layout, so they come up less often to leave something to act on. */
const RARE = ['clear', 'closeAllGroups'];

/** The size each dockview was last given. */
const sizeOf = new WeakMap<DockviewComponent, [number, number]>();

function layout(dockview: DockviewComponent, width: number, height: number) {
    sizeOf.set(dockview, [width, height]);
    dockview.api.layout(width, height);
}

/**
 * jsdom has no layout: a floating window is where its styles put it, and what
 * is in it is as large as it.
 */
export function mockFloatingSizes(): jest.SpyInstance[] {
    const px = (value: string) => Number.parseFloat(value);
    const rect = jest
        .spyOn(Element.prototype, 'getBoundingClientRect')
        .mockImplementation(function (this: Element) {
            if (!this.classList.contains('dv-resize-container')) {
                return new DOMRect(0, 0, 1000, 600);
            }
            const { style } = this as HTMLElement;
            const [width, height] = [px(style.width), px(style.height)];
            return new DOMRect(
                style.left === 'auto'
                    ? 1000 - px(style.right) - width
                    : px(style.left),
                style.top === 'auto'
                    ? 600 - px(style.bottom) - height
                    : px(style.top),
                width,
                height
            );
        });
    const content = (['width', 'height'] as const).map((axis) =>
        jest
            .spyOn(
                Element.prototype,
                axis === 'width' ? 'clientWidth' : 'clientHeight',
                'get'
            )
            .mockImplementation(function (this: Element) {
                const window = this.closest<HTMLElement>(
                    '.dv-resize-container'
                );
                return window ? px(window.style[axis]) || 0 : 0;
            })
    );
    return [rect, ...content];
}

export const settle = () => new Promise((resolve) => setTimeout(resolve, 1));

/** Undo, redo and loading reopen popouts, each behind a timer. */
export async function restored(dockview: DockviewComponent): Promise<void> {
    await dockview.popoutRestorationPromise;
    await settle();
}

export function create(options: Partial<DockviewComponentOptions> = {}) {
    const container = document.createElement('div');
    document.body.append(container);
    const dockview = new DockviewComponent(container, {
        createComponent: () => ({
            element: document.createElement('div'),
            init: () => {},
        }),
        theme: themeLight,
        pinnedTabs: { enabled: true },
        layoutHistory: {
            enabled: true,
            undoableProgrammaticMutations: true,
            coalesceMs: 0,
        },
        ...options,
    });
    layout(dockview, 1000, 600);
    return dockview;
}

function read(dockview: DockviewComponent): SerializedDockview {
    return copy(dockview.toJSON());
}

/** The first difference, or `undefined`. Sizes may differ by rounding. */
function difference(a: unknown, b: unknown, path = ''): string | undefined {
    if (a === b) {
        return undefined;
    }
    if (typeof a === 'number' && typeof b === 'number') {
        return Math.abs(a - b) < 1.01 ? undefined : `${path}: ${a} -> ${b}`;
    }
    if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) {
        return `${path}: ${JSON.stringify(a)} -> ${JSON.stringify(b)}`;
    }
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        const found = difference(
            (a as Record<string, unknown>)[key],
            (b as Record<string, unknown>)[key],
            `${path}.${key}`
        );
        if (found) {
            return found;
        }
    }
    return undefined;
}

/** Follows the events, to compare what they reported with what there is. */
export class Listener {
    readonly panels = new Set<string>();
    readonly groups = new Set<string>();
    readonly problems: string[] = [];
    saved: SerializedDockview;

    constructor(dockview: DockviewComponent) {
        this.saved = read(dockview);
        const track = (kind: string, ids: Set<string>) => ({
            add: ({ id }: { id: string }) => {
                if (ids.has(id)) {
                    this.problems.push(`${kind} ${id} added twice`);
                }
                ids.add(id);
            },
            remove: ({ id }: { id: string }) => {
                if (!ids.delete(id)) {
                    this.problems.push(`${kind} ${id} removed twice`);
                }
            },
        });
        const panels = track('panel', this.panels);
        const groups = track('group', this.groups);
        dockview.onDidAddPanel(panels.add);
        dockview.onDidRemovePanel(panels.remove);
        dockview.onDidAddGroup(groups.add);
        dockview.onDidRemoveGroup(groups.remove);
        dockview.onDidLayoutChange(() => {
            this.saved = read(dockview);
        });
    }
}

/** Adds a problem when the two lists differ. */
type Same = (what: string, a: Iterable<unknown>, b: Iterable<unknown>) => void;

const comparing =
    (problems: string[]): Same =>
    (what, a, b) => {
        const [left, right] = [[...a].join(), [...b].join()];
        if (left !== right) {
            problems.push(`${what}: ${left} but should be ${right}`);
        }
    };

type FloatingWindow = DockviewComponent['floatingGroups'][number];
type WindowSizes = Map<FloatingWindow, { width: number; height: number }>;

function windowSizes(dockview: DockviewComponent): WindowSizes {
    return new Map(
        dockview.floatingGroups.map((window) => {
            const { width, height } =
                window.overlay.element.getBoundingClientRect();
            return [window, { width, height }];
        })
    );
}

/** Actions that ask a floating window for a size. */
const SIZES_WINDOWS = ['setSize', 'setPanelSize'];

/**
 * A floating window is within the limits of the groups shown in it, and only
 * changes from the size it had `before` to be so.
 */
function findWindowSizeProblems(
    dockview: DockviewComponent,
    before?: WindowSizes
): string[] {
    const problems: string[] = [];
    for (const [window, size] of windowSizes(dockview)) {
        const { gridview } = window;
        const shown = dockview.groups.filter(
            (group) =>
                gridview.element.contains(group.element) && group.api.isVisible
        );
        if (!shown.length) {
            continue;
        }
        for (const [axis, minimum, maximum] of [
            ['width', 'minimumWidth', 'maximumWidth'],
            ['height', 'minimumHeight', 'maximumHeight'],
        ] as const) {
            // the default minimum of a group does not limit its window
            const least = shown.some((group) => group.hasOwnMinimum(minimum))
                ? gridview[minimum]
                : 0;
            const most = Math.max(least, gridview[maximum]);
            const was = before?.get(window)?.[axis] ?? size[axis];
            const wanted = Math.min(Math.max(was, least), most);
            if (Math.abs(size[axis] - wanted) > 1.01) {
                problems.push(
                    `a floating window that was ${was} in ${axis} is ${size[axis]} but should be ${wanted}`
                );
            }
        }
    }
    return problems;
}

/** Everything that does not agree about the layout. */
export function findProblems(
    dockview: DockviewComponent,
    listener: Listener,
    windowsBefore?: WindowSizes
): string[] {
    const { api } = dockview;
    const problems = [...listener.problems];
    const same = comparing(problems);
    const panelIds = api.panels.map(({ id }) => id).sort();
    const groupIds = api.groups.map(({ id }) => id).sort();

    const saved = read(dockview);
    const savedViews: string[] = [];
    JSON.stringify(saved, (key, value) => {
        if (key === 'views' && Array.isArray(value)) {
            savedViews.push(...value);
        }
        return value;
    });
    same('panels saved in groups', savedViews.sort(), panelIds);
    same('panels saved', Object.keys(saved.panels).sort(), panelIds);
    same('active group saved', [saved.activeGroup], [api.activeGroup?.id]);
    same('panels heard of', [...listener.panels].sort(), panelIds);
    same('groups heard of', [...listener.groups].sort(), groupIds);
    same(
        'active panel',
        [api.activePanel?.id],
        [api.activeGroup?.activePanel?.id]
    );
    if (api.activeGroup && !api.groups.includes(api.activeGroup)) {
        problems.push('the active group is not in the layout');
    }
    same(
        'watermarks',
        [dockview.element.querySelectorAll('.dv-watermark-container').length],
        [
            api.groups.some(
                ({ api: { location, isVisible } }) =>
                    location.type === 'grid' && isVisible
            )
                ? 0
                : 1,
        ]
    );
    problems.push(
        ...findPanelProblems(api),
        ...findGroupProblems(api),
        ...findWindowSizeProblems(dockview, windowsBefore)
    );

    for (const gridview of [
        dockview['gridview'],
        ...dockview.floatingGroups.map((window) => window.gridview),
    ]) {
        // edge groups can leave the grid less room than its groups need
        if (
            gridview.width >= gridview.minimumWidth &&
            gridview.height >= gridview.minimumHeight
        ) {
            problems.push(
                ...checkGridviewInvariants(gridview, {
                    allowOverConstrained: true,
                })
            );
        }
    }
    return problems;
}

function findPanelProblems(api: DockviewComponent['api']): string[] {
    const problems: string[] = [];
    const same = comparing(problems);
    for (const panel of api.panels) {
        const { group } = panel;
        const of = `of panel ${panel.id}`;
        if (!api.groups.includes(group) || !group.panels.includes(panel)) {
            problems.push(`the group ${of} does not have it`);
        }
        same(
            `location ${of}`,
            [panel.api.location.type],
            [group.api.location.type]
        );
        same(
            `isGroupActive ${of}`,
            [panel.api.isGroupActive],
            [api.activeGroup === group]
        );
        same(
            `isActive ${of}`,
            [panel.api.isActive],
            [api.activePanel === panel]
        );
    }
    return problems;
}

function findGroupProblems(api: DockviewComponent['api']): string[] {
    const problems: string[] = [];
    const same = comparing(problems);
    for (const group of api.groups) {
        const of = `of ${group.api.location.type} group ${group.id}`;
        const tabGroups = api.getTabGroups({ groupId: group.id });
        const ids = group.panels.map(({ id }) => id);
        // a hidden panel has no tab and is never active
        const shown = group.panels
            .filter((panel) => !panel.api.isHidden)
            .map(({ id }) => id);
        const active = group.activePanel;
        if (!group.element.isConnected) {
            problems.push(`the element ${of} is not in a document`);
        }
        if (
            shown.length &&
            !active &&
            !tabGroups.some(({ collapsed }) => collapsed)
        ) {
            problems.push(`no panel ${of} is active`);
        }
        if (active?.api.isHidden) {
            problems.push(`the active panel ${of} is hidden`);
        }
        const tabs = [
            ...group.element.querySelectorAll<HTMLElement>('.dv-tab'),
        ].filter((tab) => tab.dataset.tabPanelId);
        same(
            `tabs ${of}`,
            tabs.map((tab) => tab.dataset.tabPanelId),
            shown
        );
        same(
            `active tab ${of}`,
            tabs
                .filter((tab) => tab.classList.contains('dv-active-tab'))
                .map((tab) => tab.dataset.tabPanelId),
            active ? [active.id] : []
        );
        const grouped = tabGroups.flatMap(({ panelIds }) => [...panelIds]);
        same(`panels in tab groups ${of}`, grouped, new Set(grouped));
        for (const { panelIds } of tabGroups) {
            const first = ids.indexOf(panelIds[0]);
            same(
                `tab group ${of}`,
                panelIds,
                first < 0 ? ['tabs'] : ids.slice(first, first + panelIds.length)
            );
        }
    }
    return problems;
}

/** Resolves to what went wrong, if anything. */
async function runStep(
    dockview: DockviewComponent,
    listener: Listener,
    { action, random, id }: Step
): Promise<string | undefined> {
    const before = read(dockview);
    const windowsBefore = SIZES_WINDOWS.includes(action)
        ? undefined
        : windowSizes(dockview);
    let isRefused = false;
    try {
        await ACTIONS[action](new Context(dockview, random, id));
    } catch (error) {
        // what the API refuses to do, it must not do half of
        const { message, stack } = error as Error;
        if (!message.startsWith('dockview: ')) {
            return `${action} threw ${stack}`;
        }
        isRefused = true;
    }
    await settle();
    if (['undo', 'redo', 'reload'].includes(action)) {
        await restored(dockview);
    }
    const now = read(dockview);
    const [problem] = [
        isRefused && difference(before, now),
        ...findProblems(dockview, listener, windowsBefore),
    ].filter(Boolean);
    if (problem) {
        return `after ${action}, ${problem}`;
    }
    if (action === 'layout') {
        // the app's own size, which it need not be told of
        listener.saved = now;
    }
    const unsaved = difference(listener.saved, now);
    return unsaved && `${action} did not report ${unsaved}`;
}

/** Runs the steps on a new dockview. Resolves to what went wrong, if anything. */
export async function run(
    steps: Step[],
    options?: Partial<DockviewComponentOptions>
): Promise<string | undefined> {
    mockPopoutWindows();
    document.body.replaceChildren();
    const dockview = create(options);
    const listener = new Listener(dockview);
    const mocks = [
        ...mockFloatingSizes(),
        ...(['warn', 'error'] as const).map((level) =>
            jest.spyOn(console, level).mockImplementation(() => {})
        ),
    ];
    const isOrdered = !steps.some(({ action }) => action === 'setPinned');
    let oldest = structureOf(read(dockview), isOrdered);
    try {
        for (const step of steps) {
            const problem = await runStep(dockview, listener, step);
            if (problem) {
                return problem;
            }
            if (!dockview.canUndo) {
                oldest = structureOf(read(dockview), isOrdered);
            }
        }
        return (
            // constraints are not saved, so reloading can change the sizes
            (steps.some(({ action }) => action.endsWith('Constraints'))
                ? undefined
                : await reloadProblem(dockview, options)) ??
            (await historyProblem(dockview, listener, oldest, isOrdered))
        );
    } catch (error) {
        return `checking threw ${(error as Error).stack}`;
    } finally {
        dockview.dispose();
        await settle();
        mocks.forEach((mock) => mock.mockRestore());
    }
}

async function reloadProblem(
    dockview: DockviewComponent,
    options?: Partial<DockviewComponentOptions>
): Promise<string | undefined> {
    const comparable = (dv: DockviewComponent) => {
        const saved = read(dv);
        if (dv.activeGroup && !dv.isMaximizedGroup(dv.activeGroup)) {
            // loading an active group outside the maximise ends it
            delete saved.grid.maximizedNode;
        }
        for (const edge of Object.values(saved.edgeGroups ?? {})) {
            // saved for older versions, and not read
            delete edge.group?.headerPosition;
        }
        return saved;
    };
    const other = create(options);
    try {
        other.layout(...sizeOf.get(dockview)!);
        other.fromJSON(read(dockview));
        await restored(other);
        const found = difference(comparable(dockview), comparable(other));
        return found && `reloading changed ${found}`;
    } finally {
        other.dispose();
    }
}

/**
 * Undoes and redoes everything. Undoing ends at `oldest`, the layout from
 * before the first step, and redoing passes the same layouts on the way back.
 */
async function historyProblem(
    dockview: DockviewComponent,
    listener: Listener,
    oldest: unknown,
    isOrdered: boolean
): Promise<string | undefined> {
    const structure = () => structureOf(read(dockview), isOrdered);
    const passed = [structure()];
    while (dockview.canUndo) {
        dockview.undo();
        await restored(dockview);
        const [problem] = findProblems(dockview, listener);
        if (problem) {
            return `after undoing ${passed.length} steps, ${problem}`;
        }
        passed.push(structure());
    }
    const lost = difference(oldest, passed.at(-1));
    if (lost) {
        return `after undoing every step, ${lost}`;
    }
    for (let left = passed.length - 2; left >= 0; left--) {
        dockview.redo();
        await restored(dockview);
        const [problem] = findProblems(dockview, listener);
        const found = problem ?? difference(passed[left], structure());
        if (found) {
            return `after redoing all but ${left} steps, ${found}`;
        }
    }
    return undefined;
}

/**
 * Where the panels are. Sizes are only recorded for a step's own ends. Pinning
 * is not a step but does move the tab, so then the order can differ.
 */
function structureOf(layout: SerializedDockview, isOrdered: boolean): unknown {
    type Node = SerializedDockview['grid']['root'];
    const tabs = (views: string[]) => (isOrdered ? views : [...views].sort());
    const node = ({ data }: Node): unknown =>
        Array.isArray(data) ? data.map(node) : tabs(data.views);
    const windows = (
        list: { data?: { views: string[] }; grid?: { root: Node } }[] = []
    ) =>
        list.map(({ data, grid }) =>
            grid ? node(grid.root) : tabs(data?.views ?? [])
        );
    return {
        grid: node(layout.grid.root),
        floating: windows(layout.floatingGroups),
        popout: windows(layout.popoutGroups),
        edges: Object.fromEntries(
            Object.entries(layout.edgeGroups ?? {}).map(([edge, { group }]) => [
                edge,
                tabs(group?.views ?? []),
            ])
        ),
    };
}

export function generate(seed: number): Step[] {
    const random = mulberry32(seed);
    const names = Object.keys(ACTIONS);
    return Array.from({ length: LENGTH }, (_, id) => {
        let action = id < 3 ? 'addPanel' : pick(names, random());
        if (RARE.includes(action) && random() > 0.2) {
            action = 'addPanel';
        }
        return { action, random: [random(), random(), random()], id };
    });
}

/** A failure without what differs between two runs that fail the same way. */
export function kindOf(problem: string): string {
    return problem
        .split('\n')
        .slice(0, 2)
        .join()
        .replace(/\d+(\.\d+)?/g, '#')
        .replace(/(\.data\.#)+/g, '.data.#')
        .replace(/([pe]#,?)+/g, 'id')
        .slice(0, 160);
}

/** The fewest of the steps that still fail the same way. */
export async function shrink(
    steps: Step[],
    problem: string,
    options?: Partial<DockviewComponentOptions>
): Promise<Step[]> {
    const kind = kindOf(problem);
    let best = steps;
    for (let i = 0; i < best.length; ) {
        const fewer = best.filter((_, index) => index !== i);
        const found = await run(fewer, options);
        if (found && kindOf(found) === kind) {
            best = fewer;
        } else {
            i++;
        }
    }
    return best;
}

export function describeSteps(steps: Step[]): string {
    return steps
        .map(
            ({ action, random, id }) =>
                `${action}#${id}(${random.map((x) => x.toFixed(2)).join(', ')})`
        )
        .join('\n');
}

/** `DOCKVIEW_FUZZ_SEED=<n>` runs one seed only, in any of the shards. */
export function dockviewFuzzShard(shard: number, shards: number) {
    const only = Number(process.env.DOCKVIEW_FUZZ_SEED);
    if (only > 0) {
        return { title: 'one seed', seeds: [only] };
    }
    return fuzzShard({
        envVar: 'DOCKVIEW_FUZZ_SEED',
        shard,
        shards,
        seeds: DOCKVIEW_FUZZ_SEEDS,
        what: `${LENGTH} actions each leave the layout, its events and its history sound`,
    });
}

export async function findDockviewFuzzFailure(
    seed: number
): Promise<string | undefined> {
    const steps = generate(seed);
    const problem = await run(steps);
    if (!problem) {
        return undefined;
    }
    const fewest = await shrink(steps, problem);
    return `seed ${seed}: ${await run(fewest)}\n\n${describeSteps(fewest)}`;
}
