import type { IDockviewPanel } from '../../dockviewPanel';
import type { TabTooltipState } from '../../dockviewPanelModel';
import type { TabTooltipOption } from '../../options';

/**
 * Whether a tab label is cut off along its inline axis. Vertical edge rails
 * lay tabs out under `writing-mode: vertical-rl`, where the inline axis is
 * the physical height. A label the theme hides outright (compact pinned tabs)
 * counts as truncated: none of the title is visible.
 */
export function isLabelTruncated(label: HTMLElement): boolean {
    const view = label.ownerDocument.defaultView;
    const style = view?.getComputedStyle(label);
    if (style?.display === 'none') {
        return true;
    }
    const writingMode = style?.writingMode ?? '';
    const vertical =
        writingMode.startsWith('vertical') ||
        writingMode.startsWith('sideways');
    return vertical
        ? label.scrollHeight > label.clientHeight
        : label.scrollWidth > label.clientWidth;
}

/**
 * The tooltip text for a tab, or `undefined` for none.
 *
 * @param measureDefault measures the default tab's label; `undefined` when
 * the tab has no default label to measure.
 */
export function resolveTabTooltip(
    option: TabTooltipOption | undefined,
    panel: IDockviewPanel,
    state: TabTooltipState | undefined,
    measureDefault: () => boolean | undefined
): string | undefined {
    const mode = option ?? 'truncated';
    if (mode === 'never') {
        return undefined;
    }

    if (state?.value !== undefined) {
        const show = state.shouldDisplay ? state.shouldDisplay() : true;
        return show ? nonEmpty(state.value) : undefined;
    }

    if (mode === 'always') {
        return nonEmpty(panel.title);
    }

    // Measured only now, on hover/focus: no per-tab ResizeObserver.
    const truncated = state?.shouldDisplay
        ? state.shouldDisplay()
        : measureDefault();

    if (mode === 'truncated') {
        return truncated === true ? nonEmpty(panel.title) : undefined;
    }
    return nonEmpty(mode({ panel, truncated }));
}

function nonEmpty(value: string | undefined): string | undefined {
    return value ? value : undefined;
}
