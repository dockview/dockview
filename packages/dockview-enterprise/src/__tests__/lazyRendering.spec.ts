import { fireEvent } from '@testing-library/dom';
import {
    DockviewComponent,
    type DockviewGroupPanel,
    type DockviewPanelRenderer,
    type GroupPanelPartInitParameters,
    type IContentRenderer,
    type LazyRenderingOptions,
    type SerializedDockview,
} from 'dockview';
import { LazyRenderingService } from '../lazyRenderingService';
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
        lazyRendering?: LazyRenderingOptions;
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

/** maxCached counts hidden panels once the current visibility changes finish. */
const settled = () => Promise.resolve();

beforeEach(() => {
    parts = [];
});

describe('LazyRendering: lazy mounting', () => {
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

    test('popping a whole group out and back creates none of its hidden panels', async () => {
        window.open = () =>
            Object.assign(setupMockWindow(), {
                focus: () => {
                    // noop
                },
            });
        const dockview = create();
        tabs(dockview, ['a', 'b', 'c']);
        dockview.addPanel({
            id: 'd',
            component: 'x',
            position: { direction: 'right' },
        });
        const a = dockview.getGroupPanel('a');
        if (!a) {
            throw new Error('no panel a');
        }

        await dockview.addPopoutGroup(a.group);
        dockview.getPopouts()[0].window.close();

        expect(mounted()).toEqual(['a', 'd']);
        expect(created('a')).toBe(1);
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

describe('LazyRendering: release', () => {
    test('maxCached releases the panel hidden longest ago', async () => {
        const dockview = create({ lazyRendering: { maxCached: 1 } });
        tabs(dockview, ['a', 'b', 'c']);
        show(dockview, 'b');
        show(dockview, 'c');
        await settled();
        expect(mounted()).toEqual(['b', 'c']);

        const released: string[] = [];
        for (const id of ['a', 'b', 'c']) {
            dockview
                .getGroupPanel(id)
                ?.api.onWillReleaseContent((e) => released.push(e.panel.id));
        }
        show(dockview, 'a');
        await settled();

        expect(released).toEqual(['b']);
        expect(created('a')).toBe(2);
        expect(mounted()).toEqual(['a', 'c']);
        dockview.dispose();
    });

    test('maxCached keeps the panel hidden most recently across groups', async () => {
        const dockview = create({ lazyRendering: { maxCached: 2 } });
        dockview.addPanel({ id: 'a', component: 'x' });
        for (const id of ['b', 'c', 'd']) {
            dockview.addPanel({
                id,
                component: 'x',
                position:
                    id === 'b'
                        ? { direction: 'right' }
                        : { referencePanel: 'b', direction: 'within' },
            });
        }
        expect(mounted()).toEqual(['a', 'b', 'c', 'd']);

        // a was on screen until now, so b, hidden longest ago, goes first
        dockview.addPanel({
            id: 'e',
            component: 'x',
            position: { referencePanel: 'a', direction: 'within' },
        });
        await settled();

        expect(mounted()).toEqual(['a', 'c', 'd', 'e']);
        dockview.dispose();
    });

    test('a releaseAfterMs beyond the longest timer never releases', () => {
        jest.useFakeTimers();
        try {
            const dockview = create({
                lazyRendering: { releaseAfterMs: 30 * 24 * 60 * 60 * 1000 },
            });
            tabs(dockview, ['a', 'b']);
            show(dockview, 'b');

            jest.advanceTimersByTime(60_000);

            expect(mounted()).toEqual(['a', 'b']);
            dockview.dispose();
        } finally {
            jest.useRealTimers();
        }
    });

    test('switching tabs never releases the panel being shown', async () => {
        const dockview = create({ lazyRendering: { maxCached: 1 } });
        tabs(dockview, ['a', 'b']);

        show(dockview, 'b');
        await settled();
        show(dockview, 'a');
        await settled();
        show(dockview, 'b');
        await settled();

        expect(created('b')).toBe(1);
        expect(mounted()).toEqual(['a', 'b']);
        dockview.dispose();
    });

    test('switching tabs in a peeking edge group never releases the panel being shown', async () => {
        const dockview = create({ lazyRendering: { maxCached: 1 } });
        dockview.updateOptions({ autoHideEdgeGroups: true });
        dockview.addPanel({ id: 'a', component: 'x' });
        dockview.addEdgeGroup('left', { id: 'edge', initialSize: 200 });
        for (const id of ['x', 'y']) {
            dockview.addPanel({
                id,
                component: 'x',
                inactive: id !== 'x',
                position: { referenceGroup: 'edge' },
            });
        }
        dockview.autoHideEdgeGroup('left');
        dockview.api.peekEdgeGroup('left', true);
        const tab = (id: string) =>
            Array.from(
                dockview
                    .getEdgeGroupPanel('left')
                    ?.element.querySelectorAll('.dv-tab') ?? []
            )[id === 'x' ? 0 : 1];
        const released: string[] = [];
        dockview
            .getGroupPanel('y')
            ?.api.onWillReleaseContent((e) => released.push(e.panel.id));

        fireEvent.click(tab('y'));
        await settled();
        fireEvent.click(tab('x'));
        await settled();
        fireEvent.click(tab('y'));
        await settled();

        expect(dockview.getGroupPanel('y')?.api.isVisible).toBe(true);
        expect(released).toEqual([]);
        expect(created('y')).toBe(1);
        dockview.dispose();
    });

    test('lowering maxCached with updateOptions releases straight away', () => {
        const dockview = create({ lazyRendering: { maxCached: 5 } });
        tabs(dockview, ['a', 'b', 'c']);
        show(dockview, 'b');
        show(dockview, 'c');
        expect(mounted()).toEqual(['a', 'b', 'c']);

        dockview.updateOptions({ lazyRendering: { maxCached: 0 } });

        expect(mounted()).toEqual(['c']);
        dockview.dispose();
    });

    test('releaseAfterMs releases a panel hidden that long, not one shown again', () => {
        jest.useFakeTimers();
        try {
            const dockview = create({
                lazyRendering: { releaseAfterMs: 1000 },
            });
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

    test('a panel created again gets the latest params', async () => {
        const dockview = create({ lazyRendering: { maxCached: 0 } });
        tabs(dockview, ['a', 'b']);
        show(dockview, 'b');
        await settled();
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
            lazyRendering: { maxCached: 0 },
        });
        tabs(dockview, ['a', 'b']);
        show(dockview, 'b');
        expect(mounted()).toEqual(['a', 'b']);
        dockview.dispose();
    });

    test('closing a panel or disposing the dock clears its timer', () => {
        jest.useFakeTimers();
        const setSpy = jest.spyOn(globalThis, 'setTimeout');
        const clearSpy = jest.spyOn(globalThis, 'clearTimeout');
        try {
            const dockview = create({
                lazyRendering: { releaseAfterMs: 1000 },
            });
            tabs(dockview, ['a', 'b', 'c']);
            show(dockview, 'b'); // a hidden
            show(dockview, 'c'); // b hidden
            const [aTimer, bTimer] = setSpy.mock.results
                .filter((_, i) => setSpy.mock.calls[i][1] === 1000)
                .map((result) => result.value);

            dockview.getGroupPanel('a')?.api.close();
            expect(clearSpy).toHaveBeenCalledWith(aTimer);
            expect(clearSpy).not.toHaveBeenCalledWith(bTimer);

            dockview.dispose();
            expect(clearSpy).toHaveBeenCalledWith(bTimer);
        } finally {
            setSpy.mockRestore();
            clearSpy.mockRestore();
            jest.useRealTimers();
        }
    });

    test('onWillReleaseContent fires while the content still exists', async () => {
        const dockview = create({ lazyRendering: { maxCached: 0 } });
        tabs(dockview, ['a', 'b']);
        const disposedAtRelease: boolean[] = [];
        dockview.getGroupPanel('a')?.api.onWillReleaseContent(() => {
            disposedAtRelease.push(parts[0].disposed);
        });

        show(dockview, 'b');
        await settled();

        expect(disposedAtRelease).toEqual([false]);
        expect(parts[0].disposed).toBe(true);
        dockview.dispose();
    });

    test('a changed releaseAfterMs applies to panels hidden after the change', () => {
        jest.useFakeTimers();
        try {
            const dockview = create({
                lazyRendering: { releaseAfterMs: 1000 },
            });
            tabs(dockview, ['a', 'b', 'c']);
            show(dockview, 'b');
            show(dockview, 'c');
            show(dockview, 'a'); // b and c hidden on the 1000ms timer

            dockview.updateOptions({ lazyRendering: { releaseAfterMs: 5000 } });
            show(dockview, 'b'); // a hidden on the 5000ms timer
            jest.advanceTimersByTime(1000);
            expect(mounted()).toEqual(['a', 'b']);

            jest.advanceTimersByTime(4000);
            expect(mounted()).toEqual(['b']);
            dockview.dispose();
        } finally {
            jest.useRealTimers();
        }
    });

    test('making a hidden panel lazy applies the limits to it', async () => {
        jest.useFakeTimers();
        try {
            const dockview = create({
                defaultRenderer: 'always',
                lazyRendering: { maxCached: 1, releaseAfterMs: 1000 },
            });
            tabs(dockview, ['a', 'b', 'c']);
            expect(mounted()).toEqual(['a', 'b', 'c']);

            dockview.getGroupPanel('b')?.api.setRenderer('lazy');
            dockview.getGroupPanel('c')?.api.setRenderer('lazy');
            await settled();
            expect(mounted()).toEqual(['a', 'c']);

            jest.advanceTimersByTime(1000);
            expect(mounted()).toEqual(['a']);
            dockview.dispose();
        } finally {
            jest.useRealTimers();
        }
    });

    test('switching defaultRenderer to lazy applies both limits to hidden panels', () => {
        jest.useFakeTimers();
        try {
            const dockview = create({ defaultRenderer: 'always' });
            tabs(dockview, ['a', 'b', 'c']);
            expect(mounted()).toEqual(['a', 'b', 'c']);

            dockview.updateOptions({
                defaultRenderer: 'lazy',
                lazyRendering: { maxCached: 1, releaseAfterMs: 1000 },
            });
            expect(mounted()).toEqual(['a', 'c']);

            jest.advanceTimersByTime(1000);
            expect(mounted()).toEqual(['a']);
            dockview.dispose();
        } finally {
            jest.useRealTimers();
        }
    });

    test('the limits count a panel in a collapsed edge group as hidden', async () => {
        const dockview = create({ lazyRendering: { maxCached: 0 } });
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
        await settled();
        expect(mounted()).toEqual(['a']);

        edge.expand();
        expect(created('e')).toBe(2);
        dockview.dispose();
    });
});

describe('LazyRendering: maximised groups', () => {
    /** Group of [a, b] with b hidden after being shown, and d to its right. */
    function twoGroups(lazyRendering: LazyRenderingOptions): DockviewComponent {
        const dockview = create({ lazyRendering });
        tabs(dockview, ['a', 'b']);
        show(dockview, 'b');
        show(dockview, 'a');
        dockview.addPanel({
            id: 'd',
            component: 'x',
            position: { direction: 'right' },
        });
        return dockview;
    }

    const maximise = (dockview: DockviewComponent, id: string) =>
        dockview.getGroupPanel(id)?.group.api.maximize();

    test('maxCached keeps panels outside the maximised group until it ends', async () => {
        const dockview = twoGroups({ maxCached: 1 });
        dockview.addPanel({
            id: 'e',
            component: 'x',
            inactive: true,
            position: { referencePanel: 'd', direction: 'within' },
        });
        await settled();
        expect(mounted()).toEqual(['a', 'b', 'd']);

        maximise(dockview, 'd');
        show(dockview, 'e');
        await settled();
        show(dockview, 'd');
        await settled();
        expect(dockview.hasMaximizedGroup()).toBe(true);
        expect(mounted()).toEqual(['a', 'b', 'd', 'e']);

        dockview.exitMaximizedGroup();
        await settled();
        expect(mounted()).toEqual(['a', 'd', 'e']);
        dockview.dispose();
    });

    test('panels inside the maximised group follow maxCached', async () => {
        const dockview = twoGroups({ maxCached: 0 });
        dockview.addPanel({
            id: 'e',
            component: 'x',
            position: { referencePanel: 'd', direction: 'within' },
        });
        await settled();
        expect(mounted()).toEqual(['a', 'e']);
        maximise(dockview, 'e');

        show(dockview, 'd');
        await settled();

        expect(created('e')).toBe(1);
        expect(mounted()).toEqual(['a', 'd']);
        dockview.dispose();
    });

    describe.each([
        [
            'exitMaximizedGroup',
            (dockview: DockviewComponent) => dockview.exitMaximizedGroup(),
        ],
        [
            'removing the maximised group',
            (dockview: DockviewComponent) => {
                const group = dockview.getGroupPanel('d')?.group;
                if (group) {
                    dockview.removeGroup(group);
                }
            },
        ],
        [
            'fromJSON',
            (dockview: DockviewComponent, json: SerializedDockview) =>
                dockview.fromJSON(json, { reuseExistingPanels: true }),
        ],
    ] as const)('a maximise ended by %s', (_, end) => {
        test('releaseAfterMs counts from the end of the maximise', async () => {
            jest.useFakeTimers();
            try {
                const dockview = twoGroups({ releaseAfterMs: 1000 });
                const json = dockview.toJSON();
                jest.advanceTimersByTime(500);

                maximise(dockview, 'd');
                jest.advanceTimersByTime(2000);
                await settled();
                expect(mounted()).toEqual(['a', 'b', 'd']);

                end(dockview, json);
                expect(dockview.hasMaximizedGroup()).toBe(false);
                jest.advanceTimersByTime(999);
                expect(dockview.getGroupPanel('b')?.api.isContentCreated).toBe(
                    true
                );
                jest.advanceTimersByTime(1);
                expect(dockview.getGroupPanel('b')?.api.isContentCreated).toBe(
                    false
                );
                dockview.dispose();
            } finally {
                jest.useRealTimers();
            }
        });
    });

    describe('toJSON while maximised', () => {
        test('does not start releaseAfterMs for a panel behind the maximised group', async () => {
            jest.useFakeTimers();
            try {
                const dockview = twoGroups({ releaseAfterMs: 1000 });
                maximise(dockview, 'd');
                jest.advanceTimersByTime(2000);

                dockview.toJSON();
                await settled();
                expect(dockview.hasMaximizedGroup()).toBe(true);
                jest.advanceTimersByTime(2000);
                expect(dockview.getGroupPanel('a')?.api.isContentCreated).toBe(
                    true
                );

                dockview.exitMaximizedGroup();
                jest.advanceTimersByTime(1000);
                expect(dockview.getGroupPanel('b')?.api.isContentCreated).toBe(
                    false
                );
                expect(dockview.getGroupPanel('a')?.api.isContentCreated).toBe(
                    true
                );
                dockview.dispose();
            } finally {
                jest.useRealTimers();
            }
        });

        test('does not create a panel active behind the maximised group', async () => {
            const dockview = twoGroups({});
            dockview.addPanel({
                id: 'c',
                component: 'x',
                inactive: true,
                position: { referencePanel: 'a', direction: 'within' },
            });
            maximise(dockview, 'd');
            dockview.removePanel(dockview.getGroupPanel('a')!);
            dockview.removePanel(dockview.getGroupPanel('b')!);
            const c = dockview.getGroupPanel('c')!;
            expect(dockview.hasMaximizedGroup()).toBe(true);
            expect(c.group.activePanel).toBe(c);
            expect(c.api.isContentCreated).toBe(false);

            dockview.toJSON();
            await settled();
            expect(c.api.isContentCreated).toBe(false);

            dockview.exitMaximizedGroup();
            expect(c.api.isContentCreated).toBe(true);
            dockview.dispose();
        });
    });

    describe.each([
        [
            'exitMaximizedGroup',
            (dockview: DockviewComponent) => dockview.exitMaximizedGroup(),
        ],
        [
            'removing the maximised group',
            (dockview: DockviewComponent) => {
                const group = dockview.getGroupPanel('d')?.group;
                if (group) {
                    dockview.removeGroup(group);
                }
            },
        ],
        [
            'maximising the group behind',
            (dockview: DockviewComponent) => maximise(dockview, 'c'),
        ],
    ] as const)('a maximise ended by %s', (_, end) => {
        test('creates the panel left active behind it when it shows', () => {
            const dockview = twoGroups({});
            dockview.addPanel({
                id: 'c',
                component: 'x',
                inactive: true,
                position: { referencePanel: 'a', direction: 'within' },
            });
            maximise(dockview, 'd');
            dockview.removePanel(dockview.getGroupPanel('a')!);
            dockview.removePanel(dockview.getGroupPanel('b')!);
            const c = dockview.getGroupPanel('c')!;
            expect(c.api.isContentCreated).toBe(false);

            end(dockview);

            expect(c.api.isVisible).toBe(true);
            expect(c.api.isContentCreated).toBe(true);
            dockview.dispose();
        });
    });

    test('a floating panel shown during a maximise is created at once', () => {
        const dockview = create();
        dockview.addPanel({ id: 'd', component: 'x' });
        dockview.addPanel({ id: 'a', component: 'x', floating: true });
        dockview.addPanel({
            id: 'b',
            component: 'x',
            inactive: true,
            position: { referencePanel: 'a', direction: 'within' },
        });
        maximise(dockview, 'd');
        expect(dockview.getGroupPanel('b')?.api.isContentCreated).toBe(false);

        dockview
            .getGroupPanel('b')
            ?.group.model.openPanel(dockview.getGroupPanel('b')!);

        expect(dockview.hasMaximizedGroup()).toBe(true);
        expect(dockview.getGroupPanel('b')?.api.isVisible).toBe(true);
        expect(dockview.getGroupPanel('b')?.api.isContentCreated).toBe(true);
        dockview.dispose();
    });

    test('a floating panel hidden behind a maximised group is kept', async () => {
        jest.useFakeTimers();
        try {
            const dockview = create({
                lazyRendering: { releaseAfterMs: 1000 },
            });
            dockview.addPanel({ id: 'd', component: 'x' });
            dockview.addPanel({
                id: 'g',
                component: 'x',
                position: { direction: 'right' },
            });
            const a = dockview.addPanel({
                id: 'a',
                component: 'x',
                floating: true,
            });
            dockview.addPanel({
                id: 'b',
                component: 'x',
                position: { referencePanel: 'a', direction: 'within' },
            });
            a.api.setActive();

            maximise(dockview, 'd');
            jest.advanceTimersByTime(2000);
            await settled();
            expect(dockview.getGroupPanel('b')?.api.isContentCreated).toBe(
                true
            );

            dockview.exitMaximizedGroup();
            jest.advanceTimersByTime(1000);
            expect(dockview.getGroupPanel('b')?.api.isContentCreated).toBe(
                false
            );
            dockview.dispose();
        } finally {
            jest.useRealTimers();
        }
    });
});

describe('LazyRendering: leaving lazy', () => {
    test('changing defaultRenderer creates the panels lazy left uncreated', () => {
        const dockview = create();
        tabs(dockview, ['a', 'b']);
        expect(mounted()).toEqual(['a']);

        dockview.updateOptions({ defaultRenderer: 'always' });

        expect(mounted()).toEqual(['a', 'b']);
        dockview.dispose();
    });

    test("leaving lazy creates a released panel's content", async () => {
        const dockview = create({
            defaultRenderer: 'onlyWhenVisible',
            lazyRendering: { maxCached: 0 },
        });
        dockview.addPanel({ id: 'a', component: 'x', renderer: 'lazy' });
        dockview.addPanel({ id: 'b', component: 'x' });
        await settled();
        expect(mounted()).toEqual(['b']);

        dockview.getGroupPanel('a')?.api.setRenderer('onlyWhenVisible');

        expect(dockview.getGroupPanel('a')?.api.isContentCreated).toBe(true);
        dockview.dispose();
    });

    test("a lazy panel is not passed to the app's deferContent", () => {
        const deferContent = jest.fn(() => true);
        const dockview = new DockviewComponent(document.createElement('div'), {
            createComponent: (o) => new Part(o.id),
            defaultRenderer: 'lazy',
            deferContent,
        });
        dockview.layout(1000, 800);
        tabs(dockview, ['a', 'b']);
        dockview.addPanel({
            id: 'c',
            component: 'x',
            renderer: 'onlyWhenVisible',
            inactive: true,
        });

        expect(deferContent.mock.calls.map(([panel]) => panel.id)).toEqual([
            'c',
        ]);
        expect(mounted()).toEqual(['a']);
        dockview.dispose();
    });

    test("a shown panel the app's deferContent held back is created on turning lazy", () => {
        const dockview = new DockviewComponent(document.createElement('div'), {
            createComponent: (o) => new Part(o.id),
            defaultRenderer: 'always',
            deferContent: () => true,
        });
        dockview.layout(1000, 800);
        tabs(dockview, ['a', 'b']);
        expect(mounted()).toEqual([]);

        dockview.updateOptions({ defaultRenderer: 'lazy' });

        expect(mounted()).toEqual(['a']);
        dockview.dispose();
    });

    test("leaving lazy does not create content the app's deferContent kept back", () => {
        const dockview = new DockviewComponent(document.createElement('div'), {
            createComponent: (o) => new Part(o.id),
            defaultRenderer: 'always',
            deferContent: () => true,
        });
        dockview.layout(1000, 800);
        tabs(dockview, ['a', 'b']);
        const b = dockview.getGroupPanel('b');

        b?.api.setRenderer('lazy');
        b?.api.setRenderer('onlyWhenVisible');
        expect(mounted()).toEqual([]);

        // a is shown, so it is created on turning lazy; b stays held back
        dockview.updateOptions({ defaultRenderer: 'lazy' });
        dockview.updateOptions({ defaultRenderer: 'always' });
        expect(mounted()).toEqual(['a']);
        dockview.dispose();
    });
});

describe('LazyRendering: bookkeeping', () => {
    test('a panel from a group restore that fails is forgotten', () => {
        const forget = jest.spyOn(
            LazyRenderingService.prototype,
            'forgetPanel'
        );
        const dockview = create();
        tabs(dockview, ['a', 'b']);
        const a = dockview.getGroupPanel('a');
        if (!a) {
            throw new Error('no panel a');
        }
        const envelope = dockview.serializeGroup(a.group);
        // created at once, so its component throws during the restore
        envelope.panels.b.renderer = 'always';
        envelope.panels.b.contentComponent = 'broken';
        dockview.clear();
        forget.mockClear();

        expect(() => dockview.addGroupFromJSON(envelope)).toThrow(
            'no such component'
        );

        expect(forget.mock.calls.map(([panel]) => panel.id)).toEqual([
            'b',
            'a',
        ]);
        forget.mockRestore();
        dockview.dispose();
    });

    test('panels from a layout restore that fails are forgotten', () => {
        const forget = jest.spyOn(
            LazyRenderingService.prototype,
            'forgetPanel'
        );
        const dockview = create();
        tabs(dockview, ['a', 'b']);
        const json = dockview.toJSON();
        // created at once, so its component throws during the restore
        json.panels.b.renderer = 'always';
        json.panels.b.contentComponent = 'broken';
        dockview.clear();
        forget.mockClear();

        expect(() => dockview.fromJSON(json)).toThrow('no such component');

        expect(
            forget.mock.calls
                .map(([panel]) => panel.id)
                .sort((x, y) => x.localeCompare(y))
        ).toEqual(['a', 'b']);
        forget.mockRestore();
        dockview.dispose();
    });
    test('reused panels from a layout restore that fails are forgotten', () => {
        const dockview = create();
        dockview.addPanel({ id: 'a', component: 'x' });
        const json = dockview.toJSON();
        json.panels.x = {
            id: 'x',
            contentComponent: 'broken',
            renderer: 'always',
        };
        const root = json.grid.root.data[0];
        if (!('data' in root)) {
            throw new Error('no group in layout');
        }
        root.data.views = ['a', 'x'];
        const removed: string[] = [];
        dockview.onDidRemovePanel((panel) => removed.push(panel.id));
        const forget = jest.spyOn(
            LazyRenderingService.prototype,
            'forgetPanel'
        );

        expect(() =>
            dockview.fromJSON(json, { reuseExistingPanels: true })
        ).toThrow('no such component');

        expect(forget.mock.calls.map(([panel]) => panel.id)).toContain('a');
        expect(removed).toContain('a');
        expect(mounted()).toEqual([]);
        forget.mockRestore();
        dockview.dispose();
    });
});

describe('LazyRendering: app calls', () => {
    test('content the app creates is kept and counted by the limits', async () => {
        const dockview = create({ lazyRendering: { maxCached: 0 } });
        tabs(dockview, ['a', 'b']);

        dockview.getGroupPanel('b')?.api.createContent();
        expect(mounted()).toEqual(['a', 'b']);

        show(dockview, 'b');
        show(dockview, 'a');
        await settled();

        expect(mounted()).toEqual(['a']);
        dockview.dispose();
    });

    test('content the app releases is created again on the next show', () => {
        const dockview = create();
        tabs(dockview, ['a', 'b']);
        show(dockview, 'b');
        show(dockview, 'a');

        dockview.getGroupPanel('b')?.api.releaseContent();
        expect(mounted()).toEqual(['a']);
        show(dockview, 'b');

        expect(created('b')).toBe(2);
        dockview.dispose();
    });

    test('closing a panel that was never shown creates nothing', () => {
        const dockview = create();
        tabs(dockview, ['a', 'b']);

        dockview.getGroupPanel('b')?.api.close();

        expect(created('b')).toBe(0);
        expect(mounted()).toEqual(['a']);
        dockview.dispose();
    });
});

describe('LazyRendering: saved layouts', () => {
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
    test('reusing existing panels creates none of the hidden ones', () => {
        const dockview = create();
        tabs(dockview, ['a', 'b', 'c']);

        dockview.fromJSON(dockview.toJSON(), { reuseExistingPanels: true });

        expect(mounted()).toEqual(['a']);
        expect(dockview.getGroupPanel('b')?.api.isContentCreated).toBe(false);
        dockview.dispose();
    });

    test('reuse never releases the panel the restored layout shows', async () => {
        const dockview = create({ lazyRendering: { maxCached: 1 } });
        tabs(dockview, ['a', 'b', 'c']);
        show(dockview, 'b');
        show(dockview, 'a');
        await settled();
        const json = dockview.toJSON();
        const group = dockview.getGroupPanel('a')?.group.id;
        const restored = Object.values(json.grid.root.data).find(
            (node) => 'data' in node && node.data.id === group
        );
        if (!restored || !('data' in restored)) {
            throw new Error('no group in layout');
        }
        restored.data.activeView = 'b';

        dockview.fromJSON(json, { reuseExistingPanels: true });
        await settled();

        expect(dockview.getGroupPanel('b')?.api.isVisible).toBe(true);
        expect(created('b')).toBe(1);
        dockview.dispose();
    });

    describe('a maximised layout', () => {
        /** G1 [a], G2 [b] below it, G3 [d] maximised beside them. */
        function maximisedLayout(): SerializedDockview {
            const source = create({ defaultRenderer: 'always' });
            source.addPanel({ id: 'a', component: 'x' });
            source.addPanel({
                id: 'b',
                component: 'x',
                position: { referencePanel: 'a', direction: 'below' },
            });
            source.addPanel({
                id: 'd',
                component: 'x',
                position: { referencePanel: 'b', direction: 'right' },
            });
            source.getGroupPanel('d')?.group.api.maximize();
            const json = source.toJSON();
            source.dispose();
            parts = [];
            return json;
        }

        function groupIdAt(
            json: SerializedDockview,
            location: number[]
        ): string {
            let node: unknown = json.grid.root;
            for (const index of location) {
                node = (node as { data: unknown[] }).data[index];
            }
            return (node as { data: { id: string } }).data.id;
        }

        test('fromJSON creates only the maximised group', () => {
            const dockview = create();

            dockview.fromJSON(maximisedLayout());

            expect(dockview.hasMaximizedGroup()).toBe(true);
            expect(mounted()).toEqual(['d']);

            dockview.exitMaximizedGroup();
            expect(mounted()).toEqual(['a', 'b', 'd']);
            for (const id of ['a', 'b', 'd']) {
                expect(dockview.getGroupPanel(id)?.api.isVisible).toBe(true);
            }
            dockview.dispose();
        });

        test.each([
            ['clear', (dockview: DockviewComponent) => dockview.clear()],
            [
                'fromJSON',
                (dockview: DockviewComponent) =>
                    dockview.fromJSON(withCollapsedEdge()),
            ],
        ] as const)('%s creates none of the panels behind the maximised group', (_, replace) => {
            const json = maximisedLayout();
            // maximise the first group, so it is removed before the others
            json.grid.maximizedNode = { location: [0, 0] };
            json.activeGroup = groupIdAt(json, [0, 0]);
            const dockview = create();
            dockview.fromJSON(json);
            expect(mounted()).toEqual(['a']);

            replace(dockview);

            expect(created('b')).toBe(0);
            expect(created('d')).toBe(0);
            dockview.dispose();
        });

        test('fromJSON with reuse creates only the maximised group', () => {
            const json = maximisedLayout();
            const dockview = create();
            dockview.addPanel({ id: 'd', component: 'x' });

            dockview.fromJSON(json, { reuseExistingPanels: true });

            expect(dockview.hasMaximizedGroup()).toBe(true);
            expect(mounted()).toEqual(['d']);
            dockview.dispose();
        });
    });

    describe('reuse while a group is maximised', () => {
        /** G1 [a, c] with c never shown, behind G2 [d] maximised. */
        function maximisedOverUnshown(): DockviewComponent {
            const dockview = create();
            tabs(dockview, ['a', 'c']);
            dockview.addPanel({
                id: 'd',
                component: 'x',
                position: { direction: 'right' },
            });
            dockview.getGroupPanel('d')?.group.api.maximize();
            return dockview;
        }

        test('creates none of the hidden panels and keeps the maximise', () => {
            const dockview = maximisedOverUnshown();

            dockview.fromJSON(dockview.toJSON(), {
                reuseExistingPanels: true,
            });

            expect(created('c')).toBe(0);
            expect(dockview.getGroupPanel('c')?.api.isVisible).toBe(false);
            expect(
                dockview.isMaximizedGroup(
                    dockview.getGroupPanel('d')?.group as DockviewGroupPanel
                )
            ).toBe(true);
            expect(dockview.activePanel?.id).toBe('d');
            dockview.dispose();
        });

        test('creates none of the hidden panels when it drops a panel', () => {
            const dockview = maximisedOverUnshown();
            const json = dockview.toJSON();
            dockview.addPanel({
                id: 'e',
                component: 'x',
                position: { referencePanel: 'd', direction: 'within' },
            });

            dockview.fromJSON(json, { reuseExistingPanels: true });

            expect(created('c')).toBe(0);
            expect(dockview.getGroupPanel('e')).toBeUndefined();
            expect(dockview.hasMaximizedGroup()).toBe(true);
            dockview.dispose();
        });

        test('restores an unmaximised layout with its active group', () => {
            const dockview = create();
            tabs(dockview, ['a', 'c']);
            dockview.addPanel({
                id: 'd',
                component: 'x',
                position: { direction: 'right' },
            });
            show(dockview, 'a');
            const json = dockview.toJSON();
            dockview.getGroupPanel('d')?.group.api.maximize();

            dockview.fromJSON(json, { reuseExistingPanels: true });

            expect(dockview.hasMaximizedGroup()).toBe(false);
            expect(dockview.activePanel?.id).toBe('a');
            expect(created('c')).toBe(0);
            dockview.dispose();
        });
    });

    test('reuse creates no panel the restored layout drops', () => {
        const dockview = create();
        dockview.addPanel({ id: 'a', component: 'x' });
        const json = dockview.toJSON();
        dockview.addPanel({ id: 'b', component: 'x', inactive: true });

        dockview.fromJSON(json, { reuseExistingPanels: true });

        expect(created('b')).toBe(0);
        expect(mounted()).toEqual(['a']);
        dockview.dispose();
    });

    test('a new layout creates none of the panels it replaces', () => {
        const dockview = create();
        tabs(dockview, ['a', 'b', 'c']);
        dockview.addEdgeGroup('left', { id: 'edge', initialSize: 200 });
        for (const id of ['x', 'y', 'z']) {
            dockview.addPanel({
                id,
                component: 'x',
                inactive: id !== 'x',
                position: { referenceGroup: 'edge' },
            });
        }
        expect(mounted()).toEqual(['a', 'x']);

        dockview.fromJSON(withCollapsedEdge());
        dockview.clear();

        for (const id of ['b', 'c', 'y', 'z']) {
            expect([id, created(id)]).toEqual([id, 0]);
        }
        dockview.dispose();
    });

    test('a shown panel the restored layout makes lazy keeps its content', () => {
        const dockview = create({
            defaultRenderer: 'onlyWhenVisible',
            lazyRendering: { maxCached: 0 },
        });
        dockview.addPanel({ id: 'v1', component: 'x' });
        dockview.addPanel({
            id: 'v2',
            component: 'x',
            position: { direction: 'right' },
        });
        const json = dockview.toJSON();
        for (const id of ['v1', 'v2']) {
            json.panels[id] = { ...json.panels[id], renderer: 'lazy' };
        }

        dockview.fromJSON(json, { reuseExistingPanels: true });

        expect(created('v1')).toBe(1);
        expect(created('v2')).toBe(1);
        expect(mounted()).toEqual(['v1', 'v2']);
        dockview.dispose();
    });

    test('undo creates none of the hidden panels', () => {
        const dockview = new DockviewComponent(document.createElement('div'), {
            createComponent: (o) => new Part(o.id),
            defaultRenderer: 'lazy',
            layoutHistory: { enabled: true },
        });
        dockview.layout(1000, 800);
        tabs(dockview, ['a', 'b', 'c']);
        dockview.addPanel({
            id: 'd',
            component: 'x',
            position: { direction: 'right' },
        });

        dockview.getGroupPanel('d')?.api.close();
        dockview.undo();

        expect(mounted()).toEqual(['a', 'd']);
        dockview.dispose();
    });
});
