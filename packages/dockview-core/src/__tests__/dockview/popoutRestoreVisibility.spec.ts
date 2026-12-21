import { DockviewComponent } from '../../dockview/dockviewComponent';
import type { SerializedDockview } from '../../dockview/dockviewComponent';
import type { IContentRenderer } from '../../dockview/types';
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

function createComponent() {
    const dockview = new DockviewComponent(document.createElement('div'), {
        createComponent: () => new TestPanel(),
    });
    dockview.layout(1000, 1000);
    return dockview;
}

/** A saved layout with p1 in the grid and p2 in a popout window. */
async function savedLayout(): Promise<SerializedDockview> {
    window.open = () => setupMockWindow();
    const source = createComponent();
    source.addPanel({ id: 'p1', component: 'default' });
    const p2 = source.addPanel({
        id: 'p2',
        component: 'default',
        position: { direction: 'right' },
    });
    await source.addPopoutGroup(p2);
    const json = source.toJSON();
    source.dispose();
    return json;
}

/** Restore `json`, recording p2's visibility events from the moment it is added. */
function restore(json: SerializedDockview) {
    const dockview = createComponent();
    const seen: boolean[] = [];
    dockview.onDidAddPanel((panel) => {
        if (panel.id === 'p2') {
            panel.api.onDidVisibilityChange((e) => seen.push(e.isVisible));
        }
    });
    dockview.fromJSON(json);
    const p2 = dockview.getGroupPanel('p2');
    if (!p2) {
        throw new Error('p2 was not restored');
    }
    return { dockview, p2, seen };
}

describe('fromJSON with a popout group', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    test('its panels are hidden until the popout window opens', async () => {
        const json = await savedLayout();
        const { dockview, p2, seen } = restore(json);

        expect(p2.api.isVisible).toBe(false);
        expect(p2.group.api.isVisible).toBe(false);
        expect(seen).toEqual([]);

        jest.runAllTimers();
        await dockview.popoutRestorationPromise;

        expect(p2.api.location.type).toBe('popout');
        expect(p2.api.isVisible).toBe(true);
        expect(p2.group.api.isVisible).toBe(true);
        expect(seen).toEqual([true]);
        dockview.dispose();
    });

    test('a blocked popout returns its panels to the grid, visible', async () => {
        const json = await savedLayout();
        window.open = () => null;
        const error = jest.spyOn(console, 'error').mockImplementation();
        const { dockview, p2, seen } = restore(json);

        jest.runAllTimers();
        await dockview.popoutRestorationPromise;

        expect(p2.api.location.type).toBe('grid');
        expect(p2.api.isVisible).toBe(true);
        expect(seen).toEqual([true]);
        error.mockRestore();
        dockview.dispose();
    });

    test('a group saved hidden in a multi-group popout stays hidden', async () => {
        window.open = () => setupMockWindow();
        const source = createComponent();
        source.addPanel({ id: 'p1', component: 'default' });
        const p2 = source.addPanel({
            id: 'p2',
            component: 'default',
            position: { direction: 'right' },
        });
        const p3 = source.addPanel({
            id: 'p3',
            component: 'default',
            position: { direction: 'right' },
        });
        await source.addPopoutGroup(p2.group);
        source.moveGroupOrPanel({
            from: { groupId: p3.group.id },
            to: { group: p2.group, position: 'right' },
        });
        const json = source.toJSON();
        source.dispose();

        // hide p3's group inside the popout's grid
        const leaves = (json.popoutGroups?.[0].grid?.root.data ?? []) as {
            data: { views: string[] };
            visible?: boolean;
        }[];
        const p3Leaf = leaves.find((leaf) => leaf.data.views.includes('p3'));
        if (!p3Leaf) {
            throw new Error('p3 is not in the popout grid');
        }
        p3Leaf.visible = false;

        const { dockview, p2: restoredP2 } = restore(json);
        jest.runAllTimers();
        await dockview.popoutRestorationPromise;

        expect(restoredP2.api.isVisible).toBe(true);
        expect(dockview.getGroupPanel('p3')?.api.isVisible).toBe(false);
        dockview.dispose();
    });

    test('grid panels are unaffected', async () => {
        const json = await savedLayout();
        const { dockview } = restore(json);

        expect(dockview.getGroupPanel('p1')?.api.isVisible).toBe(true);
        dockview.dispose();
    });
});
