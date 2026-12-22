import { DockviewComponent } from '../../dockview/dockviewComponent';
import type { IContentRenderer } from '../../dockview/types';

class TestPanel implements IContentRenderer {
    element = document.createElement('div');
    size: { width: number; height: number } | undefined;
    init(): void {
        // noop
    }
    layout(width: number, height: number): void {
        this.size = { width, height };
    }
    dispose(): void {
        // noop
    }
}

describe('setEdgeGroupPeekSize', () => {
    let renderers: Record<string, TestPanel>;
    let dockview: DockviewComponent;

    beforeEach(() => {
        renderers = {};
        dockview = new DockviewComponent(document.createElement('div'), {
            createComponent: (options) => {
                renderers[options.id] = new TestPanel();
                return renderers[options.id];
            },
        });
        dockview.layout(1000, 1000);
    });

    afterEach(() => dockview.dispose());

    test('an edge group lays its active panel out at the peek size until cleared', () => {
        dockview.addEdgeGroup('left', { id: 'left-group' });
        dockview.addPanel({
            id: 'p1',
            component: 'default',
            position: { referenceGroup: 'left-group' },
        });
        const group = dockview.getEdgeGroupPanel('left');
        if (!group) {
            throw new Error('no edge group');
        }
        const own = renderers.p1.size;

        dockview.setEdgeGroupPeekSize(group, { width: 300, height: 400 });
        expect(renderers.p1.size).toEqual({ width: 300, height: 400 });

        group.relayout();
        expect(renderers.p1.size).toEqual({ width: 300, height: 400 });

        dockview.setEdgeGroupPeekSize(group, undefined);
        expect(renderers.p1.size).toEqual(own);
    });

    test('setting the same peek size again does not lay the panel out again', () => {
        dockview.addEdgeGroup('left', { id: 'left-group' });
        dockview.addPanel({
            id: 'p1',
            component: 'default',
            position: { referenceGroup: 'left-group' },
        });
        const group = dockview.getEdgeGroupPanel('left');
        if (!group) {
            throw new Error('no edge group');
        }
        dockview.setEdgeGroupPeekSize(group, { width: 300, height: 400 });
        const layout = jest.spyOn(renderers.p1, 'layout');

        dockview.setEdgeGroupPeekSize(group, { width: 300, height: 400 });
        expect(layout).not.toHaveBeenCalled();
    });

    test('a grid group ignores the peek size', () => {
        const panel = dockview.addPanel({ id: 'p1', component: 'default' });
        const own = renderers.p1.size;

        dockview.setEdgeGroupPeekSize(panel.group, { width: 300, height: 400 });
        expect(renderers.p1.size).toEqual(own);
    });
});
