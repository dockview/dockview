import { DockviewComponent } from '../../dockview/dockviewComponent';
import type { DockviewGroupPanel } from '../../dockview/dockviewGroupPanel';
import { LayoutPriority } from '../../splitview/splitview';

function create(gap = 0): DockviewComponent {
    return new DockviewComponent(document.createElement('div'), {
        createComponent: () => ({
            element: document.createElement('div'),
            init: () => {},
        }),
        theme: { name: 'test', className: 'test', gap },
    });
}

const widths = (...groups: DockviewGroupPanel[]) =>
    groups.map((group) => group.api.width);

/** left | main | right, with bottom under main; main fills */
function ideLayout(gap = 0) {
    const dockview = create(gap);
    dockview.layout(1000 + 2 * gap, 600 + gap);

    const add = (id: string, position?: object) =>
        dockview.addPanel({ id, component: 'default', position }).group;

    const main = add('main');
    main.api.priority = LayoutPriority.Fill;
    const left = add('left', { direction: 'left' });
    const right = add('right', { direction: 'right' });
    const bottom = add('bottom', {
        referenceGroup: main,
        direction: 'below',
    });

    left.api.setSize({ width: 200 });
    right.api.setSize({ width: 250 });
    bottom.api.setSize({ height: 150 });

    return { dockview, main, left, right, bottom };
}

describe('dockview LayoutPriority.Fill', () => {
    describe.each([0, 10])('gap %i', (gap) => {
        test('a nested fill group takes container size changes on both axes', () => {
            const { dockview, main, left, right, bottom } = ideLayout(gap);
            expect(widths(left, main, right)).toEqual([200, 550, 250]);

            dockview.layout(1400 + 2 * gap, 900 + gap);
            expect(widths(left, main, right)).toEqual([200, 950, 250]);
            expect(main.api.height).toBe(750);
            expect(bottom.api.height).toBe(150);

            dockview.layout(300, 200);
            dockview.layout(1000 + 2 * gap, 600 + gap);
            expect(widths(left, main, right)).toEqual([200, 550, 250]);
            expect(bottom.api.height).toBe(150);
        });

        test('takes the space of a hidden group and gives it back', () => {
            const { dockview, main, left, right } = ideLayout(gap);

            left.api.setVisible(false);
            expect(widths(main, right)).toEqual([750 + gap, 250]);

            dockview.layout(1200 + 2 * gap, 600 + gap);
            left.api.setVisible(true);
            expect(widths(left, main, right)).toEqual([200, 750, 250]);
        });

        test('takes the space of a removed group', () => {
            const { dockview, main, left, right } = ideLayout(gap);

            dockview.removeGroup(right);

            expect(widths(left, main)).toEqual([200, 800 + gap]);
        });

        test('gives a group added beside another its space', () => {
            const { dockview, left, right } = ideLayout(gap);

            dockview.addPanel({
                id: 'extra',
                component: 'default',
                position: { direction: 'right' },
            });

            expect(widths(left, right)).toEqual([200, 250]);
        });

        test('sizes survive maximizing a group', () => {
            const { dockview, main, left, right, bottom } = ideLayout(gap);

            left.api.maximize();
            left.api.exitMaximized();
            main.api.maximize();
            main.api.exitMaximized();

            expect(widths(left, main, right)).toEqual([200, 550, 250]);
            expect(bottom.api.height).toBe(150);
            dockview.dispose();
        });

        test('is saved and restored with the sizes', () => {
            const { dockview, main } = ideLayout(gap);
            const state = JSON.parse(JSON.stringify(dockview.toJSON()));

            const restored = create(gap);
            restored.layout(1500 + 2 * gap, 600 + gap);
            restored.fromJSON(state);

            const group = (id: string) => restored.getGroupPanel(id)!.group;
            expect(group('main').api.priority).toBe(LayoutPriority.Fill);
            expect(group('left').api.priority).toBeUndefined();
            expect(group('left').api.width).toBeCloseTo(200);
            expect(group('main').api.width).toBeCloseTo(1050);
            expect(group('right').api.width).toBeCloseTo(250);
            expect(main.api.width).toBe(550);
        });
    });

    test('is accepted by addGroup', () => {
        const dockview = create();
        dockview.layout(1000, 600);

        const group = dockview.addGroup({
            direction: 'right',
            priority: LayoutPriority.Fill,
        });

        expect(group.api.priority).toBe(LayoutPriority.Fill);
    });

    test('a layout without a priority does not serialize one', () => {
        const dockview = create();
        dockview.layout(1000, 600);
        dockview.addPanel({ id: 'a', component: 'default' });

        expect(JSON.stringify(dockview.toJSON())).not.toContain('priority');
    });

    test('taking the priority away shares the space from the current sizes', () => {
        const { dockview, main, left, right } = ideLayout();
        dockview.layout(2000, 600);

        main.api.priority = undefined;
        expect(widths(left, main, right)).toEqual([200, 1550, 250]);

        dockview.layout(1000, 600);
        expect(widths(left, main, right)).toEqual([100, 775, 125]);
    });

    test('setting the priority keeps the current sizes', () => {
        const dockview = create();
        dockview.layout(600, 600);
        const [a, b, c] = ['a', 'b', 'c'].map(
            (id) =>
                dockview.addPanel({
                    id,
                    component: 'default',
                    position: { direction: 'right' },
                }).group
        );
        dockview.layout(900, 600);

        b.api.priority = LayoutPriority.Fill;
        expect(widths(a, b, c)).toEqual([300, 300, 300]);

        dockview.layout(1200, 600);
        expect(widths(a, b, c)).toEqual([300, 600, 300]);
    });
});
