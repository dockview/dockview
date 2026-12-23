import { DockviewComponent } from '../../dockview/dockviewComponent';
import type { SerializedDockview } from '../../dockview/dockviewComponent';
import type { DockviewHeaderPosition } from '../../dockview/options';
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

const EDGES: EdgeGroupPosition[] = ['left', 'right', 'top', 'bottom'];
const HEADERS: DockviewHeaderPosition[] = ['top', 'bottom', 'left', 'right'];

function createComponent(): DockviewComponent {
    const dockview = new DockviewComponent(document.createElement('div'), {
        createComponent: () => new TestPanel(),
    });
    dockview.layout(1000, 800);
    return dockview;
}

function addEdge(dockview: DockviewComponent, position: EdgeGroupPosition) {
    const api = dockview.addEdgeGroup(position, { id: 'edge' });
    dockview.addPanel({
        id: 'p1',
        component: 'default',
        position: { referenceGroup: 'edge' },
    });
    return api;
}

function saved(
    position: EdgeGroupPosition,
    header: DockviewHeaderPosition
): SerializedDockview {
    const source = createComponent();
    addEdge(source, position).setHeaderPosition(header);
    const json = source.toJSON();
    source.dispose();
    return json;
}

const cases = EDGES.flatMap((position) =>
    HEADERS.map((header) => [position, header] as const)
);

describe("an edge group's header position in a saved layout", () => {
    test.each(
        cases
    )('a %s edge group with its header at %s restores into a new dock', (position, header) => {
        const dockview = createComponent();

        dockview.fromJSON(saved(position, header));

        expect(dockview.getEdgeGroup(position)?.getHeaderPosition()).toBe(
            header
        );
        dockview.dispose();
    });

    test.each(
        cases
    )('a %s edge group with its header at %s restores onto the existing group', (position, header) => {
        const json = saved(position, header);
        for (const reuseExistingPanels of [false, true]) {
            const dockview = createComponent();
            const api = addEdge(dockview, position);
            api.setHeaderPosition(header === 'top' ? 'bottom' : 'top');

            dockview.fromJSON(json, { reuseExistingPanels });

            expect(api.getHeaderPosition()).toBe(header);
            dockview.dispose();
        }
    });

    test.each(
        EDGES
    )('a %s edge group saved without a header position restores with its header on its edge', (position) => {
        const json = saved(position, position);
        const group = json.edgeGroups?.[position]?.group as
            | { headerPosition?: DockviewHeaderPosition }
            | undefined;
        if (!group) {
            throw new Error('no saved edge group');
        }
        delete group.headerPosition;

        for (const existing of [false, true]) {
            const dockview = createComponent();
            if (existing) {
                addEdge(dockview, position).setHeaderPosition(
                    position === 'top' ? 'bottom' : 'top'
                );
            }

            dockview.fromJSON(json);

            expect(dockview.getEdgeGroup(position)?.getHeaderPosition()).toBe(
                position
            );
            dockview.dispose();
        }
    });
});
