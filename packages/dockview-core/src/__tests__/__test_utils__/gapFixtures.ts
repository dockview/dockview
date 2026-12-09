import * as fs from 'node:fs';
import * as path from 'node:path';
import { DockviewComponent } from '../../dockview/dockviewComponent';
import type {
    DockviewOptions,
    DockviewComponentOptions,
} from '../../dockview/options';
import type {
    GroupPanelPartInitParameters,
    IContentRenderer,
} from '../../dockview/types';
import type { PanelUpdateEvent } from '../../panel/types';
import type { EdgeGroupPosition } from '../../dockview/dockviewShell';

/**
 * Shared plumbing for the gap (margin) characterization tests.
 *
 * The splitview stores each view's *extent*: the rendered size plus its
 * share of the gaps between views. Everything a user sees is a rendered
 * size. These helpers read rendered sizes only, so the tests pin behaviour
 * in the unit the user observes and stay valid across the internal model
 * change that removes the share bookkeeping.
 */

export const GAPS = [0, 10] as const;
export type Gap = (typeof GAPS)[number];

export class GapTestPart implements IContentRenderer {
    readonly element = document.createElement('div');

    constructor(public readonly id: string) {
        this.element.className = `gap-part-${id}`;
    }

    init(_: GroupPanelPartInitParameters): void {}
    layout(_width: number, _height: number): void {}
    update(_: PanelUpdateEvent): void {}
    dispose(): void {}
}

export function createDockview(
    gap: Gap,
    options: Partial<DockviewComponentOptions> = {}
): DockviewComponent {
    const container = document.createElement('div');
    return new DockviewComponent(container, {
        createComponent: (o) => new GapTestPart(o.id),
        theme: { name: 'gap-test', className: 'gap-test', gap },
        ...(options as DockviewOptions),
    });
}

export interface Size {
    width: number;
    height: number;
}

/** Rendered size of every grid group, keyed by group id. */
export function groupSizes(dv: DockviewComponent): Record<string, Size> {
    const out: Record<string, Size> = {};
    for (const group of dv.groups) {
        if (group.api.location.type !== 'grid') {
            continue;
        }
        out[group.api.id] = {
            width: group.api.width,
            height: group.api.height,
        };
    }
    return out;
}

export const EDGE_POSITIONS: EdgeGroupPosition[] = [
    'left',
    'right',
    'top',
    'bottom',
];

export interface EdgeState extends Size {
    visible: boolean;
    collapsed: boolean;
    expandedSize: number;
}

/** Rendered size and state of every edge group, keyed by position. */
export function edgeSizes(
    dv: DockviewComponent
): Partial<Record<EdgeGroupPosition, EdgeState>> {
    const out: Partial<Record<EdgeGroupPosition, EdgeState>> = {};
    for (const position of EDGE_POSITIONS) {
        const api = dv.getEdgeGroup(position);
        if (!api) {
            continue;
        }
        out[position] = {
            width: api.width,
            height: api.height,
            visible: dv.isEdgeGroupVisible(position),
            collapsed: api.isCollapsed(),
            expandedSize: dv.getEdgeGroupExpandedSize(position),
        };
    }
    return out;
}

/** Sum of the given widths plus the gaps between them. */
export function filled(sizes: number[], gap: number): number {
    return (
        sizes.reduce((a, b) => a + b, 0) + gap * Math.max(0, sizes.length - 1)
    );
}

export const round2 = (n: number): number => Math.round(n * 100) / 100;

export interface GapFixture<TRendered> {
    /** What the fixture exercises, for a reader of the JSON file. */
    description: string;
    /** The gap the layout was built and saved with. */
    savedWithGap: Gap;
    /** The serialized layout, exactly as `toJSON` returned it. */
    layout: unknown;
    /**
     * What the code that generated the fixture rendered when loading
     * `layout` under each gap. A re-generation from a newer commit must be
     * a deliberate act, so these are stored, not recomputed.
     */
    rendered: Record<Gap, TRendered>;
}

const FIXTURE_DIR = path.join(__dirname, '..', 'gap', 'fixtures');

/** Set `UPDATE_GAP_FIXTURES=1` to regenerate the fixtures from the current code. */
export const UPDATE_FIXTURES = process.env.UPDATE_GAP_FIXTURES === '1';

export function fixturePath(name: string): string {
    return path.join(FIXTURE_DIR, `${name}.json`);
}

export function writeFixture<T>(name: string, fixture: GapFixture<T>): void {
    fs.mkdirSync(FIXTURE_DIR, { recursive: true });
    fs.writeFileSync(
        fixturePath(name),
        `${JSON.stringify(fixture, null, 4)}\n`,
        'utf8'
    );
}

export function readFixture<T>(name: string): GapFixture<T> {
    const file = fixturePath(name);
    if (!fs.existsSync(file)) {
        throw new Error(
            `missing gap fixture ${name}: run the suite with UPDATE_GAP_FIXTURES=1`
        );
    }
    return JSON.parse(fs.readFileSync(file, 'utf8')) as GapFixture<T>;
}

/** Deep-clone through JSON, as a saved layout would travel. */
export function clone<T>(value: T): T {
    return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Assert that every rendered size in `actual` matches `expected` to two
 * decimals, or within `tolerance` pixels when one is given.
 */
export function expectSizes(
    actual: Record<string, Size>,
    expected: Record<string, Size>,
    tolerance?: number
): void {
    expect(Object.keys(actual).sort()).toEqual(Object.keys(expected).sort());
    for (const key of Object.keys(expected)) {
        for (const dim of ['width', 'height'] as const) {
            const a = actual[key][dim];
            const e = expected[key][dim];
            if (tolerance === undefined) {
                expect({ key, dim, value: round2(a) }).toEqual({
                    key,
                    dim,
                    value: round2(e),
                });
            } else {
                expect({
                    key,
                    dim,
                    within: Math.abs(a - e) <= tolerance,
                }).toEqual({ key, dim, within: true });
            }
        }
    }
}
