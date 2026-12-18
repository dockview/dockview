import {
    DockviewComponent,
    type DockviewPanelRenderer,
    type GroupPanelPartInitParameters,
    type IContentRenderer,
    type KeepAliveOptions,
} from 'dockview';

let parts: Part[] = [];

class Part implements IContentRenderer {
    readonly element = document.createElement('div');
    disposed = false;
    params: GroupPanelPartInitParameters | undefined;

    constructor(readonly id: string) {
        parts.push(this);
    }
    init(params: GroupPanelPartInitParameters): void {
        this.params = params;
    }
    dispose(): void {
        this.disposed = true;
    }
}

const created = (id: string) => parts.filter((p) => p.id === id).length;
const mounted = () =>
    parts
        .filter((p) => !p.disposed)
        .map((p) => p.id)
        .sort();

function create(
    options: {
        defaultRenderer?: DockviewPanelRenderer;
        keepAlive?: KeepAliveOptions;
    } = {}
): DockviewComponent {
    const dockview = new DockviewComponent(document.createElement('div'), {
        createComponent: (o) => new Part(o.id),
        defaultRenderer: 'lazy',
        ...options,
    });
    dockview.layout(1000, 800);
    return dockview;
}

/** One group holding panels `ids`, the first one active. */
function tabs(dockview: DockviewComponent, ids: string[]): void {
    for (const id of ids) {
        dockview.addPanel({
            id,
            component: 'x',
            inactive: id !== ids[0],
        });
    }
}

const show = (dockview: DockviewComponent, id: string) =>
    dockview.getGroupPanel(id)!.api.setActive();

async function settle(): Promise<void> {
    await Promise.resolve();
    await Promise.resolve();
}

beforeEach(() => {
    parts = [];
});

describe('KeepAlive: lazy mounting', () => {
    test('a lazy panel is created on first show and kept afterwards', async () => {
        const dockview = create();
        tabs(dockview, ['a', 'b', 'c']);
        await settle();
        expect(mounted()).toEqual(['a']);

        show(dockview, 'b');
        show(dockview, 'a');
        show(dockview, 'b');
        expect(mounted()).toEqual(['a', 'b']);
        expect(created('b')).toBe(1);
        dockview.dispose();
    });

    test('moves to another group or a floating group do not re-create', async () => {
        const dockview = create();
        tabs(dockview, ['a', 'b']);
        dockview.addPanel({
            id: 'c',
            component: 'x',
            position: { direction: 'right' },
        });
        await settle();
        const a = dockview.getGroupPanel('a')!;
        a.api.moveTo({ group: dockview.getGroupPanel('c')!.group });
        dockview.addFloatingGroup(a);
        expect(created('a')).toBe(1);
        dockview.dispose();
    });

    test('switching a deferred panel to always creates it', async () => {
        const dockview = create();
        tabs(dockview, ['a', 'b']);
        await settle();
        dockview.getGroupPanel('b')!.api.setRenderer('always');
        expect(mounted()).toEqual(['a', 'b']);
        dockview.dispose();
    });

    test('without lazy, panels are created as today', async () => {
        const dockview = create({ defaultRenderer: 'always' });
        tabs(dockview, ['a', 'b']);
        expect(mounted()).toEqual(['a', 'b']);
        dockview.dispose();
    });

    test('a per-panel lazy renderer works under another default', async () => {
        const dockview = create({ defaultRenderer: 'onlyWhenVisible' });
        dockview.addPanel({ id: 'a', component: 'x' });
        dockview.addPanel({
            id: 'b',
            component: 'x',
            renderer: 'lazy',
            inactive: true,
        });
        await settle();
        expect(mounted()).toEqual(['a']);
        show(dockview, 'b');
        expect(mounted()).toEqual(['a', 'b']);
        dockview.dispose();
    });
});

describe('KeepAlive: eviction', () => {
    test('maxHidden releases the least recently shown hidden panel', async () => {
        const dockview = create({ keepAlive: { maxHidden: 1 } });
        tabs(dockview, ['a', 'b', 'c']);
        await settle();
        show(dockview, 'b'); // a hidden (1)
        show(dockview, 'c'); // a, b hidden: a released
        expect(mounted()).toEqual(['b', 'c']);

        const released: string[] = [];
        for (const id of ['a', 'b', 'c']) {
            dockview
                .getGroupPanel(id)!
                .api.onWillReleaseContent((e) => released.push(e.panel.id));
        }
        show(dockview, 'a'); // a re-created; b, c hidden: b released
        expect(released).toEqual(['b']);
        expect(created('a')).toBe(2);
        expect(mounted()).toEqual(['a', 'c']);
        dockview.dispose();
    });

    test('maxHiddenMs releases a panel hidden that long, not one shown again', async () => {
        jest.useFakeTimers();
        try {
            const dockview = create({ keepAlive: { maxHiddenMs: 1000 } });
            tabs(dockview, ['a', 'b']);
            await settle();
            show(dockview, 'b');
            jest.advanceTimersByTime(500);
            show(dockview, 'a'); // b hidden, a shown again before its timer
            jest.advanceTimersByTime(600);
            expect(mounted()).toEqual(['a', 'b']);
            jest.advanceTimersByTime(500);
            expect(mounted()).toEqual(['a']);
            show(dockview, 'b');
            expect(created('b')).toBe(2);
            dockview.dispose();
        } finally {
            jest.useRealTimers();
        }
    });

    test('a re-created panel gets the latest params', async () => {
        const dockview = create({ keepAlive: { maxHidden: 0 } });
        tabs(dockview, ['a', 'b']);
        await settle();
        show(dockview, 'b');
        expect(mounted()).toEqual(['b']);
        dockview.getGroupPanel('a')!.api.updateParameters({ v: 2 });
        show(dockview, 'a');
        const latest = parts.filter((p) => p.id === 'a').pop()!;
        expect(latest.params?.params).toEqual({ v: 2 });
        dockview.dispose();
    });

    test('always panels are not evicted', async () => {
        const dockview = create({
            defaultRenderer: 'always',
            keepAlive: { maxHidden: 0 },
        });
        tabs(dockview, ['a', 'b']);
        show(dockview, 'b');
        expect(mounted()).toEqual(['a', 'b']);
        dockview.dispose();
    });
});

describe('KeepAlive: edge groups (depends on DV-121)', () => {
    function withCollapsedEdge(): ReturnType<DockviewComponent['toJSON']> {
        const source = create({ defaultRenderer: 'always' });
        source.addPanel({ id: 'a', component: 'x' });
        source.addEdgeGroup('left', { id: 'edge', initialSize: 200 });
        source.addPanel({
            id: 'e',
            component: 'x',
            position: { referenceGroup: 'edge' },
        });
        source.getEdgeGroup('left')!.collapse();
        const json = source.toJSON();
        source.dispose();
        parts = [];
        return json;
    }

    // `test.failing` until DV-121: a panel in a collapsed edge group reports
    // `isVisible: true`, so the lazy renderer creates it.
    test.failing('adding a panel to a collapsed edge group defers it', async () => {
        const dockview = create();
        dockview.addPanel({ id: 'a', component: 'x' });
        dockview.addEdgeGroup('left', { id: 'edge', initialSize: 200 });
        dockview.getEdgeGroup('left')!.collapse();
        dockview.addPanel({
            id: 'e',
            component: 'x',
            position: { referenceGroup: 'edge' },
        });
        await settle();
        try {
            expect(mounted()).toEqual(['a']);
        } finally {
            dockview.dispose();
        }
    });

    test.failing('fromJSON with a collapsed edge group defers its panel', async () => {
        const json = withCollapsedEdge();
        const dockview = create();
        dockview.fromJSON(json);
        await settle();
        try {
            expect(dockview.getEdgeGroup('left')!.isCollapsed()).toBe(true);
            expect(mounted()).toEqual(['a']);
        } finally {
            dockview.dispose();
        }
    });

    test('expanding the edge group creates its panel', async () => {
        const json = withCollapsedEdge();
        const dockview = create();
        dockview.fromJSON(json);
        await settle();
        dockview.getEdgeGroup('left')!.expand();
        await settle();
        expect(mounted()).toEqual(['a', 'e']);
        dockview.dispose();
    });
});
