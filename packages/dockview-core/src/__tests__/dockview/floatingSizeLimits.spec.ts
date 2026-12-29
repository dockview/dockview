import { fireEvent } from '@testing-library/dom';
import { DockviewApi } from '../../api/component.api';
import { DockviewComponent } from '../../dockview/dockviewComponent';

const WIDTH = 1000;
const HEIGHT = 800;
const TITLE_BAR = 20;

/**
 * A floating window keeps to the minimum and maximum sizes of the groups in it,
 * however it is resized and however the limits come to change.
 */
describe('floating windows and the limits of their groups', () => {
    let dockview: DockviewComponent;
    let api: DockviewApi;

    const windowOf = (element: Element) =>
        element.closest<HTMLElement>('.dv-resize-container');

    /** Where a window's styles put it: jsdom has no layout of its own. */
    const rectOf = ({ style }: HTMLElement) => {
        const px = (value: string) => Number.parseFloat(value);
        const [width, height] = [px(style.width), px(style.height)];
        const left = px(style.left);
        const top = px(style.top);
        return new DOMRect(
            Number.isNaN(left) ? WIDTH - px(style.right) - width : left,
            Number.isNaN(top) ? HEIGHT - px(style.bottom) - height : top,
            width,
            height
        );
    };

    beforeEach(() => {
        jest.spyOn(
            Element.prototype,
            'getBoundingClientRect'
        ).mockImplementation(function (this: Element) {
            return this.classList.contains('dv-resize-container')
                ? rectOf(this as HTMLElement)
                : new DOMRect(0, 0, WIDTH, HEIGHT);
        });
        jest.spyOn(
            HTMLElement.prototype,
            'offsetHeight',
            'get'
        ).mockImplementation(function (this: HTMLElement) {
            return this.classList.contains('dv-floating-titlebar')
                ? TITLE_BAR
                : 0;
        });
        const content = (element: Element, axis: 'width' | 'height') => {
            const window = windowOf(element);
            const titled = window?.querySelector('.dv-floating-titlebar');
            return window
                ? rectOf(window)[axis] -
                      (axis === 'height' && titled ? TITLE_BAR : 0)
                : 0;
        };
        jest.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(
            function (this: Element) {
                return content(this, 'width');
            }
        );
        jest.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(
            function (this: Element) {
                return content(this, 'height');
            }
        );
        create();
    });

    afterEach(() => {
        dockview.dispose();
        document.body.replaceChildren();
        jest.restoreAllMocks();
    });

    const create = (options: object = {}) => {
        dockview?.dispose();
        const container = document.createElement('div');
        document.body.replaceChildren(container);
        dockview = new DockviewComponent(container, {
            createComponent: () => ({
                element: document.createElement('div'),
                init: () => {},
            }),
            floatingGroupDragHandle: 'tabbar',
            ...options,
        });
        dockview.layout(WIDTH, HEIGHT);
        api = dockview.api;
    };

    const float = (
        options: object = {},
        { width = 300, height = 300 }: { width?: number; height?: number } = {}
    ) =>
        api.addPanel({
            id: 'a',
            component: 'default',
            floating: { position: { left: 200, top: 200 }, width, height },
            ...options,
        });

    const add = (id: string, options: object) =>
        api.addPanel({ id, component: 'default', ...options });

    const size = () => {
        const { width, height } = rectOf(
            dockview.floatingGroups[0].overlay.element
        );
        return [width, height];
    };

    /** Drags a handle of the window by `x` and `y`, from the edge it is on. */
    const drag = (handle: string, x: number, y: number) => {
        const { element } = dockview.floatingGroups[0].overlay;
        const rect = rectOf(element);
        const from = {
            clientX: handle.includes('right') ? rect.right : rect.left,
            clientY: handle.includes('bottom') ? rect.bottom : rect.top,
        };
        const move = (clientX: number, clientY: number) =>
            fireEvent(
                window,
                new MouseEvent('pointermove', { clientX, clientY })
            );
        fireEvent.pointerDown(
            element.querySelector(`.dv-resize-handle-${handle}`)!
        );
        move(from.clientX, from.clientY);
        move(from.clientX + x, from.clientY + y);
        fireEvent.pointerUp(window);
    };

    /** Collects each `onDidLayoutChange` with the size of the window then. */
    const listen = () => {
        const heard: { geometry: boolean; size: number[] }[] = [];
        api.onDidLayoutChange(({ reasons }) =>
            heard.push({ geometry: reasons.has('geometry'), size: size() })
        );
        return heard;
    };

    const LIMITS = {
        minimumWidth: 250,
        maximumWidth: 350,
        minimumHeight: 260,
        maximumHeight: 360,
    };

    test('the window of a panel with equal limits cannot be resized', () => {
        float(
            {
                minimumWidth: 460,
                maximumWidth: 460,
                minimumHeight: 560,
            },
            { width: 460, height: 560 }
        );

        drag('right', 100, 0);
        drag('right', -200, 0);
        drag('bottom', 0, -200);

        expect(size()).toEqual([460, 560]);
    });

    describe.each([
        ['top', 0, -1],
        ['bottom', 0, 1],
        ['left', -1, 0],
        ['right', 1, 0],
        ['topleft', -1, -1],
        ['topright', 1, -1],
        ['bottomleft', -1, 1],
        ['bottomright', 1, 1],
    ])('dragging the %s handle', (handle, x, y) => {
        // the edges a drag does not hold stay where they are
        const fixedEdges = () => {
            const rect = rectOf(dockview.floatingGroups[0].overlay.element);
            return [
                handle.includes('left') ? rect.right : rect.left,
                handle.includes('top') ? rect.bottom : rect.top,
            ];
        };

        test.each([
            ['out', 1, 350, 360],
            ['in', -1, 250, 260],
        ])('%s stops at the limits', (_, sign, width, height) => {
            float(LIMITS);
            const edges = fixedEdges();

            drag(handle, sign * x * 180, sign * y * 180);

            expect(size()).toEqual([x ? width : 300, y ? height : 300]);
            // an edge handle leaves the other axis, and its edges, alone
            expect(fixedEdges()).toEqual(edges);
        });

        test('goes past the default minimum of a group with no limits', () => {
            float();

            drag(handle, x * -290, y * -290);

            expect(size()).toEqual([x ? 20 : 300, y ? 20 : 300]);
        });
    });

    test('a minimum wins over a smaller maximum', () => {
        float({ minimumWidth: 400, maximumWidth: 200 });
        expect(size()).toEqual([400, 300]);
    });

    test('a minimum larger than the dock keeps the window at the minimum', () => {
        create({
            floatingGroupDragHandle: 'tabbar',
            floatingGroupBounds: 'boundedWithinViewport',
        });
        float({ minimumWidth: WIDTH + 200 });

        drag('right', -500, 0);

        // too large to fit, so it covers the dock from one edge or the other
        const { left, right, width } = rectOf(
            dockview.floatingGroups[0].overlay.element
        );
        expect(width).toBe(WIDTH + 200);
        expect(left <= 0 && right >= WIDTH).toBe(true);
    });

    test('a minimum of 100 is enforced, though it is also the default', () => {
        float({ minimumWidth: 100 });
        drag('bottomright', -290, -290);
        expect(size()).toEqual([100, 20]);
    });

    test('the limits are of the group, so the title bar comes on top', () => {
        create({ floatingGroupDragHandle: 'titlebar' });
        const { group } = float(LIMITS);

        drag('bottomright', 200, 200);
        expect(size()).toEqual([350, 360 + TITLE_BAR]);
        expect(group.api.height).toBe(360);

        drag('bottomright', -200, -200);
        expect(size()).toEqual([250, 260 + TITLE_BAR]);
        expect(group.api.height).toBe(260);

        api.updateOptions({ floatingGroupDragHandle: 'tabbar' });
        drag('bottomright', -200, -200);
        expect(size()).toEqual([250, 260]);

        api.updateOptions({ floatingGroupDragHandle: 'titlebar' });
        expect(size()).toEqual([250, 260 + TITLE_BAR]);
    });

    /** Each opens a window at the most its group allows, with a title bar. */
    const OPENS: Record<string, () => void> = {
        'addFloatingGroup()': () => {
            const panel = add('a', { maximumHeight: 300 });
            add('b', { position: { direction: 'right' } });
            api.addFloatingGroup(panel, {
                width: 300,
                height: 300 + TITLE_BAR,
            });
        },
        'addFloatingGroup() with a group': () => {
            const { group } = add('a', {});
            group.api.setConstraints({ maximumHeight: 300 });
            add('b', { position: { direction: 'right' } });
            api.addFloatingGroup(group, {
                width: 300,
                height: 300 + TITLE_BAR,
            });
        },
        'fromJSON()': () => {
            float({ maximumHeight: 300 }, { height: 300 + TITLE_BAR });
            api.fromJSON(api.toJSON());
        },
        'fromJSON() with the panels there are': () => {
            float({ maximumHeight: 300 }, { height: 300 + TITLE_BAR });
            api.fromJSON(api.toJSON(), { reuseExistingPanels: true });
        },
        'fromJSON() with several groups': () => {
            float({ maximumHeight: 300 }, { height: 300 + TITLE_BAR });
            add('b', { position: { referencePanel: 'a', direction: 'right' } });
            api.fromJSON(api.toJSON());
        },
    };

    test.each(Object.keys(OPENS))('%s leaves room for the title bar', (way) => {
        create({ floatingGroupDragHandle: 'titlebar' });
        OPENS[way]();
        expect(size()).toEqual([300, 300 + TITLE_BAR]);
        expect(api.getPanel('a')!.group.api.height).toBe(300);
    });

    describe.each([
        ['width', 'minimumWidth', [100, 60]],
        ['height', 'minimumHeight', [60, 100]],
    ] as const)('a minimum %s of 100, the same as the default', (_, axis, expected) => {
        const small = { width: 60, height: 60 };

        test('is held as the window opens', () => {
            float({ [axis]: 100 }, small);
            expect(size()).toEqual(expected);
        });

        test('is held when set on the group', () => {
            float({}, small).group.api.setConstraints({ [axis]: 100 });
            expect(size()).toEqual(expected);
        });

        test('is held as its panel becomes active', async () => {
            float({}, small);
            const b = add('b', {
                [axis]: 100,
                inactive: true,
                position: { referencePanel: 'a' },
            });
            expect(size()).toEqual([60, 60]);
            await Promise.resolve();
            const heard = listen();

            b.api.setActive();
            await Promise.resolve();

            expect(size()).toEqual(expected);
            expect(heard).toEqual([{ geometry: true, size: expected }]);
        });
    });

    /** Each takes a window of 300 by 300 to one of 400 wide. */
    const GROWS: Record<string, () => void> = {
        'opening a panel with a minimum': () => {
            float({ minimumWidth: 400 });
        },
        'floating a panel with a minimum': () => {
            add('other', {});
            const panel = add('a', {
                minimumWidth: 400,
                position: { direction: 'right' },
            });
            api.addFloatingGroup(panel, { width: 300, height: 300 });
        },
        'setting the minimum of the group': () => {
            float().group.api.setConstraints({ minimumWidth: 400 });
        },
        'setting the minimum of a group other than the anchor': () => {
            float();
            add('b', {
                position: { referencePanel: 'a', direction: 'below' },
            }).group.api.setConstraints({ minimumWidth: 400 });
        },
        'switching to a panel with a minimum': () => {
            float();
            const b = add('b', {
                minimumWidth: 400,
                inactive: true,
                position: { referencePanel: 'a' },
            });
            expect(size()).toEqual([300, 300]);
            b.api.setActive();
        },
        'closing the panel in front of one with a minimum': () => {
            float({ minimumWidth: 400 });
            const b = add('b', { position: { referencePanel: 'a' } });
            dockview.floatingGroups[0].position({ width: 300 });
            expect(size()).toEqual([300, 300]);
            b.api.close();
        },
        'adding a group beside one with a minimum': () => {
            float({ minimumWidth: 300 });
            add('b', { position: { referencePanel: 'a', direction: 'right' } });
        },
        'moving a group beside one with a minimum': () => {
            float({ minimumWidth: 300 });
            const { group } = add('b', { position: { direction: 'right' } });
            group.api.moveTo({
                group: api.getPanel('a')!.group,
                position: 'right',
            });
        },
        'showing a group with a minimum': () => {
            float();
            const { group } = add('b', {
                minimumWidth: 400,
                position: { referencePanel: 'a', direction: 'below' },
            });
            group.api.setVisible(false);
            dockview.floatingGroups[0].position({ width: 300 });
            expect(size()).toEqual([300, 300]);
            group.api.setVisible(true);
        },
        'loading a layout saved below the minimum': () => {
            float({ minimumWidth: 400 });
            const layout = api.toJSON();
            layout.floatingGroups![0].position.width = 300;
            api.fromJSON(layout);
        },
        'position()': () => {
            float({ minimumWidth: 400 });
            dockview.floatingGroups[0].position({ width: 300 });
        },
        'setSize()': () => {
            float({ minimumWidth: 400 }).group.api.setSize({ width: 300 });
        },
    };

    test.each(Object.keys(GROWS))('%s holds the minimum', (way) => {
        GROWS[way]();
        expect(size()).toEqual([400, 300]);
        const { gridview } = dockview.floatingGroups[0];
        expect([gridview.width, gridview.height]).toEqual([400, 300]);
    });

    /** Each takes a window of 300 by 300 to one of 200 wide. */
    const SHRINKS: Record<string, () => void> = {
        'opening a panel with a maximum': () => {
            float({ maximumWidth: 200 });
        },
        'setting the maximum of the group': () => {
            float().group.api.setConstraints({ maximumWidth: 200 });
        },
        'switching to a panel with a maximum': () => {
            float();
            add('b', {
                maximumWidth: 200,
                inactive: true,
                position: { referencePanel: 'a' },
            }).api.setActive();
        },
        'adding a group with a maximum below another': () => {
            float();
            add('b', {
                maximumWidth: 200,
                position: { referencePanel: 'a', direction: 'below' },
            });
        },
        'removing the group beside one with a maximum': () => {
            float({ maximumWidth: 200 });
            const b = add('b', {
                position: { referencePanel: 'a', direction: 'right' },
            });
            dockview.floatingGroups[0].position({ width: 300 });
            expect(size()).toEqual([300, 300]);
            b.api.close();
        },
        'hiding the group beside one with a maximum': () => {
            float({ maximumWidth: 200 });
            const b = add('b', {
                position: { referencePanel: 'a', direction: 'right' },
            });
            dockview.floatingGroups[0].position({ width: 300 });
            b.group.api.setVisible(false);
        },
        'loading a layout saved above the maximum': () => {
            float({ maximumWidth: 200 });
            const layout = api.toJSON();
            layout.floatingGroups![0].position.width = 300;
            api.fromJSON(layout);
        },
        'position()': () => {
            float({ maximumWidth: 200 });
            dockview.floatingGroups[0].position({ width: 300 });
        },
        'setSize()': () => {
            float({ maximumWidth: 200 }).group.api.setSize({ width: 300 });
        },
    };

    test.each(Object.keys(SHRINKS))('%s holds the maximum', (way) => {
        SHRINKS[way]();
        expect(size()).toEqual([200, 300]);
        const { gridview } = dockview.floatingGroups[0];
        expect([gridview.width, gridview.height]).toEqual([200, 300]);
    });

    /**
     * Each rearranges a window of 600 by 300 where only the panel `a` has a
     * maximum. On the way `a` is alone in the window or in front, but not in
     * the end, so its maximum never applies.
     */
    const REARRANGES: Record<string, () => void> = {
        'moving the group beside it to its other side': () => {
            const b = add('b', {
                position: { referencePanel: 'a', direction: 'right' },
            });
            dockview.floatingGroups[0].position({ width: 600 });
            b.group.api.moveTo({
                group: api.getPanel('a')!.group,
                position: 'left',
            });
        },
        'moving the panel beside it to its other side': () => {
            const b = add('b', {
                position: { referencePanel: 'a', direction: 'right' },
            });
            dockview.floatingGroups[0].position({ width: 600 });
            b.api.moveTo({
                group: api.getPanel('a')!.group,
                position: 'left',
            });
        },
        'moving the panel beside it in front of it': () => {
            const b = add('b', {
                position: { referencePanel: 'a', direction: 'right' },
            });
            dockview.floatingGroups[0].position({ width: 600 });
            b.api.moveTo({ group: api.getPanel('a')!.group });
        },
        'splitting off the panel in front of it': () => {
            const b = add('b', { position: { referencePanel: 'a' } });
            dockview.floatingGroups[0].position({ width: 600 });
            b.api.moveTo({ group: b.group, position: 'right' });
        },
    };

    test.each(Object.keys(REARRANGES))('%s keeps the size', (way) => {
        float({ maximumWidth: 200 });
        REARRANGES[way]();
        expect(size()).toEqual([600, 300]);
    });

    test.each<[string, object, number[]]>([
        ['alone', { floating: true }, [460, 560]],
        [
            'with a position',
            { floating: { position: { left: 10, top: 10 } } },
            [460, 560],
        ],
        [
            'unless the window is given its own',
            { floating: { width: 400, height: 410 } },
            [400, 410],
        ],
        ['on the axis left out', { floating: { width: 400 } }, [400, 560]],
        [
            'within the limits',
            { floating: true, maximumWidth: 350 },
            [350, 560],
        ],
    ])('a window opens at the initial size of its panel %s', (_, options, expected) => {
        add('a', { initialWidth: 460, initialHeight: 560, ...options });
        expect(size()).toEqual(expected);
    });

    test('a hidden window keeps its size', () => {
        const { group } = float(LIMITS);
        group.api.setVisible(false);
        expect(size()).toEqual([300, 300]);
        group.api.setVisible(true);
        expect(size()).toEqual([300, 300]);
    });

    test('groups with no limits leave the window as small as it was made', () => {
        float({}, { width: 60, height: 50 });
        add('b', { position: { referencePanel: 'a', direction: 'right' } });
        dockview.layout(WIDTH, HEIGHT);
        expect(size()).toEqual([60, 50]);
    });

    test('a limit that changes the window is reported once it is applied', async () => {
        const { group } = float();
        await Promise.resolve();
        const heard = listen();

        group.api.setConstraints({ minimumWidth: 400 });
        await Promise.resolve();

        expect(heard).toEqual([{ geometry: true, size: [400, 300] }]);
    });

    describe.each([
        ['titlebar', 'tabbar', { maximumHeight: 300 }, 320, 300],
        ['tabbar', 'titlebar', { minimumHeight: 300 }, 300, 320],
    ])('changing the drag handle from %s to %s', (from, to, limits, height, fitted) => {
        test.each([
            ['is reported once when it resizes the window', limits, fitted],
            ['is not reported when it leaves the size as it was', {}, height],
        ])('%s', async (_, options, expected) => {
            create({ floatingGroupDragHandle: from });
            float(options, { height });
            await Promise.resolve();
            const heard = listen();

            api.updateOptions({
                floatingGroupDragHandle: to as 'titlebar' | 'tabbar',
            });
            await Promise.resolve();

            expect(size()).toEqual([300, expected]);
            expect(heard).toEqual(
                expected === height
                    ? []
                    : [{ geometry: true, size: [300, expected] }]
            );
        });
    });

    test('a window resized as the dock comes on screen is reported', async () => {
        const rect = Element.prototype.getBoundingClientRect as jest.Mock;
        const laidOut = rect.getMockImplementation();
        rect.mockImplementation(() => new DOMRect());
        float({ minimumWidth: 400 });
        await Promise.resolve();
        const heard = listen();

        rect.mockImplementation(laidOut);
        dockview.layout(WIDTH, HEIGHT);
        await Promise.resolve();

        expect(heard).toEqual([{ geometry: true, size: [400, 300] }]);
    });
});
