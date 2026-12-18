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
 * Whether a tab is cut off by the edge of its tab list: the same check the
 * overflow dropdown uses to decide which tabs to list. A tab that isn't laid
 * out (zero size, e.g. `display: none`) or isn't in a tab list doesn't count.
 */
export function isTabCutOffByList(
    tab: HTMLElement,
    isEntirelyVisible: (child: HTMLElement, parent: HTMLElement) => boolean
): boolean {
    const list = tab.closest<HTMLElement>('.dv-tabs-container');
    if (!list) {
        return false;
    }
    const rect = tab.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
        return false;
    }
    return !isEntirelyVisible(tab, list);
}

export interface TabTruncationMeasures {
    /** Is the tab cut off by the edge of the tab list? */
    cutOffByList: () => boolean;
    /** Is the default tab's label shortened? `undefined` when there's no default label. */
    labelTruncated: () => boolean | undefined;
}

/**
 * The tooltip text for a tab, or `undefined` for none.
 *
 * A tab is truncated when it's cut off by the edge of the tab list, or when
 * its label is shortened. A renderer's `shouldDisplay` replaces the label
 * check; the tab-list check always applies.
 */
export function resolveTabTooltip(
    option: TabTooltipOption | undefined,
    panel: IDockviewPanel,
    state: TabTooltipState | undefined,
    measures: TabTruncationMeasures
): string | undefined {
    const mode = option ?? 'truncated';
    if (mode === 'never') {
        return undefined;
    }

    // Measured only now, on hover/focus: no per-tab ResizeObserver.
    const truncated = (): boolean | undefined =>
        measures.cutOffByList() ||
        (state?.shouldDisplay
            ? state.shouldDisplay()
            : measures.labelTruncated());

    if (state?.value !== undefined) {
        const show = state.shouldDisplay ? truncated() === true : true;
        return show ? nonEmpty(state.value) : undefined;
    }

    if (mode === 'always') {
        return nonEmpty(panel.title);
    }

    const isTruncated = truncated();
    if (mode === 'truncated') {
        return isTruncated === true ? nonEmpty(panel.title) : undefined;
    }
    return nonEmpty(mode({ panel, truncated: isTruncated }));
}

function nonEmpty(value: string | undefined): string | undefined {
    return value ? value : undefined;
}
