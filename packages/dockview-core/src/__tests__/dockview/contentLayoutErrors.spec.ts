import { DockviewComponent } from '../../dockview/dockviewComponent';

/** Dockview lays content out part way through its own changes. */
describe('content whose layout() throws', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;
    let isBroken: boolean;
    let logged: jest.SpyInstance;
    const error = new Error('broken');

    const add = (id: string, options: object = {}) =>
        dockview.api.addPanel({ id, component: 'default', ...options });

    beforeEach(() => {
        isBroken = false;
        logged = jest.spyOn(console, 'error').mockImplementation(() => {});
        container = document.createElement('div');
        document.body.append(container);
        dockview = new DockviewComponent(container, {
            createComponent: () => ({
                element: document.createElement('div'),
                init: () => {},
                layout: () => {
                    if (isBroken) {
                        throw error;
                    }
                },
            }),
        });
        dockview.layout(1000, 600);
        add('a');
        add('b', { position: { direction: 'right' } });
        add('c', { position: { referencePanel: 'b' } });
        isBroken = true;
    });

    afterEach(() => {
        logged.mockRestore();
        dockview.dispose();
        container.remove();
    });

    const CHANGES: Record<string, [() => void, string[][]]> = {
        'adding a panel': [
            () => add('d', { position: { direction: 'below' } }),
            [['a'], ['b', 'c'], ['d']],
        ],
        'splitting a group': [
            () => {
                const c = dockview.api.getPanel('c')!;
                c.api.moveTo({ group: c.group, position: 'right' });
            },
            [['a'], ['b'], ['c']],
        ],
        'moving a panel': [
            () =>
                dockview.api.getPanel('c')!.api.moveTo({
                    group: dockview.api.getPanel('a')!.group,
                }),
            [['a', 'c'], ['b']],
        ],
        'removing a group': [
            () => dockview.api.getPanel('b')!.group.api.close(),
            [['a']],
        ],
        clearing: [() => dockview.api.clear(), []],
        'loading a layout': [
            () => dockview.api.fromJSON(dockview.toJSON()),
            [['a'], ['b', 'c']],
        ],
    };

    test.each(Object.keys(CHANGES))('does not stop %s', (name) => {
        const [change, expected] = CHANGES[name];

        change();

        expect(
            dockview.groups.map(({ panels }) => panels.map(({ id }) => id))
        ).toEqual(expected);
        expect(Object.keys(dockview.toJSON().panels)).toHaveLength(
            expected.flat().length
        );
    });

    test('is reported', () => {
        dockview.layout(800, 600);

        expect(logged).toHaveBeenCalledWith(
            expect.stringMatching(/^dockview: .*a/),
            error
        );
    });
});
