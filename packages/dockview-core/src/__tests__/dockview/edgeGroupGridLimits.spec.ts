import { DockviewApi } from '../../api/component.api';
import { DockviewComponent } from '../../dockview/dockviewComponent';
import { EdgeGroupPosition } from '../../dockview/dockviewShell';

const EDGES: EdgeGroupPosition[] = ['left', 'right', 'top', 'bottom'];
const WIDTH = 1000;
const HEIGHT = 800;
const GAP = 10;

/**
 * Edge groups leave the grid the room its groups need, however it comes to
 * need it. With no room for both, the edge groups keep to their minimum.
 */
describe('edge groups and the limits of the grid', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;
    let api: DockviewApi;

    /** An empty dock in place of the one there is. */
    const create = () => {
        dockview = new DockviewComponent(container, {
            createComponent: () => ({
                element: document.createElement('div'),
                init: () => {},
            }),
            theme: { name: 'test', className: 'test', gap: GAP },
        });
        dockview.layout(WIDTH, HEIGHT);
        api = dockview.api;
    };

    beforeEach(() => {
        container = document.createElement('div');
        document.body.append(container);
        create();
        api.addPanel({ id: 'a', component: 'default' });
    });

    afterEach(() => {
        dockview.dispose();
        container.remove();
    });

    const grid = () => (dockview as any).gridview;

    const limitGrid = (minimum = 600) =>
        api.getPanel('a')!.group.api.setConstraints({
            minimumWidth: minimum,
            minimumHeight: minimum,
        });

    const addEdge = (edge: EdgeGroupPosition, options: object = {}) => {
        const group = api.addEdgeGroup(edge, {
            id: edge,
            initialSize: 700,
            minimumSize: 60,
            ...options,
        });
        api.addPanel({
            id: `in-${edge}`,
            component: 'default',
            position: { referenceGroup: edge },
        });
        return group;
    };

    /** The sizes of the grid and an edge group on the axis they share. */
    const sizes = (edge: EdgeGroupPosition) => {
        const axis = edge === 'left' || edge === 'right' ? 'width' : 'height';
        const total = axis === 'width' ? WIDTH : HEIGHT;
        return {
            grid: grid()[axis],
            edge: api.getEdgeGroup(edge)![axis],
            total,
        };
    };

    const WAYS: Record<string, (edge: EdgeGroupPosition) => void> = {
        'adding the edge group': (edge) => {
            limitGrid();
            addEdge(edge);
        },
        'limiting a group': (edge) => {
            addEdge(edge);
            limitGrid();
        },
        'adding a panel': (edge) => {
            addEdge(edge);
            api.addPanel({
                id: 'b',
                component: 'default',
                minimumWidth: 600,
                minimumHeight: 600,
                position: { referencePanel: 'a' },
            });
        },
        'showing a group': (edge) => {
            limitGrid();
            api.addPanel({
                id: 'b',
                component: 'default',
                position: { direction: 'right' },
            });
            const { group } = api.getPanel('a')!;
            group.api.setVisible(false);
            addEdge(edge);
            group.api.setVisible(true);
        },
        'resizing the edge group': (edge) => {
            limitGrid();
            addEdge(edge, { initialSize: 100 }).setSize({
                width: 700,
                height: 700,
            });
        },
        'expanding the edge group': (edge) => {
            limitGrid();
            const group = addEdge(edge);
            group.collapse();
            group.expand();
        },
        'showing the edge group': (edge) => {
            limitGrid();
            addEdge(edge);
            api.setEdgeGroupVisible(edge, false);
            api.setEdgeGroupVisible(edge, true);
        },
        'loading a layout': (edge) => {
            limitGrid();
            addEdge(edge);
            const layout = api.toJSON();
            layout.edgeGroups![edge]!.size = 700;
            api.fromJSON(layout);
            limitGrid();
        },
        'the dock getting smaller': (edge) => {
            dockview.layout(2 * WIDTH, 2 * HEIGHT);
            limitGrid();
            addEdge(edge);
            dockview.layout(WIDTH, HEIGHT);
        },
    };

    test.each(
        Object.keys(WAYS).flatMap((way) =>
            EDGES.map((edge) => [way, edge] as const)
        )
    )('%s leaves the grid its room: %s', (way, edge) => {
        WAYS[way](edge);

        const { grid, edge: size, total } = sizes(edge);
        expect(grid).toBeGreaterThanOrEqual(600);
        expect(size).toBeGreaterThanOrEqual(60);
        expect(grid + size + GAP).toBe(total);
    });

    test.each(
        EDGES
    )('without room for both the %s group keeps its minimum', (edge) => {
        limitGrid(5000);
        addEdge(edge);

        const { grid, edge: size, total } = sizes(edge);
        expect(size).toBe(60);
        expect(grid).toBe(total - 60 - GAP);
    });

    test.each([
        ['left', 'right'],
        ['top', 'bottom'],
    ] as const)('the %s and %s groups both make room', (one, other) => {
        addEdge(one, { initialSize: 300 });
        addEdge(other, { initialSize: 300 });
        limitGrid();

        const { grid, edge: size, total } = sizes(one);
        expect(grid).toBe(Math.min(600, total - 2 * (60 + GAP)));
        expect(size + sizes(other).edge).toBe(total - 2 * GAP - grid);
    });

    test('a layout with no room to spare loads as it was saved', () => {
        const strip = 35;
        api.addPanel({
            id: 'tall',
            component: 'default',
            minimumHeight: HEIGHT - 300 - strip - 2 * GAP,
            position: { referencePanel: 'a' },
        });
        addEdge('bottom', { collapsedSize: strip }).collapse();
        addEdge('top', { initialSize: 300 });
        api.getPanel('tall')!.api.setActive();
        const layout = JSON.parse(JSON.stringify(api.toJSON()));
        expect(sizes('top').edge).toBe(300);

        dockview.dispose();
        create();
        api.fromJSON(layout);

        expect(sizes('top').edge).toBe(300);
        expect(JSON.parse(JSON.stringify(api.toJSON()))).toEqual(layout);
    });

    test('a change to the grid that needs no more room leaves the edge group', () => {
        addEdge('left', { initialSize: 300 });
        api.addPanel({
            id: 'b',
            component: 'default',
            position: { referencePanel: 'a', direction: 'right' },
        });

        expect(sizes('left').edge).toBe(300);
    });
});
