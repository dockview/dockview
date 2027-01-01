import '../index';
import { DockviewComponent } from 'dockview-core';
import { ACTIONS, run, type Step } from './__test_utils__/dockviewFuzz';

/** Public methods and setters, inherited ones included, and whose they are. */
function methodsOf(target: object): Map<string, object> {
    const methods = new Map<string, object>();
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
                (isMethod || descriptor.set) &&
                !methods.has(name)
            ) {
                methods.set(name, proto);
            }
        }
    }
    return methods;
}

/** Why no action calls a method. */
const READS = 'only reads';
const FOCUS = 'moves the focus, not the layout';
const INTERNAL = 'not public';

const API: Record<string, string> = {
    adjacentGroupInDirection: READS,
    clearHistory: 'changes the history, not the layout',
    dispose: 'every run ends with it',
    focus: FOCUS,
    getEdgeGroup: READS,
    getGroup: READS,
    getPanel: READS,
    getPopouts: READS,
    getTabGroupForPanel: READS,
    getTabGroups: READS,
    hasMaximizedGroup: READS,
    isEdgeGroupVisible: READS,
    refreshPopoutStyles: 'copies styles, not the layout',
    serializeGroup: READS,
    setSmartGuidesEnabled: 'runtimeOptionsMatrix.spec.ts has it',
    toJSON: READS,
    updateOptions: 'runtimeOptionsMatrix.spec.ts has it',
    updateSmartGuidesOptions: 'runtimeOptionsMatrix.spec.ts has it',
};

const PANEL_API: Record<string, string> = {
    addDisposables: INTERNAL,
    createContent: 'the content, not the layout',
    dispose: INTERNAL,
    fireLocationChange: INTERNAL,
    getParameters: READS,
    getWindow: READS,
    group: INTERNAL,
    initialize: INTERNAL,
    isMaximized: READS,
    releaseContent: 'the content, not the layout',
    removeDisposable: INTERNAL,
    setWindowVisible: INTERNAL,
    setupGroupEventListeners: INTERNAL,
    trackWindowVisibility: INTERNAL,
};

const GROUP_API: Record<string, string> = {
    addDisposables: INTERNAL,
    applyHeldSize: INTERNAL,
    dispose: INTERNAL,
    getHeaderPosition: READS,
    getParameters: READS,
    getPinnedTabPosition: READS,
    getWindow: READS,
    initialize: INTERNAL,
    isAutoHide: READS,
    isCollapsed: READS,
    isMaximized: READS,
    isPeeking: READS,
    removeDisposable: INTERNAL,
    updateParameters: 'a group does not save its parameters',
};

const TAB_GROUP: Record<string, string> = {
    addDisposables: INTERNAL,
    containsPanel: READS,
    dispose: INTERNAL,
    indexOfPanel: READS,
    insertMember: INTERNAL,
    notifyPanelChange: INTERNAL,
    removeDisposable: INTERNAL,
    removeMember: INTERNAL,
    toJSON: READS,
};

const LEFT_OUT = {
    api: API,
    'panel api': PANEL_API,
    'group api': GROUP_API,
    'tab group': TAB_GROUP,
};
type Kind = keyof typeof LEFT_OUT;

/** Something for every action to act on. */
const SETUP: [string, Step['random']][] = [
    ['addPanel', [0, 0, 0.5]],
    ['addPanel', [0, 0.9, 0.5]],
    ['addPanel', [0, 0, 0.5]],
    ['addPanelToTabGroup', [0, 0.9, 0]],
    ['addEdgeGroup', [0, 0, 0]],
];

/**
 * Notes in `called` which methods of the targets the actions call, leaving out
 * what dockview calls for them. Returns a function that stops it.
 */
function recordCalls(
    targets: Record<Kind, object>,
    called: Record<Kind, Set<string>>
): () => void {
    const kinds = new Map(
        Object.entries(targets).map(([kind, target]) => [
            Object.getPrototypeOf(target),
            kind as Kind,
        ])
    );
    const undo: (() => void)[] = [];
    let depth = 0;
    const record = (proto: object, name: string) => {
        const descriptor = Object.getOwnPropertyDescriptor(proto, name)!;
        const key = descriptor.set ? 'set' : 'value';
        const original = descriptor[key];
        undo.push(() => Object.defineProperty(proto, name, descriptor));
        Object.defineProperty(proto, name, {
            ...descriptor,
            [key](this: object, ...args: unknown[]) {
                const kind = kinds.get(Object.getPrototypeOf(this));
                if (depth === 0 && kind) {
                    called[kind].add(name);
                }
                depth++;
                try {
                    return original.apply(this, args);
                } finally {
                    depth--;
                }
            },
        });
    };
    for (const target of Object.values(targets)) {
        methodsOf(target).forEach((proto, name) => record(proto, name));
    }
    // last first: what two targets inherit is wrapped twice
    return () => undo.reverse().forEach((restore) => restore());
}

/** A new method that changes the layout needs an action, any other a reason. */
describe('the random API calls leave nothing out', () => {
    const called: Record<Kind, Set<string>> = {
        api: new Set(),
        'panel api': new Set(),
        'group api': new Set(),
        'tab group': new Set(),
    };
    let targets: Record<Kind, object>;

    beforeAll(async () => {
        const dockview = new DockviewComponent(document.createElement('div'), {
            createComponent: () => ({
                element: document.createElement('div'),
                init: () => {},
            }),
        });
        const { api, group } = dockview.addPanel({
            id: 'a',
            component: 'default',
        });
        targets = {
            api: dockview.api,
            'panel api': api,
            'group api': group.api,
            'tab group': dockview.api.createTabGroup({ groupId: group.id }),
        };
        const stop = recordCalls(targets, called);
        try {
            for (const action of Object.keys(ACTIONS)) {
                for (const at of [0.1, 0.9]) {
                    const steps: typeof SETUP = [
                        ...SETUP,
                        [action, [0.1, at, at]],
                    ];
                    await run(
                        steps.map(([name, random], id) => ({
                            action: name,
                            random,
                            id,
                        }))
                    );
                }
            }
        } finally {
            stop();
            dockview.dispose();
        }
    }, 60_000);

    test.each(Object.keys(LEFT_OUT) as Kind[])('of the %s', (kind) => {
        const known = new Set([
            ...called[kind],
            ...Object.keys(LEFT_OUT[kind]),
        ]);
        expect([...known].sort()).toEqual(
            [...methodsOf(targets[kind]).keys()].sort()
        );
    });
});
