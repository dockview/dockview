import { DockviewComponent, type IContentRenderer } from 'dockview';

class Part implements IContentRenderer {
    readonly element = document.createElement('div');
    init(): void {
        // noop
    }
}

function pointer(
    type: string,
    target: EventTarget,
    x: number,
    y: number
): void {
    const event = new MouseEvent(type, {
        clientX: x,
        clientY: y,
        bubbles: true,
        cancelable: true,
    }) as MouseEvent & { pointerId: number };
    event.pointerId = 1;
    target.dispatchEvent(event);
}

describe('smart guides on a floating window whose anchor is reassigned', () => {
    test('a drag neither snaps to the window itself nor merges its hidden group into it', () => {
        const container = document.createElement('div');
        document.body.appendChild(container);
        const d = new DockviewComponent(container, {
            createComponent: () => new Part(),
            smartGuides: { snapTogether: true },
        });
        d.layout(1000, 1000);
        d.addPanel({ id: 'a', component: 'x' });
        d.addPanel({
            id: 'm',
            component: 'x',
            position: { referencePanel: 'a', direction: 'right' },
        });
        d.addPanel({
            id: 'x',
            component: 'x',
            position: { referencePanel: 'm', direction: 'right' },
        });
        const hidden = d.getGroupPanel('m')!.group;
        const shown = d.getGroupPanel('x')!.group;
        hidden.api.setVisible(false);
        d.addFloatingGroup(hidden);
        shown.api.moveTo({ group: hidden, position: 'right' });
        const window = d.getFloatingWindowForGroup(shown)!;
        expect(window.group).toBe(shown);

        // the window keeps its box while it moves, so its start box sits
        // under the dragged box
        jest.spyOn(
            window.overlay.element,
            'getBoundingClientRect'
        ).mockReturnValue(
            DOMRect.fromRect({ x: 100, y: 100, width: 300, height: 200 })
        );
        const snapped: unknown[] = [];
        d.onDidSnapTogether((e) => snapped.push(e));

        const handle = window.overlay.element.querySelector(
            '.dv-floating-titlebar'
        )!;
        pointer('pointerdown', handle, 150, 110);
        // the drag's first move starts it; the second is snapped
        pointer('pointermove', globalThis.window, 151, 111);
        pointer('pointermove', globalThis.window, 152, 112);
        pointer('pointerup', globalThis.window, 152, 112);

        expect(snapped).toEqual([]);
        expect(d.getGroupPanel('m')!.group).toBe(hidden);
        expect(hidden.api.isVisible).toBe(false);
        expect(d.groups).toContain(hidden);
        d.dispose();
        container.remove();
    });
});

describe('smart guides beside a hidden floating window', () => {
    test('a drag neither snaps nor docks to a window whose groups are all hidden', () => {
        const container = document.createElement('div');
        document.body.appendChild(container);
        const d = new DockviewComponent(container, {
            createComponent: () => new Part(),
            smartGuides: {
                snapTogether: true,
                snapTargets: { container: false },
            },
        });
        d.layout(1000, 1000);
        d.addPanel({ id: 'a', component: 'x' });
        d.addPanel({
            id: 'h',
            component: 'x',
            position: { referencePanel: 'a', direction: 'right' },
        });
        d.addPanel({
            id: 'f',
            component: 'x',
            position: { referencePanel: 'h', direction: 'right' },
        });
        const hidden = d.getGroupPanel('h')!.group;
        hidden.api.setVisible(false);
        d.addFloatingGroup(hidden);
        const dragged = d.getGroupPanel('f')!.group;
        d.addFloatingGroup(dragged);
        const window = d.getFloatingWindowForGroup(dragged)!;
        expect(d.getFloatingWindowForGroup(hidden)!.overlay.isVisible).toBe(
            false
        );

        // the hidden window measures as an empty box at the origin, the
        // dragged one a few pixels from it
        jest.spyOn(
            window.overlay.element,
            'getBoundingClientRect'
        ).mockReturnValue(
            DOMRect.fromRect({ x: 4, y: 4, width: 300, height: 200 })
        );
        const snapped: string[] = [];
        d.onDidSnapFloat(() => snapped.push('snap'));
        d.onDidSnapTogether(() => snapped.push('dock'));

        const handle = window.overlay.element.querySelector(
            '.dv-floating-titlebar'
        )!;
        pointer('pointerdown', handle, 50, 10);
        pointer('pointermove', globalThis.window, 51, 11);
        pointer('pointermove', globalThis.window, 52, 12);
        pointer('pointerup', globalThis.window, 52, 12);

        expect(snapped).toEqual([]);
        expect(d.getFloatingWindowForGroup(hidden)).not.toBe(window);
        expect(hidden.api.isVisible).toBe(false);
        d.dispose();
        container.remove();
    });
});
