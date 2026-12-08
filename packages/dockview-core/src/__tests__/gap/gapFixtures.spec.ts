import type { DockviewComponent } from '../../dockview/dockviewComponent';
import { SplitviewComponent } from '../../splitview/splitviewComponent';
import { SplitviewPanel } from '../../splitview/splitviewPanel';
import { Orientation } from '../../splitview/splitview';
import type { EdgeGroupPosition } from '../../dockview/dockviewShell';
import {
    GAPS,
    type Gap,
    type Size,
    type EdgeState,
    createDockview,
    groupSizes,
    edgeSizes,
    filled,
    round2,
    clone,
    expectSizes,
    readFixture,
    writeFixture,
    UPDATE_FIXTURES,
} from '../__test_utils__/gapFixtures';

/**
 * Persisted-layout compatibility under a theme gap.
 *
 * Each fixture is a layout saved by the code at the commit that generated
 * it, together with what that code rendered when loading the layout under
 * gap 0 and gap 10. The tests load the fixture with the current code and
 * require the same rendered sizes, so that any change to the layout model
 * is proven not to move an existing user's saved layout.
 *
 * Stages run in order on one loaded component. Stages before `resized`
 * must match exactly; `resized` and anything after it may differ by one
 * pixel, because a proportional re-layout rounds differently once the gap
 * is held fixed instead of being carved out of each view.
 *
 * Regenerate with `UPDATE_GAP_FIXTURES=1`. Doing so from a commit other
 * than the one that produced them is a deliberate decision to accept new
 * rendering as the reference.
 */

interface Stage {
    groups?: Record<string, Size>;
    edges?: Partial<Record<EdgeGroupPosition, EdgeState>>;
    panels?: Record<string, Size>;
}

type Stages = Record<string, Stage>;

interface Loaded {
    stages(): Stages;
    /** The widths that must fill the container, and the container width. */
    fill?(): { sizes: number[]; extent: number };
    toJSON(): unknown;
    dispose(): void;
}

interface Case {
    name: string;
    description: string;
    savedWithGap: Gap;
    build(): unknown;
    load(gap: Gap, layout: unknown): Loaded;
    /**
     * Gaps under which the recording is the reference. A gap is left out
     * where the recording is known to be wrong, and a test under `what the
     * recordings get wrong` states what the rendering should be.
     */
    exactUnder: readonly Gap[];
}

const RESIZED = 'resized';

function addRow(dv: DockviewComponent, ids: string[]): void {
    let previous: string | undefined;
    for (const id of ids) {
        dv.addPanel({
            id,
            component: 'x',
            position: previous
                ? { referencePanel: previous, direction: 'right' }
                : undefined,
        });
        previous = id;
    }
}

function groupOf(dv: DockviewComponent, panelId: string) {
    return dv.getGroupPanel(panelId)!.group;
}

function dockviewLoaded(
    dv: DockviewComponent,
    extra: (dv: DockviewComponent, stages: Stages) => void = () => {}
): Loaded {
    return {
        stages() {
            const stages: Stages = { loaded: { groups: groupSizes(dv) } };
            extra(dv, stages);
            dv.layout(1200, 600);
            stages[RESIZED] = { groups: groupSizes(dv) };
            return stages;
        },
        fill() {
            const sizes = dv.groups
                .filter(
                    (g) => g.api.location.type === 'grid' && g.api.isVisible
                )
                .map((g) => g.api.width);
            return { sizes, extent: dv.width };
        },
        toJSON: () => dv.toJSON(),
        dispose: () => dv.dispose(),
    };
}

function loadDockview(
    gap: Gap,
    layout: unknown,
    options: Parameters<typeof createDockview>[1] = {},
    extra?: (dv: DockviewComponent, stages: Stages) => void
): Loaded {
    const dv = createDockview(gap, options);
    dv.layout(1000, 800);
    dv.fromJSON(clone(layout) as any);
    return dockviewLoaded(dv, extra);
}

const showHidden = (dv: DockviewComponent, stages: Stages) => {
    dv.setVisible(groupOf(dv, 'h'), true);
    stages.shown = { groups: groupSizes(dv) };
};

const rowWithHidden = (gap: Gap) => () => {
    const dv = createDockview(gap);
    dv.layout(1000, 800);
    addRow(dv, ['a', 'b', 'c', 'h']);
    dv.getGroupPanel('b')!.api.setSize({ width: 200 });
    dv.setVisible(groupOf(dv, 'h'), false);
    const layout = dv.toJSON();
    dv.dispose();
    return layout;
};

/** A dockview layout written by hand, as the docs encourage. The leaf
 *  sizes do not sum to the grid width, so the loader must scale them. */
const HAND_WRITTEN_LAYOUT = {
    grid: {
        root: {
            type: 'branch',
            data: ['a', 'b', 'c'].map((id, i) => ({
                type: 'leaf',
                data: { views: [id], activeView: id, id: `${i + 1}` },
                size: 100,
            })),
            size: 800,
        },
        width: 1000,
        height: 800,
        orientation: 'HORIZONTAL',
    },
    panels: Object.fromEntries(
        ['a', 'b', 'c'].map((id) => [
            id,
            { id, contentComponent: 'x', title: id },
        ])
    ),
    activeGroup: '1',
};

const MINIMUM = 300;

function constrain(dv: DockviewComponent): void {
    groupOf(dv, 'b').api.setConstraints({ minimumWidth: MINIMUM });
}

class GapSplitviewPanel extends SplitviewPanel {
    getComponent() {
        return { update() {}, dispose() {} };
    }
}

function createSplitview(margin: Gap): SplitviewComponent {
    return new SplitviewComponent(document.createElement('div'), {
        orientation: Orientation.HORIZONTAL,
        margin,
        createComponent: (o) => new GapSplitviewPanel(o.id, o.name),
    });
}

function splitviewPanels(sv: SplitviewComponent): Record<string, Size> {
    const out: Record<string, Size> = {};
    for (const panel of sv.panels) {
        out[panel.id] = { width: panel.width, height: panel.height };
    }
    return out;
}

const EDGE_SIZE = 220;

function addEdge(
    dv: DockviewComponent,
    position: EdgeGroupPosition,
    panelId: string
): void {
    dv.addEdgeGroup(position, {
        id: `edge-${position}`,
        initialSize: EDGE_SIZE,
    });
    dv.addPanel({
        id: panelId,
        component: 'x',
        position: { referenceGroup: `edge-${position}` },
    });
}

const edgeStages = (dv: DockviewComponent, stages: Stages) => {
    stages.loaded.edges = edgeSizes(dv);
    dv.getEdgeGroup('right')!.expand();
    stages.expanded = { groups: groupSizes(dv), edges: edgeSizes(dv) };
    dv.setEdgeGroupVisible('top', true);
    stages.shown = { groups: groupSizes(dv), edges: edgeSizes(dv) };
};

const CASES: Case[] = [
    // The `shown` and `resized` stages were re-recorded when a hidden view's
    // kept size started following the container under proportional layout:
    // the saved extents fall 20px short of the grid width, so the loader
    // scales the shown views up and now scales the hidden one with them,
    // instead of showing it at the saved pixel size. The `loaded` stage is
    // the original recording.
    {
        name: 'dockview-gap-hidden',
        description:
            'Four groups in a row saved with a 10px gap: one resized with setSize, one hidden.',
        savedWithGap: 10,
        build: rowWithHidden(10),
        load: (gap, layout) => loadDockview(gap, layout, {}, showHidden),
        exactUnder: GAPS,
    },
    {
        name: 'dockview-nogap-hidden',
        description: 'The same row saved without a gap.',
        savedWithGap: 0,
        build: rowWithHidden(0),
        load: (gap, layout) => loadDockview(gap, layout, {}, showHidden),
        exactUnder: GAPS,
    },
    {
        name: 'dockview-nonproportional',
        description:
            'Three groups with proportionalLayout: false, saved with a 10px gap.',
        savedWithGap: 10,
        build: () => {
            const dv = createDockview(10, { proportionalLayout: false });
            dv.layout(1000, 800);
            addRow(dv, ['a', 'b', 'c']);
            dv.getGroupPanel('b')!.api.setSize({ width: 200 });
            const layout = dv.toJSON();
            dv.dispose();
            return layout;
        },
        load: (gap, layout) =>
            loadDockview(gap, layout, { proportionalLayout: false }),
        exactUnder: GAPS,
    },
    {
        name: 'dockview-handwritten',
        description:
            'A hand-written layout whose leaf sizes do not sum to the grid width.',
        savedWithGap: 0,
        build: () => clone(HAND_WRITTEN_LAYOUT),
        load: (gap, layout) => loadDockview(gap, layout),
        exactUnder: GAPS,
    },
    {
        name: 'dockview-minimum',
        description:
            'Three groups saved with a 10px gap; the middle one has a minimum width of 300 and was asked to be smaller. The recording has it short of its minimum by the gap share.',
        savedWithGap: 10,
        build: () => {
            const dv = createDockview(10);
            dv.layout(1000, 800);
            addRow(dv, ['a', 'b', 'c']);
            constrain(dv);
            dv.getGroupPanel('b')!.api.setSize({ width: 100 });
            const layout = dv.toJSON();
            dv.dispose();
            return layout;
        },
        // the app re-applies its constraints after loading, as a real app
        // does from each panel's init
        load: (gap, layout) =>
            loadDockview(gap, layout, {}, (dv, stages) => {
                constrain(dv);
                stages.constrained = { groups: groupSizes(dv) };
            }),
        // under a gap the constrained group must render at its minimum; see
        // the known-defects tests
        exactUnder: [0],
    },
    {
        name: 'splitview-margin',
        description:
            'A SplitviewComponent with margin 10: one panel resized with setSize, one hidden.',
        savedWithGap: 10,
        build: () => {
            const sv = createSplitview(10);
            sv.layout(1000, 500);
            for (const id of ['a', 'b', 'c']) {
                sv.addPanel({ id, component: 'x' });
            }
            sv.getPanel('b')!.api.setSize({ size: 200 });
            sv.getPanel('c')!.api.setVisible(false);
            const layout = sv.toJSON();
            sv.dispose();
            return layout;
        },
        load: (gap, layout) => {
            const sv = createSplitview(gap);
            sv.layout(1000, 500);
            sv.fromJSON(clone(layout) as any);
            return {
                stages() {
                    const stages: Stages = {
                        loaded: { panels: splitviewPanels(sv) },
                    };
                    sv.getPanel('c')!.api.setVisible(true);
                    stages.shown = { panels: splitviewPanels(sv) };
                    sv.layout(1200, 600);
                    stages[RESIZED] = { panels: splitviewPanels(sv) };
                    return stages;
                },
                toJSON: () => sv.toJSON(),
                dispose: () => sv.dispose(),
            };
        },
        // the recording under a margin has no gaps at all (its fromJSON
        // dropped the margin); the test under `what the recordings get wrong`
        // checks the loaded sizes against the persisted extents instead
        exactUnder: [0],
    },
    {
        name: 'dockview-edges',
        description:
            'Two centre groups and three edge groups saved with a 10px gap: left expanded, right collapsed, top hidden.',
        savedWithGap: 10,
        build: () => {
            const dv = createDockview(10);
            dv.layout(1000, 800);
            addRow(dv, ['a', 'b']);
            addEdge(dv, 'left', 'l');
            addEdge(dv, 'right', 'r');
            dv.getEdgeGroup('right')!.collapse();
            addEdge(dv, 'top', 't');
            dv.setEdgeGroupVisible('top', false);
            const layout = dv.toJSON();
            dv.dispose();
            return layout;
        },
        load: (gap, layout) => {
            const loaded = loadDockview(gap, layout, {}, edgeStages);
            // the grid shares the width with the edge groups, so the
            // generic fill check does not apply
            loaded.fill = undefined;
            return loaded;
        },
        exactUnder: GAPS,
    },
];

function record(c: Case, layout: unknown): Record<Gap, Stages> {
    const rendered = {} as Record<Gap, Stages>;
    for (const gap of GAPS) {
        const loaded = c.load(gap, layout);
        rendered[gap] = loaded.stages();
        loaded.dispose();
    }
    return rendered;
}

if (UPDATE_FIXTURES) {
    describe('gap fixtures: regenerate', () => {
        test.each(
            CASES.map((c) => [c.name, c] as const)
        )('writes %s', (_name, c) => {
            const layout = c.build();
            writeFixture(c.name, {
                description: c.description,
                savedWithGap: c.savedWithGap,
                layout,
                rendered: record(c, layout),
            });
        });
    });
}

/**
 * How far a stage may be from the recording. Loading is exact. A resize
 * rounds, so it may be a pixel off. Under a gap, the stages after loading
 * (a view shown, expanded or constrained) may differ by up to a gap: the
 * recording has every sibling moved by the change in its gap share, while
 * the layout leaves the siblings their sizes and the view at the end of the
 * axis makes the room, which `gapInvariants.spec.ts` asserts exactly.
 */
function toleranceFor(gap: Gap, stage: string): number | undefined {
    if (stage === 'loaded') {
        return undefined;
    }
    if (gap === 0) {
        return stage === RESIZED ? 1 : undefined;
    }
    return gap + 1;
}

function expectStage(actual: Stage, expected: Stage, tolerance?: number) {
    expect(Object.keys(actual).sort()).toEqual(Object.keys(expected).sort());
    if (expected.groups) {
        expectSizes(actual.groups!, expected.groups, tolerance);
    }
    if (expected.panels) {
        expectSizes(actual.panels!, expected.panels, tolerance);
    }
    if (expected.edges) {
        const positions = Object.keys(expected.edges) as EdgeGroupPosition[];
        expect(Object.keys(actual.edges!).sort()).toEqual(positions.sort());
        for (const position of positions) {
            const a = actual.edges![position]!;
            const e = expected.edges[position]!;
            expect({
                position,
                visible: a.visible,
                collapsed: a.collapsed,
            }).toEqual({
                position,
                visible: e.visible,
                collapsed: e.collapsed,
            });
            // The recording has a hidden group's expanded size with the gap
            // share it had when last visible, not the size it shows at (which
            // the `shown` stage records and checks), so that one value is not
            // compared.
            const expanded = e.visible
                ? {
                      [`${position}:expanded`]: {
                          width: a.expandedSize,
                          height: 0,
                      },
                  }
                : {};
            const expectedExpanded = e.visible
                ? {
                      [`${position}:expanded`]: {
                          width: e.expandedSize,
                          height: 0,
                      },
                  }
                : {};
            expectSizes(
                {
                    [position]: { width: a.width, height: a.height },
                    ...expanded,
                },
                {
                    [position]: { width: e.width, height: e.height },
                    ...expectedExpanded,
                },
                tolerance
            );
        }
    }
}

if (!UPDATE_FIXTURES)
    describe('gap fixtures: loading a saved layout renders what it rendered when saved', () => {
        for (const c of CASES) {
            describe(c.name, () => {
                const fixture = readFixture<Stages>(c.name);

                test.each(
                    GAPS.map((gap) => [gap] as const)
                )('loaded under gap %i', (gap) => {
                    const loaded = c.load(gap, fixture.layout);
                    const actual = loaded.stages();
                    const expected = fixture.rendered[gap];
                    expect(Object.keys(actual)).toEqual(Object.keys(expected));

                    if (c.exactUnder.includes(gap)) {
                        for (const stage of Object.keys(expected)) {
                            expectStage(
                                actual[stage],
                                expected[stage],
                                toleranceFor(gap, stage)
                            );
                        }
                    }
                    loaded.dispose();
                });

                test.each(
                    GAPS.map((gap) => [gap] as const)
                )('the visible groups and the gaps fill the width under gap %i', (gap) => {
                    const loaded = c.load(gap, fixture.layout);
                    if (loaded.fill) {
                        const { sizes, extent } = loaded.fill();
                        expect(filled(sizes, gap)).toBeCloseTo(extent, 1);
                    }
                    loaded.dispose();
                });

                test('a round trip keeps the same fields', () => {
                    const loaded = c.load(10, fixture.layout);
                    expect(shapeOf(clone(loaded.toJSON()))).toEqual(
                        shapeOf(fixture.layout)
                    );
                    loaded.dispose();
                });
            });
        }
    });

/** The structure of a JSON value with every leaf replaced by its type. */
function shapeOf(value: unknown): unknown {
    if (Array.isArray(value)) {
        return value.map(shapeOf);
    }
    if (value && typeof value === 'object') {
        return Object.fromEntries(
            Object.entries(value as Record<string, unknown>)
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([k, v]) => [k, shapeOf(v)])
        );
    }
    return typeof value;
}

if (!UPDATE_FIXTURES)
    describe('gap fixtures: the saved layout does not depend on the theme', () => {
        const resave = (c: Case, layout: unknown, gap: Gap): unknown => {
            const loaded = c.load(gap, layout);
            const json = clone(loaded.toJSON());
            loaded.dispose();
            return json;
        };

        // The splitview component and the edge groups already persist a view's
        // extent including its gap share, which is the same under every theme.
        test.each([
            'splitview-margin',
            'dockview-edges',
        ])('%s: loading under either gap and saving again gives the same JSON for the parts that persist extents', (name) => {
            const c = CASES.find((x) => x.name === name)!;
            const { layout } = readFixture<Stages>(name);
            const a = resave(c, layout, 0) as any;
            const b = resave(c, layout, 10) as any;
            if (name === 'dockview-edges') {
                expect(a.edgeGroups).toEqual(b.edgeGroups);
            } else {
                expect(a).toEqual(b);
            }
        });

        // Gridview persists each visible node's extent, which does not depend
        // on the gap, like the other formats.
        test('dockview-gap-hidden: loading under either gap and saving again gives the same JSON', () => {
            const c = CASES.find((x) => x.name === 'dockview-gap-hidden')!;
            const { layout } = readFixture<Stages>(c.name);
            expect(resave(c, layout, 0)).toEqual(resave(c, layout, 10));
        });

        test('dockview-gap-hidden: once saved again, the visible leaf sizes sum to the grid width', () => {
            const c = CASES.find((x) => x.name === 'dockview-gap-hidden')!;
            const { layout } = readFixture<Stages>(c.name);
            for (const gap of GAPS) {
                const grid = (resave(c, layout, gap) as any).grid;
                // a hidden node persists the size it had when visible, which
                // is not part of the fill
                const sum = grid.root.data
                    .filter((node: any) => node.visible !== false)
                    .reduce((acc: number, node: any) => acc + node.size, 0);
                expect({ gap, sum: round2(sum) }).toEqual({
                    gap,
                    sum: round2(grid.width),
                });
            }
        });
    });

if (!UPDATE_FIXTURES)
    describe('gap fixtures: what the recordings get wrong', () => {
        // The recording has the view short of its minimum by the gap share;
        // a minimum applies to the size the view renders at.
        test('dockview-minimum: a group constrained to 300 renders at 300 under a gap', () => {
            const c = CASES.find((x) => x.name === 'dockview-minimum')!;
            const { layout } = readFixture<Stages>(c.name);
            const loaded = c.load(10, layout);
            const b = loaded.stages().constrained.groups!['2'];
            loaded.dispose();
            expect(round2(b.width)).toBe(MINIMUM);
        });

        test('dockview-minimum: the groups still fill the width once constrained', () => {
            const c = CASES.find((x) => x.name === 'dockview-minimum')!;
            const { layout } = readFixture<Stages>(c.name);
            const loaded = c.load(10, layout);
            loaded.stages();
            const { sizes, extent } = loaded.fill!();
            loaded.dispose();
            // the resize stage ran last, so the extent is the resized width
            expect(filled(sizes, 10)).toBeCloseTo(extent, 1);
        });

        // The fixture's gap-10 rendering was recorded when fromJSON dropped
        // the margin, so the loaded sizes are checked against the persisted
        // extents: each visible panel renders at its extent less its share.
        test('splitview-margin: a loaded splitview keeps its margin', () => {
            const c = CASES.find((x) => x.name === 'splitview-margin')!;
            const { layout } = readFixture<Stages>(c.name);
            const views = (layout as any).views as {
                size: number;
                visible?: boolean;
                data: { id: string };
            }[];
            const visible = views.filter((v) => v.visible !== false);
            const share = (10 * (visible.length - 1)) / visible.length;

            const loaded = c.load(10, layout);
            const panels = loaded.stages().loaded.panels!;
            loaded.dispose();

            for (const view of visible) {
                expect({
                    id: view.data.id,
                    width: round2(panels[view.data.id].width),
                }).toEqual({
                    id: view.data.id,
                    width: round2(view.size - share),
                });
            }
        });
    });
