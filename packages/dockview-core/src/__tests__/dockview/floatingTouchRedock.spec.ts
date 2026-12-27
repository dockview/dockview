import { DockviewComponent } from '../../dockview/dockviewComponent';
import { DockviewApi } from '../../api/component.api';
import { DockviewGroupPanel } from '../../dockview/dockviewGroupPanel';
import { Overlay } from '../../overlay/overlay';

function touch(type: string, target: EventTarget, x: number, y: number): void {
    const event = new MouseEvent(type, {
        clientX: x,
        clientY: y,
        bubbles: true,
        cancelable: true,
    }) as MouseEvent & { pointerId: number; pointerType: string };
    Object.defineProperty(event, 'pointerId', { value: 1 });
    Object.defineProperty(event, 'pointerType', { value: 'touch' });
    target.dispatchEvent(event);
}

/**
 * G1 [panel1] in the grid, G2 [panel2] floating as its window's anchor and
 * G3 [panel3] still in the grid, with the tab bar as the window's move handle.
 */
function create() {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const dockview = new DockviewComponent(container, {
        createComponent: () => ({
            element: document.createElement('div'),
            init: () => undefined,
        }),
        floatingGroupDragHandle: 'tabbar',
    });
    const api = new DockviewApi(dockview);
    dockview.layout(1000, 1000);
    const panel1 = api.addPanel({ id: 'panel1', component: 'x' });
    const panel2 = api.addPanel({
        id: 'panel2',
        component: 'x',
        position: { referencePanel: panel1, direction: 'right' },
    });
    const panel3 = api.addPanel({
        id: 'panel3',
        component: 'x',
        position: { referencePanel: panel2, direction: 'right' },
    });
    api.addFloatingGroup(panel2.group);
    return {
        dockview,
        g1: panel1.group,
        g2: panel2.group,
        g3: panel3.group,
        cleanup: () => {
            dockview.dispose();
            container.remove();
        },
    };
}

type Setup = ReturnType<typeof create>;

const joinWindow = ({ g2, g3 }: Setup) =>
    g3.api.moveTo({ group: g2, position: 'right' });

/** Moves the window by a touch held on `handle` past the redock long-press. */
function holdAndMove(handle: Element): void {
    touch('pointerdown', handle, 100, 100);
    touch('pointermove', window, 110, 110);
    jest.advanceTimersByTime(600);
    touch('pointermove', window, 140, 140);
    touch('pointerup', window, 140, 140);
}

describe('touch-moving a floating window by its tab-bar handle', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => {
        jest.restoreAllMocks();
        jest.useRealTimers();
    });

    test.each<[string, (s: Setup) => void, (s: Setup) => DockviewGroupPanel]>([
        ['its first anchor', joinWindow, (s) => s.g2],
        [
            'an anchor reassigned by hiding the first one',
            (s) => {
                joinWindow(s);
                s.g2.api.setVisible(false);
            },
            (s) => s.g3,
        ],
        [
            'an anchor reassigned when the first one leaves',
            (s) => {
                joinWindow(s);
                s.g2.api.moveTo({ group: s.g1, position: 'right' });
            },
            (s) => s.g3,
        ],
        [
            'a shown group that joins a hidden window',
            (s) => {
                s.g2.api.setVisible(false);
                joinWindow(s);
            },
            (s) => s.g3,
        ],
    ])('moves the window by %s without a redock', (_, arrange, anchorOf) => {
        const s = create();
        arrange(s);
        const anchor = anchorOf(s);
        expect(s.dockview.getFloatingWindowForGroup(anchor)!.group).toBe(
            anchor
        );
        const cancelMove = jest.spyOn(Overlay.prototype, 'cancelPendingDrag');
        const started = jest.fn();
        s.dockview.onDidStartFloatingGroupDrag(started);
        const willDragGroup = jest.fn();
        s.dockview.onWillDragGroup(willDragGroup);

        holdAndMove(anchor.element.querySelector('.dv-void-container')!);

        expect(started).toHaveBeenCalledTimes(1);
        expect(willDragGroup).not.toHaveBeenCalled();
        expect(cancelMove).not.toHaveBeenCalled();
        s.cleanup();
    });
});
