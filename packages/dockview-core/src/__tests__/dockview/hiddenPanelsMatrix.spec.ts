import { DockviewComponent } from '../../dockview/dockviewComponent';
import { DockviewGroupPanel } from '../../dockview/dockviewGroupPanel';
import { IContentRenderer } from '../../dockview/types';
import { setupMockWindow } from '../__mocks__/mockWindow';

class TestPanel implements IContentRenderer {
    element = document.createElement('div');
    init(): void {
        // noop
    }
    layout(): void {
        // noop
    }
    dispose(): void {
        // noop
    }
}

function createDockview(): DockviewComponent {
    const container = document.createElement('div');
    const dockview = new DockviewComponent(container, {
        createComponent: () => new TestPanel(),
    });
    dockview.layout(1000, 600);
    return dockview;
}

/** Panel ids with a tab in the group's strip, in strip order. */
function tabIds(group: DockviewGroupPanel): string[] {
    return Array.from(
        group.element.querySelectorAll<HTMLElement>('.dv-tab')
    ).map((el) => el.dataset.tabPanelId!);
}

/**
 * The hidden-panel invariants checked in every place a group can be. The
 * per-behaviour specs live in `hiddenPanels.spec.ts`; this is the same
 * contract laid out against each location so a place where hiding leaves a
 * tab behind, activates the wrong panel or does not survive a save and load
 * shows up as a failing row rather than as a spec nobody wrote.
 */
describe('hidden panels across group locations', () => {
    type Location = {
        name: string;
        /** Put p1, p2 and p3 (active, in that order) in a group at the
         *  location and return that group. */
        arrange: (dockview: DockviewComponent) => Promise<DockviewGroupPanel>;
    };

    const addThree = (dockview: DockviewComponent, referenceGroup?: string) => {
        const position = referenceGroup ? { referenceGroup } : undefined;
        const p1 = dockview.addPanel({
            id: 'p1',
            component: 'default',
            position,
        });
        dockview.addPanel({ id: 'p2', component: 'default', position });
        dockview.addPanel({ id: 'p3', component: 'default', position });
        return p1.group;
    };

    const locations: Location[] = [
        {
            name: 'grid',
            arrange: async (dockview) => addThree(dockview),
        },
        {
            name: 'floating',
            arrange: async (dockview) => {
                const group = addThree(dockview);
                dockview.addFloatingGroup(group);
                return dockview.getGroupPanel('p1')!.group;
            },
        },
        {
            name: 'popout',
            arrange: async (dockview) => {
                const group = addThree(dockview);
                await dockview.addPopoutGroup(group);
                return dockview.getGroupPanel('p1')!.group;
            },
        },
        {
            name: 'edge',
            arrange: async (dockview) => {
                dockview.addEdgeGroup('left', { id: 'left-group' });
                return addThree(dockview, 'left-group');
            },
        },
        {
            name: 'maximised',
            arrange: async (dockview) => {
                const group = addThree(dockview);
                dockview.addPanel({
                    id: 'other',
                    component: 'default',
                    position: { referencePanel: 'p1', direction: 'right' },
                });
                group.api.maximize();
                return group;
            },
        },
    ];

    const originalOpen = window.open;
    let warn: jest.SpyInstance;

    beforeEach(() => {
        window.open = () => setupMockWindow();
        warn = jest.spyOn(console, 'warn').mockImplementation(() => {
            // silence
        });
    });

    afterEach(() => {
        window.open = originalOpen;
        warn.mockRestore();
    });

    describe.each(locations)('$name', ({ arrange }) => {
        test('hiding the active panel drops its tab and activates the most recent visible sibling', async () => {
            const dockview = createDockview();
            const group = await arrange(dockview);
            const p3 = dockview.getGroupPanel('p3')!;
            expect(group.activePanel).toBe(p3);
            expect(tabIds(group)).toEqual(['p1', 'p2', 'p3']);

            p3.api.setHidden(true);

            expect(p3.api.isHidden).toBe(true);
            expect(p3.api.isVisible).toBe(false);
            expect(p3.api.isActive).toBe(false);
            expect(tabIds(group)).toEqual(['p1', 'p2']);
            expect(group.activePanel?.id).toBe('p2');
            expect(group.panels.map((p) => p.id)).toEqual(['p1', 'p2', 'p3']);
            expect(p3.toJSON().hidden).toBe(true);
        });

        test('hiding every panel keeps the group with its watermark, and showing one activates it', async () => {
            const dockview = createDockview();
            const group = await arrange(dockview);
            const [p1, p2, p3] = ['p1', 'p2', 'p3'].map(
                (id) => dockview.getGroupPanel(id)!
            );

            p3.api.setHidden(true);
            p2.api.setHidden(true);
            p1.api.setHidden(true);

            expect(tabIds(group)).toEqual([]);
            expect(group.activePanel).toBeUndefined();
            expect(group.model.hasWatermark).toBe(true);
            expect(dockview.groups).toContain(group);
            expect(group.panels).toHaveLength(3);

            p2.api.setHidden(false);

            expect(tabIds(group)).toEqual(['p2']);
            expect(group.activePanel).toBe(p2);
            expect(group.model.hasWatermark).toBe(false);

            // showing beside an active panel restores the tab in place without
            // stealing activation
            p1.api.setHidden(false);
            expect(tabIds(group)).toEqual(['p1', 'p2']);
            expect(group.activePanel).toBe(p2);
        });

        test('a hidden panel survives a save and load without a tab and never as the active panel', async () => {
            const source = createDockview();
            const sourceGroup = await arrange(source);
            source.getGroupPanel('p2')!.api.setHidden(true);
            const activeBefore = sourceGroup.activePanel!.id;

            const state = JSON.parse(JSON.stringify(source.toJSON()));

            const target = createDockview();
            target.fromJSON(state);
            await target.popoutRestorationPromise;

            const restored = target.getGroupPanel('p2')!;
            expect(restored.api.isHidden).toBe(true);
            expect(restored.group.panels.map((p) => p.id)).toEqual([
                'p1',
                'p2',
                'p3',
            ]);
            expect(tabIds(restored.group)).toEqual(['p1', 'p3']);
            expect(restored.group.activePanel?.id).toBe(activeBefore);
            expect(restored.group.api.location.type).toBe(
                sourceGroup.api.location.type
            );

            // and a layout saved with the active panel hidden picks a visible one
            state.panels.p3.hidden = true;
            const again = createDockview();
            again.fromJSON(state);
            await again.popoutRestorationPromise;
            const group = again.getGroupPanel('p3')!.group;
            expect(group.activePanel?.id).toBe('p1');
            expect(tabIds(group)).toEqual(['p1']);
        });
    });
});
