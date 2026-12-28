import { fireEvent } from '@testing-library/dom';
import { DockviewComponent } from '../../dockview/dockviewComponent';
import { DockviewApi } from '../../api/component.api';

/**
 * What a floating window saves as it changes is already laid out for its size,
 * whichever way it got it.
 */
describe('the sizes saved for a floating window', () => {
    let dockview: DockviewComponent;
    let api: DockviewApi;

    const sizeOf = (element: Element, axis: 'width' | 'height') => {
        const window = element.closest<HTMLElement>('.dv-resize-container');
        return window && !window.classList.contains('dv-hidden')
            ? Number.parseFloat(window.style[axis])
            : 0;
    };

    beforeEach(() => {
        // jsdom has no layout: a window's content is as large as the window
        jest.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(
            function (this: Element) {
                return sizeOf(this, 'width');
            }
        );
        jest.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(
            function (this: Element) {
                return sizeOf(this, 'height');
            }
        );
        const container = document.createElement('div');
        document.body.replaceChildren(container);
        dockview = new DockviewComponent(container, {
            createComponent: () => ({
                element: document.createElement('div'),
                init: () => {},
            }),
        });
        dockview.layout(1000, 800);
        api = new DockviewApi(dockview);
    });

    afterEach(() => {
        dockview.dispose();
        jest.restoreAllMocks();
    });

    const open = () => {
        const a = api.addPanel({
            id: 'a',
            component: 'default',
            floating: { width: 600, height: 400 },
        });
        api.addPanel({
            id: 'b',
            component: 'default',
            position: { referencePanel: 'a', direction: 'right' },
            initialWidth: 150,
        });
        return a;
    };

    const saved = () => {
        const { grid, position } = api.toJSON().floatingGroups![0];
        const groups = grid!.root.data as { size: number }[];
        return {
            window: [position.width, position.height],
            grid: [grid!.width, grid!.height],
            groups: groups.map(({ size }) => size),
        };
    };

    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

    test('when it opens', () => {
        open();
        expect(saved()).toEqual({
            window: [600, 400],
            grid: [600, 400],
            groups: [450, 150],
        });
    });

    test.each<[string, (window: HTMLElement) => void]>([
        [
            'position()',
            () => dockview.floatingGroups[0].position({ width: 800 }),
        ],
        [
            'dragging its edge',
            (window) => {
                jest.spyOn(window, 'getBoundingClientRect').mockImplementation(
                    () =>
                        new DOMRect(
                            0,
                            0,
                            Number.parseFloat(window.style.width),
                            Number.parseFloat(window.style.height)
                        )
                );
                jest.spyOn(
                    window.parentElement!,
                    'getBoundingClientRect'
                ).mockReturnValue(new DOMRect(0, 0, 1000, 800));
                const handle = window.querySelector('.dv-resize-handle-right')!;
                fireEvent.pointerDown(handle, { clientX: 600 });
                fireEvent.pointerMove(globalThis.window, { clientX: 600 });
                fireEvent.pointerMove(globalThis.window, { clientX: 800 });
                fireEvent.pointerUp(globalThis.window);
            },
        ],
    ])('when it is resized by %s', async (_, resize) => {
        const a = open();
        await settle();
        const heard: unknown[] = [];
        api.onDidLayoutChange(() => heard.push(saved()));

        resize(a.group.element.closest<HTMLElement>('.dv-resize-container')!);
        await settle();

        const { window, grid, groups } = saved();
        expect(window).toEqual([800, 400]);
        expect(grid).toEqual(window);
        expect(groups).toEqual([600, 200]);
        expect(heard.at(-1)).toEqual({ window, grid, groups });
    });

    test('when it is hidden', async () => {
        const a = open();
        const b = api.getPanel('b')!;
        const { grid } = saved();

        a.group.api.setVisible(false);
        b.group.api.setVisible(false);
        await settle();
        expect(saved().grid).toEqual(grid);
    });
});
