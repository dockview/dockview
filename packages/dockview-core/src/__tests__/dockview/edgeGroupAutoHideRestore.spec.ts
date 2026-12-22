import { DockviewComponent } from '../../dockview/dockviewComponent';
import type { SerializedDockview } from '../../dockview/dockviewComponent';
import type { IContentRenderer } from '../../dockview/types';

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
    dockview.layout(1000, 800);
    return dockview;
}

/** A saved layout with a left edge group holding one panel. */
function savedLayout(autoHide: boolean | undefined): SerializedDockview {
    const source = createComponent();
    source.addEdgeGroup('left', { id: 'left-group', autoHide });
    source.addPanel({
        id: 'p1',
        component: 'default',
        position: { referenceGroup: 'left-group' },
    });
    const json = source.toJSON();
    source.dispose();
    expect(json.edgeGroups?.left?.autoHide).toBe(autoHide);
    return json;
}

describe('fromJSON restores an edge group auto-hide flag', () => {
    test('onto a group the app added before the restore', () => {
        const dockview = createComponent();
        const edge = dockview.addEdgeGroup('left', { id: 'left-group' });
        const fired: string[] = [];
        dockview.onDidEdgeGroupAutoHideChange((g) => fired.push(g.id));

        dockview.fromJSON(savedLayout(true));

        expect(edge.isAutoHide()).toBe(true);
        expect(fired).toEqual(['left-group']);
        dockview.dispose();
    });

    test('a restore that keeps edge group auto-hide leaves the live flag', () => {
        const dockview = createComponent();
        const edge = dockview.addEdgeGroup('left', {
            id: 'left-group',
            autoHide: true,
        });

        dockview.fromJSON(savedLayout(false), {
            reuseExistingPanels: true,
            keepEdgeGroupAutoHide: true,
        });

        expect(edge.isAutoHide()).toBe(true);
        dockview.dispose();
    });

    test('the saved value wins over the addEdgeGroup value', () => {
        const dockview = createComponent();
        const edge = dockview.addEdgeGroup('left', {
            id: 'left-group',
            autoHide: true,
        });

        dockview.fromJSON(savedLayout(false));

        expect(edge.isAutoHide()).toBe(false);
        dockview.dispose();
    });

    test('a missing value clears a live override', () => {
        const dockview = createComponent();
        const edge = dockview.addEdgeGroup('left', {
            id: 'left-group',
            autoHide: true,
        });

        dockview.fromJSON(savedLayout(undefined));

        // inherits autoHideEdgeGroups, which is off
        expect(edge.isAutoHide()).toBe(false);
        dockview.dispose();
    });

    test('an unchanged flag fires no change event', () => {
        const dockview = createComponent();
        dockview.addEdgeGroup('left', { id: 'left-group', autoHide: true });
        const fired: string[] = [];
        dockview.onDidEdgeGroupAutoHideChange((g) => fired.push(g.id));

        dockview.fromJSON(savedLayout(true));

        expect(fired).toEqual([]);
        dockview.dispose();
    });
});
