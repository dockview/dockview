import { DockviewComponent } from '../../dockview/dockviewComponent';
import type { IContentRenderer } from '../../dockview/types';
import type { GroupPanelPartInitParameters } from '../../dockview/types';
import type { PanelUpdateEvent } from '../../panel/types';
import type { DockviewPanelRenderer } from '../../overlay/overlayRenderContainer';
import type { IDockviewPanel } from '../../dockview/dockviewPanel';
import {
    clearRegisteredModules,
    getRegisteredModules,
    registerModules,
    type DockviewModule,
} from '../../dockview/modules';
import { setupMockWindow } from '../__mocks__/mockWindow';

/** Every renderer instance created, in order, with what happened to it. */
let parts: Part[] = [];

class Part implements IContentRenderer {
    readonly element = document.createElement('div');
    initParams: GroupPanelPartInitParameters | undefined;
    updates: PanelUpdateEvent[] = [];
    layouts: [number, number][] = [];
    disposed = false;
    shows = 0;
    hides = 0;

    constructor(readonly id: string) {
        this.element.className = 'part';
        this.element.dataset.id = id;
        parts.push(this);
    }

    init(params: GroupPanelPartInitParameters): void {
        this.initParams = params;
    }
    update(event: PanelUpdateEvent): void {
        this.updates.push(event);
    }
    layout(width: number, height: number): void {
        this.layouts.push([width, height]);
    }
    onShow(): void {
        this.shows++;
    }
    onHide(): void {
        this.hides++;
    }
    dispose(): void {
        this.disposed = true;
    }
}

const created = (id: string) => parts.filter((p) => p.id === id);

function panelOf(dockview: DockviewComponent, id: string): IDockviewPanel {
    const panel = dockview.getGroupPanel(id);
    if (!panel) {
        throw new Error(`no panel ${id}`);
    }
    return panel;
}

/** What the test module below answers for each panel. */
let deferContent: ((panel: IDockviewPanel) => boolean) | undefined;

const DeferTestModule: DockviewModule<DockviewComponent> = {
    moduleName: 'DeferTest',
    services: {
        contentLifecycleService: () => ({
            deferContent: (panel: IDockviewPanel) => deferContent?.(panel),
            dispose() {},
        }),
    },
};

const live = (id: string) => created(id).filter((p) => !p.disposed);

function create(
    options: {
        defaultRenderer?: DockviewPanelRenderer;
        deferContent?: (panel: IDockviewPanel) => boolean;
    } = {}
): DockviewComponent {
    deferContent = options.deferContent;
    const dockview = new DockviewComponent(document.createElement('div'), {
        createComponent: (o) => new Part(o.id),
        defaultRenderer: options.defaultRenderer,
    });
    dockview.layout(1000, 800);
    return dockview;
}

async function settle(): Promise<void> {
    await Promise.resolve();
    await Promise.resolve();
}

beforeEach(() => {
    parts = [];
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
        cb(0);
        return 0;
    });
});

afterEach(() => {
    jest.restoreAllMocks();
});

describe('content lifecycle hook (core)', () => {
    let saved: ReturnType<typeof getRegisteredModules>;

    beforeEach(() => {
        saved = getRegisteredModules();
        registerModules([DeferTestModule]);
    });

    afterEach(() => {
        clearRegisteredModules();
        registerModules(saved);
    });

    test('the panel reports its content, and only the host creates or releases it', () => {
        const dockview = create();
        const panel = dockview.api.addPanel({ id: 'a', component: 'x' });
        for (const name of ['createContent', 'releaseContent']) {
            expect(name in dockview).toBe(true);
            expect(name in dockview.api).toBe(false);
            expect(name in panel.api).toBe(false);
        }
        expect(panel.api.isContentCreated).toBe(true);
        dockview.dispose();
    });

    test('without the hook, content is created when the panel is added', () => {
        const dockview = create();
        const panel = dockview.addPanel({ id: 'a', component: 'x' });
        expect(created('a')).toHaveLength(1);
        expect(panel.api.isContentCreated).toBe(true);
        expect(created('a')[0].initParams?.api).toBe(panel.api);
        dockview.dispose();
        expect(created('a')[0].disposed).toBe(true);
    });

    test.each([
        'onlyWhenVisible',
        'always',
    ] as const)('deferContent leaves a placeholder mounted by the %s renderer', (renderer) => {
        const dockview = create({
            defaultRenderer: renderer,
            deferContent: () => true,
        });
        const panel = dockview.addPanel({ id: 'a', component: 'x' });
        expect(created('a')).toHaveLength(0);
        expect(panel.api.isContentCreated).toBe(false);
        const placeholder = panel.view.content.element;
        expect(placeholder.className).toBe('dv-content-pending');
        if (renderer === 'always') {
            expect(placeholder.closest('.dv-render-overlay')).not.toBeNull();
        } else {
            expect(placeholder.parentElement?.className).toContain(
                'dv-content-container'
            );
        }
        dockview.dispose();
    });

    test.each([
        'onlyWhenVisible',
        'always',
    ] as const)('createContent replays the latest title, params and layout (%s)', (renderer) => {
        const dockview = create({
            defaultRenderer: renderer,
            deferContent: () => true,
        });
        const panel = dockview.addPanel({
            id: 'a',
            component: 'x',
            title: 'first',
            params: { n: 1 },
        });
        panel.api.setTitle('second');
        panel.api.updateParameters({ n: 2 });

        const events: boolean[] = [];
        panel.api.onDidContentChange((e) => events.push(e.isCreated));
        dockview.createContent(panel);

        const [part] = created('a');
        expect(part.initParams?.title).toBe('second');
        expect(part.initParams?.params).toEqual({ n: 2 });
        expect(part.layouts.length).toBeGreaterThan(0);
        expect(panel.view.content).toBe(part);
        expect(events).toEqual([true]);
        expect(
            panel.group.element.querySelector('.dv-content-pending')
        ).toBeNull();
        expect(document.querySelectorAll('.dv-content-pending')).toHaveLength(
            0
        );
        if (renderer === 'always') {
            expect(part.element.closest('.dv-render-overlay')).not.toBeNull();
        } else {
            expect(
                part.element.parentElement?.classList.contains(
                    'dv-content-container'
                )
            ).toBe(true);
            expect(part.shows).toBe(1);
            expect(part.hides).toBe(0);
        }

        // idempotent
        dockview.createContent(panel);
        expect(created('a')).toHaveLength(1);
        dockview.dispose();
    });

    test('createContent on a hidden onlyWhenVisible panel does not mount it', () => {
        const dockview = create({ deferContent: () => true });
        const a = dockview.addPanel({ id: 'a', component: 'x' });
        const b = dockview.addPanel({ id: 'b', component: 'x' });
        expect(b.api.isVisible).toBe(true);
        dockview.createContent(a);
        const [part] = created('a');
        expect(part.element.parentElement).toBeNull();
        a.api.setActive();
        expect(part.element.parentElement?.className).toContain(
            'dv-content-container'
        );
        dockview.dispose();
    });

    test('releaseContent fires onWillReleaseContent first, disposes, and can create again', () => {
        const dockview = create({ defaultRenderer: 'always' });
        const panel = dockview.addPanel({ id: 'a', component: 'x' });
        const [first] = created('a');

        const log: string[] = [];
        panel.api.onWillReleaseContent(() =>
            log.push(`will:${panel.api.isContentCreated}:${first.disposed}`)
        );
        panel.api.onDidContentChange((e) => log.push(`did:${e.isCreated}`));

        dockview.releaseContent(panel);
        expect(log).toEqual(['will:true:false', 'did:false']);
        expect(first.disposed).toBe(true);
        expect(first.element.isConnected).toBe(false);
        expect(panel.api.isContentCreated).toBe(false);
        expect(
            panel.view.content.element.closest('.dv-render-overlay')
        ).not.toBeNull();

        dockview.createContent(panel);
        expect(created('a')).toHaveLength(2);
        const second = created('a')[1];
        expect(second).not.toBe(first);
        expect(second.element.closest('.dv-render-overlay')).not.toBeNull();
        dockview.dispose();
        expect(second.disposed).toBe(true);
    });

    test('releasing a shown onlyWhenVisible panel hides its content first', () => {
        const dockview = create();
        const panel = dockview.addPanel({ id: 'a', component: 'x' });
        const [first] = created('a');
        expect(first.shows).toBe(1);

        dockview.releaseContent(panel);
        expect(first.hides).toBe(1);
        expect(first.disposed).toBe(true);
        expect(panel.view.content.element.parentElement?.className).toContain(
            'dv-content-container'
        );

        dockview.createContent(panel);
        const second = created('a')[1];
        expect(second.shows).toBe(1);
        expect(second.element.parentElement?.className).toContain(
            'dv-content-container'
        );
        dockview.dispose();
    });

    test('a listener releasing inside onWillReleaseContent does not double-dispose', () => {
        const dockview = create();
        const panel = dockview.addPanel({ id: 'a', component: 'x' });
        let calls = 0;
        panel.api.onWillReleaseContent(() => {
            calls++;
            dockview.releaseContent(panel);
        });
        dockview.releaseContent(panel);
        expect(calls).toBe(1);
        expect(created('a')).toHaveLength(1);
        expect(panel.api.isContentCreated).toBe(false);
        dockview.dispose();
    });

    test('a deferred panel removed before creation never calls createComponent', () => {
        const dockview = create({ deferContent: () => true });
        const panel = dockview.addPanel({ id: 'a', component: 'x' });
        panel.api.close();
        expect(created('a')).toHaveLength(0);
        // the api is disposed: the calls are no-ops
        dockview.createContent(panel);
        expect(created('a')).toHaveLength(0);
        dockview.dispose();
    });

    test('created content survives moves to another group, floating and back', () => {
        const dockview = create({ defaultRenderer: 'always' });
        const a = dockview.addPanel({ id: 'a', component: 'x' });
        dockview.addPanel({
            id: 'b',
            component: 'x',
            position: { direction: 'right' },
        });
        a.api.moveTo({ group: panelOf(dockview, 'b').group });
        dockview.addFloatingGroup(a);
        a.api.moveTo({
            group: panelOf(dockview, 'b').group,
            position: 'left',
        });
        expect(created('a')).toHaveLength(1);
        expect(live('a')).toHaveLength(1);
        dockview.dispose();
    });

    test('a deferred panel created after moving to a floating group mounts there', () => {
        const dockview = create({
            defaultRenderer: 'always',
            deferContent: () => true,
        });
        const a = dockview.addPanel({ id: 'a', component: 'x' });
        dockview.addFloatingGroup(a);
        dockview.createContent(a);
        const [part] = created('a');
        expect(part.element.closest('.dv-render-overlay')).not.toBeNull();
        expect(document.querySelectorAll('.dv-content-pending')).toHaveLength(
            0
        );
        dockview.dispose();
    });

    test('created content survives a popout round trip', async () => {
        // an inline requestAnimationFrame recurses in the popout path
        jest.restoreAllMocks();
        window.open = () => setupMockWindow();
        const dockview = create({ defaultRenderer: 'always' });
        dockview.addPanel({ id: 'a', component: 'x' });
        const b = dockview.addPanel({
            id: 'b',
            component: 'x',
            position: { direction: 'right' },
        });
        await dockview.addPopoutGroup(b);
        await settle();
        expect(b.api.location.type).toBe('popout');
        expect(created('b')).toHaveLength(1);
        b.api.moveTo({ group: panelOf(dockview, 'a').group });
        expect(b.api.location.type).toBe('grid');
        await settle();
        expect(created('b')).toHaveLength(1);
        expect(live('b')).toHaveLength(1);
        dockview.dispose();
    });

    test('a deferred panel created while in a popout mounts in the popout', async () => {
        jest.restoreAllMocks();
        window.open = () => setupMockWindow();
        const dockview = create({
            defaultRenderer: 'always',
            deferContent: (p) => p.id === 'b',
        });
        dockview.addPanel({ id: 'a', component: 'x' });
        const b = dockview.addPanel({
            id: 'b',
            component: 'x',
            position: { direction: 'right' },
        });
        await dockview.addPopoutGroup(b);
        await settle();
        expect(b.api.location.type).toBe('popout');
        dockview.createContent(b);
        const [part] = created('b');
        const overlay = part.element.closest('.dv-render-overlay');
        expect(overlay).not.toBeNull();
        // the popout has its own render container, not the main one
        expect(
            dockview.overlayRenderContainer.element.contains(part.element)
        ).toBe(false);
        dockview.dispose();
    });

    test('deferContent and a visibility listener create each panel on first show', () => {
        const dockview = create({
            defaultRenderer: 'always',
            deferContent: () => true,
        });
        dockview.onDidAddPanel((panel) => {
            const createIfShown = () => {
                if (panel.api.isVisible) {
                    dockview.createContent(panel);
                }
            };
            createIfShown();
            panel.api.onDidVisibilityChange(createIfShown);
        });

        dockview.addPanel({ id: 'a', component: 'x' });
        const b = dockview.addPanel({
            id: 'b',
            component: 'x',
            inactive: true,
        });
        expect(created('a')).toHaveLength(1);
        expect(created('b')).toHaveLength(0);

        b.api.setActive();
        panelOf(dockview, 'a').api.setActive();
        b.api.setActive();
        expect(created('a')).toHaveLength(1);
        expect(created('b')).toHaveLength(1);
        dockview.dispose();
    });

    test('toJSON/fromJSON round trip is unaffected by content state', () => {
        const dockview = create({ deferContent: () => true });
        dockview.addPanel({ id: 'a', component: 'x', params: { k: 1 } });
        const json = dockview.toJSON();
        expect(JSON.stringify(json)).not.toContain('Content');
        dockview.fromJSON(json);
        expect(panelOf(dockview, 'a').api.isContentCreated).toBe(false);
        dockview.dispose();
    });

    test('deferContent sees the panel title, params and restored pin', () => {
        const seen: { title?: string; k?: unknown; pinned?: boolean }[] = [];
        const dockview = create({
            deferContent: (panel) => {
                seen.push({
                    title: panel.title,
                    k: panel.params?.k,
                    pinned: panel.toJSON().pinned,
                });
                return false;
            },
        });
        dockview.addPanel({
            id: 'a',
            component: 'x',
            title: 'Logs',
            params: { k: 1 },
        });
        expect(seen).toEqual([{ title: 'Logs', k: 1, pinned: undefined }]);

        const json = dockview.toJSON();
        json.panels.a.pinned = true;
        seen.length = 0;
        dockview.fromJSON(json);
        expect(seen).toEqual([{ title: 'Logs', k: 1, pinned: true }]);
        dockview.dispose();
    });
});

describe('content lifecycle hook: a module deciding lazily', () => {
    let saved: ReturnType<typeof getRegisteredModules>;

    /**
     * A minimal lazy module: defers every panel and creates its content the
     * first time it is visible.
     */
    const LazyTestModule: DockviewModule<DockviewComponent> = {
        moduleName: 'LazyTest',
        services: {
            contentLifecycleService: (dockview) => ({
                deferContent(panel: IDockviewPanel) {
                    panel.api.onDidVisibilityChange((e) => {
                        if (e.isVisible) {
                            dockview.createContent(panel);
                        }
                    });
                    queueMicrotask(() => {
                        if (panel.api.isVisible) {
                            dockview.createContent(panel);
                        }
                    });
                    return true;
                },
                dispose() {},
            }),
        },
    };

    beforeEach(() => {
        saved = getRegisteredModules();
        registerModules([LazyTestModule]);
    });

    afterEach(() => {
        clearRegisteredModules();
        registerModules(saved);
    });

    test('fromJSON of 2 groups x 4 panels creates only the 2 shown panels', async () => {
        const source = create({ defaultRenderer: 'always' });
        for (let g = 0; g < 2; g++) {
            for (let i = 0; i < 4; i++) {
                source.addPanel({
                    id: `g${g}p${i}`,
                    component: 'x',
                    position:
                        i === 0 && g === 1
                            ? { direction: 'right' }
                            : g === 1
                              ? { referencePanel: 'g1p0' }
                              : undefined,
                });
            }
        }
        panelOf(source, 'g0p1').api.setActive();
        panelOf(source, 'g1p2').api.setActive();
        const json = source.toJSON();
        source.dispose();
        parts = [];

        const dockview = create({ defaultRenderer: 'always' });
        dockview.fromJSON(json);
        await settle();
        expect(parts.map((p) => p.id).sort()).toEqual(['g0p1', 'g1p2']);

        // first show creates, later shows reuse
        panelOf(dockview, 'g0p3').api.setActive();
        panelOf(dockview, 'g0p1').api.setActive();
        panelOf(dockview, 'g0p3').api.setActive();
        expect(created('g0p3')).toHaveLength(1);
        expect(created('g0p1')).toHaveLength(1);
        dockview.dispose();
    });

    test('addPanel with inactive: true does not create; the active add does', async () => {
        const dockview = create({ defaultRenderer: 'always' });
        dockview.addPanel({ id: 'a', component: 'x' });
        dockview.addPanel({ id: 'b', component: 'x', inactive: true });
        await settle();
        expect(created('a')).toHaveLength(1);
        expect(created('b')).toHaveLength(0);
        dockview.dispose();
    });
});
