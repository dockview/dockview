import type { SerializedDockview } from '../../dockview/dockviewComponent';
import { DockviewComponent } from '../../dockview/dockviewComponent';
import type { EdgeGroupPosition } from '../../dockview/dockviewShell';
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
        createComponent: ({ name }) => {
            if (name === 'bad') {
                throw new Error('bad panel');
            }
            return new TestPanel();
        },
    });
    dockview.layout(1000, 800);
    return dockview;
}

/** A saved layout with a grid panel, and one panel in each of the edges. */
function savedLayout(...edges: EdgeGroupPosition[]): SerializedDockview {
    const source = createComponent();
    source.addPanel({ id: 'grid', component: 'default' });
    for (const edge of edges) {
        source.addEdgeGroup(edge, { id: edge });
        source.addPanel({
            id: `${edge}-panel`,
            component: 'default',
            position: { referenceGroup: edge },
        });
    }
    const json = source.toJSON();
    source.dispose();
    return json;
}

const edgesOf = (dockview: DockviewComponent) =>
    Object.keys(dockview.toJSON().edgeGroups ?? {});

describe('switching between saved layouts with different edge groups', () => {
    test('an edge group fromJSON created goes with its layout', () => {
        const dockview = createComponent();
        const plain = savedLayout();
        dockview.fromJSON(savedLayout('left'));
        const edge = dockview.getEdgeGroupPanel('left');
        const removed: string[] = [];
        dockview.onDidRemoveGroup((group) => removed.push(group.id));

        dockview.fromJSON(plain);

        expect(dockview.getEdgeGroupPanel('left')).toBeUndefined();
        expect(dockview.groups).not.toContain(edge);
        expect(removed).toContain('left');
        expect(dockview.toJSON()).toEqual(plain);
        dockview.dispose();
    });

    test('only the edges the new layout lacks are removed', () => {
        const dockview = createComponent();
        dockview.fromJSON(savedLayout('left', 'bottom'));

        const next = savedLayout('bottom', 'right');
        dockview.fromJSON(next);

        expect(edgesOf(dockview).sort()).toEqual(['bottom', 'right']);
        expect(dockview.panels.map((panel) => panel.id).sort()).toEqual([
            'bottom-panel',
            'grid',
            'right-panel',
        ]);
        dockview.dispose();
    });

    test('an edge group the app added stays, emptied', () => {
        const dockview = createComponent();
        const edge = dockview.addEdgeGroup('left', { id: 'left' });
        dockview.fromJSON(savedLayout('left'));

        dockview.fromJSON(savedLayout());

        expect(dockview.getEdgeGroup('left')).toBe(edge);
        expect(dockview.getEdgeGroupPanel('left')?.panels).toEqual([]);
        dockview.dispose();
    });

    test('an edge group the app adds after a restore stays', () => {
        const dockview = createComponent();
        dockview.fromJSON(savedLayout('left'));
        dockview.removeEdgeGroup('left');
        dockview.addEdgeGroup('left', { id: 'left' });

        dockview.fromJSON(savedLayout());

        expect(dockview.getEdgeGroupPanel('left')).toBeDefined();
        dockview.dispose();
    });

    test('a panel reused from a removed edge group keeps its content', () => {
        const dockview = createComponent();
        const plain = savedLayout();
        const withPanel = savedLayout('left');
        dockview.fromJSON(withPanel);
        const panel = dockview.getGroupPanel('grid');

        dockview.fromJSON(plain, { reuseExistingPanels: true });
        expect(dockview.getGroupPanel('grid')).toBe(panel);
        expect(edgesOf(dockview)).toEqual([]);

        dockview.fromJSON(withPanel, { reuseExistingPanels: true });
        expect(dockview.getGroupPanel('grid')).toBe(panel);
        expect(edgesOf(dockview)).toEqual(['left']);
        dockview.dispose();
    });

    test('a grid group can have the id of the edge group it replaces', () => {
        const dockview = createComponent();
        const next = JSON.parse(
            JSON.stringify(savedLayout()).replace(/"1"/g, '"left"')
        );
        dockview.fromJSON(savedLayout('left'));

        dockview.fromJSON(next);

        expect(dockview.getPanel('left')).toBe(
            dockview.getGroupPanel('grid')?.group
        );
        expect(dockview.toJSON()).toEqual(next);
        dockview.dispose();
    });

    test('a failed restore leaves its edges free to add', () => {
        const dockview = createComponent();
        dockview.fromJSON(savedLayout('left'));
        const bad = savedLayout();
        bad.panels.grid.contentComponent = 'bad';
        const error = jest.spyOn(console, 'error').mockImplementation();

        expect(() => dockview.fromJSON(bad)).toThrow('bad panel');

        error.mockRestore();
        dockview.addEdgeGroup('left', { id: 'left' });
        dockview.fromJSON(savedLayout('left'));
        expect(dockview.getEdgeGroupPanel('left')?.panels).toHaveLength(1);
        dockview.dispose();
    });
});
