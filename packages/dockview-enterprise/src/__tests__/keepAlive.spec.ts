import {
    DockviewComponent,
    type DockviewPanelRenderer,
    type GroupPanelPartInitParameters,
    type IContentRenderer,
    type KeepAliveOptions,
    type SerializedDockview,
} from 'dockview';
import { setupMockWindow } from '../../../dockview-core/src/__tests__/__mocks__/mockWindow';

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
        createComponent: (o) => {
            if (o.name === 'broken') {
                throw new Error('no such component');
            }
            return new Part(o.id);
        },
        defaultRenderer: 'lazy',
        ...options,
    });
    dockview.layout(1000, 800);
    return dockview;
}

/** One group holding panels `ids`, the first one active. */
function tabs(dockview: DockviewComponent, ids: string[]): void {
    for (const id of ids) {
        dockview.addPanel({ id, component: 'x', inactive: id !== ids[0] });
    }
}

const show = (dockview: DockviewComponent, id: string) =>
    dockview.getGroupPanel(id)?.api.setActive();

beforeEach(() => {
    parts = [];
});

describe('KeepAlive: lazy mounting', () => {
    test('a lazy panel is created on first show and kept afterwards', () => {
        const dockview = create();
        tabs(dockview, ['a', 'b', 'c']);
        expect(mounted()).toEqual(['a']);

        show(dockview, 'b');
        show(dockview, 'a');
        show(dockview, 'b');

        expect(mounted()).toEqual(['a', 'b']);
        expect(created('b')).toBe(1);
        dockview.dispose();
    });

    test('a shown panel has its content when addPanel returns', () => {
        const dockview = create();

        const panel = dockview.addPanel({ id: 'a', component: 'x' });

        expect(panel.api.isContentCreated).toBe(true);
        dockview.dispose();
    });

    test('fromJSON creates only the panels it shows', () => {
        const source = create({ defaultRenderer: 'always' });
        tabs(source, ['a', 'b', 'c', 'd']);
        source.addPanel({
            id: 'e',
            component: 'x',
            position: { direction: 'right' },
        });
        source.addPanel({ id: 'f', component: 'x', inactive: true });
        const json = source.toJSON();
        source.dispose();
        parts = [];

        const dockview = create();
        dockview.fromJSON(json);

        expect(mounted()).toEqual(['a', 'e']);
        dockview.dispose();
    });

    test('moves, floating and popouts keep the content', async () => {
        window.open = () =>
            Object.assign(setupMockWindow(), {
                focus: () => {
                    // noop
                },
            });
        const dockview = create();
        tabs(dockview, ['a', 'b']);
        dockview.addPanel({
            id: 'c',
            component: 'x',
            position: { direction: 'right' },
        });
        const a = dockview.getGroupPanel('a');
        const c = dockview.getGroupPanel('c');
        if (!a || !c) {
            throw new Error('panels missing');
        }

        a.api.moveTo({ group: c.group });
        dockview.addFloatingGroup(a);
        await dockview.addPopoutGroup(a);
        show(dockview, 'b');
        show(dockview, 'a');

        expect(created('a')).toBe(1);
        expect(mounted()).toEqual(['a', 'b', 'c']);
        dockview.dispose();
    });

    test('collapsing and expanding an edge group keeps the content', () => {
        const dockview = create();
        dockview.addPanel({ id: 'a', component: 'x' });
        const edge = dockview.addEdgeGroup('left', {
            id: 'edge',
            initialSize: 200,
        });
        dockview.addPanel({
            id: 'e',
            component: 'x',
            position: { referenceGroup: 'edge' },
        });

        edge.collapse();
        edge.expand();

        expect(created('e')).toBe(1);
        dockview.dispose();
    });

    test('a panel added to a collapsed edge group waits for it to expand', () => {
        const dockview = create();
        dockview.addPanel({ id: 'a', component: 'x' });
        const edge = dockview.addEdgeGroup('left', {
            id: 'edge',
            initialSize: 200,
        });
        edge.collapse();

        dockview.addPanel({
            id: 'e',
            component: 'x',
            position: { referenceGroup: 'edge' },
        });
        expect(mounted()).toEqual(['a']);

        edge.expand();
        expect(mounted()).toEqual(['a', 'e']);
        dockview.dispose();
    });

    test('leaving lazy creates the content', () => {
        const dockview = create();
        tabs(dockview, ['a', 'b']);

        dockview.getGroupPanel('b')?.api.setRenderer('always');

        expect(mounted()).toEqual(['a', 'b']);
        dockview.dispose();
    });

    test('without lazy, panels are created as before', () => {
        const dockview = create({ defaultRenderer: 'always' });
        tabs(dockview, ['a', 'b']);
        expect(mounted()).toEqual(['a', 'b']);
        dockview.dispose();
    });

    test('a panel can be lazy under another default', () => {
        const dockview = create({ defaultRenderer: 'onlyWhenVisible' });
        dockview.addPanel({ id: 'a', component: 'x' });
        dockview.addPanel({
            id: 'b',
            component: 'x',
            renderer: 'lazy',
            inactive: true,
        });
        expect(mounted()).toEqual(['a']);

        show(dockview, 'b');
        expect(mounted()).toEqual(['a', 'b']);
        dockview.dispose();
    });

    test('a component that fails to create is logged and activation goes on', () => {
        const error = jest.spyOn(console, 'error').mockImplementation(() => {
            // silence
        });
        try {
            const dockview = create();
            dockview.addPanel({ id: 'a', component: 'x' });
            const broken = dockview.addPanel({
                id: 'b',
                component: 'broken',
                inactive: true,
            });

            broken.api.setActive();

            expect(dockview.activePanel?.id).toBe('b');
            expect(broken.api.isContentCreated).toBe(false);
            expect(error).toHaveBeenCalledWith(
                "dockview: could not create the content of panel 'b'",
                expect.any(Error)
            );
            dockview.dispose();
        } finally {
            error.mockRestore();
        }
    });
});

describe('KeepAlive: release', () => {
    test('maxHidden releases the least recently shown hidden panel', () => {
        const dockview = create({ keepAlive: { maxHidden: 1 } });
        tabs(dockview, ['a', 'b', 'c']);
        show(dockview, 'b');
        show(dockview, 'c');
        expect(mounted()).toEqual(['b', 'c']);

        const released: string[] = [];
        for (const id of ['a', 'b', 'c']) {
            dockview
                .getGroupPanel(id)
                ?.api.onWillReleaseContent((e) => released.push(e.panel.id));
        }
        show(dockview, 'a');

        expect(released).toEqual(['b']);
        expect(created('a')).toBe(2);
        expect(mounted()).toEqual(['a', 'c']);
        dockview.dispose();
    });

    test('lowering maxHidden with updateOptions releases straight away', () => {
        const dockview = create({ keepAlive: { maxHidden: 5 } });
        tabs(dockview, ['a', 'b', 'c']);
        show(dockview, 'b');
        show(dockview, 'c');
        expect(mounted()).toEqual(['a', 'b', 'c']);

        dockview.updateOptions({ keepAlive: { maxHidden: 0 } });

        expect(mounted()).toEqual(['c']);
        dockview.dispose();
    });

    test('maxHiddenMs releases a panel hidden that long, not one shown again', () => {
        jest.useFakeTimers();
        try {
            const dockview = create({ keepAlive: { maxHiddenMs: 1000 } });
            tabs(dockview, ['a', 'b']);
            show(dockview, 'b');
            jest.advanceTimersByTime(500);
            show(dockview, 'a');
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

    test('a created again panel gets the latest params', () => {
        const dockview = create({ keepAlive: { maxHidden: 0 } });
        tabs(dockview, ['a', 'b']);
        show(dockview, 'b');
        expect(mounted()).toEqual(['b']);

        dockview.getGroupPanel('a')?.api.updateParameters({ v: 2 });
        show(dockview, 'a');

        expect(parts.filter((p) => p.id === 'a').pop()?.params?.params).toEqual(
            { v: 2 }
        );
        dockview.dispose();
    });

    test('always panels are never released', () => {
        const dockview = create({
            defaultRenderer: 'always',
            keepAlive: { maxHidden: 0 },
        });
        tabs(dockview, ['a', 'b']);
        show(dockview, 'b');
        expect(mounted()).toEqual(['a', 'b']);
        dockview.dispose();
    });

    test('a closed panel leaves no timer behind', () => {
        jest.useFakeTimers();
        try {
            const dockview = create({ keepAlive: { maxHiddenMs: 1000 } });
            tabs(dockview, ['a', 'b']);
            show(dockview, 'b');
            const a = dockview.getGroupPanel('a');
            const released = jest.fn();
            a?.api.onWillReleaseContent(released);

            a?.api.close();
            jest.advanceTimersByTime(2000);

            expect(released).not.toHaveBeenCalled();
            dockview.dispose();
        } finally {
            jest.useRealTimers();
        }
    });
});

describe('KeepAlive: saved layouts', () => {
    function withCollapsedEdge(): SerializedDockview {
        const source = create({ defaultRenderer: 'always' });
        source.addPanel({ id: 'a', component: 'x' });
        source
            .addEdgeGroup('left', { id: 'edge', initialSize: 200 })
            .collapse();
        source.addPanel({
            id: 'e',
            component: 'x',
            position: { referenceGroup: 'edge' },
        });
        const json = source.toJSON();
        source.dispose();
        parts = [];
        return json;
    }

    test('fromJSON leaves a collapsed edge group panel until it expands', () => {
        const dockview = create();
        dockview.fromJSON(withCollapsedEdge());
        expect(dockview.getEdgeGroup('left')?.isCollapsed()).toBe(true);
        expect(mounted()).toEqual(['a']);

        dockview.getEdgeGroup('left')?.expand();

        expect(mounted()).toEqual(['a', 'e']);
        dockview.dispose();
    });
});
