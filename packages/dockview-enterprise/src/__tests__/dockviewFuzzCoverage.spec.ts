import '../index';
import { DockviewComponent } from 'dockview-core';
import { ACTIONS } from './__test_utils__/dockviewFuzz';

/** Public methods and setters, inherited ones included. */
function methodsOf(target: object): string[] {
    const names = new Set<string>();
    for (
        let proto = Object.getPrototypeOf(target);
        proto !== Object.prototype;
        proto = Object.getPrototypeOf(proto)
    ) {
        for (const [name, descriptor] of Object.entries(
            Object.getOwnPropertyDescriptors(proto)
        )) {
            const isMethod = typeof descriptor.value === 'function';
            if (
                name !== 'constructor' &&
                !name.startsWith('_') &&
                (isMethod || descriptor.set)
            ) {
                names.add(name);
            }
        }
    }
    return [...names].sort();
}

/** The action that calls it, or why it is left out. */
const READS = { out: 'only reads' };
const FOCUS = { out: 'moves the focus, not the layout' };
const INTERNAL = { out: 'not public' };
type Row = keyof typeof ACTIONS | { out: string };

const API: Record<string, Row> = {
    activateNext: 'activateNext',
    activatePrevious: 'activatePrevious',
    addEdgeGroup: 'addEdgeGroup',
    addFloatingGroup: 'floatPanel',
    addGroup: 'addGroup',
    addGroupFromJSON: 'addGroupFromJSON',
    addPanel: 'addPanel',
    addPanelFromJSON: 'addPanelFromJSON',
    addPanelToTabGroup: 'addPanelToTabGroup',
    addPopoutGroup: 'popoutPanel',
    adjacentGroupInDirection: READS,
    autoHideEdgeGroup: 'autoHideEdgeGroup',
    clear: 'clear',
    clearHistory: { out: 'changes the history, not the layout' },
    closeAllGroups: 'closeAllGroups',
    createTabGroup: 'addPanelToTabGroup',
    dispose: { out: 'every run ends with it' },
    dissolveTabGroup: 'dissolveTabGroup',
    exitMaximizedGroup: 'exitMaximized',
    focus: FOCUS,
    fromJSON: 'reload',
    getEdgeGroup: READS,
    getGroup: READS,
    getPanel: READS,
    getPopouts: READS,
    getTabGroupForPanel: READS,
    getTabGroups: READS,
    hasMaximizedGroup: READS,
    isEdgeGroupVisible: READS,
    layout: 'layout',
    maximizeGroup: 'maximize',
    moveTabGroup: 'moveTabGroup',
    moveToNext: 'moveToNext',
    moveToPrevious: 'moveToPrevious',
    peekEdgeGroup: 'peekEdgeGroup',
    pinEdgeGroup: 'pinEdgeGroup',
    redo: 'redo',
    removeEdgeGroup: 'removeEdgeGroup',
    removeGroup: 'addGroupFromJSON',
    removePanel: 'removePanel',
    removePanelFromTabGroup: 'removePanelFromTabGroup',
    revealEdgeGroupWithData: 'revealEdgeGroupWithData',
    serializeGroup: READS,
    setEdgeGroupVisible: 'setEdgeGroupVisible',
    setSmartGuidesEnabled: { out: 'runtimeOptionsMatrix.spec.ts has it' },
    toJSON: READS,
    undo: 'undo',
    updateOptions: { out: 'runtimeOptionsMatrix.spec.ts has it' },
    updateSmartGuidesOptions: { out: 'runtimeOptionsMatrix.spec.ts has it' },
};

const PANEL_API: Record<string, Row> = {
    addDisposables: INTERNAL,
    close: 'closePanel',
    createContent: { out: 'the content, not the layout' },
    dispose: INTERNAL,
    exitMaximized: 'exitMaximized',
    fireLocationChange: INTERNAL,
    getParameters: READS,
    getWindow: READS,
    group: INTERNAL,
    initialize: INTERNAL,
    isMaximized: READS,
    maximize: 'maximize',
    moveTo: 'movePanel',
    releaseContent: { out: 'the content, not the layout' },
    removeDisposable: INTERNAL,
    setActive: 'activatePanel',
    setConstraints: 'setConstraints',
    setPinned: 'setPinned',
    setRenderer: 'setRenderer',
    setSize: 'setSize',
    setTitle: 'setTitle',
    setVisible: 'hideGroup',
    setWindowVisible: INTERNAL,
    setupGroupEventListeners: INTERNAL,
    trackWindowVisibility: INTERNAL,
    updateParameters: 'updateParameters',
};

const GROUP_API: Record<string, Row> = {
    addDisposables: INTERNAL,
    applyHeldSize: INTERNAL,
    close: 'closeGroup',
    collapse: 'collapse',
    dispose: INTERNAL,
    exitMaximized: 'exitMaximized',
    expand: 'expand',
    getHeaderPosition: READS,
    getParameters: READS,
    getPinnedTabPosition: READS,
    getWindow: READS,
    initialize: INTERNAL,
    isAutoHide: READS,
    isCollapsed: READS,
    isMaximized: READS,
    isPeeking: READS,
    locked: 'lock',
    maximize: 'maximize',
    moveTo: 'moveGroup',
    removeDisposable: INTERNAL,
    setActive: 'activateGroup',
    setAutoHide: 'setAutoHide',
    setConstraints: 'setConstraints',
    setHeaderPosition: 'setHeaderPosition',
    setPinnedTabPosition: 'setPinnedTabPosition',
    setSize: 'setSize',
    setVisible: 'hideGroup',
    updateParameters: { out: 'a group does not save its parameters' },
};

/** A new method needs a row here, and an action if it changes the layout. */
describe('the random API calls leave nothing out', () => {
    let dockview: DockviewComponent;

    beforeEach(() => {
        dockview = new DockviewComponent(document.createElement('div'), {
            createComponent: () => ({
                element: document.createElement('div'),
                init: () => {},
            }),
        });
    });

    afterEach(() => dockview.dispose());

    test.each<[string, Record<string, Row>, () => object]>([
        ['the api', API, () => dockview.api],
        [
            'the panel api',
            PANEL_API,
            () => dockview.addPanel({ id: 'a', component: 'default' }).api,
        ],
        ['the group api', GROUP_API, () => dockview.addGroup().api],
    ])('of %s', (_, rows, target) => {
        expect(Object.keys(rows).sort()).toEqual(methodsOf(target()));
        const actions = Object.values(rows).filter(
            (row) => typeof row === 'string'
        );
        expect(Object.keys(ACTIONS)).toEqual(expect.arrayContaining(actions));
    });
});
