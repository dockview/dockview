import type { IDockviewGroupPanel } from './dockviewGroupPanel';
import type { IDockviewPanel } from './dockviewPanel';

/**
 * DV-114 prototype (review branch only): what the stock UI may do with a
 * panel. Every flag defaults to `true`; a resolver can only narrow.
 */
export interface DockviewPanelCapabilities {
    readonly closable: boolean;
    readonly movable: boolean;
    readonly floatable: boolean;
    readonly popoutable: boolean;
}

export type DockviewCapabilityNode =
    | {
          readonly kind: 'panel';
          readonly panel: IDockviewPanel;
          readonly group: IDockviewGroupPanel;
      }
    | { readonly kind: 'group'; readonly group: IDockviewGroupPanel };

export type DockviewCapabilityResolver = (
    node: DockviewCapabilityNode
) => Partial<DockviewPanelCapabilities> | undefined | void;

export const ALL_PANEL_CAPABILITIES: DockviewPanelCapabilities = Object.freeze(
    {
        closable: true,
        movable: true,
        floatable: true,
        popoutable: true,
    }
);

/** Narrow-only merge: a flag can go true -> false, never false -> true. */
export function narrowCapabilities<T extends object>(
    base: T,
    partial: Partial<T> | undefined | void
): T {
    if (!partial) {
        return base;
    }
    const out = { ...base } as Record<string, boolean>;
    for (const key of Object.keys(base)) {
        const next = (partial as Record<string, unknown>)[key];
        if (next === false) {
            out[key] = false;
        }
    }
    return out as T;
}

/**
 * Resolve a panel: all-true, then the host option, then each module resolver,
 * in that order; a group-level `closable: false` also narrows its panels.
 */
export function resolvePanelCapabilities(
    panel: IDockviewPanel,
    resolvers: ReadonlyArray<DockviewCapabilityResolver | undefined>
): DockviewPanelCapabilities {
    let caps = ALL_PANEL_CAPABILITIES;
    for (const resolve of resolvers) {
        if (!resolve) {
            continue;
        }
        caps = narrowCapabilities(
            caps,
            resolve({ kind: 'group', group: panel.group })
        );
        caps = narrowCapabilities(
            caps,
            resolve({ kind: 'panel', panel, group: panel.group })
        );
    }
    return caps;
}
