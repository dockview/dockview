import { fireEvent } from '@testing-library/dom';
import { getPanelData } from '../../dnd/dataTransfer';
import { PointerDragController } from '../../dnd/pointer/pointerDragController';
import type { PointerDragEndEvent } from '../../dnd/pointer/types';
import { DockviewComponent } from '../../dockview/dockviewComponent';

/**
 * An app may close, move or replace what the user is dragging before they let
 * go. Each way of removing each kind of source runs in the middle of a drag:
 * the drag ends there, once, and letting go does nothing.
 */
describe('removing what is being dragged', () => {
    let dockview: DockviewComponent;
    let ends: PointerDragEndEvent[];
    let endListener: { dispose(): void };

    const pointer = { pointerId: 1, pointerType: 'mouse', button: 0 };
    const controller = PointerDragController.getInstance();
    const panel = (id: string) => dockview.getGroupPanel(id)!;
    const query = (selector: string) =>
        document.querySelector<HTMLElement>(selector)!;
    const overlays = () =>
        document.querySelectorAll('.dv-drop-target-selection').length;
    const ghosts = () =>
        Array.from(document.body.children).filter(
            (element) => (element as HTMLElement).style.position === 'fixed'
        ).length;

    beforeEach(async () => {
        // tab group chips are added and removed in microtasks
        jest.useFakeTimers({ doNotFake: ['queueMicrotask'] });
        jest.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(
            500
        );
        jest.spyOn(
            HTMLElement.prototype,
            'offsetHeight',
            'get'
        ).mockReturnValue(500);

        const container = document.createElement('div');
        document.body.appendChild(container);
        dockview = new DockviewComponent(container, {
            createComponent: () => ({
                element: document.createElement('div'),
                init: () => {},
            }),
            dndStrategy: 'pointer',
        });
        dockview.layout(1000, 500);
        for (const id of ['p1', 'p2', 'p3']) {
            dockview.addPanel({ id, component: 'default' });
        }
        dockview.addPanel({
            id: 'target',
            component: 'default',
            position: { direction: 'right' },
        });
        const { model } = panel('p1').group;
        const tabGroup = model.createTabGroup({ label: 'A' });
        model.addPanelToTabGroup(tabGroup.id, 'p2');

        await Promise.resolve();

        ends = [];
        endListener = controller.onDragEnd((event) => ends.push(event));
    });

    afterEach(() => {
        endListener.dispose();
        controller.cancel();
        dockview.dispose();
        jest.runOnlyPendingTimers();
        jest.useRealTimers();
        jest.restoreAllMocks();
        document.body.replaceChildren();
    });

    const press = (source: HTMLElement) =>
        fireEvent.pointerDown(source, { ...pointer, clientX: 10, clientY: 10 });
    const move = () =>
        fireEvent.pointerMove(window, {
            ...pointer,
            clientX: 250,
            clientY: 250,
        });
    const release = () =>
        fireEvent.pointerUp(window, { ...pointer, clientX: 250, clientY: 250 });

    /** Drags `source` until the overlay shows over the group on the right. */
    function drag(source: HTMLElement): void {
        const over = panel('target').group.element.querySelector<HTMLElement>(
            '.dv-content-container'
        )!;
        jest.spyOn(document, 'elementsFromPoint').mockImplementation(() =>
            over.isConnected ? [over] : []
        );
        press(source);
        move();
        move();
        expect(controller.active?.source).toBe(source);
        expect(overlays()).toBe(1);
        expect(ghosts()).toBe(1);
    }

    const sources = {
        tab: () => query('.dv-tab[data-tab-panel-id="p1"]'),
        'group header': () =>
            panel('p1').group.element.querySelector<HTMLElement>(
                '.dv-void-container'
            )!,
        'tab group chip': () => query('.dv-tab-group-chip'),
    };
    const closeGroup = () => panel('p1').group.api.close();
    const clear = () => dockview.clear();
    const load = () => dockview.fromJSON(dockview.toJSON());
    const dispose = () => dockview.dispose();
    const cases: [keyof typeof sources, string, () => void][] = [
        ['tab', 'its panel closes', () => panel('p1').api.close()],
        [
            'tab',
            'its panel moves to another group',
            () => panel('p1').api.moveTo({ group: panel('target').group }),
        ],
        ['tab', 'its group closes', closeGroup],
        ['tab', 'the layout is cleared', clear],
        ['tab', 'a layout is loaded', load],
        ['tab', 'the dockview is disposed', dispose],
        ['group header', 'its group closes', closeGroup],
        [
            'group header',
            'its last panel closes',
            () => ['p1', 'p2', 'p3'].forEach((id) => panel(id).api.close()),
        ],
        ['group header', 'the layout is cleared', clear],
        ['group header', 'a layout is loaded', load],
        ['group header', 'the dockview is disposed', dispose],
        [
            'tab group chip',
            'its only panel closes',
            () => panel('p2').api.close(),
        ],
        [
            'tab group chip',
            'its tab group is dissolved',
            () => {
                const { model } = panel('p2').group;
                model.dissolveTabGroup(model.getTabGroups()[0].id);
            },
        ],
        ['tab group chip', 'its group closes', closeGroup],
        ['tab group chip', 'the layout is cleared', clear],
        ['tab group chip', 'the dockview is disposed', dispose],
    ];

    test.each(cases)('a %s drag ends when %s', async (kind, _, remove) => {
        drag(sources[kind]());

        remove();
        await Promise.resolve();
        jest.advanceTimersByTime(1);
        expect(controller.active).toBeUndefined();
        expect(ends.map((end) => end.dropped)).toEqual([false]);
        expect(ghosts()).toBe(0);
        expect(overlays()).toBe(0);
        expect(getPanelData()).toBeUndefined();

        const panels = () => dockview.panels.map((p) => [p.id, p.group.id]);
        const before = panels();
        move();
        release();
        expect(panels()).toEqual(before);
        expect(ends).toHaveLength(1);
    });

    test("a floating window's title bar drag ends when its group closes", () => {
        dockview.updateOptions({ floatingGroupDragHandle: 'titlebar' });
        dockview.addFloatingGroup(panel('p1'));
        dockview.addPanel({
            id: 'p4',
            component: 'default',
            position: { referencePanel: 'p1', direction: 'right' },
        });
        const bar = query('.dv-floating-titlebar');
        const over = panel('target').group.element.querySelector(
            '.dv-content-container'
        )!;
        jest.spyOn(document, 'elementsFromPoint').mockReturnValue([over]);
        const touch = { pointerId: 1, pointerType: 'touch' };
        fireEvent.pointerDown(bar, { ...touch, clientX: 10, clientY: 10 });
        // the long press that redocks a floating group
        jest.advanceTimersByTime(1000);
        fireEvent.pointerMove(window, { ...touch, clientX: 250 });
        expect(controller.active?.source).toBe(bar);

        panel('p1').group.api.close();
        // the window goes on with its other group
        expect(bar.isConnected).toBe(true);
        expect(controller.active).toBeUndefined();
        expect(ends.map((end) => end.dropped)).toEqual([false]);
        expect(panel('p4').api.location.type).toBe('floating');
    });

    test.each([
        'tab',
        'group header',
        'tab group chip',
    ] as const)('a %s that the drop itself removes ends once, as a drop', (kind) => {
        drag(sources[kind]());
        release();
        expect(ends.map((end) => end.dropped)).toEqual([true]);
        expect(controller.active).toBeUndefined();
    });

    test('a drag goes on when a different panel closes', () => {
        const source = sources.tab();
        drag(source);
        panel('p3').api.close();
        expect(controller.active?.source).toBe(source);
        release();
        expect(ends.map((end) => end.dropped)).toEqual([true]);
    });

    test('a panel closed as its drag starts is not dragged', () => {
        dockview.onWillDragPanel((event) => event.panel.api.close());
        press(sources.tab());
        move();
        expect(controller.active).toBeUndefined();
        expect(ghosts()).toBe(0);
        expect(getPanelData()).toBeUndefined();
    });
});
