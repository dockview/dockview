import { fireEvent } from '@testing-library/dom';
import {
    createGridview,
    createPaneview,
    createSplitview,
} from '../api/entryPoints';
import { GridviewPanel } from '../gridview/gridviewPanel';
import { Orientation } from '../splitview/splitview';
import { SerializedSplitview } from '../splitview/splitviewComponent';
import { SplitviewPanel } from '../splitview/splitviewPanel';

const part = () => ({
    element: document.createElement('div'),
    init: () => {},
    update: () => {},
    dispose: () => {},
});

class TestSplitviewPanel extends SplitviewPanel {
    getComponent() {
        return part();
    }
}

class TestGridviewPanel extends GridviewPanel {
    getComponent() {
        return part();
    }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

const dragSash = (container: HTMLElement) => {
    const sash = container.querySelector('.dv-sash.dv-enabled')!;
    fireEvent.pointerDown(sash, { clientX: 300, clientY: 300 });
    fireEvent.pointerMove(document, { clientX: 340, clientY: 340 });
    fireEvent.pointerUp(document);
};

/** What every view can do. */
const common = (api: any, container: HTMLElement) => ({
    'adding a panel': () => api.addPanel({ id: 'c', component: 'x' }),
    'removing a panel': () => api.removePanel(api.getPanel('a')),
    'removing every panel': () => {
        api.removePanel(api.getPanel('a'));
        api.removePanel(api.getPanel('b'));
    },
    'hiding a panel': () => api.getPanel('a').api.setVisible(false),
    'showing a panel': () => api.getPanel('hidden').api.setVisible(true),
    'changing parameters': () =>
        api.getPanel('a').api.updateParameters({ x: 1 }),
    'updating parameters': () => api.getPanel('a').update({ params: { x: 1 } }),
    'dragging a sash': () => dragSash(container),
    clearing: () => api.clear(),
    'loading a layout': () => {
        const layout = JSON.parse(JSON.stringify(api.toJSON()));
        (layout.views ?? layout.grid.root.data).pop();
        api.fromJSON(layout);
    },
});

const VIEWS = {
    splitview: (container: HTMLElement) => {
        const api = createSplitview(container, {
            orientation: Orientation.HORIZONTAL,
            createComponent: ({ id, name }) => new TestSplitviewPanel(id, name),
        });
        return {
            api,
            actions: {
                ...common(api, container),
                'moving a panel': () => api.movePanel(0, 1),
                'resizing a panel': () =>
                    api.getPanel('a')!.api.setSize({ size: 130 }),
                'limiting a panel': () =>
                    api.getPanel('a')!.api.setConstraints({ maximumSize: 100 }),
                'activating a panel': () => api.getPanel('a')!.api.setActive(),
                'focusing a panel': () =>
                    fireEvent.focus(api.getPanel('a')!.element),
            },
        };
    },
    paneview: (container: HTMLElement) => {
        const api = createPaneview(container, { createComponent: part });
        return {
            api,
            actions: {
                ...common(api, container),
                'moving a panel': () => api.movePanel(0, 1),
                'resizing a panel': () =>
                    api.getPanel('a')!.api.setSize({ size: 130 }),
                'collapsing a panel': () =>
                    api.getPanel('a')!.api.setExpanded(false),
            },
        };
    },
    gridview: (container: HTMLElement) => {
        const api = createGridview(container, {
            orientation: Orientation.HORIZONTAL,
            createComponent: ({ id, name }) => new TestGridviewPanel(id, name),
        });
        return {
            api,
            actions: {
                ...common(api, container),
                'moving a panel': () =>
                    api.movePanel(api.getPanel('a')!, {
                        direction: 'below',
                        reference: 'b',
                    }),
                'resizing a panel': () =>
                    api.getPanel('a')!.api.setSize({ width: 130 }),
                'limiting a panel': () =>
                    api.getPanel('a')!.api.setConstraints({
                        maximumWidth: 100,
                    }),
                'activating a panel': () => api.getPanel('a')!.api.setActive(),
                'focusing a panel': () =>
                    fireEvent.focus(api.getPanel('a')!.element),
            },
        };
    },
};

type View = keyof typeof VIEWS;

const setup = async (view: View) => {
    const container = document.createElement('div');
    document.body.replaceChildren(container);
    const { api, actions } = VIEWS[view](container);
    api.layout(600, 600);
    for (const id of ['a', 'b', 'hidden']) {
        // only a pane has a title and can be expanded
        const options = { id, component: 'x', title: id, isExpanded: true };
        api.addPanel(options);
    }
    api.getPanel('hidden')!.api.setVisible(false);
    await settle();
    return { api, actions: actions as Record<string, () => void> };
};

const cells = (Object.keys(VIEWS) as View[]).flatMap((view) =>
    Object.keys(VIEWS[view](document.createElement('div')).actions).map(
        (action): [View, string] => [view, action]
    )
);

/**
 * An app saves the layout when `onDidLayoutChange` fires, so the last event
 * has to come with the change already in `toJSON()`.
 */
describe('every saved change fires onDidLayoutChange', () => {
    test.each(cells)('%s: %s', async (view, action) => {
        const { api, actions } = await setup(view);
        const before = JSON.stringify(api.toJSON());
        let saved = before;
        api.onDidLayoutChange(() => {
            saved = JSON.stringify(api.toJSON());
        });

        actions[action]();
        await settle();

        const after = JSON.stringify(api.toJSON());
        expect(after).not.toBe(before);
        expect(saved).toBe(after);
        api.dispose();
    });
});

test('a splitview reports one change for each operation, when it is done', async () => {
    const { api } = await setup('splitview');
    const heard: string[] = [];
    api.onDidLayoutChange((event) => {
        const { views, activeView } = api.toJSON() as SerializedSplitview;
        const ids = views.map(({ data }) => data.id);
        heard.push(`${[...event.reasons].sort()}: ${ids} ${activeView}`);
    });

    api.addPanel({ id: 'c', component: 'x' });
    api.removePanel(api.getPanel('c') as SplitviewPanel);
    api.clear();

    expect(heard).toEqual([
        'activePanel,structure: a,b,hidden,c c',
        'activePanel,structure: a,b,hidden hidden',
        'structure:  undefined',
    ]);
    api.dispose();
});

test('a splitview without panels saves no active one', async () => {
    const { api } = await setup('splitview');

    for (const panel of [...api.panels]) {
        api.removePanel(panel as SplitviewPanel);
    }

    const { activeView } = api.toJSON() as SerializedSplitview;
    expect(activeView).toBeUndefined();
    api.dispose();
});

describe('clearing reports every panel removed', () => {
    test.each(Object.keys(VIEWS) as View[])('%s', async (view) => {
        const { api } = await setup(view);
        const removed: string[] = [];
        const listener = ({ id }: { id: string }) => removed.push(id);
        if ('onDidRemoveView' in api) {
            (api.onDidRemoveView as (l: typeof listener) => void)(listener);
        } else {
            api.onDidRemovePanel(listener);
        }

        api.clear();

        expect(removed.sort()).toEqual(['a', 'b', 'hidden']);
        expect(api.panels).toHaveLength(0);
        api.dispose();
    });
});

test('one panel of a splitview is active, also while it is hidden', async () => {
    const { api } = await setup('splitview');
    const activeIds = () =>
        api.panels.filter(({ api }) => api.isActive).map(({ id }) => id);

    for (const { id } of [...api.panels]) {
        api.getPanel(id)!.api.setVisible(false);
        api.getPanel(id)!.api.setActive();
        expect(activeIds()).toEqual([id]);
        expect(api.toJSON()).toMatchObject({ activeView: id });
    }
});
