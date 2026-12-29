import { fireEvent } from '@testing-library/dom';
import { DockviewComponent } from '../../dockview/dockviewComponent';
import { AllModules } from '../../dockview/allModules';
import { IContentRenderer } from '../../dockview/types';
import { LocalSelectionTransfer, PanelTransfer } from '../../dnd/dataTransfer';
import {
    createOffsetDragEnterEvent,
    createOffsetDragOverEvent,
} from '../__test_utils__/utils';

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

/** `createEdgeDropTarget` routes like the root edge band: a `kind: 'edge'`
 *  overlay event, committed through `dockToLayoutEdge`. */
describe('createEdgeDropTarget', () => {
    const transfer = LocalSelectionTransfer.getInstance<PanelTransfer>();
    let dockview: DockviewComponent;
    let strip: HTMLElement;

    beforeEach(() => {
        const container = document.createElement('div');
        document.body.appendChild(container);
        dockview = new DockviewComponent(container, {
            createComponent: () => new TestPanel(),
            modules: AllModules,
        } as never);
        dockview.layout(1000, 800);
        dockview.addPanel({ id: 'a', component: 'default' });
        dockview.addPanel({ id: 'b', component: 'default' });

        strip = document.createElement('div');
        jest.spyOn(strip, 'offsetWidth', 'get').mockReturnValue(1000);
        jest.spyOn(strip, 'offsetHeight', 'get').mockReturnValue(8);
        document.body.appendChild(strip);
    });

    afterEach(() => {
        transfer.clearData(PanelTransfer.prototype);
        dockview.dispose();
        document.body.innerHTML = '';
        jest.restoreAllMocks();
    });

    function dragOverAndDrop(): void {
        fireEvent(
            strip,
            createOffsetDragEnterEvent({ clientX: 500, clientY: 4 })
        );
        fireEvent(
            strip,
            createOffsetDragOverEvent({ clientX: 500, clientY: 4 })
        );
        fireEvent.drop(strip);
    }

    test('a drag of this dock over it raises an edge overlay and drops at the layout edge', () => {
        const dock = jest.spyOn(dockview, 'dockToLayoutEdge');
        const overlays: { kind: string; position: string }[] = [];
        dockview.onWillShowOverlay((e) =>
            overlays.push({ kind: e.kind, position: e.position })
        );
        dockview.createEdgeDropTarget(strip, 'top');

        transfer.setData(
            [new PanelTransfer(dockview.id, dockview.groups[0].id, 'a')],
            PanelTransfer.prototype
        );
        dragOverAndDrop();

        // Raised on dragenter and again on dragover, at the same edge.
        expect(overlays).toEqual([
            { kind: 'edge', position: 'top' },
            { kind: 'edge', position: 'top' },
        ]);
        expect(dock).toHaveBeenCalledTimes(1);
        expect(dock.mock.calls[0][1]).toBe('top');
        // The built-in overlay is not rendered: the strip owns its highlight.
        expect(strip.querySelector('.dv-drop-target-dropzone')).toBeNull();
    });

    test('its drop reaches onWillDrop flagged edgeGroup; a root edge drop is not', () => {
        const flags: boolean[] = [];
        dockview.onWillDrop((e) => {
            flags.push(e.edgeGroup);
            e.preventDefault();
        });
        dockview.createEdgeDropTarget(strip, 'top');

        transfer.setData(
            [new PanelTransfer(dockview.id, dockview.groups[0].id, 'a')],
            PanelTransfer.prototype
        );
        dragOverAndDrop();
        dockview.dockToLayoutEdge(new MouseEvent('drop') as never, 'left');

        expect(flags).toEqual([true, false]);
    });

    test("another dock's drag is ignored", () => {
        const dock = jest.spyOn(dockview, 'dockToLayoutEdge');
        dockview.createEdgeDropTarget(strip, 'left');

        transfer.setData(
            [new PanelTransfer('another-dock', 'g', 'p')],
            PanelTransfer.prototype
        );
        dragOverAndDrop();

        expect(dock).not.toHaveBeenCalled();
    });

    test('an external drag (no panel data) is ignored', () => {
        const dock = jest.spyOn(dockview, 'dockToLayoutEdge');
        dockview.createEdgeDropTarget(strip, 'left');
        dragOverAndDrop();
        expect(dock).not.toHaveBeenCalled();
    });

    test('dispose detaches it', () => {
        const dock = jest.spyOn(dockview, 'dockToLayoutEdge');
        dockview.createEdgeDropTarget(strip, 'bottom').dispose();

        transfer.setData(
            [new PanelTransfer(dockview.id, dockview.groups[0].id, 'a')],
            PanelTransfer.prototype
        );
        dragOverAndDrop();

        expect(dock).not.toHaveBeenCalled();
    });
});

describe('what lands at the layout edge', () => {
    const transfer = LocalSelectionTransfer.getInstance<PanelTransfer>();
    let dockview: DockviewComponent;

    beforeEach(() => {
        dockview = new DockviewComponent(document.createElement('div'), {
            createComponent: () => new TestPanel(),
            modules: AllModules,
        } as never);
        dockview.layout(1000, 800);
        for (const id of ['a', 'b', 'c']) {
            dockview.addPanel({ id, component: 'default' });
        }
    });

    afterEach(() => {
        transfer.clearData(PanelTransfer.prototype);
        dockview.dispose();
    });

    const layout = () =>
        dockview.groups.map((group) => group.panels.map(({ id }) => id));

    const drag = (panelId: string | null, tabGroupId?: string) => {
        const from = {
            groupId: dockview.groups[0].id,
            panelId,
            tabGroupId,
        };
        transfer.setData(
            [new PanelTransfer(dockview.id, from.groupId, panelId, tabGroupId)],
            PanelTransfer.prototype
        );
        return from;
    };

    describe.each([
        [
            'a drop on the edge',
            () =>
                dockview.dockToLayoutEdge(
                    new MouseEvent('drop') as never,
                    'left'
                ),
        ],
        [
            'a drop into an edge group',
            (from: ReturnType<typeof drag>) =>
                dockview.revealEdgeGroupWithData('left', from),
        ],
    ])('%s', (_, drop) => {
        test('takes only the tab group that was dragged', () => {
            const { model } = dockview.groups[0];
            const { id } = model.createTabGroup({ label: 'group' });
            model.addPanelToTabGroup(id, 'a');
            model.addPanelToTabGroup(id, 'b');

            drop(drag(null, id));

            expect(layout()).toEqual([['c'], ['a', 'b']]);
            expect(dockview.groups[1].model.getTabGroups()).toHaveLength(1);
        });

        test.each([
            ['panel', 'gone', undefined, 'No panel with id gone'],
            ['tab group', null, 'gone', 'tab group gone does not exist'],
        ])('of a %s closed during the drag changes nothing', (_, panelId, tabGroupId, message) => {
            const from = drag(panelId, tabGroupId);

            expect(() => drop(from)).toThrow(message);
            expect(layout()).toEqual([['a', 'b', 'c']]);
        });

        test('of a group closed during the drag changes nothing', () => {
            const from = drag(null);
            dockview.api.closeAllGroups();

            expect(() => drop(from)).toThrow('Failed to find group id');
            expect(layout()).toEqual([]);
        });
    });
});
