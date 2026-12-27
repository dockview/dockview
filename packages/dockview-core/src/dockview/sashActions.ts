import type { SashHandle } from '../splitview/splitview';
import { Orientation } from '../splitview/splitview';
import type { DockviewMessages } from './accessibilityMessages';
import type { DockviewGroupPanel } from './dockviewGroupPanel';
import type { LayoutAction } from './moveActions';

/** How far one step moves a sash, in pixels. */
const SASH_STEP = 20;

/**
 * What can be done to a sash, as dragging it could. The sash of an edge group
 * collapses or expands it instead of evening out the space, which would give
 * the edge group half the dock.
 */
export function sashActions(
    messages: DockviewMessages,
    sash: SashHandle,
    edgeGroup: DockviewGroupPanel | undefined
): { resize: LayoutAction[]; others: LayoutAction[] } {
    const isCollapsed = !!edgeGroup?.api.isCollapsed();
    const [back, forward] =
        sash.orientation === Orientation.HORIZONTAL
            ? (['left', 'right'] as const)
            : (['up', 'down'] as const);
    const step = (direction: typeof back | typeof forward, delta: number) => ({
        label: messages.menuSashMove(direction),
        // a collapsed edge group has a fixed size
        disabled: isCollapsed,
        run: () => sash.move(delta),
    });

    return {
        resize: [step(back, -SASH_STEP), step(forward, SASH_STEP)],
        others: [
            edgeGroup
                ? {
                      label: isCollapsed
                          ? messages.menuSashExpand()
                          : messages.menuSashCollapse(),
                      disabled: false,
                      run: () =>
                          isCollapsed
                              ? edgeGroup.api.expand()
                              : edgeGroup.api.collapse(),
                  }
                : {
                      label: messages.menuSashEven(),
                      disabled: false,
                      run: () => sash.even(),
                  },
        ],
    };
}
