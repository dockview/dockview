import {
    createGridview,
    createPaneview,
    createSplitview,
} from '../api/entryPoints';
import { GridviewPanel } from '../gridview/gridviewPanel';
import { Orientation } from '../splitview/splitview';
import { SplitviewPanel } from '../splitview/splitviewPanel';
import { mulberry32 } from './__test_utils__/gridviewFuzz';

const SEEDS = 400;
const LENGTH = 14;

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

// the three APIs have most methods in common, but no type for them
type Api = Record<string, any>;
/** Each is in [0, 1). */
type Random = [number, number, number];
type Action = (api: Api, random: Random, id: string) => void;

const pick = <T>(list: readonly T[], random: number): T | undefined =>
    list[Math.floor(random * list.length)];
const panelOf = (api: Api, random: number) => pick<any>(api.panels, random);

const COMMON: Record<string, Action> = {
    remove: (api, [r]) => {
        const panel = panelOf(api, r);
        if (panel) {
            api.removePanel(panel);
        }
    },
    hide: (api, [r]) => panelOf(api, r)?.api.setVisible(false),
    show: (api, [r]) => panelOf(api, r)?.api.setVisible(true),
    activate: (api, [r]) => panelOf(api, r)?.api.setActive(),
    updateParameters: (api, [r, x]) =>
        panelOf(api, r)?.api.updateParameters({ x }),
    layout: (api, [w, h]) =>
        api.layout(Math.round(400 + w * 900), Math.round(300 + h * 700)),
    reload: (api) => api.fromJSON(JSON.parse(JSON.stringify(api.toJSON()))),
    clear: (api, [r]) => {
        // seldom, to leave something to act on
        if (r < 0.2) {
            api.clear();
        }
    },
};

/** For the views that hold a list: `movePanel` takes two indexes. */
const LIST: Record<string, Action> = {
    ...COMMON,
    add: (api, [r, at], id) =>
        api.addPanel({
            id,
            component: 'x',
            title: id,
            isExpanded: r < 0.6,
            index: Math.floor(at * (api.panels.length + 1)),
        }),
    move: (api, [from, to]) => {
        const { length } = api.panels;
        if (length) {
            api.movePanel(Math.floor(from * length), Math.floor(to * length));
        }
    },
    resize: (api, [r, size]) =>
        panelOf(api, r)?.api.setSize({ size: 50 + Math.round(size * 400) }),
};

const DIRECTIONS = ['left', 'right', 'above', 'below'] as const;

const VIEWS = {
    splitview: {
        create: (container: HTMLElement): Api =>
            createSplitview(container, {
                orientation: Orientation.HORIZONTAL,
                createComponent: ({ id, name }) =>
                    new TestSplitviewPanel(id, name),
            }),
        actions: {
            ...LIST,
            constrain: (api, [r, size]) =>
                panelOf(api, r)?.api.setConstraints({
                    maximumSize: 100 + size * 300,
                }),
        } as Record<string, Action>,
    },
    paneview: {
        create: (container: HTMLElement): Api =>
            createPaneview(container, { createComponent: part }),
        actions: {
            ...LIST,
            expand: (api, [r, is]) =>
                panelOf(api, r)?.api.setExpanded(is < 0.5),
        } as Record<string, Action>,
    },
    gridview: {
        create: (container: HTMLElement): Api =>
            createGridview(container, {
                orientation: Orientation.HORIZONTAL,
                createComponent: ({ id, name }) =>
                    new TestGridviewPanel(id, name),
            }),
        actions: {
            ...COMMON,
            add: (api, [r, d], id) => {
                const reference = panelOf(api, r);
                api.addPanel({
                    id,
                    component: 'x',
                    ...(reference && {
                        position: {
                            referencePanel: reference.id,
                            direction: pick(DIRECTIONS, d),
                        },
                    }),
                });
            },
            move: (api, [r, to, d]) => {
                const panel = panelOf(api, r);
                const reference = panelOf(api, to);
                if (panel && panel !== reference) {
                    api.movePanel(panel, {
                        direction: pick(DIRECTIONS, d),
                        reference: reference.id,
                    });
                }
            },
            resize: (api, [r, size, axis]) =>
                panelOf(api, r)?.api.setSize({
                    [axis < 0.5 ? 'width' : 'height']:
                        50 + Math.round(size * 400),
                }),
            constrain: (api, [r, size]) =>
                panelOf(api, r)?.api.setConstraints({
                    maximumWidth: 100 + size * 300,
                }),
        } as Record<string, Action>,
    },
};

const read = (api: Api) => JSON.parse(JSON.stringify(api.toJSON()));
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const stateOf = (api: Api) =>
    Object.fromEntries(
        api.panels.map(({ id, api }: any) => [
            id,
            { isVisible: api.isVisible, isActive: api.isActive },
        ])
    );

/** Panels heard of, throwing when one is reported twice. */
function trackPanels(api: Api): Set<string> {
    const ids = new Set<string>();
    (api.onDidAddView ?? api.onDidAddPanel)(({ id }: { id: string }) => {
        expect(ids).not.toContain(id);
        ids.add(id);
    });
    (api.onDidRemoveView ?? api.onDidRemovePanel)(({ id }: { id: string }) => {
        expect(ids).toContain(id);
        ids.delete(id);
    });
    return ids;
}

async function run(view: keyof typeof VIEWS, seed: number): Promise<void> {
    const { create, actions } = VIEWS[view];
    const container = document.createElement('div');
    document.body.replaceChildren(container);
    const api = create(container);
    api.layout(1000, 600);
    const heard = trackPanels(api);
    let saved = read(api);
    api.onDidLayoutChange(() => {
        saved = read(api);
    });

    const random = mulberry32(seed);
    for (let i = 0; i < LENGTH; i++) {
        const action = i < 2 ? 'add' : pick(Object.keys(actions), random())!;
        const values: Random = [random(), random(), random()];
        actions[action](api, values, `p${i}`);
        await settle();

        const now = read(api);
        if (action === 'layout') {
            // the app's own size, which it need not be told of
            saved = now;
        }
        expect(saved).toEqual(now);
        const ids = api.panels.map(({ id }: { id: string }) => id).sort();
        expect([...heard].sort()).toEqual(ids);
        const savedIds = [...JSON.stringify(now).matchAll(/"id":"(p\d+)"/g)];
        expect(savedIds.map(([, id]) => id).sort()).toEqual(ids);

        const other = create(document.createElement('div'));
        other.layout(api.width, api.height);
        other.fromJSON(now);
        await settle();
        expect(read(other)).toEqual(now);
        expect(stateOf(other)).toEqual(stateOf(api));
        other.dispose();
    }
    api.dispose();
}

/**
 * After each of a sequence of random API calls the events, the panels and the
 * saved layout agree, and loading that layout gives the same one again.
 */
describe('views stay sound through random API calls', () => {
    test.each(
        Object.keys(VIEWS) as (keyof typeof VIEWS)[]
    )('%s', async (view) => {
        for (let seed = 1; seed <= SEEDS; seed++) {
            try {
                await run(view, seed);
            } catch (error) {
                (error as Error).message = `seed ${seed}: ${
                    (error as Error).message
                }`;
                throw error;
            }
        }
    }, 60_000);
});
