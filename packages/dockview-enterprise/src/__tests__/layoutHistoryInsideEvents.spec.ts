import { fromPartial } from '@total-typescript/shoehorn';
import { DockviewComponent, SerializedDockview } from 'dockview-core';
import { setupMockWindow } from '../../../dockview-core/src/__tests__/__mocks__/mockWindow';

/** Undo replaces the whole layout, so it can't run while that is changing. */
describe('undo and redo from inside the events of a change', () => {
    let container: HTMLElement;
    let dockview: DockviewComponent;
    let removed: string[];

    const add = (id: string, options: object = {}) =>
        dockview.api.addPanel({ id, component: 'default', ...options });
    const ids = () => dockview.api.panels.map(({ id }) => id).sort();
    const saved = (): SerializedDockview =>
        JSON.parse(JSON.stringify(dockview.toJSON()));
    /** Does `act` on the next event only. */
    const once = (
        event: (listener: () => void) => { dispose(): void },
        act: () => void
    ) => {
        const subscription = event(() => {
            subscription.dispose();
            act();
        });
    };

    beforeEach(() => {
        container = document.createElement('div');
        document.body.append(container);
        dockview = new DockviewComponent(container, {
            createComponent: () => ({
                element: document.createElement('div'),
                init: () => {},
            }),
            layoutHistory: {
                enabled: true,
                undoableProgrammaticMutations: true,
            },
        });
        dockview.layout(1000, 600);
        add('a');
        add('b', { position: { direction: 'right' } });
        add('c', { position: { direction: 'below' } });
        dockview.api.clearHistory();
        removed = [];
        dockview.api.onDidRemovePanel(({ id }) => removed.push(id));
    });

    afterEach(() => {
        dockview.dispose();
        container.remove();
    });

    test('undo waits, then undoes the change it was called in', () => {
        const before = saved();
        once(dockview.api.onDidRemovePanel, () => {
            dockview.api.undo();
            // the change carries on first
            expect(ids()).toEqual(['b', 'c']);
        });

        dockview.api.getPanel('a')!.api.close();

        expect(ids()).toEqual(['a', 'b', 'c']);
        expect(saved().grid).toEqual(before.grid);
        expect(dockview.api.canUndo).toBe(false);
        expect(dockview.api.canRedo).toBe(true);
        expect(removed).toEqual(['a']);
    });

    test('undo from an event of a move leaves one of each panel', () => {
        const before = saved();
        once(dockview.api.onDidMovePanel, () => dockview.api.undo());

        dockview.api.getPanel('a')!.api.moveTo({
            group: dockview.api.getPanel('b')!.group,
        });

        expect(ids()).toEqual(['a', 'b', 'c']);
        expect(saved().grid).toEqual(before.grid);
        expect(removed).toEqual([]);
    });

    test('undo from an event of an undo is a second undo', () => {
        const before = saved();
        dockview.api.getPanel('a')!.api.close();
        dockview.api.getPanel('b')!.api.close();
        once(dockview.api.onDidAddPanel, () => dockview.api.undo());

        dockview.api.undo();

        expect(saved().grid).toEqual(before.grid);
        expect(dockview.api.canUndo).toBe(false);
    });

    test('redo from an event of an undo runs once the undo is done', () => {
        dockview.api.getPanel('a')!.api.close();
        const after = saved();
        once(dockview.api.onDidAddPanel, () => dockview.api.redo());

        dockview.api.undo();

        expect(saved().grid).toEqual(after.grid);
        expect(dockview.api.canRedo).toBe(false);
        expect(dockview.api.canUndo).toBe(true);
    });

    test('a dock disposed by the same change does not run it', () => {
        once(dockview.api.onDidRemovePanel, () => dockview.api.undo());
        dockview.api.onDidMutateLayout(() => dockview.dispose());

        expect(() => dockview.api.getPanel('a')!.api.close()).not.toThrow();
    });

    test('moving a group to a side of the layout is one step', () => {
        const before = saved();
        const group = dockview.api.getPanel('a')!.group;

        group.api.moveTo({ position: 'bottom' });
        dockview.api.undo();

        expect(saved().grid).toEqual(before.grid);
        expect(dockview.api.canUndo).toBe(false);
    });

    test('others hear of the change before the undo that waited for it', () => {
        const heard: string[] = [];
        dockview.api.onWillMutateLayout(({ kind }) =>
            heard.push(`will ${kind}`)
        );
        dockview.api.onDidMutateLayout(({ kind }) =>
            heard.push(`did ${kind} ${ids().join('')}`)
        );
        once(dockview.api.onDidRemovePanel, () => dockview.api.undo());

        dockview.api.getPanel('a')!.api.close();

        expect(heard).toEqual([
            'will remove',
            'did remove bc',
            'will load',
            'did load abc',
        ]);
    });

    describe('as a popout window goes away', () => {
        beforeEach(() => {
            window.open = () =>
                fromPartial<Window>({ ...setupMockWindow(), focus: () => {} });
        });

        const location = () => dockview.api.getPanel('d')?.api.location.type;

        test('undoing a popout keeps its panel, though a listener closes those of a removed window', async () => {
            add('d', { position: { direction: 'right' } });
            await dockview.api.addPopoutGroup(dockview.api.getPanel('d')!);
            once(dockview.api.onDidRemovePopoutGroup, () =>
                dockview.api.getPanel('d')?.api.close()
            );

            dockview.api.undo();

            expect(location()).toBe('grid');
        });

        test("a listener's change is undone with the window it returned to floating from", async () => {
            add('d', { floating: { width: 300, height: 200 } });
            await dockview.api.addPopoutGroup(dockview.api.getPanel('d')!);
            once(dockview.api.onDidRemovePopoutGroup, () => add('extra'));

            dockview.api.getPopouts()[0].window.close();
            expect(ids()).toContain('extra');
            expect(location()).toBe('floating');

            dockview.api.undo();
            await dockview.popoutRestorationPromise;

            expect(ids()).toEqual(['a', 'b', 'c', 'd']);
            expect(location()).toBe('popout');
        });
    });
});
