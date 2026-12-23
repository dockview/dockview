import { DockviewComponent } from '../../dockview/dockviewComponent';
import type { SerializedDockview } from '../../dockview/dockviewComponent';
import type { DockviewHeaderPosition } from '../../dockview/options';
import type { EdgeGroupPosition } from '../../dockview/dockviewShell';
import type { IContentRenderer } from '../../dockview/types';
import {
    clearRegisteredModules,
    getRegisteredModules,
    registerModules,
    type DockviewModule,
} from '../../dockview/modules';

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
        cases
    )('a %s edge group with its header at %s saves it on the edge entry', (position, header) => {
        const entry = saved(position, header).edgeGroups?.[position];

        expect(entry?.headerPosition).toBe(
            header === position ? undefined : header
        );
    });

    test.each(
        cases
    )('a %s edge group saved without a header position on its entry restores with its header on its edge, whatever its group state holds (%s)', (position, header) => {
        const json = saved(position, position);
        const entry = json.edgeGroups?.[position];
        const group = entry?.group as
            | { headerPosition?: DockviewHeaderPosition }
            | undefined;
        if (!entry || !group) {
            throw new Error('no saved edge group');
        }
        delete entry.headerPosition;
        group.headerPosition = header;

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

describe('an auto-hide service without savedHeaderPosition', () => {
    let modules: ReturnType<typeof getRegisteredModules>;

    /** The service as a published release without `savedHeaderPosition` has it. */
    const StubAutoHideModule: DockviewModule<DockviewComponent> = {
        moduleName: 'StubAutoHide',
        services: {
            autoHideEdgeGroupService: () => ({
                peek() {},
                pin() {},
                autoHide() {},
                dispose() {},
            }),
        },
    };

    beforeEach(() => {
        modules = getRegisteredModules();
        registerModules([StubAutoHideModule]);
    });

    afterEach(() => {
        clearRegisteredModules();
        registerModules(modules);
    });

    test.each(
        cases
    )('a %s edge group with its header at %s saves and restores the header it shows', (position, header) => {
        const json = saved(position, header);
        expect(json.edgeGroups?.[position]?.headerPosition).toBe(
            header === position ? undefined : header
        );

        const dockview = createComponent();
        const api = addEdge(dockview, position);
        api.setHeaderPosition(header === 'top' ? 'bottom' : 'top');

        dockview.fromJSON(json);

        expect(api.getHeaderPosition()).toBe(header);
        dockview.dispose();
    });
});
