import { DockviewComponent } from '../../dockview/dockviewComponent';
import type { SerializedDockview } from '../../dockview/dockviewComponent';
import type {
    GroupPanelPartInitParameters,
    IContentRenderer,
} from '../../dockview/types';
import { setupMockWindow } from '../__mocks__/mockWindow';

/**
 * `seen[id]` is what a renderer observes: `isVisible` at `init()`, then every
 * `onDidVisibilityChange`.
 */
let seen: Record<string, boolean[]> = {};

class RecordingRenderer implements IContentRenderer {
    readonly element = document.createElement('div');

    constructor(private readonly id: string) {}

    init(params: GroupPanelPartInitParameters): void {
        seen[this.id] = [params.api.isVisible];
        params.api.onDidVisibilityChange((event) => {
            seen[this.id].push(event.isVisible);
        });
    }
}

function create(): DockviewComponent {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const dockview = new DockviewComponent(container, {
        createComponent: (options) => new RecordingRenderer(options.id),
    });
    dockview.layout(1000, 800);
    return dockview;
}

/** Fire the popout restoration timers and wait for the windows to open. */
async function restorePopouts(dockview: DockviewComponent): Promise<void> {
    jest.runOnlyPendingTimers();
    await dockview.popoutRestorationPromise;
}

/** The visibility events of every group added from here on, by group id. */
function recordGroupVisibility(
    dockview: DockviewComponent
): Record<string, boolean[]> {
    const events: Record<string, boolean[]> = {};
    dockview.onDidAddGroup((group) => {
        events[group.id] = [];
        group.api.onDidVisibilityChange((event) =>
            events[group.id].push(event.isVisible)
        );
    });
    return events;
}

type Place = 'floating' | 'popout';

/**
 * G1 [a1] maximised (active, a1 active), G2 [b1, b2 active] behind it, and G3
 * [c1] in a floating or popout window, beside G4 [d1] when `split`.
 */
async function maximisedWith(
    place: Place,
    split = false
): Promise<DockviewComponent> {
    const dockview = create();
    dockview.addPanel({ id: 'a1', component: 'x' });
    dockview.addPanel({
        id: 'b1',
        component: 'x',
        position: { direction: 'right' },
    });
    dockview.addPanel({
        id: 'b2',
        component: 'x',
        position: { referencePanel: 'b1', direction: 'within' },
    });
    dockview.addPanel({
        id: 'c1',
        component: 'x',
        position: { direction: 'right' },
    });
    const c1 = dockview.getGroupPanel('c1')!;
    if (place === 'floating') {
        dockview.addFloatingGroup(c1.group);
    } else {
        await dockview.addPopoutGroup(c1.group);
    }
    if (split) {
        dockview.addPanel({
            id: 'd1',
            component: 'x',
            position: { referencePanel: 'c1', direction: 'right' },
        });
        expect(groupOf(dockview, 'd1').api.location.type).toBe(place);
    }
    dockview.getGroupPanel('a1')!.group.api.maximize();
    return dockview;
}

function groupOf(dockview: DockviewComponent, panelId: string) {
    return dockview.getGroupPanel(panelId)!.group;
}

function expectRestored(dockview: DockviewComponent, place: Place): void {
    expect(dockview.hasMaximizedGroup()).toBe(true);
    expect(dockview.isMaximizedGroup(groupOf(dockview, 'a1'))).toBe(true);
    expect(dockview.activeGroup).toBe(groupOf(dockview, 'a1'));
    expect(dockview.activePanel?.id).toBe('a1');
    expect(groupOf(dockview, 'c1').api.location.type).toBe(place);
    expect(groupOf(dockview, 'b1').api.isVisible).toBe(false);
    expect(groupOf(dockview, 'c1').api.isVisible).toBe(true);
}

describe('fromJSON of a maximised layout with a floating or popout group', () => {
    let dockview: DockviewComponent;

    beforeEach(() => {
        jest.useFakeTimers();
        seen = {};
        window.open = () => {
            const popout = setupMockWindow();
            Object.defineProperty(popout, 'focus', { value: () => undefined });
            return popout;
        };
    });

    afterEach(() => {
        dockview?.dispose();
        jest.useRealTimers();
    });

    describe.each([
        ['floating', false],
        ['popout', false],
        ['floating', true],
        ['popout', true],
    ] as const)('%s window, two groups: %s', (place, split) => {
        test('round-trips into a new component', async () => {
            const source = await maximisedWith(place, split);
            const saved = source.toJSON();
            source.dispose();
            seen = {};

            dockview = create();
            const groupVisibility = recordGroupVisibility(dockview);
            dockview.fromJSON(saved);
            await restorePopouts(dockview);

            expectRestored(dockview, place);
            expect(seen.a1).toEqual([false, true]);
            expect(seen.b1).toEqual([false]);
            expect(seen.b2).toEqual([false]);
            expect(groupVisibility[groupOf(dockview, 'b1').id]).not.toContain(
                true
            );
            dockview.exitMaximizedGroup();
            expect(seen.b2).toEqual([false, true]);

            dockview.getGroupPanel('a1')!.group.api.maximize();
            expect(dockview.toJSON()).toEqual(saved);
        });

        test('round-trips with reuseExistingPanels', async () => {
            dockview = await maximisedWith(place, split);
            const saved = dockview.toJSON();
            const groupVisibility = recordGroupVisibility(dockview);
            for (const id of Object.keys(seen)) {
                seen[id] = [];
            }

            dockview.fromJSON(saved, { reuseExistingPanels: true });
            await restorePopouts(dockview);

            expectRestored(dockview, place);
            expect(seen.b1).toEqual([]);
            expect(seen.b2).toEqual([]);
            expect(groupVisibility[groupOf(dockview, 'b1').id]).not.toContain(
                true
            );
            expect(dockview.toJSON()).toEqual(saved);
        });

        test('a saved layout keeps the maximised group active', async () => {
            const source = await maximisedWith(place, split);
            const saved = source.toJSON();

            expect(saved.grid.maximizedNode).toBeDefined();
            expect(saved.activeGroup).toBe(groupOf(source, 'a1').id);
            source.dispose();
        });

        test('an active group outside the maximise ends it, as activating it does', async () => {
            const source = await maximisedWith(place, split);
            const saved: SerializedDockview = source.toJSON();
            saved.activeGroup = groupOf(source, 'c1').id;
            source.dispose();
            seen = {};

            dockview = create();
            dockview.fromJSON(saved);
            await restorePopouts(dockview);

            expect(dockview.hasMaximizedGroup()).toBe(false);
            expect(dockview.activeGroup).toBe(groupOf(dockview, 'c1'));
            expect(groupOf(dockview, 'c1').api.location.type).toBe(place);
            expect(seen.b2).toEqual([false, true]);
        });
    });

    test.each([
        ['a grid group', 'a1'],
        ['the popout group', 'c1'],
    ])('a restored popout leaves %s active as saved', async (_, activeId) => {
        const source = await maximisedWith('popout');
        source.exitMaximizedGroup();
        source.getGroupPanel(activeId)!.api.setActive();
        const saved = source.toJSON();
        source.dispose();

        dockview = create();
        dockview.fromJSON(saved);
        await restorePopouts(dockview);

        expect(groupOf(dockview, 'c1').api.location.type).toBe('popout');
        expect(dockview.activeGroup?.id).toBe(groupOf(dockview, activeId).id);
        expect(dockview.activePanel?.id).toBe(activeId);
    });

    test('an edge group restored alongside a maximise keeps it', () => {
        const source = create();
        source.addEdgeGroup('left', { id: 'left-group' });
        source.addPanel({ id: 'a1', component: 'x' });
        source.addPanel({
            id: 'b1',
            component: 'x',
            position: { direction: 'right' },
        });
        source.addPanel({
            id: 'e1',
            component: 'x',
            position: { referenceGroup: 'left-group' },
            inactive: true,
        });
        source.getGroupPanel('a1')!.group.api.maximize();
        const saved = source.toJSON();
        source.dispose();
        seen = {};

        dockview = create();
        dockview.addEdgeGroup('left', { id: 'left-group' });
        dockview.fromJSON(saved);

        expect(dockview.isMaximizedGroup(groupOf(dockview, 'a1'))).toBe(true);
        expect(dockview.activeGroup).toBe(groupOf(dockview, 'a1'));
        expect(seen.b1).toEqual([false]);
        expect(dockview.toJSON()).toEqual(saved);
    });

    test('a failed restore leaves no maximise and no groups behind', () => {
        const source = create();
        source.addPanel({ id: 'a1', component: 'x' });
        source.addPanel({
            id: 'b1',
            component: 'x',
            position: { direction: 'right' },
        });
        source.addPanel({
            id: 'c1',
            component: 'x',
            position: { direction: 'right' },
        });
        source.addFloatingGroup(source.getGroupPanel('c1')!.group);
        source.getGroupPanel('a1')!.group.api.maximize();
        const saved = source.toJSON();
        source.dispose();
        // a floating group whose id is not a string fails part way through
        (saved.floatingGroups![0].data as { id: unknown }).id = 1;

        dockview = create();
        const spy = jest.spyOn(console, 'error').mockImplementation();
        expect(() => dockview.fromJSON(saved)).toThrow();
        spy.mockRestore();

        expect(dockview.hasMaximizedGroup()).toBe(false);
        expect(dockview.groups).toEqual([]);
        expect(seen.b1).toEqual([false]);
    });
});

describe('adding a floating panel while a group is maximised', () => {
    test.each([
        [false, 'ends the maximise'],
        [true, 'leaves it'],
    ])('with inactive: %s %s', (inactive) => {
        const dockview = create();
        dockview.addPanel({ id: 'a', component: 'x' });
        dockview.addPanel({
            id: 'b',
            component: 'x',
            position: { direction: 'right' },
        });
        const maximised = groupOf(dockview, 'a');
        maximised.api.maximize();

        dockview.addPanel({
            id: 'c',
            component: 'x',
            floating: true,
            inactive,
        });

        expect(dockview.hasMaximizedGroup()).toBe(inactive);
        expect(groupOf(dockview, 'b').api.isVisible).toBe(!inactive);
        expect(dockview.activeGroup).toBe(
            inactive ? maximised : groupOf(dockview, 'c')
        );
        dockview.dispose();
    });
});

describe('activating a group while another is maximised', () => {
    let dockview: DockviewComponent;

    beforeEach(() => {
        dockview = create();
        dockview.addPanel({ id: 'a', component: 'default' });
        dockview.addPanel({
            id: 'b',
            component: 'default',
            position: { direction: 'right' },
        });
        dockview.addPanel({
            id: 'float',
            component: 'default',
            floating: true,
        });
        dockview.api.getPanel('a')!.group.api.maximize();
    });

    afterEach(() => {
        dockview.dispose();
    });

    const groupOf = (id: string) => dockview.api.getPanel(id)!.group;

    test('one hidden by the maximise ends it', () => {
        groupOf('b').api.setActive();

        expect(dockview.activeGroup).toBe(groupOf('b'));
        expect(groupOf('b').api.isVisible).toBe(true);
        expect(dockview.hasMaximizedGroup()).toBe(false);
    });

    test.each(['a', 'float'])('one that shows (%s) keeps it', (id) => {
        groupOf(id).api.setActive();

        expect(dockview.activeGroup).toBe(groupOf(id));
        expect(groupOf('a').api.isMaximized()).toBe(true);
    });

    test('closing a hidden tab leaves what is active as it is', () => {
        const b = dockview.api.getPanel('b')!;
        dockview.addPanel({
            id: 'c',
            component: 'default',
            inactive: true,
            position: { referencePanel: 'b' },
        });
        expect(b.group.activePanel).toBe(b);

        b.api.close();

        expect(dockview.activePanel?.id).toBe('a');
        expect(groupOf('c').activePanel?.id).toBe('c');
        expect(groupOf('a').api.isMaximized()).toBe(true);
    });
});
