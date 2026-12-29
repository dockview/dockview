import { fireEvent } from '@testing-library/dom';
import { DockviewComponent } from 'dockview-core';
import {
    layoutActions,
    mockPopoutWindows,
} from '../../../dockview-core/src/__tests__/__test_utils__/layoutActions';

/**
 * What an app does to sizes is not the user's to undo, so with the default
 * options it adds no step and leaves redo as it was. A sash drag is.
 */
describe.each(['floating', 'popout', 'edge'])('resizing in %s', (location) => {
    let dockview: DockviewComponent;
    let actions: ReturnType<typeof layoutActions>;

    beforeEach(async () => {
        mockPopoutWindows();
        const container = document.createElement('div');
        document.body.append(container);
        dockview = new DockviewComponent(container, {
            createComponent: () => ({
                element: document.createElement('div'),
                init: () => {},
            }),
            layoutHistory: { enabled: true, coalesceMs: 0 },
        });
        dockview.layout(1000, 600);
        actions = layoutActions(dockview);
        await actions.setup(location, 'a sash drag');
        for (const [id, minimumWidth] of [
            ['narrow', 120],
            ['wide', 300],
        ] as const) {
            dockview.addPanel({
                id,
                component: 'default',
                minimumWidth,
                position: { referencePanel: 'a' },
            });
        }
        await actions.settle();
        dockview.clearHistory();
        // something to redo
        dockview.addPanel({
            id: 'c',
            component: 'default',
            position: { referencePanel: 'b' },
        });
        await actions.settle();
        dockview.undo();
        await dockview.popoutRestorationPromise;
        await actions.settle();
        expect([dockview.canUndo, dockview.canRedo]).toEqual([false, true]);
    });

    afterEach(() => {
        dockview.dispose();
        document.body.replaceChildren();
    });

    test('setSize adds no step', async () => {
        actions.ACTIONS['setSize on the first group']();
        await actions.settle();
        expect([dockview.canUndo, dockview.canRedo]).toEqual([false, true]);
    });

    test('switching to a tab with other size limits adds no step', async () => {
        dockview.getGroupPanel('narrow')!.api.setActive();
        await actions.settle();
        expect([dockview.canUndo, dockview.canRedo]).toEqual([false, true]);
    });

    test('a sash drag does', async () => {
        actions.ACTIONS['a sash drag']();
        await actions.settle();
        expect([dockview.canUndo, dockview.canRedo]).toEqual([true, false]);
    });

    test('undoing that drag keeps the size the app set', async () => {
        const sizes = () => JSON.stringify(dockview.toJSON());
        actions.ACTIONS['setSize on the first group']();
        await actions.settle();
        const set = sizes();
        actions.ACTIONS['a sash drag']();
        await actions.settle();
        expect(sizes()).not.toBe(set);
        dockview.undo();
        await dockview.popoutRestorationPromise;
        await actions.settle();
        expect(JSON.parse(sizes())).toEqual(JSON.parse(set));
    });
});

describe('resizing a floating window', () => {
    let dockview: DockviewComponent;
    const size = { width: 300, height: 200 };
    const saved = () => dockview.toJSON().floatingGroups![0].position;
    const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

    beforeEach(async () => {
        const container = document.createElement('div');
        document.body.append(container);
        dockview = new DockviewComponent(container, {
            createComponent: () => ({
                element: document.createElement('div'),
                init: () => {},
            }),
            layoutHistory: { enabled: true, coalesceMs: 0 },
        });
        dockview.layout(1000, 600);
        const rectOf = (element: Element) => {
            const { style } = element as HTMLElement;
            return element.classList.contains('dv-resize-container')
                ? new DOMRect(
                      Number.parseFloat(style.left),
                      Number.parseFloat(style.top),
                      Number.parseFloat(style.width),
                      Number.parseFloat(style.height)
                  )
                : new DOMRect(0, 0, 1000, 600);
        };
        jest.spyOn(
            Element.prototype,
            'getBoundingClientRect'
        ).mockImplementation(function (this: Element) {
            return rectOf(this);
        });
        for (const axis of ['Width', 'Height'] as const) {
            jest.spyOn(
                Element.prototype,
                `client${axis}`,
                'get'
            ).mockImplementation(function (this: Element) {
                const window = this.closest('.dv-resize-container');
                return window
                    ? rectOf(window)[axis === 'Width' ? 'width' : 'height']
                    : 0;
            });
        }
        dockview.addPanel({ id: 'a', component: 'default', floating: size });
        dockview.addPanel({
            id: 'b',
            component: 'default',
            position: { referencePanel: 'a', direction: 'right' },
        });
        await settle();
        dockview.clearHistory();
    });

    afterEach(() => {
        dockview.dispose();
        jest.restoreAllMocks();
        document.body.replaceChildren();
    });

    test('by dragging its edge is one step', async () => {
        const handle = document.querySelector('.dv-resize-handle-right')!;
        const before = dockview.toJSON();
        fireEvent.pointerDown(handle, { clientX: 400 });
        fireEvent.pointerMove(window, { clientX: 400 });
        await settle();
        fireEvent.pointerMove(window, { clientX: 450 });
        await settle();
        fireEvent.pointerMove(window, { clientX: 500 });
        await settle();
        fireEvent.pointerUp(window);
        await settle();
        expect(saved().width).toBe(400);

        dockview.undo();
        await settle();
        expect(dockview.canUndo).toBe(false);
        expect(dockview.toJSON()).toEqual(before);
    });

    test('with position() is reported, and is not a step', async () => {
        const changed = jest.fn();
        dockview.onDidLayoutChange(() => changed(saved().width));
        dockview.floatingGroups[0].position({ width: 400 });
        await settle();
        expect(changed).toHaveBeenLastCalledWith(400);
        expect(dockview.canUndo).toBe(false);
    });
});
