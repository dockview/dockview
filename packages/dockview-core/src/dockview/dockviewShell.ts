import { Emitter, Event } from '../events';
import { CompositeDisposable, IDisposable } from '../lifecycle';
import {
    IView,
    LayoutPriority,
    Orientation,
    Splitview,
} from '../splitview/splitview';
import { isInDocument, watchElementResize } from '../dom';
import { DockviewHeaderPosition, EdgeGroupPinnedTabPosition } from './options';
import { fromExtent, toExtent } from '../splitview/gapShare';

export type EdgeGroupPosition = 'top' | 'bottom' | 'left' | 'right';

const EDGE_POSITIONS: readonly EdgeGroupPosition[] = [
    'left',
    'right',
    'top',
    'bottom',
];

/** The edge group sharing an axis with each position. */
const OPPOSITE_EDGE: Record<EdgeGroupPosition, EdgeGroupPosition> = {
    left: 'right',
    right: 'left',
    top: 'bottom',
    bottom: 'top',
};

export function isHorizontal(position: EdgeGroupPosition): boolean {
    return position === 'left' || position === 'right';
}

/** What an edge view reads live from the splitview it sits in. */
export interface IEdgeGroupAxis {
    /** The splitview's extent along the axis; zero until it is laid out. */
    readonly size: number;
}

/** A view outside a shell: every layout is real. */
const UNBOUNDED_AXIS: IEdgeGroupAxis = {
    size: Number.POSITIVE_INFINITY,
};

export interface EdgeGroupOptions {
    id: string;
    initialSize?: number;
    minimumSize?: number;
    maximumSize?: number;
    collapsedSize?: number;
    collapsed?: boolean;
}

/**
 * Options accepted by `api.addEdgeGroup`. Extends the shell's geometry options
 * with per-group presentation flags the component (not the shell) owns.
 */
export interface AddEdgeGroupOptions extends EdgeGroupOptions {
    /**
     * Opt this edge group in/out of auto-hide (pinnable tool-window) behaviour,
     * overriding the global `autoHideEdgeGroups` option. Requires the
     * auto-hide module to have any effect. Leave unset to inherit the global.
     */
    autoHide?: boolean;
    /**
     * When true, this edge group tears itself down to zero footprint once
     * emptied (instead of collapsing to a strip). This is the behaviour used
     * by drag-revealed edges.
     */
    autoReveal?: boolean;
    /**
     * Where this group's tabs go while it is pinned as an auto-hide tool
     * window, overriding `edgeGroupPeek.pinnedTabPosition`. Leave unset to
     * inherit it.
     */
    pinnedTabPosition?: EdgeGroupPinnedTabPosition;
}

export interface SerializedEdgeGroup {
    size: number;
    visible: boolean;
    collapsed?: boolean;
    group?: unknown;
    /** Per-group auto-hide override (drag-revealed / co-existence). Absent =
     *  inherit the global `autoHideEdgeGroups` option. */
    autoHide?: boolean;
    /** Per-group "tear down to zero footprint when emptied" flag. */
    autoReveal?: boolean;
    /** Per-group pinned tab position. Absent = inherit
     *  `edgeGroupPeek.pinnedTabPosition`. */
    pinnedTabPosition?: EdgeGroupPinnedTabPosition;
    /** The group's header position. Absent = on its edge. A pinned auto-hide
     *  group saves its strip's edge. The `headerPosition` inside `group` is
     *  not read for an edge group. */
    headerPosition?: DockviewHeaderPosition;
    /** User-configured geometry constraints (as passed to `addEdgeGroup`), so
     *  they survive the auto-create fromJSON path. Absent = use the defaults. */
    minimumSize?: number;
    maximumSize?: number;
    collapsedSize?: number;
}

export interface SerializedEdgeGroups {
    top?: SerializedEdgeGroup;
    bottom?: SerializedEdgeGroup;
    left?: SerializedEdgeGroup;
    right?: SerializedEdgeGroup;
}

/**
 * Minimal interface for a edge group host.
 * Avoids circular imports by not referencing DockviewGroupPanel directly.
 */
export interface IEdgeGroupHost {
    readonly element: HTMLElement;
    readonly headerPosition: DockviewHeaderPosition;
    layout(width: number, height: number): void;
}

export class EdgeGroupView implements IView {
    private readonly _group: IEdgeGroupHost;
    private readonly _orientation: 'horizontal' | 'vertical';
    private readonly _onDidChange = new Emitter<{
        size?: number;
        orthogonalSize?: number;
    }>();

    readonly onDidChange: Event<{ size?: number; orthogonalSize?: number }> =
        this._onDidChange.event;

    readonly snap = false;
    readonly priority = LayoutPriority.Low;

    private _isCollapsed = false;
    private _isVisible = true;
    private _lastExpandedSize: number;

    // The configured sizing; the collapsed size follows the measured
    // tab-strip size once there is one.
    private _baseCollapsedSize: number;
    private _baseMinimumSize: number | undefined;
    private readonly _axis: IEdgeGroupAxis;
    private readonly _expandedMaximumSize: number;

    // The live cross-axis size of the group's tab strip. When defined it wins
    // over _baseCollapsedSize so a collapsed edge group tracks the tab height
    // even when it is changed dynamically via the
    // `--dv-tabs-and-actions-container-height` CSS variable (which the theme
    // machinery never sees).
    private _measuredTabSize: number | undefined;

    private readonly _tabSizeDisposables = new CompositeDisposable();

    /**
     * The effective collapsed size: the measured tab-strip size when
     * available, otherwise the configured/theme base.
     */
    private get _effectiveBaseCollapsed(): number {
        return this._measuredTabSize ?? this._baseCollapsedSize;
    }

    get minimumSize(): number {
        // When collapsed, lock size to collapsedSize so sash can't drag it open
        if (this._isCollapsed) {
            return this.collapsedSize;
        }
        // If the caller explicitly provides a minimumSize, respect it.
        // Otherwise fall back to collapsedSize + 50 so the expanded state is
        // visually distinguishable from the collapsed state.
        return this._baseMinimumSize ?? this._effectiveBaseCollapsed + 50;
    }

    get maximumSize(): number {
        // When collapsed, lock size to collapsedSize so sash can't drag it open
        return this._isCollapsed
            ? this.collapsedSize
            : this._expandedMaximumSize;
    }

    get element(): HTMLElement {
        return this._group.element;
    }

    get isCollapsed(): boolean {
        return this._isCollapsed;
    }

    /** The size the group renders at when expanded, and comes back to. */
    get lastExpandedSize(): number {
        return this._lastExpandedSize;
    }

    get collapsedSize(): number {
        return this._effectiveBaseCollapsed;
    }

    /** The user-configured geometry constraints, for serialization. These are
     *  the raw values passed to `addEdgeGroup`, unlike the effective
     *  `minimumSize`/`maximumSize`/`collapsedSize` getters, which fold in the
     *  measured tab strip and collapse-locking. */
    get configuredMinimumSize(): number | undefined {
        return this._baseMinimumSize;
    }

    get configuredMaximumSize(): number {
        return this._expandedMaximumSize;
    }

    get configuredCollapsedSize(): number {
        return this._baseCollapsedSize;
    }

    constructor(
        options: EdgeGroupOptions,
        group: IEdgeGroupHost,
        orientation: 'horizontal' | 'vertical',
        axis: IEdgeGroupAxis = UNBOUNDED_AXIS
    ) {
        this._group = group;
        this._orientation = orientation;

        group.element.classList.add('dv-edge-group');
        group.element.dataset.testid = `dv-edge-group-${options.id}`;

        this._baseCollapsedSize = options.collapsedSize ?? 35;
        this._baseMinimumSize = options.minimumSize;
        this._axis = axis;
        this._expandedMaximumSize =
            options.maximumSize ?? Number.POSITIVE_INFINITY;

        this._lastExpandedSize = options.initialSize ?? 200;

        if (options.collapsed) {
            this._isCollapsed = true;
            group.element.classList.add('dv-edge-collapsed');
        }

        this._observeTabStrip();
    }

    /**
     * Watch the group's tab strip so the collapsed size follows the live tab
     * height. The strip's cross-axis size (height for top/bottom, width for
     * left/right) is exactly what a collapsed edge group should occupy; a
     * ResizeObserver keeps them in sync when the tab height changes at runtime.
     */
    private _observeTabStrip(): void {
        const strip = this._group.element.querySelector(
            '.dv-tabs-and-actions-container'
        ) as HTMLElement | null;
        if (!strip) {
            return;
        }
        this._tabSizeDisposables.addDisposables(
            watchElementResize(strip, () => {
                // a strip moved across the edge (e.g. a pinned group's bottom
                // tabs) spans the whole group, so its size is meaningless here
                const { headerPosition } = this._group;
                const stripIsVertical =
                    headerPosition === 'left' || headerPosition === 'right';
                if (stripIsVertical !== (this._orientation === 'horizontal')) {
                    return;
                }
                this._applyMeasuredTabSize(
                    this._orientation === 'vertical'
                        ? strip.offsetHeight
                        : strip.offsetWidth
                );
            })
        );
    }

    /**
     * Apply a freshly-measured tab-strip cross size. When the group is
     * collapsed this resizes it in the parent splitview so the collapsed strip
     * always shows the full tab height.
     */
    private _applyMeasuredTabSize(size: number): void {
        if (size <= 0 || size === this._measuredTabSize) {
            return;
        }
        this._measuredTabSize = size;
        if (this._isCollapsed) {
            this._onDidChange.fire({ size: this.collapsedSize });
        }
    }

    layout(size: number, orthogonalSize: number): void {
        // Track the expanded size through sash drags. A hidden view is laid
        // out at zero, and one in a splitview with no extent yet at its
        // minimum; neither is a size to come back to.
        if (!this._isCollapsed && this._isVisible && this._axis.size > 0) {
            this._lastExpandedSize = size;
        }

        // horizontal (left/right): size=width, orthogonalSize=height → layout(width, height)
        // vertical (top/bottom): size=height, orthogonalSize=width → layout(width, height)
        if (this._orientation === 'horizontal') {
            this._group.layout(size, orthogonalSize);
        } else {
            this._group.layout(orthogonalSize, size);
        }
    }

    setCollapsed(collapsed: boolean): void {
        if (this._isCollapsed === collapsed) {
            return;
        }
        this._isCollapsed = collapsed;
        this._group.element.classList.toggle('dv-edge-collapsed', collapsed);
        // ShellManager calls resizeView directly after this; no _onDidChange needed
    }

    setVisible(visible: boolean): void {
        // the parent splitview manages visibility; only the flag is kept
        this._isVisible = visible;
    }

    /**
     * Set the expanded size without triggering a layout: from serialized
     * state (before setCollapsed(true) during fromJSON, so that expanding
     * restores the right size) or from an explicit resize.
     */
    restoreExpandedSize(size: number): void {
        this._lastExpandedSize = size;
    }

    /**
     * Apply a new base collapsed size and base minimum size after a theme
     * change. Base values come from the original config. A live measured tab
     * size (if any) continues to win over the base collapsed size.
     */
    updateSizing(
        baseCollapsedSize: number,
        baseMinimumSize: number | undefined
    ): void {
        this._baseCollapsedSize = baseCollapsedSize;
        this._baseMinimumSize = baseMinimumSize;
    }

    dispose(): void {
        this._tabSizeDisposables.dispose();
        this._onDidChange.dispose();
    }
}

/** The least room the grid is left with, whatever its groups need. */
const MINIMUM_GRID_SIZE = 100;

/** What the groups in the grid need; read as it is on each layout. */
export interface IGridLimits {
    readonly minimumWidth: number;
    readonly minimumHeight: number;
}

const NO_GRID_LIMITS: IGridLimits = { minimumWidth: 0, minimumHeight: 0 };

/**
 * The least size of `view`, which holds the grid, on `axis`: what the groups
 * in the grid need, or without room for that, what the edge groups at their
 * minimum leave.
 */
function minimumGridSize(axis: Splitview, view: IView, needed: number): number {
    const available = axis.size - axis.minimumSizeBeside(view);
    return Math.max(MINIMUM_GRID_SIZE, Math.min(needed, available));
}

class CenterView implements IView {
    readonly priority = LayoutPriority.High;
    readonly maximumSize = Number.POSITIVE_INFINITY;

    /** The splitview this view sits in. */
    axis: Splitview | undefined;

    get minimumSize(): number {
        return this.axis
            ? minimumGridSize(this.axis, this, this._limits.minimumHeight)
            : MINIMUM_GRID_SIZE;
    }

    private readonly _onDidChange = new Emitter<{
        size?: number;
        orthogonalSize?: number;
    }>();
    readonly onDidChange: Event<{ size?: number; orthogonalSize?: number }> =
        this._onDidChange.event;

    get element(): HTMLElement {
        return this._dockviewElement;
    }

    constructor(
        private readonly _dockviewElement: HTMLElement,
        private readonly _layoutDockview: (
            width: number,
            height: number
        ) => void,
        private readonly _limits: IGridLimits
    ) {}

    layout(size: number, orthogonalSize: number): void {
        // Lives in a VERTICAL middle-column splitview:
        // size = height alloc, orthogonalSize = width
        this._layoutDockview(orthogonalSize, size);
    }

    setVisible(_visible: boolean): void {
        // center is always visible
    }

    dispose(): void {
        this._onDidChange.dispose();
    }
}

/**
 * The vertical centre column: top (optional) | center | bottom (optional).
 * This view sits between the left and right edge panels in the outer
 * horizontal splitview, so its primary axis is width (horizontal).
 */
class MiddleColumnView implements IView, IDisposable {
    private readonly _element: HTMLElement;
    private readonly _splitview: Splitview;
    private readonly _onDidChange = new Emitter<{
        size?: number;
        orthogonalSize?: number;
    }>();

    readonly onDidChange: Event<{ size?: number; orthogonalSize?: number }> =
        this._onDidChange.event;
    readonly maximumSize = Number.POSITIVE_INFINITY;
    readonly priority = LayoutPriority.High;

    get minimumSize(): number {
        return minimumGridSize(
            this._outerAxis,
            this,
            this._limits.minimumWidth
        );
    }

    private _topIndex: number | undefined;
    private _centerIndex: number;
    private _bottomIndex: number | undefined;

    get element(): HTMLElement {
        return this._element;
    }

    constructor(
        centerView: CenterView,
        private readonly _outerAxis: Splitview,
        private readonly _limits: IGridLimits,
        gap = 0
    ) {
        this._element = document.createElement('div');
        this._element.className = 'dv-shell-middle-column';
        this._element.style.height = '100%';
        this._element.style.width = '100%';

        this._splitview = new Splitview(this._element, {
            orientation: Orientation.VERTICAL,
            proportionalLayout: false,
            margin: gap,
            // every sash here borders an edge group: evening one out would
            // give a sidebar half the dock
            disableSashDoubleClick: true,
        });

        centerView.axis = this._splitview;
        this._centerIndex = 0;
        this._splitview.addView(centerView, { type: 'distribute' }, 0);
    }

    addTopView(view: EdgeGroupView, initialSize: number): void {
        // Insert before center
        this._splitview.addView(view, initialSize, 0);
        this._topIndex = 0;
        this._centerIndex += 1;
        if (this._bottomIndex !== undefined) {
            this._bottomIndex += 1;
        }
    }

    addBottomView(view: EdgeGroupView, initialSize: number): void {
        // Append after center (and any existing bottom; shouldn't happen but safe)
        const newIndex = this._splitview.length;
        this._splitview.addView(view, initialSize, newIndex);
        this._bottomIndex = newIndex;
    }

    removeView(position: 'top' | 'bottom'): void {
        const index = position === 'top' ? this._topIndex : this._bottomIndex;
        if (index === undefined) {
            return;
        }
        this._splitview.removeView(index);
        if (position === 'top') {
            this._topIndex = undefined;
            // center (and bottom if present) shift down by one
            this._centerIndex -= 1;
            if (this._bottomIndex !== undefined) {
                this._bottomIndex -= 1;
            }
        } else {
            this._bottomIndex = undefined;
            // center and top are unaffected
        }
    }

    layout(size: number, orthogonalSize: number): void {
        // Outer horizontal splitview: size = width, orthogonalSize = height
        // Inner vertical splitview: layout(height, width)
        this._splitview.layout(orthogonalSize, size);
    }

    setVisible(_visible: boolean): void {
        // middle column is always visible
    }

    setViewVisible(position: 'top' | 'bottom', visible: boolean): void {
        const index = position === 'top' ? this._topIndex : this._bottomIndex;
        if (index !== undefined) {
            this._splitview.setViewVisible(index, visible);
        }
    }

    isViewVisible(position: 'top' | 'bottom'): boolean {
        const index = position === 'top' ? this._topIndex : this._bottomIndex;
        if (index !== undefined) {
            return this._splitview.isViewVisible(index);
        }
        return false;
    }

    getViewSize(position: 'top' | 'bottom'): number {
        const index = position === 'top' ? this._topIndex : this._bottomIndex;
        if (index !== undefined) {
            return this._splitview.getViewSize(index);
        }
        return 0;
    }

    getViewCachedVisibleSize(position: 'top' | 'bottom'): number | undefined {
        const index = position === 'top' ? this._topIndex : this._bottomIndex;
        if (index !== undefined) {
            return this._splitview.getViewCachedVisibleSize(index);
        }
        return undefined;
    }

    resizeView(position: 'top' | 'bottom', size: number): void {
        const index = position === 'top' ? this._topIndex : this._bottomIndex;
        if (index !== undefined) {
            this._splitview.resizeView(index, size);
        }
    }

    /** The inner splitview, as the axis its edge views read. */
    get axis(): Splitview {
        return this._splitview;
    }

    updateMargin(gap: number): void {
        this._splitview.margin = gap;
    }

    /** Disables the sashes of the top/bottom edge groups. */
    get disabled(): boolean {
        return this._splitview.disabled;
    }

    set disabled(value: boolean) {
        this._splitview.disabled = value;
    }

    dispose(): void {
        this._onDidChange.dispose();
        this._splitview.dispose();
    }
}

export class ShellManager implements IDisposable {
    private readonly _outerSplitview: Splitview;
    private readonly _middleColumn: MiddleColumnView;
    private readonly _shellElement: HTMLElement;

    private _topView: EdgeGroupView | undefined;
    private _bottomView: EdgeGroupView | undefined;
    private _leftView: EdgeGroupView | undefined;
    private _rightView: EdgeGroupView | undefined;

    // Indices in the outer HORIZONTAL splitview
    private _leftIndex: number | undefined;
    private _middleIndex: number;
    private _rightIndex: number | undefined;

    private readonly _disposables = new CompositeDisposable();

    /** An edge group's sash was dragged. */
    readonly onDidSashEnd: Event<void>;

    // Retained for updateTheme() recalculations.
    private readonly _viewConfigs = new Map<
        EdgeGroupPosition,
        EdgeGroupOptions
    >();
    // Sizes a group could not take when they were requested (hidden, or no
    // extent yet), applied as soon as it can.
    private readonly _pendingSizes = new Map<EdgeGroupPosition, number>();
    private _currentWidth = 0;
    private _currentHeight = 0;
    private _hasHadSize = false;
    private _defaultCollapsedSize: number;

    constructor(
        container: HTMLElement,
        dockviewElement: HTMLElement,
        layoutGrid: (width: number, height: number) => void,
        gap = 0,
        defaultCollapsedSize = 35,
        gridLimits: IGridLimits = NO_GRID_LIMITS
    ) {
        this._defaultCollapsedSize = defaultCollapsedSize;

        this._shellElement = document.createElement('div');
        this._shellElement.className = 'dv-shell';
        this._shellElement.style.height = '100%';
        this._shellElement.style.width = '100%';
        this._shellElement.style.position = 'relative';
        container.appendChild(this._shellElement);

        this._outerSplitview = new Splitview(this._shellElement, {
            orientation: Orientation.HORIZONTAL,
            proportionalLayout: false,
            margin: gap,
            // edge group sashes, as in the inner splitview
            disableSashDoubleClick: true,
        });

        const centerView = new CenterView(
            dockviewElement,
            layoutGrid,
            gridLimits
        );
        this._middleColumn = new MiddleColumnView(
            centerView,
            this._outerSplitview,
            gridLimits,
            gap
        );
        this.onDidSashEnd = Event.any(
            this._outerSplitview.onDidSashEnd,
            this._middleColumn.axis.onDidSashEnd
        );
        this._middleIndex = 0;
        this._outerSplitview.addView(
            this._middleColumn,
            { type: 'distribute' },
            0
        );

        this._disposables.addDisposables(
            watchElementResize(this._shellElement, (entry) => {
                /**
                 * When the shell (or an ancestor) becomes hidden — e.g. a
                 * nested dockview whose `onlyWhenVisible` host panel is
                 * deactivated — the element collapses to (0, 0) or is detached
                 * from the DOM. Propagating that zero size would relayout the
                 * edge-group splitview at 0, clamping the low-priority edge
                 * groups down to their minimum size and destroying the user's
                 * sizing. Skip these cases so sizes are preserved while hidden;
                 * mirrors the guard in the `Resizable` base class. See #1495.
                 *
                 * offsetParent === null is equivalent to display: none on the
                 * element or one of its ancestors.
                 * @see https://developer.mozilla.org/en-US/docs/Web/API/HTMLElement/offsetParent
                 */
                if (!this._shellElement.offsetParent) {
                    return;
                }

                if (!isInDocument(this._shellElement)) {
                    return;
                }

                const width = Math.round(entry.contentRect.width);
                const height = Math.round(entry.contentRect.height);

                // A visible but collapsed container (a flex or grid parent
                // that has not resolved, a zero-height slot) has no size
                // either: keep the last one, as `layoutFromElement` does.
                if (width === 0 || height === 0) {
                    return;
                }
                if (
                    width === this._currentWidth &&
                    height === this._currentHeight
                ) {
                    return;
                }
                this.layout(width, height);
            }),
            this._outerSplitview,
            this._middleColumn,
            centerView
        );
    }

    get element(): HTMLElement {
        return this._shellElement;
    }

    /**
     * The dock's `locked` option. The edge groups are resized with the sashes
     * of the shell's own splitviews (left/right in the outer one, top/bottom
     * in the middle column), so locking disables both.
     */
    get locked(): boolean {
        return this._outerSplitview.disabled;
    }

    set locked(value: boolean) {
        this._outerSplitview.disabled = value;
        this._middleColumn.disabled = value;
    }

    /**
     * Add an edge group view at the given position. The view wraps the
     * provided group element inside the shell's splitview layout.
     * Throws if a group at this position is already registered.
     */
    addEdgeView(
        position: EdgeGroupPosition,
        options: EdgeGroupOptions,
        group: IEdgeGroupHost
    ): EdgeGroupView {
        if (this.hasEdgeGroup(position)) {
            throw new Error(
                `dockview: edge group already registered at position '${position}'`
            );
        }

        this._viewConfigs.set(position, options);

        const view = new EdgeGroupView(
            {
                ...options,
                collapsedSize:
                    options.collapsedSize ?? this._defaultCollapsedSize,
            },
            group,
            isHorizontal(position) ? 'horizontal' : 'vertical',
            this._axisFor(position)
        );

        // A collapsed view's strip is its locked min and max.
        const initialSize = view.isCollapsed
            ? view.collapsedSize
            : view.lastExpandedSize;

        switch (position) {
            case 'left':
                // Insert before the middle column
                this._outerSplitview.addView(view, initialSize, 0);
                this._leftIndex = 0;
                this._middleIndex += 1;
                if (this._rightIndex !== undefined) {
                    this._rightIndex += 1;
                }
                this._leftView = view;
                break;
            case 'right':
                // Append after the middle column
                {
                    const idx = this._outerSplitview.length;
                    this._outerSplitview.addView(view, initialSize, idx);
                    this._rightIndex = idx;
                    this._rightView = view;
                }
                break;
            case 'top':
                this._middleColumn.addTopView(view, initialSize);
                this._topView = view;
                break;
            case 'bottom':
                this._middleColumn.addBottomView(view, initialSize);
                this._bottomView = view;
                break;
        }

        this._disposables.addDisposables(view);

        // With no extent yet, splitview clamps the add down to the minimum
        // size, so hold the requested size for the first layout.
        if (!view.isCollapsed && !this._canResize(position)) {
            this._pendingSizes.set(position, initialSize);
        }

        // The axis has one more visible view and one more gap to make room
        // for.
        this._relayout();

        return view;
    }

    /**
     * Lay out from the shell's current size.
     *
     * The ResizeObserver above only reports asynchronously, so between
     * construction and its first callback the shell believes it has no size -
     * and any layout built in that window (panels added straight after
     * `createDockview`, say) resolves its sizes against zero and collapses to
     * minimums, permanently. Seeding the size synchronously gives that work
     * the real dimensions. Same guards as the observer: a detached or hidden
     * shell has no size worth propagating.
     */
    layoutFromElement(): void {
        if (
            !this._shellElement.offsetParent ||
            !isInDocument(this._shellElement)
        ) {
            return;
        }

        const width = Math.round(this._shellElement.clientWidth);
        const height = Math.round(this._shellElement.clientHeight);

        if (width === 0 || height === 0) {
            return;
        }

        this.layout(width, height);
    }

    /** Whether the shell has been laid out at a non-zero size. */
    get hasHadSize(): boolean {
        return this._hasHadSize;
    }

    layout(width: number, height: number): void {
        this._currentWidth = width;
        this._currentHeight = height;
        if (width > 0 && height > 0) {
            this._hasHadSize = true;
        }
        // Outer splitview is HORIZONTAL: layout(size=width, orthogonalSize=height)
        this._outerSplitview.layout(width, height);
        this._flushPendingSizes();
    }

    /**
     * Called when the active theme changes. Updates splitview margins and
     * edge-group collapsed sizes so the layout matches the new theme's gap
     * and tab-strip dimensions.
     */
    updateTheme(gap: number, defaultCollapsedSize: number): void {
        this._defaultCollapsedSize = defaultCollapsedSize;

        // Update splitview margins.
        this._outerSplitview.margin = gap;
        this._middleColumn.updateMargin(gap);

        this._applyThemeSizing();
        this._relayout();
    }

    /** Has the edge groups make room for what the grid now needs. */
    settle(): void {
        this._outerSplitview.settle();
        this._middleColumn.axis.settle();
    }

    /** The splitview `position`'s view sits in. */
    private _axisFor(position: EdgeGroupPosition): Splitview {
        return isHorizontal(position)
            ? this._outerSplitview
            : this._middleColumn.axis;
    }

    /**
     * The number of views visible on `position`'s axis once the group there
     * is visible: the centre, the group itself and, if it is visible, the
     * group on the opposite edge. A saved state for a registered opposite
     * edge wins over its live state. This is the `n` behind the gap share a
     * persisted edge-group size carries (see `toJSON`).
     */
    private _axisVisibleCount(
        position: EdgeGroupPosition,
        saved?: SerializedEdgeGroups
    ): number {
        const opposite = OPPOSITE_EDGE[position];
        if (!this.hasEdgeGroup(opposite)) {
            return 2;
        }
        const savedOpposite = saved?.[opposite];
        const oppositeVisible =
            savedOpposite !== undefined
                ? !!savedOpposite.visible
                : this.isEdgeGroupVisible(opposite);
        return 2 + (oppositeVisible ? 1 : 0);
    }

    /** Re-derive every edge view's base sizing from its original config and
     *  the current defaults. */
    private _applyThemeSizing(): void {
        for (const position of EDGE_POSITIONS) {
            const view = this._getView(position);
            const baseCfg = this._viewConfigs.get(position);
            if (view && baseCfg) {
                view.updateSizing(
                    baseCfg.collapsedSize ?? this._defaultCollapsedSize,
                    baseCfg.minimumSize
                );
            }
        }
    }

    /**
     * Lay the shell out again at its current size, once it has one. The
     * splitviews clamp every view to its current constraints and make room
     * for the gaps between the views now visible.
     */
    private _relayout(): void {
        if (this._currentWidth > 0 && this._currentHeight > 0) {
            this.layout(this._currentWidth, this._currentHeight);
        }
    }

    /** The size the view is laid out at in its splitview. */
    private _viewSize(position: EdgeGroupPosition): number {
        switch (position) {
            case 'left':
                return this._leftIndex === undefined
                    ? 0
                    : this._outerSplitview.getViewSize(this._leftIndex);
            case 'right':
                return this._rightIndex === undefined
                    ? 0
                    : this._outerSplitview.getViewSize(this._rightIndex);
            case 'top':
            case 'bottom':
                return this._middleColumn.getViewSize(position);
        }
    }

    removeEdgeView(position: EdgeGroupPosition): void {
        const view = this._getView(position);
        if (!view) {
            return;
        }

        switch (position) {
            case 'left':
                this._outerSplitview.removeView(this._leftIndex!);
                this._leftIndex = undefined;
                this._leftView = undefined;
                // middle and right shift left by one
                this._middleIndex -= 1;
                if (this._rightIndex !== undefined) {
                    this._rightIndex -= 1;
                }
                break;
            case 'right':
                this._outerSplitview.removeView(this._rightIndex!);
                this._rightIndex = undefined;
                this._rightView = undefined;
                break;
            case 'top':
                this._middleColumn.removeView('top');
                this._topView = undefined;
                break;
            case 'bottom':
                this._middleColumn.removeView('bottom');
                this._bottomView = undefined;
                break;
        }

        // Deregister before disposing to avoid double-dispose when ShellManager
        // itself is eventually disposed.
        this._disposables.removeDisposable(view);
        view.dispose();

        this._viewConfigs.delete(position);
        this._pendingSizes.delete(position);

        // The axis has one fewer visible view, and one fewer gap to hold.
        this._relayout();
    }

    hasEdgeGroup(position: EdgeGroupPosition): boolean {
        switch (position) {
            case 'top':
                return this._topView !== undefined;
            case 'bottom':
                return this._bottomView !== undefined;
            case 'left':
                return this._leftView !== undefined;
            case 'right':
                return this._rightView !== undefined;
        }
    }

    setEdgeGroupVisible(position: EdgeGroupPosition, visible: boolean): void {
        switch (position) {
            case 'left':
                if (this._leftIndex !== undefined) {
                    this._outerSplitview.setViewVisible(
                        this._leftIndex,
                        visible
                    );
                }
                break;
            case 'right':
                if (this._rightIndex !== undefined) {
                    this._outerSplitview.setViewVisible(
                        this._rightIndex,
                        visible
                    );
                }
                break;
            case 'top':
            case 'bottom':
                this._middleColumn.setViewVisible(position, visible);
                break;
        }

        if (visible) {
            // a hidden view is pinned to zero, so any held size waits for this
            this._flushPendingSizes();
        }
    }

    isEdgeGroupVisible(position: EdgeGroupPosition): boolean {
        switch (position) {
            case 'left':
                if (this._leftIndex !== undefined) {
                    return this._outerSplitview.isViewVisible(this._leftIndex);
                }
                return false;
            case 'right':
                if (this._rightIndex !== undefined) {
                    return this._outerSplitview.isViewVisible(this._rightIndex);
                }
                return false;
            case 'top':
            case 'bottom':
                return this._middleColumn.isViewVisible(position);
        }
    }

    setEdgeGroupCollapsed(
        position: EdgeGroupPosition,
        collapsed: boolean
    ): void {
        const view = this._getView(position);
        if (!view) {
            return;
        }
        view.setCollapsed(collapsed);
        if (collapsed) {
            // the strip size wins; a later expand uses the recorded expanded size
            this._pendingSizes.delete(position);
            this._resizeView(position, view.collapsedSize);
        } else {
            this.resizeEdgeGroup(position, view.lastExpandedSize);
        }
    }

    /**
     * Resize the edge group at `position` along its primary axis (width for
     * `left`/`right`, height for `top`/`bottom`), clamped by the group's
     * constraints and the space available. Where `groupApi.setSize` lands.
     *
     * The size becomes the group's expanded size, so a collapsed group keeps
     * its strip and takes it on expand, and it survives a `toJSON` round-trip.
     */
    resizeEdgeGroup(position: EdgeGroupPosition, size: number): void {
        const view = this._getView(position);
        if (!view || !Number.isFinite(size)) {
            return;
        }

        const target = size;
        if (target <= 0) {
            return;
        }

        view.restoreExpandedSize(target);

        if (view.isCollapsed) {
            this._pendingSizes.delete(position);
            return;
        }

        if (this._canResize(position)) {
            this._pendingSizes.delete(position);
            this._resizeView(position, target);
        } else {
            this._pendingSizes.set(position, target);
        }
    }

    /** A resize lands only on a visible view (a hidden one is pinned to zero)
     *  whose splitview has extent to distribute. */
    private _canResize(position: EdgeGroupPosition): boolean {
        return (
            this.isEdgeGroupVisible(position) &&
            this._axisFor(position).size > 0
        );
    }

    private _resizeView(position: EdgeGroupPosition, size: number): void {
        switch (position) {
            case 'left':
                if (this._leftIndex !== undefined) {
                    this._outerSplitview.resizeView(this._leftIndex, size);
                }
                break;
            case 'right':
                if (this._rightIndex !== undefined) {
                    this._outerSplitview.resizeView(this._rightIndex, size);
                }
                break;
            case 'top':
            case 'bottom':
                this._middleColumn.resizeView(position, size);
                break;
        }
    }

    private _flushPendingSizes(): void {
        if (this._pendingSizes.size === 0) {
            return;
        }
        for (const [position, size] of this._pendingSizes) {
            const view = this._getView(position);
            if (!view || view.isCollapsed || !this._canResize(position)) {
                continue;
            }
            this._pendingSizes.delete(position);
            this._resizeView(position, size);
        }
    }

    isEdgeGroupCollapsed(position: EdgeGroupPosition): boolean {
        return this._getView(position)?.isCollapsed ?? false;
    }

    /** The size an edge group expands to (its pre-collapse size), used to size
     *  the auto-hide peek overlay. */
    getEdgeGroupExpandedSize(position: EdgeGroupPosition): number {
        return this._getView(position)?.lastExpandedSize ?? 0;
    }

    private _getView(position: EdgeGroupPosition): EdgeGroupView | undefined {
        switch (position) {
            case 'top':
                return this._topView;
            case 'bottom':
                return this._bottomView;
            case 'left':
                return this._leftView;
            case 'right':
                return this._rightView;
        }
    }

    toJSON(): SerializedEdgeGroups {
        const edgeGroups: SerializedEdgeGroups = {};
        for (const position of EDGE_POSITIONS) {
            const view = this._getView(position);
            if (!view) {
                continue;
            }
            const visible = this.isEdgeGroupVisible(position);
            // The persisted size is the group's extent on its axis: the size
            // it renders at when expanded plus an even share of the gaps
            // between the views visible there. It sums with its neighbours to
            // the axis and does not depend on the theme's gap, so a layout
            // saved under one theme loads the same under another.
            edgeGroups[position] = {
                size: toExtent(
                    this._expandedSize(view, position, visible),
                    this._axisFor(position).margin,
                    this._axisVisibleCount(position)
                ),
                visible,
                collapsed: view.isCollapsed || undefined,
                // The user-configured constraints, so the auto-create fromJSON
                // path restores them. Infinity isn't JSON-representable, so an
                // unconfigured maximum is omitted and falls back to the default.
                minimumSize: view.configuredMinimumSize,
                maximumSize: Number.isFinite(view.configuredMaximumSize)
                    ? view.configuredMaximumSize
                    : undefined,
                collapsedSize: view.configuredCollapsedSize,
            };
        }
        return edgeGroups;
    }

    /** The size to restore the group to. An expanded-but-hidden group has a
     *  size of 0, so fall back to its cached visible size (then
     *  lastExpandedSize); otherwise re-showing snaps to minimumSize. */
    private _expandedSize(
        view: EdgeGroupView,
        position: EdgeGroupPosition,
        visible: boolean
    ): number {
        if (view.isCollapsed) {
            return view.lastExpandedSize;
        }
        // a held size is the size the group will take, so persist that
        // rather than the size it is stranded at
        const pending = this._pendingSizes.get(position);
        if (pending !== undefined) {
            return pending;
        }
        if (!visible) {
            return this._cachedVisibleSize(position) ?? view.lastExpandedSize;
        }
        return this._viewSize(position);
    }

    /** The size a hidden view had when it was last visible. */
    private _cachedVisibleSize(
        position: EdgeGroupPosition
    ): number | undefined {
        switch (position) {
            case 'left':
                return this._leftIndex === undefined
                    ? undefined
                    : this._outerSplitview.getViewCachedVisibleSize(
                          this._leftIndex
                      );
            case 'right':
                return this._rightIndex === undefined
                    ? undefined
                    : this._outerSplitview.getViewCachedVisibleSize(
                          this._rightIndex
                      );
            case 'top':
            case 'bottom':
                return this._middleColumn.getViewCachedVisibleSize(position);
        }
    }

    fromJSON(data: SerializedEdgeGroups): void {
        // the open groups last, once the others are out of their way: a group
        // that has to make room for another does not get it back
        const isOpen = (position: EdgeGroupPosition) =>
            !!data[position]?.visible && !data[position]?.collapsed;
        const positions = [
            ...EDGE_POSITIONS.filter((position) => !isOpen(position)),
            ...EDGE_POSITIONS.filter(isOpen),
        ];
        for (const position of positions) {
            const state = data[position];
            const view = this._getView(position);
            if (!state || !view) {
                continue;
            }

            // the persisted size is an extent (see `toJSON`); take the gap
            // share back out to get the size the group expands to
            const size = fromExtent(
                state.size,
                this._axisFor(position).margin,
                this._axisVisibleCount(position, data)
            );

            // Always restore the expanded size first. toJSON always records the
            // expanded size (even when collapsed), so it must be applied before
            // setCollapsed locks min/max to collapsedSize.
            view.restoreExpandedSize(size);
            view.setCollapsed(state.collapsed ?? false);

            if (state.collapsed) {
                this._pendingSizes.delete(position);
                this._resizeView(position, view.collapsedSize);
            } else {
                // via resizeEdgeGroup so a restore onto a shell with no extent
                // yet is held for the first layout rather than clamped away
                this.resizeEdgeGroup(position, size);
            }

            // both ways: showing also flushes the size restored above
            this.setEdgeGroupVisible(position, !!state.visible);
        }
    }

    dispose(): void {
        this._disposables.dispose();
        this._shellElement.remove();
    }
}
