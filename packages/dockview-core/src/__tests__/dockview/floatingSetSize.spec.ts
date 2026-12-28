import { DockviewApi } from '../../api/component.api';
import { DockviewComponent } from '../../dockview/dockviewComponent';

/**
 * `setSize` in a floating window gives the group the size asked for. On an axis
 * that other groups share, they make room. On one the group fills alone, the
 * window changes size.
 */
describe('setSize on the first group of a floating window', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;
    let api: DockviewApi;

    const add = (id: string, options: object = {}) =>
        api.addPanel({ id, component: 'default', ...options });
    const beside = (id: string, direction: 'right' | 'below') =>
        add(id, { position: { referencePanel: 'a', direction } });

    const LAYOUTS: Record<
        string,
        { build: () => void; options?: object; shares: string[] }
    > = {
        'on its own': { build: () => {}, shares: [] },
        'on its own with a maximum size': {
            build: () => {},
            options: { maximumWidth: 350, maximumHeight: 350 },
            shares: [],
        },
        'beside another': {
            build: () => beside('b', 'right'),
            shares: ['width'],
        },
        'above another': {
            build: () => beside('b', 'below'),
            shares: ['height'],
        },
        'beside one and above one': {
            build: () => {
                beside('b', 'right');
                beside('c', 'below');
            },
            shares: ['width', 'height'],
        },
        'beside a hidden one': {
            build: () => beside('b', 'right').api.group.api.setVisible(false),
            shares: [],
        },
    };

    beforeEach(() => {
        container = document.createElement('div');
        document.body.append(container);
        dockview = new DockviewComponent(container, {
            createComponent: () => ({
                element: document.createElement('div'),
                init: () => {},
            }),
        });
        dockview.layout(1000, 800);
        api = dockview.api;
    });

    afterEach(() => {
        dockview.dispose();
        container.remove();
    });

    test.each(
        Object.keys(LAYOUTS).flatMap((layout) =>
            (['width', 'height'] as const).map(
                (axis) => [layout, axis] as const
            )
        )
    )('%s: %s', (layout, axis) => {
        const { build, options, shares } = LAYOUTS[layout];
        add('a', { floating: { width: 600, height: 500 }, ...options });
        const { gridview, overlay } = dockview.floatingGroups[0];
        // what the ResizeObserver does in a browser
        const resize = () => {
            const { style } = overlay.element;
            gridview.layout(parseInt(style.width), parseInt(style.height));
        };
        resize();
        build();

        const { group } = api.getPanel('a')!;
        group.api.setSize({ [axis]: 240 });
        resize();

        expect(Math.round(group.api[axis])).toBe(240);
        expect(overlay.element.style[axis]).toBe(
            shares.includes(axis)
                ? { width: '600px', height: '500px' }[axis]
                : '240px'
        );
    });
});
