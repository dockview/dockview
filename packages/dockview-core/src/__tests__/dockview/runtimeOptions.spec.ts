import { DockviewApi } from '../../api/component.api';
import { DockviewComponent } from '../../dockview/dockviewComponent';
import { DockviewOptions } from '../../dockview/options';
import { GridviewComponent } from '../../gridview/gridviewComponent';
import { GridviewPanel } from '../../gridview/gridviewPanel';
import { Orientation } from '../../splitview/splitview';

describe('updateOptions on an open dock', () => {
    let dockview: DockviewComponent;
    let api: DockviewApi;

    const create = (options: DockviewOptions = {}) => {
        const container = document.createElement('div');
        document.body.replaceChildren(container);
        dockview = new DockviewComponent(container, {
            createComponent: () => ({
                element: document.createElement('div'),
                init: () => {},
            }),
            ...options,
        });
        dockview.layout(1000, 600);
        api = new DockviewApi(dockview);
    };

    const addFloating = (id: string, dragHandle?: 'titlebar' | 'tabbar') =>
        api.addPanel({
            id,
            component: 'default',
            floating: { width: 300, height: 200, dragHandle },
        });

    const windowOf = (id: string) =>
        dockview
            .getGroupPanel(id)!
            .group.element.closest<HTMLElement>('.dv-resize-container')!;

    const titleBarOf = (id: string) =>
        windowOf(id).querySelector<HTMLElement>('.dv-floating-titlebar');

    const tabBarOf = (id: string) =>
        dockview
            .getGroupPanel(id)!
            .group.element.querySelector<HTMLElement>('.dv-void-container')!;

    /** Whether pressing and moving on `handle` moves the window of `id`. */
    const moves = (id: string, handle: HTMLElement) => {
        const pointer = (type: string, clientX: number) =>
            new MouseEvent(type, { bubbles: true, clientX, clientY: 5 });
        handle.dispatchEvent(pointer('pointerdown', 5));
        window.dispatchEvent(pointer('pointermove', 5));
        window.dispatchEvent(pointer('pointermove', 50));
        const isMoving = windowOf(id).classList.contains(
            'dv-resize-container-dragging'
        );
        window.dispatchEvent(pointer('pointerup', 50));
        return isMoving;
    };

    afterEach(() => dockview.dispose());

    test('floatingGroupDragHandle changes what moves the window', () => {
        create();
        addFloating('a');
        const oldTitleBar = titleBarOf('a')!;
        expect(moves('a', oldTitleBar)).toBe(true);
        expect(moves('a', tabBarOf('a'))).toBe(false);

        dockview.updateOptions({ floatingGroupDragHandle: 'tabbar' });
        expect(titleBarOf('a')).toBeNull();
        expect(moves('a', tabBarOf('a'))).toBe(true);
        expect(moves('a', oldTitleBar)).toBe(false);

        dockview.updateOptions({ floatingGroupDragHandle: undefined });
        expect(moves('a', titleBarOf('a')!)).toBe(true);
        expect(moves('a', tabBarOf('a'))).toBe(false);
    });

    test('a window without a title bar is moved by its new anchor group', () => {
        create();
        const a = addFloating('a');
        api.addPanel({
            id: 'b',
            component: 'default',
            position: { referencePanel: 'a', direction: 'right' },
        });
        dockview.updateOptions({ floatingGroupDragHandle: 'tabbar' });

        a.api.close();

        expect(moves('b', tabBarOf('b'))).toBe(true);
    });

    test('a window with a drag handle of its own keeps it', () => {
        create();
        addFloating('title', 'titlebar');
        addFloating('tabs', 'tabbar');

        dockview.updateOptions({ floatingGroupDragHandle: 'tabbar' });
        expect(titleBarOf('title')).not.toBeNull();

        dockview.updateOptions({ floatingGroupDragHandle: 'titlebar' });
        expect(titleBarOf('tabs')).toBeNull();
    });

    test('dragging a title bar added later reports onWillDragGroup', () => {
        create({ floatingGroupDragHandle: 'tabbar' });
        addFloating('a');
        dockview.updateOptions({ floatingGroupDragHandle: 'titlebar' });
        const groups: string[] = [];
        api.onWillDragGroup((event) => groups.push(event.group.id));

        const event = new MouseEvent('dragstart', {
            bubbles: true,
            shiftKey: true,
        });
        titleBarOf('a')!.dispatchEvent(event);

        expect(groups).toEqual([dockview.getGroupPanel('a')!.group.id]);
    });

    test('scrollbars keeps the tabs scrolled where they were', () => {
        create();
        api.addPanel({ id: 'a', component: 'default' });
        const list = dockview.element.querySelector('.dv-tabs-container')!;

        for (const scrollbars of ['native', undefined] as const) {
            list.scrollLeft = 40;
            dockview.updateOptions({ scrollbars });
            expect(list.isConnected).toBe(true);
            expect(!!list.closest('.dv-scrollable')).toBe(!scrollbars);
            expect(list.scrollLeft).toBe(40);
        }
    });

    test('debug turned on later knows the panels and groups already open', () => {
        create();
        const a = api.addPanel({ id: 'a', component: 'default' });
        dockview.updateOptions({ debug: true });

        expect(() => a.api.close()).not.toThrow();
        expect(() =>
            api.addPanel({ id: 'b', component: 'default' })
        ).not.toThrow();
    });
});

test('gridview: hideBorders reaches open views', () => {
    const container = document.createElement('div');
    const gridview = new GridviewComponent(container, {
        orientation: Orientation.HORIZONTAL,
        proportionalLayout: true,
        createComponent: ({ id, name }) =>
            new (class extends GridviewPanel {
                getComponent() {
                    return { update: () => {}, dispose: () => {} };
                }
            })(id, name),
    });
    gridview.addPanel({ id: 'a', component: 'default' });
    gridview.addPanel({
        id: 'b',
        component: 'default',
        position: { referencePanel: 'a', direction: 'right' },
    });
    gridview.addPanel({
        id: 'c',
        component: 'default',
        position: { referencePanel: 'b', direction: 'below' },
    });
    const bordered = () =>
        container.querySelectorAll('.dv-separator-border').length;
    const all = bordered();
    expect(all).toBeGreaterThan(1);

    gridview.updateOptions({ hideBorders: true });
    expect(bordered()).toBe(0);

    gridview.updateOptions({ hideBorders: undefined });
    expect(bordered()).toBe(all);
    gridview.dispose();
});
