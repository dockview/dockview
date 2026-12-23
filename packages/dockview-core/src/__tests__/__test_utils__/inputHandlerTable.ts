import type { DockviewComponent } from '../../dockview/dockviewComponent';
import type { DockviewGroupPanel } from '../../dockview/dockviewGroupPanel';
import type { DockviewOptions } from '../../dockview/options';

/** The condition does not apply to this handler. */
export type NotApplicable = { readonly na: string };
/** The handler acts under the condition on purpose, as documented. */
export type ByDesign = { readonly byDesign: string };
/**
 * The handler acts under the condition and nothing says whether it should:
 * an open decision for the owner. The cell pins the current behaviour.
 */
export type OpenDecision = { readonly open: string };

export type Expectation = 'blocks' | NotApplicable | ByDesign | OpenDecision;

/** A gesture against a live handler, and a way to see whether it acted. */
export interface Scene {
    /** Performs the gesture; `init` adds to the event's init dictionary. */
    fire(init?: Record<string, unknown>): void;
    /** Whether the handler's action has happened. */
    acted(): boolean;
    /** Performs the gesture with its origin in a text field. */
    fireFromEditable?(): void;
    /** The dock and group the gesture acts in, for the locked cells. */
    readonly dockview?: DockviewComponent;
    readonly group?: DockviewGroupPanel;
}

export interface OptionVariant {
    readonly name: string;
    readonly options: Partial<DockviewOptions>;
    readonly init?: Record<string, unknown>;
    readonly expect: 'acts' | 'blocks';
}

export interface Row {
    readonly id: string;
    /** The event the handler listens for. */
    readonly event: string;
    /** The event a host vetoes, when it differs from `event`. */
    readonly vetoEvent?: string;
    setup(): Scene;
    /** (1) The event is already default-prevented. */
    readonly veto: Expectation;
    /** (2) The key comes from a text field. */
    readonly editable: Expectation;
    /** (3) The layout or the group is locked. */
    readonly locked: Expectation;
    /** (4) `tabCloseGestures`; `defaults` restores the row's options. */
    readonly options:
        | NotApplicable
        | {
              readonly defaults: Partial<DockviewOptions>;
              readonly variants: readonly OptionVariant[];
          };
}

function reasonOf(e: ByDesign | OpenDecision): string {
    return 'byDesign' in e ? `by design: ${e.byDesign}` : `open: ${e.open}`;
}

function isPinned(e: Expectation): e is ByDesign | OpenDecision {
    return typeof e === 'object' && !('na' in e);
}

/** A window capture listener, added before the scene, that vetoes `type`. */
function hostVeto(type: string): {
    during(fn: () => void): void;
    dispose(): void;
} {
    let on = false;
    const veto = (e: Event) => {
        if (on) {
            e.preventDefault();
        }
    };
    window.addEventListener(type, veto, true);
    return {
        during(fn) {
            on = true;
            try {
                fn();
            } finally {
                on = false;
            }
        },
        dispose: () => window.removeEventListener(type, veto, true),
    };
}

const LOCKS: ReadonlyArray<[string, (scene: Scene, on: boolean) => void]> = [
    [
        'layout locked',
        (scene, on) => {
            present(scene.dockview).locked = on;
        },
    ],
    [
        'group locked',
        (scene, on) => {
            present(scene.group).locked = on;
        },
    ],
    [
        "group locked 'no-drop-target'",
        (scene, on) => {
            present(scene.group).locked = on ? 'no-drop-target' : false;
        },
    ],
];

function present<T>(value: T | null | undefined): T {
    if (value === null || value === undefined) {
        throw new Error('expected a value');
    }
    return value;
}

/**
 * Generates the cells of the input handler table. Every blocking cell fires
 * the gesture once under the condition and once without it, in the same
 * scene, so a cell cannot pass because the handler never ran.
 */
export function runInputHandlerTable(rows: readonly Row[]): void {
    describe.each(
        rows.map((row) => [row.id, row] as const)
    )('%s', (_id, row) => {
        test('control: acts with no blocking condition', () => {
            const scene = row.setup();
            scene.fire();
            expect(scene.acted()).toBe(true);
        });

        const { veto } = row;
        if (veto === 'blocks' || isPinned(veto)) {
            const pinned = isPinned(veto);
            const name = pinned
                ? `(1) prevented: acts (${reasonOf(veto)})`
                : '(1) prevented: does nothing';
            test(name, () => {
                const host = hostVeto(row.vetoEvent ?? row.event);
                try {
                    const scene = row.setup();
                    host.during(() => scene.fire());
                    expect(scene.acted()).toBe(pinned);
                    if (!pinned) {
                        scene.fire();
                        expect(scene.acted()).toBe(true);
                    }
                } finally {
                    host.dispose();
                }
            });
        }

        const { editable } = row;
        if (editable === 'blocks' || isPinned(editable)) {
            const pinned = isPinned(editable);
            const name = pinned
                ? `(2) from a text field: acts (${reasonOf(editable)})`
                : '(2) from a text field: does nothing';
            test(name, () => {
                const scene = row.setup();
                present(scene.fireFromEditable).call(scene);
                expect(scene.acted()).toBe(pinned);
                if (!pinned) {
                    scene.fire();
                    expect(scene.acted()).toBe(true);
                }
            });
        }

        const { locked } = row;
        if (locked === 'blocks' || isPinned(locked)) {
            const pinned = isPinned(locked);
            test.each(LOCKS)(
                pinned
                    ? `(3) %s: acts (${reasonOf(locked)})`
                    : '(3) %s: does nothing',
                (_name, lock) => {
                    const scene = row.setup();
                    lock(scene, true);
                    scene.fire();
                    expect(scene.acted()).toBe(pinned);
                    if (!pinned) {
                        lock(scene, false);
                        scene.fire();
                        expect(scene.acted()).toBe(true);
                    }
                }
            );
        }

        const { options } = row;
        if (!('na' in options)) {
            test.each(
                options.variants.map((v) => [v.name, v] as const)
            )('(4) %s', (_name, variant) => {
                const scene = row.setup();
                const dockview = present(scene.dockview);
                dockview.updateOptions(variant.options);
                scene.fire(variant.init);
                expect(scene.acted()).toBe(variant.expect === 'acts');
                if (variant.expect === 'blocks') {
                    dockview.updateOptions(options.defaults);
                    scene.fire(variant.init);
                    expect(scene.acted()).toBe(true);
                }
            });
        }
    });
}
