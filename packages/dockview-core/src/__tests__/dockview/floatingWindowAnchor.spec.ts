import { DockviewComponent } from '../../dockview/dockviewComponent';
import { DockviewApi } from '../../api/component.api';
import { DockviewGroupPanel } from '../../dockview/dockviewGroupPanel';
import { DockviewComponentOptions } from '../../dockview/options';
import { setupMockWindow } from '../__mocks__/mockWindow';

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

/** Drags from `handle` by 10px, then lets go. */
function drag(handle: Element): void {
    pointer('pointerdown', handle, 100, 100);
    pointer('pointermove', window, 110, 110);
    pointer('pointerup', window, 110, 110);
}

/**
 * G1 in the grid and G2 [panel2] in a floating window, which G3 [panel3]
 * then joins beside G2.
 */
function setup(options: Partial<DockviewComponentOptions> = {}) {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const dockview = new DockviewComponent(container, {
        createComponent: () => ({
            element: document.createElement('div'),
            init: () => undefined,
        }),
        ...options,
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
    const started: DockviewGroupPanel[] = [];
    const ended: DockviewGroupPanel[] = [];
    dockview.onDidStartFloatingGroupDrag((g) => started.push(g));
    dockview.onDidEndFloatingGroupDrag((g) => ended.push(g));
    const cleanup = () => {
        dockview.dispose();
        container.remove();
    };
    return { dockview, api, panel1, panel2, panel3, started, ended, cleanup };
}

type Setup = ReturnType<typeof setup>;

/** Ways the window's anchor passes from G2 to G3. */
const reassignments: [string, (s: Setup) => void][] = [
    [
        'G2 floated while hidden and G3 moved beside it',
        ({ api, panel2, panel3 }) => {
            panel2.group.api.setVisible(false);
            api.addFloatingGroup(panel2.group);
            panel3.group.api.moveTo({ group: panel2.group, position: 'right' });
        },
    ],
    [
        'G3 moved beside floating G2 and G2 moved into the grid',
        ({ api, panel1, panel2, panel3 }) => {
            api.addFloatingGroup(panel2.group);
            const g2 = panel2.group;
            panel3.group.api.moveTo({ group: g2, position: 'right' });
            g2.api.moveTo({ group: panel1.group, position: 'right' });
        },
    ],
    [
        'G3 moved beside floating G2 and G2 hidden',
        ({ api, panel2, panel3 }) => {
            api.addFloatingGroup(panel2.group);
            panel3.group.api.moveTo({ group: panel2.group, position: 'right' });
            panel2.group.api.setVisible(false);
        },
    ],
];

describe('a floating window whose anchor is reassigned', () => {
    test.each(
        reassignments
    )('%s: a drag reports the live anchor and no box of its own window', (_, reassign) => {
        const transform = jest.fn();
        const s = setup({ transformFloatingGroupDrag: transform });
        const { dockview, panel3, started, ended, cleanup } = s;
        reassign(s);
        const window = dockview.getFloatingWindowForGroup(panel3.group)!;
        expect(window.group).toBe(panel3.group);

        drag(window.overlay.element.querySelector('.dv-floating-titlebar')!);

        expect(transform).toHaveBeenCalled();
        for (const [context] of transform.mock.calls) {
            expect(context.group).toBe(panel3.group);
            expect(context.others).toEqual([]);
        }
        expect(started).toEqual([panel3.group]);
        expect(ended).toEqual([panel3.group]);
        cleanup();
    });

    test.each(
        reassignments
    )('%s: with a tab-bar handle, the live anchor drags the window', (_, reassign) => {
        const s = setup({ floatingGroupDragHandle: 'tabbar' });
        const { dockview, panel2, panel3, started, cleanup } = s;
        reassign(s);
        const window = dockview.getFloatingWindowForGroup(panel3.group)!;
        expect(window.group).toBe(panel3.group);

        drag(panel2.group.element.querySelector('.dv-void-container')!);
        expect(started).toEqual([]);

        drag(panel3.group.element.querySelector('.dv-void-container')!);
        expect(started).toEqual([panel3.group]);
        cleanup();
    });
});

describe('a floating window whose first anchor has left it', () => {
    test.each([
        [
            'floated in a window of its own',
            ({ api, panel2 }: Setup) => api.addFloatingGroup(panel2.group),
        ],
        [
            'popped out',
            async ({ api, panel2 }: Setup) => {
                window.open = () => setupMockWindow();
                await api.addPopoutGroup(panel2.group);
            },
        ],
    ])('%s, closing the window leaves that group where it is', async (_, leave) => {
        const s = setup();
        const { api, panel2, panel3, cleanup } = s;
        api.addFloatingGroup(panel2.group);
        const g2 = panel2.group;
        panel3.group.api.moveTo({ group: g2, position: 'right' });
        await leave(s);
        const type = g2.api.location.type;
        expect(type).not.toBe('grid');

        api.removeGroup(panel3.group);

        expect(g2.api.location.type).toBe(type);
        cleanup();
    });
});
