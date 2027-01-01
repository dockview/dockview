import { DockviewApi } from '../api/component.api';
import { getPanelData, PanelTransfer } from '../dnd/dataTransfer';
import { Droptarget, Position } from '../dnd/droptarget';
import { DockviewComponent, DockviewOrigin } from './dockviewComponent';
import {
    addClasses,
    borderInsideSize,
    getActiveElement,
    isAncestor,
    removeClasses,
    toggleClass,
    watchElementResize,
} from '../dom';
import {
    addDisposableListener,
    DockviewEvent,
    Emitter,
    Event,
} from '../events';
import {
    DockviewGroupDropLocation,
    DockviewWillShowOverlayLocationEvent,
} from './events';
import { IViewSize } from '../gridview/gridview';
import type { Size } from '../types';
import { CompositeDisposable, IDisposable } from '../lifecycle';
import { RunOnceScheduler } from '../runOnceScheduler';
import {
    IPanel,
    PanelInitParameters,
    PanelUpdateEvent,
    Parameters,
} from '../panel/types';
import {
    ContentContainer,
    IContentContainer,
} from './components/panel/content';
import {
    GroupDragEvent,
    ITabsContainer,
    TabDragEvent,
    TabDropIndexEvent,
    TabDropResolver,
    TabsContainer,
} from './components/titlebar/tabsContainer';
import { IWatermarkRenderer } from './types';
import { DockviewGroupPanel } from './dockviewGroupPanel';
import { IDockviewPanel } from './dockviewPanel';
import { activeLast } from './panelRemovalOrder';
import { EdgeGroupTitleBar, TabDropResolution } from './moduleContracts';
import {
    DockviewDndOverlayEvent,
    DockviewUnhandledDragOverEvent,
    DockviewHeaderDirection,
    DockviewHeaderPosition,
    TabStripTarget,
} from './options';
import { OverlayRenderContainer } from '../overlay/overlayRenderContainer';
import { TitleEvent } from '../api/dockviewPanelApi';
import { Constraints } from '../gridview/gridviewPanel';
import { DropTargetAnchorContainer } from '../dnd/dropTargetAnchorContainer';
import {
    TabGroup,
    ITabGroup,
    SerializedTabGroup,
    TabGroupOptions,
} from './tabGroup';
import { EdgeGroupPosition } from './dockviewShell';
import { StripTarget, TabStrip } from './tabStrip';
import {
    flatIndexOfTarget,
    resolvePanelPlacement,
    tabGroupOfTarget,
} from './panelPlacement';

interface GroupMoveEvent {
    groupId: string;
    itemId?: string;
    target: Position;
    /** Where the moved panel, group or tab group lands in the tab strip. */
    at?: TabStripTarget<ITabGroup>;
    /** The tab group being moved, for a tab group drag. */
    tabGroupId?: string;
}

interface CoreGroupOptions {
    locked?: DockviewGroupPanelLocked;
    hideHeader?: boolean;
    headerPosition?: 'top' | 'bottom' | 'left' | 'right';
    skipSetActive?: boolean;
    constraints?: Partial<Constraints>;
    initialWidth?: number;
    initialHeight?: number;
}

export interface GroupOptions extends CoreGroupOptions {
    readonly panels?: IDockviewPanel[];
    readonly activePanel?: IDockviewPanel;
    readonly id?: string;
}

export interface GroupPanelViewState extends CoreGroupOptions {
    views: string[];
    activeView?: string;
    id: string;
    tabGroups?: SerializedTabGroup[];
}

export interface DockviewGroupChangeEvent {
    readonly panel: IDockviewPanel;
}

/**
 * Payload for the group-level `onDidActivePanelChange`. Extends
 * {@link DockviewGroupChangeEvent} with the {@link DockviewOrigin} so it mirrors
 * the component-level `DockviewActivePanelChangeEvent`. Both report whether the
 * change came from a user gesture or an API call.
 */
export interface DockviewGroupActivePanelChangeEvent
    extends DockviewGroupChangeEvent {
    readonly origin: DockviewOrigin;
}

export interface CreateTabGroupOptions extends TabGroupOptions {
    id?: string;
}

export class DockviewDidDropEvent extends DockviewEvent {
    /**
     * `PointerEvent` for touch drags has no `dataTransfer`; use
     * `getData()` for the dockview payload regardless of input method.
     */
    get nativeEvent(): DragEvent | PointerEvent {
        return this.options.nativeEvent;
    }

    get position(): Position {
        return this.options.position;
    }

    get panel(): IDockviewPanel | undefined {
        return this.options.panel;
    }

    /**
     * For a drop on a group's tab bar, the tab index the drop landed at:
     * where a panel added in response belongs (`addPanel`'s `index`, or
     * `addGroupFromJSON` with `direction: 'within'`). `undefined` for a
     * drop on a group's content or a layout edge.
     */
    get index(): number | undefined {
        return this.options.index;
    }

    /**
     * For a drop on a group's tab bar, where in the tab strip it asks to
     * land: in a tab group, or at {@link index} outside one. `undefined` for
     * a drop on a group's content or a layout edge.
     */
    get at(): TabStripTarget<ITabGroup> | undefined {
        return this.options.at;
    }

    get group(): DockviewGroupPanel | undefined {
        return this.options.group;
    }

    get api(): DockviewApi {
        return this.options.api;
    }

    constructor(
        private readonly options: {
            readonly nativeEvent: DragEvent | PointerEvent;
            readonly position: Position;
            readonly panel?: IDockviewPanel;
            readonly index?: number;
            readonly at?: TabStripTarget<ITabGroup>;
            getData(): PanelTransfer | undefined;
            group?: DockviewGroupPanel;
            api: DockviewApi;
        }
    ) {
        super();
    }

    getData(): PanelTransfer | undefined {
        return this.options.getData();
    }
}

export class DockviewWillDropEvent extends DockviewDidDropEvent {
    private readonly _kind: DockviewGroupDropLocation;
    private readonly _edgeGroup: boolean;

    get kind(): DockviewGroupDropLocation {
        return this._kind;
    }

    /** The drop came from an edge-group drop zone (the dock-to-edge strip, or
     *  a resolver cell marked `edgeGroup`). */
    get edgeGroup(): boolean {
        return this._edgeGroup;
    }

    constructor(options: {
        readonly nativeEvent: DragEvent | PointerEvent;
        readonly position: Position;
        readonly panel?: IDockviewPanel;
        readonly index?: number;
        readonly at?: TabStripTarget<ITabGroup>;
        getData(): PanelTransfer | undefined;
        kind: DockviewGroupDropLocation;
        group?: DockviewGroupPanel;
        api: DockviewApi;
        edgeGroup?: boolean;
    }) {
        super(options);

        this._kind = options.kind;
        this._edgeGroup = !!options.edgeGroup;
    }
}

export interface IHeader {
    hidden: boolean;
    direction: DockviewHeaderDirection;
    /** Register a predicate that forces matching panels into the overflow
     *  dropdown regardless of horizontal fit (used by the MultiRowTabs module
     *  for the surplus rows beyond `overflow.maxRows`). No-op default. */
    setForcedOverflow(fn: (panelId: string) => boolean): void;
    /** Re-evaluate the overflow dropdown now (e.g. after the exclusion set
     *  changed). */
    refreshOverflow(): void;
    /** Enable/disable sticky-on-scroll for pinned tabs (PinnedTabs inline mode):
     *  pinned tabs freeze to the left edge as the strip scrolls. No-op default. */
    setPinnedSticky(enabled: boolean): void;
    /** Register a resolver for header drops against the pin boundary (used
     *  by the PinnedTabs module). Identity default. */
    setDropIndexResolver(fn: TabDropResolver): void;
    /** Mount (or clear, with `undefined`) a second tab row above the main strip
     *  (PinnedTabs `separate-row` mode). The module owns the element. */
    setPinnedRow(el: HTMLElement | undefined): void;
}

export type DockviewGroupPanelLocked = boolean | 'no-drop-target';

export interface IDockviewGroupPanelModel extends IPanel {
    readonly isActive: boolean;
    readonly size: number;
    readonly panels: IDockviewPanel[];
    readonly activePanel: IDockviewPanel | undefined;
    readonly header: IHeader;
    readonly isContentFocused: boolean;
    readonly onDidDrop: Event<DockviewDidDropEvent>;
    readonly onWillDrop: Event<DockviewWillDropEvent>;
    readonly onDidAddPanel: Event<DockviewGroupChangeEvent>;
    readonly onDidRemovePanel: Event<DockviewGroupChangeEvent>;
    /** The order of the tabs already in the group changed. */
    readonly onDidChangeTabOrder: Event<void>;
    /** Move panels whose pinned state changed into their section. */
    reconcilePinnedOrder(): void;
    /** Run `fire`, which fires pin changes for this group's panels, then
     *  re-sort the strip and refresh overflow once. */
    batchPinChanges(fire: () => void): void;
    readonly onDidActivePanelChange: Event<DockviewGroupActivePanelChangeEvent>;
    readonly onMove: Event<GroupMoveEvent>;
    /** Whether a tab group (chip) drop on the header at `index` goes ahead;
     *  see {@link DockviewGroupPanelModel.confirmTabGroupDrop}. */
    confirmTabGroupDrop(
        event: DragEvent | PointerEvent,
        index: number,
        data: PanelTransfer | undefined
    ): boolean;
    locked: DockviewGroupPanelLocked;
    headerPosition: DockviewHeaderPosition;
    setActive(isActive: boolean): void;
    initialize(): void;
    relayout(): void;
    readonly tabsListElement: HTMLElement;
    // state
    isPanelActive: (panel: IDockviewPanel) => boolean;
    indexOf(panel: IDockviewPanel): number;
    // panel lifecycle
    openPanel(
        panel: IDockviewPanel,
        options?: {
            index?: number;
            skipFocus?: boolean;
            skipSetPanelActive?: boolean;
            skipSetGroupActive?: boolean;
        }
    ): number;
    closePanel(panel: IDockviewPanel): void;
    closeAllPanels(): void;
    containsPanel(panel: IDockviewPanel): boolean;
    removePanel: (panelOrId: IDockviewPanel | string) => IDockviewPanel;
    /** Apply a panel's current `isHidden` flag to the tab strip and active
     *  panel. Called by `DockviewComponent.setPanelHidden` after the flag has
     *  been set on the panel. */
    updatePanelHidden(panel: IDockviewPanel): void;
    /** The panels that are not hidden, in tab order. */
    readonly visiblePanels: IDockviewPanel[];
    moveToNext(options?: {
        panel?: IDockviewPanel;
        suppressRoll?: boolean;
    }): void;
    moveToPrevious(options?: {
        panel?: IDockviewPanel;
        suppressRoll?: boolean;
    }): void;
    canDisplayOverlay(
        event: DragEvent | PointerEvent,
        position: Position,
        target: DockviewGroupDropLocation
    ): boolean;
    updateHeaderActions(): void;
    attachHeaderAction(
        slot: 'left' | 'right' | 'prefix',
        element: HTMLElement | undefined
    ): void;
}

export type DockviewGroupLocation =
    | { type: 'grid' }
    | { type: 'floating' }
    | { type: 'popout'; getWindow: () => Window; popoutUrl?: string }
    | { type: 'edge'; position: EdgeGroupPosition };

export class DockviewGroupPanelModel
    extends CompositeDisposable
    implements IDockviewGroupPanelModel
{
    private readonly tabsContainer: ITabsContainer;
    private readonly contentContainer: IContentContainer;
    private _activePanel: IDockviewPanel | undefined;
    private watermark?: IWatermarkRenderer;
    private _isGroupActive = false;
    private _locked: DockviewGroupPanelLocked = false;
    private _headerPosition: DockviewHeaderPosition | undefined;
    private _headerDirection: DockviewHeaderDirection | undefined;
    private _titleBar: EdgeGroupTitleBar | undefined;
    private _location: DockviewGroupLocation = { type: 'grid' };
    /**
     * The header (`dv-tabs-and-actions-container`) extent along its occupied
     * axis — `offsetHeight` for a top/bottom header, `offsetWidth` for a
     * left/right one — which `contentDimensions` subtracts from the group box.
     *
     * This was read via `offset*` on *every* `layout()`. Because the read comes
     * after the group's container styles were written, it forces a synchronous
     * reflow, and with N groups a single window-resize frame flushed layout N
     * times (measured: 24 forced reflows/frame at 24 groups, ~68% of resize
     * cost). The extent only changes when the header's tabs change (add/remove/
     * wrap), its axis flips, or it's hidden/shown — never during a plain
     * resize — so we cache it and invalidate on exactly those signals (plus a
     * `ResizeObserver` that also catches CSS/theme-driven height changes and
     * display:none transitions). `undefined` means "dirty; measure on read".
     */
    private _cachedHeaderSize: number | undefined;
    /** Replaces the content box while set, see `setContentSizeOverride`. */
    private _contentSizeOverride: Size | undefined;

    private mostRecentlyUsed: IDockviewPanel[] = [];
    private _overwriteRenderContainer: OverlayRenderContainer | null = null;
    private _overwriteDropTargetContainer: DropTargetAnchorContainer | null =
        null;

    private readonly _onDidChange = new Emitter<IViewSize | undefined>();
    readonly onDidChange: Event<IViewSize | undefined> =
        this._onDidChange.event;

    private _width = 0;
    private _height = 0;

    private readonly _panels: IDockviewPanel[] = [];
    private readonly _panelDisposables = new Map<string, IDisposable>();
    private readonly _tabGroupDisposables = new Map<string, IDisposable>();
    private readonly _pendingMicrotaskDisposables = new Set<IDisposable>();

    private readonly _onMove = new Emitter<GroupMoveEvent>();
    readonly onMove: Event<GroupMoveEvent> = this._onMove.event;

    private readonly _onDidDrop = new Emitter<DockviewDidDropEvent>();
    readonly onDidDrop: Event<DockviewDidDropEvent> = this._onDidDrop.event;

    private readonly _onWillDrop = new Emitter<DockviewWillDropEvent>();
    readonly onWillDrop: Event<DockviewWillDropEvent> = this._onWillDrop.event;

    private readonly _onWillShowOverlay =
        new Emitter<DockviewWillShowOverlayLocationEvent>();
    readonly onWillShowOverlay: Event<DockviewWillShowOverlayLocationEvent> =
        this._onWillShowOverlay.event;

    private readonly _onTabDragStart = new Emitter<TabDragEvent>();
    readonly onTabDragStart: Event<TabDragEvent> = this._onTabDragStart.event;

    private readonly _onGroupDragStart = new Emitter<GroupDragEvent>();
    readonly onGroupDragStart: Event<GroupDragEvent> =
        this._onGroupDragStart.event;

    private readonly _onDidAddPanel = new Emitter<DockviewGroupChangeEvent>();
    readonly onDidAddPanel: Event<DockviewGroupChangeEvent> =
        this._onDidAddPanel.event;

    private readonly _onDidPanelTitleChange = new Emitter<TitleEvent>();
    readonly onDidPanelTitleChange: Event<TitleEvent> =
        this._onDidPanelTitleChange.event;

    private readonly _onDidPanelParametersChange = new Emitter<Parameters>();
    readonly onDidPanelParametersChange: Event<Parameters> =
        this._onDidPanelParametersChange.event;

    private readonly _onDidPanelRendererChange = new Emitter<void>();
    readonly onDidPanelRendererChange: Event<void> =
        this._onDidPanelRendererChange.event;

    private readonly _onDidSettingsChange = new Emitter<void>();
    /** The group's lock, or whether or where its header is shown. */
    readonly onDidSettingsChange: Event<void> = this._onDidSettingsChange.event;

    private readonly _onDidRemovePanel =
        new Emitter<DockviewGroupChangeEvent>();
    readonly onDidRemovePanel: Event<DockviewGroupChangeEvent> =
        this._onDidRemovePanel.event;

    private readonly _onDidChangeTabOrder = new Emitter<void>();
    readonly onDidChangeTabOrder: Event<void> = this._onDidChangeTabOrder.event;

    private readonly _onDidActivePanelChange =
        new Emitter<DockviewGroupActivePanelChangeEvent>();
    readonly onDidActivePanelChange: Event<DockviewGroupActivePanelChangeEvent> =
        this._onDidActivePanelChange.event;

    private readonly _onDidClearActivePanel = new Emitter<void>();
    /** Fires when the group shows no panel: it is empty, or each of its tabs
     *  is in a collapsed tab group. */
    readonly onDidClearActivePanel: Event<void> =
        this._onDidClearActivePanel.event;

    private readonly _onUnhandledDragOver =
        new Emitter<DockviewDndOverlayEvent>();
    readonly onUnhandledDragOver: Event<DockviewDndOverlayEvent> =
        this._onUnhandledDragOver.event;

    /** Set while {@link batchPinChanges} fires pin changes, so the strip
     *  re-sorts once for all of them. */
    private _pinChangesBatched = false;

    private readonly _tabGroups: TabGroup[] = [];
    private readonly _tabGroupMap = new Map<string, TabGroup>();
    /** The source of truth for tab order and tab group membership;
     *  `_panels` is its flat order. */
    private readonly _strip = new TabStrip<IDockviewPanel>((panel) =>
        this._isPinned(panel)
    );
    private _tabGroupIdCounter = 0;
    private readonly _tabGroupUpdate = new RunOnceScheduler(
        () => this.tabsContainer.updateTabGroups(),
        'microtask'
    );

    private readonly _onDidCreateTabGroup = new Emitter<{
        tabGroup: ITabGroup;
    }>();
    readonly onDidCreateTabGroup = this._onDidCreateTabGroup.event;

    private readonly _onDidDestroyTabGroup = new Emitter<{
        tabGroup: ITabGroup;
    }>();
    readonly onDidDestroyTabGroup = this._onDidDestroyTabGroup.event;

    private readonly _onDidAddPanelToTabGroup = new Emitter<{
        tabGroup: ITabGroup;
        panelId: string;
    }>();
    readonly onDidAddPanelToTabGroup = this._onDidAddPanelToTabGroup.event;

    private readonly _onDidRemovePanelFromTabGroup = new Emitter<{
        tabGroup: ITabGroup;
        panelId: string;
    }>();
    readonly onDidRemovePanelFromTabGroup =
        this._onDidRemovePanelFromTabGroup.event;

    private readonly _onDidTabGroupChange = new Emitter<{
        tabGroup: ITabGroup;
    }>();
    readonly onDidTabGroupChange = this._onDidTabGroupChange.event;

    private readonly _onDidTabGroupCollapsedChange = new Emitter<{
        tabGroup: ITabGroup;
    }>();
    readonly onDidTabGroupCollapsedChange =
        this._onDidTabGroupCollapsedChange.event;

    private readonly _api: DockviewApi;

    get tabGroups(): readonly ITabGroup[] {
        return this._tabGroups;
    }

    get element(): HTMLElement {
        throw new Error('dockview: not supported');
    }

    get activePanel(): IDockviewPanel | undefined {
        return this._activePanel;
    }

    /** DOM id of the content container (the group's tabpanel), referenced by each tab's `aria-controls`. */
    get contentContainerId(): string {
        return this.contentContainer.element.id;
    }

    /** The group's content drop target; lets keyboard docking preview a drop here. */
    get contentDropTarget(): Droptarget {
        return this.contentContainer.dropTarget;
    }

    get locked(): DockviewGroupPanelLocked {
        return this._locked;
    }

    set locked(value: DockviewGroupPanelLocked) {
        const didChange = value !== this._locked;
        this._locked = value;

        toggleClass(
            this.container,
            'dv-locked-groupview',
            value === 'no-drop-target' || value
        );
        if (didChange) {
            this._onDidSettingsChange.fire();
        }
    }

    get isActive(): boolean {
        return this._isGroupActive;
    }

    get panels(): IDockviewPanel[] {
        return this._panels;
    }

    get visiblePanels(): IDockviewPanel[] {
        return this._panels.filter((panel) => !panel.isHidden);
    }

    get size(): number {
        return this._panels.length;
    }

    get isEmpty(): boolean {
        return this._panels.length === 0;
    }

    get hasWatermark(): boolean {
        return !!(
            this.watermark && this.container.contains(this.watermark.element)
        );
    }

    get header(): IHeader {
        return this.tabsContainer;
    }

    /** The scrollable tab list element (`.dv-tabs-container`), exposed for the
     *  multi-row wrap controller to measure rows / toggle the wrap class. */
    get tabsListElement(): HTMLElement {
        return this.tabsContainer.tabsListElement;
    }

    /** The panel whose tab owns `element` (the tab itself or a descendant of
     *  it), or `undefined` when the target isn't a tab. The robust inverse of a
     *  tab→panel lookup, with no positional/DOM-order assumptions. */
    getPanelForTab(element: Element): IDockviewPanel | undefined {
        return this.tabsContainer.getPanelForTab(element);
    }

    get isContentFocused(): boolean {
        const element = this.contentContainer.element;
        const activeElement = getActiveElement(element);
        if (!activeElement) {
            return false;
        }
        return isAncestor(activeElement, element);
    }

    get headerPosition(): DockviewHeaderPosition {
        return this._headerPosition ?? 'top';
    }

    set headerPosition(value: DockviewHeaderPosition) {
        const didChange = value !== this._headerPosition;
        this._headerPosition = value;
        // the header may have flipped axis (top/bottom <-> left/right), so the
        // cached extent (measured along the old axis) no longer applies
        this.invalidateHeaderSize();
        removeClasses(
            this.container,
            'dv-groupview-header-top',
            'dv-groupview-header-bottom',
            'dv-groupview-header-left',
            'dv-groupview-header-right'
        );
        addClasses(this.container, `dv-groupview-header-${value}`);

        const direction: DockviewHeaderDirection =
            value === 'top' || value === 'bottom' ? 'horizontal' : 'vertical';
        const previousDirection = this._headerDirection;
        this._headerDirection = direction;
        this.tabsContainer.direction = direction;
        this.header.direction = direction;

        // resize the content to fit the new header direction
        // if not, the panel will overflow the tabs container
        if (this.panels.length > 0) {
            this.layoutContent();
        }

        this.updateHeaderActions();

        // Signal a genuine horizontal↔vertical flip so features that lay out
        // per-axis (e.g. multi-row tab wrapping) can react. Fired after the
        // side effects above, and only on a real axis change, not on the
        // initial set, nor on a same-axis move (top↔bottom, left↔right).
        if (
            previousDirection !== undefined &&
            previousDirection !== direction
        ) {
            this.groupPanel?.api._onDidHeaderDirectionChange.fire({
                direction,
                position: value,
            });
        }
        if (didChange) {
            this._onDidSettingsChange.fire();
        }
    }

    get location(): DockviewGroupLocation {
        return this._location;
    }

    set location(value: DockviewGroupLocation) {
        this._location = value;

        toggleClass(this.container, 'dv-groupview-floating', false);
        toggleClass(this.container, 'dv-groupview-popout', false);
        toggleClass(this.container, 'dv-groupview-edge', false);

        // Mouse and touch drop targets must agree on accepted zones.
        const applyZones = (zones: Position[]): void => {
            this.contentContainer.dropTarget.setTargetZones(zones);
            this.contentContainer.pointerDropTarget.setTargetZones(zones);
        };

        switch (value.type) {
            case 'grid':
                applyZones(['top', 'bottom', 'left', 'right', 'center']);
                break;
            case 'floating':
                // Floating windows host their own nested gridview, so an edge
                // drop splits the window's layout just like the main grid.
                applyZones(['top', 'bottom', 'left', 'right', 'center']);

                toggleClass(this.container, 'dv-groupview-floating', true);

                break;
            case 'popout':
                // Popout windows host their own nested gridview, so an edge
                // drop splits the window's layout just like the main grid.
                applyZones(['top', 'bottom', 'left', 'right', 'center']);

                toggleClass(this.container, 'dv-groupview-popout', true);

                break;
            case 'edge':
                applyZones(['center']);

                toggleClass(this.container, 'dv-groupview-edge', true);

                break;
        }

        this.groupPanel.api._onDidLocationChange.fire({
            location: this.location,
        });
    }

    constructor(
        private readonly container: HTMLElement,
        private readonly accessor: DockviewComponent,
        public id: string,
        private readonly options: GroupOptions,
        private readonly groupPanel: DockviewGroupPanel
    ) {
        super();

        toggleClass(this.container, 'dv-groupview', true);
        // Each group is a navigable region, labelled by its active panel
        // (see `updateAccessibleLabel`, driven on activation / title change).
        this.container.setAttribute('role', 'region');

        this._api = new DockviewApi(this.accessor);

        this.tabsContainer = new TabsContainer(this.accessor, this.groupPanel);

        this.contentContainer = new ContentContainer(this.accessor, this);

        container.append(
            this.tabsContainer.element,
            this.contentContainer.element
        );

        this.header.hidden = !!options.hideHeader;
        this.locked = options.locked ?? false;
        this.headerPosition =
            options.headerPosition ?? accessor.defaultHeaderPosition;

        this.addDisposables(
            // Keep the cached header extent fresh without reading `offset*` on
            // every layout: re-measure only when the header element actually
            // changes size (tabs wrapping, hide/show — ResizeObserver fires on
            // display:none transitions too — theme-driven height), and relayout
            // the content if the extent moved.
            watchElementResize(this.tabsContainer.element, () => {
                // `watchElementResize` defers via requestAnimationFrame, so a
                // frame queued just before disposal can still fire; don't run
                // layout on a disposed group (mirrors `Resizable`).
                if (this.isDisposed) {
                    return;
                }
                const size = this.measureHeaderSize();
                if (size !== this._cachedHeaderSize) {
                    this._cachedHeaderSize = size;
                    this.layout(this._width, this._height);
                }
            }),
            // Keep the region's accessible name in sync when the active
            // panel's title changes (no-op when a non-active title changes).
            this._onDidPanelTitleChange.event(() =>
                this.updateAccessibleLabel()
            ),
            this._onDidPanelRendererChange,
            this._onDidSettingsChange,
            this.tabsContainer.onDidHiddenChange(() =>
                this._onDidSettingsChange.fire()
            ),
            this._onTabDragStart,
            this._onGroupDragStart,
            this._onWillShowOverlay,
            this.tabsContainer.onTabDragStart((event) => {
                this._onTabDragStart.fire(event);
            }),
            this.tabsContainer.onGroupDragStart((event) => {
                this._onGroupDragStart.fire(event);
            }),
            this.tabsContainer.onDrop((event) => {
                // Capture panel data before handleDropEvent (which may trigger moves)
                const dragData = getPanelData();
                // Only a tab of this dockview is resolved against this
                // group's pin boundary (PinnedTabs): one from another instance
                // may share a local panel's id.
                const draggedPanelId =
                    dragData?.viewId === this.accessor.id
                        ? dragData.panelId
                        : null;
                const drop: TabDropResolution = draggedPanelId
                    ? this.tabsContainer.resolveDrop(
                          draggedPanelId,
                          event.index
                      )
                    : { index: event.index };
                // The strip reports a position among tabs; hidden panels have
                // none, so translate it to a strip index.
                const index = this._stripIndexForTabIndex(
                    drop.index,
                    draggedPanelId
                );

                this.handleDropEvent(
                    'header',
                    event.event,
                    'center',
                    index,
                    undefined,
                    undefined,
                    {
                        target: this._pinnedSafeTarget(
                            draggedPanelId,
                            { ...drop, index },
                            this._tabDropTarget(event, index)
                        ),
                        pinned: drop.pinned,
                    }
                );
            }),

            this.contentContainer.onDidFocus(() => {
                this.accessor.doSetGroupActive(this.groupPanel);
            }),
            this.contentContainer.onDidBlur(() => {
                // noop
            }),
            this.contentContainer.dropTarget.onDrop((event) => {
                this.handleDropEvent(
                    'content',
                    event.nativeEvent,
                    event.position,
                    undefined,
                    event.edge,
                    event.edgeGroup
                );
            }),
            this.contentContainer.pointerDropTarget.onDrop((event) => {
                this.handleDropEvent(
                    'content',
                    event.nativeEvent,
                    event.position,
                    undefined,
                    event.edge,
                    event.edgeGroup
                );
            }),
            this.tabsContainer.onWillShowOverlay((event) => {
                this._onWillShowOverlay.fire(event);
            }),
            this.contentContainer.dropTarget.onWillShowOverlay((event) => {
                this._onWillShowOverlay.fire(
                    new DockviewWillShowOverlayLocationEvent(event, {
                        kind: 'content',
                        panel: this.activePanel,
                        api: this._api,
                        group: this.groupPanel,
                        getData: getPanelData,
                    })
                );
            }),
            this.contentContainer.pointerDropTarget.onWillShowOverlay(
                (event) => {
                    this._onWillShowOverlay.fire(
                        new DockviewWillShowOverlayLocationEvent(event, {
                            kind: 'content',
                            panel: this.activePanel,
                            api: this._api,
                            group: this.groupPanel,
                            getData: getPanelData,
                        })
                    );
                }
            ),
            this._onMove,
            this._onDidChange,
            this._onDidDrop,
            this._onWillDrop,
            this._onDidAddPanel,
            this._onDidRemovePanel,
            this._onDidChangeTabOrder,
            this._onDidActivePanelChange,
            this._onDidClearActivePanel,
            this._onUnhandledDragOver,
            this._onDidPanelTitleChange,
            this._onDidPanelParametersChange,
            this._onDidCreateTabGroup,
            this._onDidDestroyTabGroup,
            this._onDidAddPanelToTabGroup,
            this._onDidRemovePanelFromTabGroup,
            this._onDidTabGroupChange,
            this._onDidTabGroupCollapsedChange,
            this._tabGroupUpdate,
            this._onDidCreateTabGroup.event(() => {
                this._tabGroupUpdate.schedule();
            }),
            this._onDidDestroyTabGroup.event(() => {
                this._tabGroupUpdate.schedule();
            }),
            this._onDidAddPanelToTabGroup.event(() => {
                this._tabGroupUpdate.schedule();
            }),
            this._onDidRemovePanelFromTabGroup.event(() => {
                this._tabGroupUpdate.schedule();
            }),
            this._onDidTabGroupChange.event(() => {
                this._tabGroupUpdate.schedule();
            }),
            this._onDidTabGroupCollapsedChange.event(() => {
                this._tabGroupUpdate.schedule();
            })
        );
    }

    /**
     * Bracket a tab-group mutation as a layout transaction. `accessor` is
     * always a full {@link DockviewComponent} in production; the optional-call
     * fallback keeps partial test doubles (which omit `mutation`) working.
     * When nested inside a larger operation (a drag-driven move, fromJSON
     * restore) the component's depth counter folds it into the outer one.
     */
    private _bracketTabGroupMutation<T>(func: () => T): T {
        return this.accessor.mutation
            ? this.accessor.mutation('tab-group', func)
            : func();
    }

    createTabGroup(options?: CreateTabGroupOptions): ITabGroup {
        return this._bracketTabGroupMutation(() =>
            this._doCreateTabGroup(options)
        );
    }

    private _doCreateTabGroup(options?: CreateTabGroupOptions): ITabGroup {
        const id = options?.id ?? `tg-${this.id}-${this._tabGroupIdCounter++}`;
        const tabGroup = new TabGroup(id, {
            label: options?.label,
            color: options?.color,
            collapsed: options?.collapsed,
            componentParams: options?.componentParams,
        });
        this._tabGroups.push(tabGroup);
        this._tabGroupMap.set(id, tabGroup);
        this._tabGroupDisposables.set(
            id,
            new CompositeDisposable(
                tabGroup.onDidChange(() => {
                    this._onDidTabGroupChange.fire({ tabGroup });
                }),
                tabGroup.onDidCollapseChange((isCollapsed) => {
                    if (isCollapsed) {
                        this._handleGroupCollapse(tabGroup);
                    } else {
                        this.showPanelIfNone();
                    }
                    this._onDidTabGroupCollapsedChange.fire({
                        tabGroup,
                    });
                }),
                tabGroup.onDidDestroy(() => {
                    this._removeTabGroupInternal(tabGroup);
                })
            )
        );

        this._onDidCreateTabGroup.fire({ tabGroup });
        return tabGroup;
    }

    dissolveTabGroup(tabGroupId: string): void {
        const tabGroup = this._tabGroupMap.get(tabGroupId);
        if (!tabGroup) {
            return;
        }

        this._bracketTabGroupMutation(() => {
            this._releaseMembers(tabGroup);
            tabGroup.dispose();
        });
    }

    /** Take every member out of `tabGroup`, where they stay as top-level
     *  tabs, firing each one's leave events. */
    private _releaseMembers(tabGroup: TabGroup): void {
        const panelIds = [...tabGroup.panelIds];
        this._strip.unwrap(tabGroup);
        for (const panelId of panelIds) {
            tabGroup.removeMember(panelId);
            tabGroup.notifyPanelChange(panelId, 'remove');
            this._onDidRemovePanelFromTabGroup.fire({ tabGroup, panelId });
        }
    }

    addPanelToTabGroup(
        tabGroupId: string,
        panelId: string,
        index?: number
    ): void {
        const tabGroup = this._tabGroupMap.get(tabGroupId);
        if (!tabGroup) {
            return;
        }

        // Ensure the panel actually exists in this group model
        if (!this._strip.has(panelId)) {
            return;
        }

        // Remove from any existing group first
        const existingGroup = this._strip.tabGroupOf(panelId);
        if (existingGroup?.id === tabGroupId) {
            return; // already in this group, nothing to mutate
        }

        this._bracketTabGroupMutation(() => {
            this._unpinToJoin(this._panels.find((p) => p.id === panelId));
            this._moveInStrip(panelId, () =>
                this._strip.move(panelId, { tabGroup, index })
            );
        });
        this._keepActivePanelVisible();
    }

    /** Move a panel to a new index within its tab group. */
    movePanelWithinGroup(
        tabGroupId: string,
        panelId: string,
        newIndex: number
    ): void {
        const tabGroup = this._tabGroupMap.get(tabGroupId);
        if (!tabGroup?.containsPanel(panelId)) {
            return;
        }

        this._moveInStrip(panelId, () =>
            this._strip.move(panelId, { tabGroup, index: newIndex })
        );

        this.tabsContainer.updateTabGroups();
    }

    /**
     * Move a panel from one tab group to another.
     */
    movePanelBetweenGroups(
        sourcePanelId: string,
        targetTabGroupId: string,
        targetIndex?: number
    ): void {
        const targetGroup = this._tabGroupMap.get(targetTabGroupId);
        if (!targetGroup || !this._strip.has(sourcePanelId)) {
            return;
        }

        this._moveInStrip(sourcePanelId, () =>
            this._strip.move(sourcePanelId, {
                tabGroup: targetGroup,
                index: targetIndex,
            })
        );
    }

    /**
     * Move an entire tab group to a new position in the tab bar.
     * The group's internal panel order is preserved.
     */
    moveTabGroup(tabGroupId: string, targetIndex: number): void {
        const tabGroup = this._tabGroupMap.get(tabGroupId);
        if (!tabGroup || tabGroup.panelIds.length === 0) {
            return;
        }

        // `targetIndex` counts the tab group's own members; drop them.
        const memberIds = new Set(tabGroup.panelIds);
        let membersBefore = 0;
        for (let i = 0; i < Math.min(targetIndex, this._panels.length); i++) {
            if (memberIds.has(this._panels[i].id)) {
                membersBefore++;
            }
        }

        this._bracketTabGroupMutation(() => {
            this._strip.moveTabGroup(
                tabGroup,
                Math.max(0, targetIndex - membersBefore)
            );
            this._applyStrip();
        });

        this.tabsContainer.updateTabGroups();
    }

    /** Pinned for tab order: the panel's pin, which counts only while
     *  pinning is on. */
    private _isPinned(panel: IDockviewPanel): boolean {
        return panel.api.isPinned;
    }

    /** Unpin a panel about to join a tab group: tab groups live only in the
     *  unpinned section. */
    private _unpinToJoin(panel: IDockviewPanel | undefined): void {
        if (!panel?.hasStoredPin) {
            return;
        }
        if (this._isPinned(panel)) {
            panel.api.setPinned(false);
        } else {
            // pinning is off: clear the stored pin so the tab stays in its
            // tab group when pinning comes back
            panel.setPinned(false);
        }
    }

    /**
     * Move panels whose pinned state changed into their section: a newly
     * pinned panel leaves its tab group for the end of the pinned block, a
     * newly unpinned one goes to the front of the rest.
     */
    batchPinChanges(fire: () => void): void {
        this._pinChangesBatched = true;
        try {
            fire();
        } finally {
            this._pinChangesBatched = false;
        }
        this.reconcilePinnedOrder();
        this.tabsContainer.refreshOverflow();
    }

    reconcilePinnedOrder(): void {
        const changes = this._strip.reconcilePinned();
        if (changes.length === 0) {
            return;
        }
        const apply = (): void => {
            this._applyStrip();
            for (const { panel, leftTabGroup } of changes) {
                if (!leftTabGroup) {
                    continue;
                }
                leftTabGroup.notifyPanelChange(panel.id, 'remove');
                this._onDidRemovePanelFromTabGroup.fire({
                    tabGroup: leftTabGroup,
                    panelId: panel.id,
                });
                if (leftTabGroup.isEmpty) {
                    leftTabGroup.dispose();
                }
            }
        };
        if (changes.some(({ leftTabGroup }) => leftTabGroup)) {
            this._bracketTabGroupMutation(apply);
        } else {
            apply();
        }
        this.showPanelIfNone();
    }

    /**
     * Apply `move` to `panelId` in the strip, re-sync the tabs, then fire the
     * tab group events: the tab group it left (disposed once empty), then the
     * one it joined. A reorder within one tab group fires that tab group's
     * remove and add.
     */
    private _moveInStrip(panelId: string, move: () => void): void {
        const before = this._strip.tabGroupOf(panelId);
        move();
        const after = this._strip.tabGroupOf(panelId);
        this._applyStrip();

        if (before && before === after) {
            before.notifyPanelChange(panelId, 'remove');
            before.notifyPanelChange(panelId, 'add');
            return;
        }
        if (before) {
            before.notifyPanelChange(panelId, 'remove');
            this._onDidRemovePanelFromTabGroup.fire({
                tabGroup: before,
                panelId,
            });
            if (before.isEmpty) {
                before.dispose();
            }
        }
        if (after) {
            after.notifyPanelChange(panelId, 'add');
            this._onDidAddPanelToTabGroup.fire({ tabGroup: after, panelId });
        }
        this.showPanelIfNone();
    }

    /**
     * Refresh `_panels` from the strip and put the tabs already shown in the
     * same order, moving their elements rather than re-creating them.
     */
    private _applyStrip(): void {
        const previous = this._panels.map((p) => p.id);
        const next = this._strip.toArray();
        this._panels.splice(0, this._panels.length, ...next);

        const nextIds = new Set(next.map((p) => p.id));
        const previousIds = new Set(previous);
        const shown = next.map((p) => p.id).filter((id) => previousIds.has(id));
        const before = previous.filter((id) => nextIds.has(id));
        if (shown.some((id, index) => before[index] !== id)) {
            this.tabsContainer.reorder(shown);
            this._onDidChangeTabOrder.fire();
        }
    }

    /** Point the strip's active highlight and the tabpanel's
     *  `aria-labelledby` at `_activePanel`'s current tab element. */
    private _syncActiveTab(): void {
        if (!this._activePanel) {
            return;
        }
        this.tabsContainer.setActivePanel(this._activePanel);
        this.contentContainer.setLabelledBy(
            this.tabsContainer.getTabId(this._activePanel.id)
        );
    }

    removePanelFromTabGroup(panelId: string): void {
        const tabGroup = this._strip.tabGroupOf(panelId);
        if (!tabGroup) {
            return;
        }

        this._bracketTabGroupMutation(() =>
            this._moveInStrip(panelId, () => this._strip.leave(panelId))
        );
    }

    getTabGroups(): readonly ITabGroup[] {
        return this._tabGroups;
    }

    /** The tab groups in tab strip order, then those with no tabs. */
    getTabGroupsInTabOrder(): readonly ITabGroup[] {
        const placed = this._strip.tabGroups();
        return [
            ...placed,
            ...this._tabGroups.filter((tg) => !placed.includes(tg)),
        ];
    }

    updateTabGroups(): void {
        this.tabsContainer.updateTabGroups();
    }

    refreshTabGroupAccent(): void {
        this.tabsContainer.refreshTabGroupAccent();
    }

    recreateTabGroupChips(): void {
        this.tabsContainer.recreateTabGroupChips();
    }

    refreshWatermark(): void {
        if (this.watermark) {
            this.watermark.element.remove();
            this.watermark.dispose?.();
            this.watermark = undefined;
        }
        this.updateContainer();
    }

    getTabGroupForPanel(panelId: string): ITabGroup | undefined {
        return this._findTabGroupForPanel(panelId);
    }

    tabStripTargetOf(panelId: string): TabStripTarget<ITabGroup> {
        const tabGroup = this._strip.tabGroupOf(panelId);
        return tabGroup
            ? { tabGroup, index: tabGroup.indexOfPanel(panelId) }
            : { index: this._panels.findIndex((p) => p.id === panelId) };
    }

    private _findTabGroupForPanel(panelId: string): TabGroup | undefined {
        return this._strip.tabGroupOf(panelId);
    }

    private _isInCollapsedTabGroup(panelId: string): boolean {
        return !!this._findTabGroupForPanel(panelId)?.collapsed;
    }

    private _removeTabGroupInternal(tabGroup: TabGroup): void {
        const index = this._tabGroups.indexOf(tabGroup);
        if (index !== -1) {
            this._tabGroups.splice(index, 1);
            this._tabGroupMap.delete(tabGroup.id);
            // Any members stay where they are, as top-level tabs; disposed
            // directly, as when dissolved, each one leaves first (not while
            // the group itself is being disposed).
            if (tabGroup.isEmpty || this.isDisposed) {
                this._strip.unwrap(tabGroup);
            } else {
                this._bracketTabGroupMutation(() =>
                    this._releaseMembers(tabGroup)
                );
            }
            this._applyStrip();
            if (!this.isDisposed) {
                this.showPanelIfNone();
            }

            this._onDidDestroyTabGroup.fire({ tabGroup });

            // Dispose the external listeners (onDidChange, onDidCollapseChange)
            // we registered on this group. We cannot dispose synchronously
            // here because this method runs inside the onDidDestroy fire
            // loop, and disposing the CompositeDisposable that holds the
            // onDidDestroy subscription would splice listeners mid-iteration.
            // Schedule cleanup on the next microtask instead.
            const tabGroupDisposable = this._tabGroupDisposables.get(
                tabGroup.id
            );
            this._tabGroupDisposables.delete(tabGroup.id);
            if (tabGroupDisposable) {
                this._pendingMicrotaskDisposables.add(tabGroupDisposable);
                queueMicrotask(() => {
                    this._pendingMicrotaskDisposables.delete(
                        tabGroupDisposable
                    );
                    tabGroupDisposable.dispose();
                });
            }
        }
    }

    /** The active panel is never inside a collapsed tab group: one that
     *  joined one gives way to a visible panel, as on a collapse. */
    private _keepActivePanelVisible(): void {
        const tabGroup =
            this._activePanel &&
            this._findTabGroupForPanel(this._activePanel.id);
        if (tabGroup?.collapsed) {
            this._handleGroupCollapse(tabGroup);
        }
    }

    /** Every tab was in a collapsed tab group, so the group shows no panel:
     *  show the first one that no longer is. */
    showPanelIfNone(): void {
        if (this._activePanel) {
            return;
        }
        const panel = this._panels.find(
            (candidate) =>
                !candidate.isHidden &&
                !this._isInCollapsedTabGroup(candidate.id)
        );
        if (panel) {
            this.doSetActivePanel(panel);
            this.updateContainer();
        }
    }

    private _handleGroupCollapse(tabGroup: TabGroup): void {
        if (!this._activePanel) {
            return;
        }

        // Only act if the active panel belongs to the collapsed group
        if (!tabGroup.containsPanel(this._activePanel.id)) {
            return;
        }

        const activePanelIndex = this._panels.indexOf(this._activePanel);

        // Search right first, then left, for a visible (non-collapsed-group) panel
        for (let i = activePanelIndex + 1; i < this._panels.length; i++) {
            const candidate = this._panels[i];
            const candidateGroup = this._findTabGroupForPanel(candidate.id);
            if (!candidate.isHidden && !candidateGroup?.collapsed) {
                this.doSetActivePanel(candidate);
                this.updateContainer();
                return;
            }
        }

        for (let i = activePanelIndex - 1; i >= 0; i--) {
            const candidate = this._panels[i];
            const candidateGroup = this._findTabGroupForPanel(candidate.id);
            if (!candidate.isHidden && !candidateGroup?.collapsed) {
                this.doSetActivePanel(candidate);
                this.updateContainer();
                return;
            }
        }

        // All tabs are in collapsed groups, so show the watermark
        this.contentContainer.closePanel();
        this.doSetActivePanel(undefined);
        this.updateContainer();
    }

    /** Restore tab groups from serialized data (used by fromJSON) */
    restoreTabGroups(serializedGroups: SerializedTabGroup[]): void {
        // Bump counter past any restored numeric suffixes to avoid ID collisions
        for (const data of serializedGroups) {
            const match = /-(\d+)$/.exec(data.id);
            if (match) {
                const num = Number.parseInt(match[1], 10) + 1;
                if (num > this._tabGroupIdCounter) {
                    this._tabGroupIdCounter = num;
                }
            }
        }

        for (const data of serializedGroups) {
            const tabGroup = this.createTabGroup({
                id: data.id,
                label: data.label,
                color: data.color,
                componentParams: data.componentParams,
            });

            const concreteGroup = this._tabGroupMap.get(tabGroup.id)!;
            for (const panelId of data.panelIds) {
                // Only add panels that actually exist in this group model,
                // and only to the first tab group that lists them
                if (
                    this._strip.has(panelId) &&
                    !this._strip.tabGroupOf(panelId)
                ) {
                    this._strip.move(panelId, { tabGroup: concreteGroup });
                    if (this._strip.tabGroupOf(panelId) === concreteGroup) {
                        concreteGroup.notifyPanelChange(panelId, 'add');
                    }
                }
            }
            this._applyStrip();

            if (data.collapsed) {
                tabGroup.collapse();
            }

            // Auto-destroy if no valid panels were added
            if (tabGroup.isEmpty) {
                tabGroup.dispose();
            }
        }
    }

    focusContent(): void {
        this.contentContainer.element.focus();
    }

    focusActiveTab(): void {
        this.tabsContainer.focusActiveTab();
    }

    set renderContainer(value: OverlayRenderContainer | null) {
        this.panels.forEach((panel) => {
            this.renderContainer.detatch(panel);
        });

        this._overwriteRenderContainer = value;

        this.panels.forEach((panel) => {
            this.rerender(panel);
        });

        // Re-run layout() so the content is sized after the container
        // switch — matching doSetActivePanel(). Without it the content keeps
        // stale dimensions when a group is moved back from a popout.
        if (this.panels.length > 0) {
            this.layoutContent();
        }
    }

    get renderContainer(): OverlayRenderContainer {
        return (
            this._overwriteRenderContainer ??
            this.accessor.overlayRenderContainer
        );
    }

    set dropTargetContainer(value: DropTargetAnchorContainer | null) {
        this._overwriteDropTargetContainer = value;
    }

    get dropTargetContainer(): DropTargetAnchorContainer | null {
        // A floating group can't use an in-place ('relative') drop overlay: the
        // overlay would be appended inside the floating window's stacking
        // context (`.dv-resize-container`), which sits *below* the shell-level
        // render overlay hosting the floating panel's content, so it would be
        // painted over and never seen. Under 'relative' mounting the root
        // container is disabled (grid groups render in-place), so route
        // floating groups through the always-enabled, shell-level floating
        // container instead. Under 'absolute' mounting the root container is
        // enabled and already anchors overlays at the shell level, so floating
        // groups keep sharing it (a single container lets the anchored overlay
        // slide between grid and floating groups without leaving a stale copy).
        if (
            this._location.type === 'floating' &&
            this.accessor.rootDropTargetContainer.disabled
        ) {
            return this.accessor.floatingDropTargetContainer;
        }
        return (
            this._overwriteDropTargetContainer ??
            this.accessor.rootDropTargetContainer
        );
    }

    initialize(): void {
        if (this.options.panels) {
            this.options.panels.forEach((panel) => {
                this.doAddPanel(panel);
            });
        }

        if (this.options.activePanel) {
            this.openPanel(this.options.activePanel);
        }

        // must be run after the constructor otherwise this.parent may not be
        // correctly initialized
        this.setActive(this.isActive, true);
        this.updateContainer();

        this.updateHeaderActions();
    }

    updateHeaderActions(): void {
        this.accessor.headerActionsService?.refresh(this.groupPanel);
    }

    attachHeaderAction(
        slot: 'left' | 'right' | 'prefix',
        element: HTMLElement | undefined
    ): void {
        switch (slot) {
            case 'left':
                this.tabsContainer.setLeftActionsElement(element);
                break;
            case 'right':
                this.tabsContainer.setRightActionsElement(element);
                break;
            case 'prefix':
                this.tabsContainer.setPrefixActionsElement(element);
                break;
        }
    }

    rerender(panel: IDockviewPanel): void {
        this.contentContainer.renderPanel(panel, { asActive: false });
    }

    public indexOf(panel: IDockviewPanel): number {
        return this._panels.indexOf(panel);
    }

    public toJSON(): GroupPanelViewState {
        const result: GroupPanelViewState = {
            // From the panel list, not the tab strip: a hidden panel has no
            // tab but still belongs to the group and must round-trip.
            views: this._panels.map((panel) => panel.id),
            activeView: this._activePanel?.id,
            id: this.id,
        };

        if (this.locked !== false) {
            result.locked = this.locked;
        }

        if (this.header.hidden) {
            result.hideHeader = true;
        }

        if (this.headerPosition !== 'top') {
            result.headerPosition = this.headerPosition;
        }

        if (this._tabGroups.length > 0) {
            result.tabGroups = this._tabGroups.map((tg) => tg.toJSON());
        }

        return result;
    }

    public moveToNext(options?: {
        panel?: IDockviewPanel;
        suppressRoll?: boolean;
    }): void {
        options ??= {};
        options.panel ??= this.activePanel;

        // Hidden panels have no tab, so navigation steps over them.
        const panels = this.visiblePanels;

        if (panels.length === 0) {
            return;
        }

        const index = options.panel ? panels.indexOf(options.panel) : -1;

        let normalizedIndex: number;

        if (index < panels.length - 1) {
            normalizedIndex = index + 1;
        } else if (options.suppressRoll) {
            return;
        } else {
            normalizedIndex = 0;
        }

        this.openPanel(panels[normalizedIndex]);
    }

    public moveToPrevious(options?: {
        panel?: IDockviewPanel;
        suppressRoll?: boolean;
    }): void {
        options ??= {};
        options.panel ??= this.activePanel;

        if (!options.panel) {
            return;
        }

        // Hidden panels have no tab, so navigation steps over them.
        const panels = this.visiblePanels;

        if (panels.length === 0) {
            return;
        }

        const index = panels.indexOf(options.panel);

        let normalizedIndex: number;

        if (index > 0) {
            normalizedIndex = index - 1;
        } else if (options.suppressRoll) {
            return;
        } else {
            normalizedIndex = panels.length - 1;
        }

        this.openPanel(panels[normalizedIndex]);
    }

    public containsPanel(panel: IDockviewPanel): boolean {
        return this.panels.includes(panel);
    }

    init(_params: PanelInitParameters): void {
        //noop
    }

    update(_params: PanelUpdateEvent): void {
        //noop
    }

    focus(): void {
        this._activePanel?.focus();
    }

    public openPanel(
        panel: IDockviewPanel,
        options: {
            /** Shorthand for `at: { index }`. */
            index?: number;
            /** Where a newly added panel goes in the tab strip. */
            at?: TabStripTarget;
            skipSetActive?: boolean;
            skipSetGroupActive?: boolean;
        } = {}
    ): number {
        const at = resolvePanelPlacement(options);
        // Clamp before any mutation: the panel may already have left its
        // source group, so a throw here would orphan it.
        const requested = flatIndexOfTarget(at);
        const index =
            typeof requested !== 'number' || requested > this.panels.length
                ? this.panels.length
                : Math.max(0, requested);

        const tabGroup = this._strip.has(panel.id)
            ? undefined
            : this._tabGroupNamedBy(at);

        if (tabGroup?.isDisposed === false) {
            // tab groups live only in the unpinned section
            this._unpinToJoin(panel);
        }

        // A panel joining a collapsed tab group is hidden, so it is not
        // made active. Nor is a hidden panel: it joins (or stays in) the
        // group without a tab, and `setPanelHidden` is the only way back.
        const skipSetActive =
            !!options.skipSetActive || !!tabGroup?.collapsed || panel.isHidden;

        // ensure the group is updated before we fire any events
        panel.updateParentGroup(this.groupPanel);

        this.doAddPanel(panel, index, {
            skipSetActive: skipSetActive,
            target: tabGroup ? { tabGroup, index: at?.index } : undefined,
        });

        if (!this._strip.has(panel.id)) {
            // a listener of the add has closed or moved the panel
            this.contentContainer.showInstead(panel, this._activePanel);
            return index - 1;
        }

        if (tabGroup && this._strip.tabGroupOf(panel.id) === tabGroup) {
            this._bracketTabGroupMutation(() => {
                tabGroup.notifyPanelChange(panel.id, 'add');
                this._onDidAddPanelToTabGroup.fire({
                    tabGroup,
                    panelId: panel.id,
                });
            });
        }

        // a new tab can change the header's extent (e.g. push it to wrap)
        this.invalidateHeaderSize();

        if (this._activePanel === panel) {
            // already on display: a re-render would remount the content
            this.contentContainer.openPanel(panel);
            panel.runEvents();
            return this._panels.indexOf(panel);
        }

        if (!skipSetActive) {
            this.doSetActivePanel(panel);
            // the active tab is never a hidden one
            this._findTabGroupForPanel(panel.id)?.expand();
        }

        if (!options.skipSetGroupActive) {
            this.accessor.doSetGroupActive(this.groupPanel);
        }

        if (!skipSetActive) {
            this.updateContainer();
        } else {
            // `skipSetActive` leaves the group's active panel alone; it must
            // not leave a panel that is not that active panel flagged active.
            panel.runEvents();
        }

        return this._panels.indexOf(panel);
    }

    /**
     * Move a panel already in this group to a new place in its tab strip: a
     * reorder, so it is not removed and re-added and no panel events fire.
     * Outside a tab group, or without `at`, the panel leaves any tab group;
     * without `at` it goes to the end.
     */
    public movePanel(
        panel: IDockviewPanel,
        options: {
            at?: TabStripTarget;
            skipSetActive?: boolean;
        } = {}
    ): void {
        if (!this._strip.has(panel.id)) {
            return;
        }
        const { at } = options;
        const tabGroup = this._tabGroupNamedBy(at);

        this._bracketTabGroupMutation(() => {
            if (tabGroup) {
                this._unpinToJoin(panel);
            }
            this._moveInStrip(panel.id, () =>
                this._strip.move(
                    panel.id,
                    tabGroup
                        ? { tabGroup, index: at?.index }
                        : {
                              index:
                                  flatIndexOfTarget(at) ?? this._panels.length,
                          }
                )
            );
        });

        // A panel joining a collapsed tab group is hidden: it is not made
        // active, and if it was the active panel a visible one takes over.
        if (!options.skipSetActive && !tabGroup?.collapsed) {
            this.doSetActivePanel(panel);
            this.updateContainer();
        }
        if (tabGroup) {
            this._keepActivePanelVisible();
        }
    }

    public removePanel(
        groupItemOrId: IDockviewPanel | string,
        options?: {
            skipSetActive?: boolean;
            skipSetActiveGroup?: boolean;
        }
    ): IDockviewPanel {
        const id =
            typeof groupItemOrId === 'string'
                ? groupItemOrId
                : groupItemOrId.id;

        const panelToRemove = this._panels.find((panel) => panel.id === id);

        if (!panelToRemove) {
            throw new Error('invalid operation');
        }

        return this._removePanel(panelToRemove, options);
    }

    public closeAllPanels(): void {
        if (this.panels.length > 0) {
            for (const panel of activeLast(this.panels)) {
                this.doClose(panel);
            }
        } else {
            this.accessor.removeGroup(this.groupPanel);
        }
    }

    public closePanel(panel: IDockviewPanel): void {
        this.doClose(panel);
    }

    private doClose(panel: IDockviewPanel): void {
        const isLast =
            this.panels.length === 1 &&
            this.accessor.isLastGridGroup(this.groupPanel);

        this.accessor.removePanel(
            panel,
            isLast && this.accessor.options.noPanelsOverlay === 'emptyGroup'
                ? { removeEmptyGroup: false }
                : undefined
        );
    }

    public isPanelActive(panel: IDockviewPanel): boolean {
        return this._activePanel === panel;
    }

    updateActions(element: HTMLElement | undefined): void {
        this.tabsContainer.setRightActionsElement(element);
    }

    public setActive(isGroupActive: boolean, force = false): void {
        if (this.isDisposed) {
            return;
        }
        if (!force && this.isActive === isGroupActive) {
            return;
        }

        this._isGroupActive = isGroupActive;

        toggleClass(this.container, 'dv-active-group', isGroupActive);
        toggleClass(this.container, 'dv-inactive-group', !isGroupActive);

        this.tabsContainer.setActive(this.isActive);

        this.showPanelIfNone();
        this.updateContainer();
    }

    public layout(width: number, height: number): void {
        this._width = width;
        this._height = height;

        this.layoutContent();
    }

    /**
     * Apply the current content box (group box minus header and title bar,
     * or the content size override while one is set) to the content container
     * and the active panel. Every path that can change that box goes through
     * here so the container's recorded dimensions, which size overlay-rendered
     * panels, never lag the active panel's. Callers other
     * than `layout()` skip it for a group with no panels: there is nothing to
     * size, and measuring the header of a group that is not in the document
     * yet (the constructor sets `headerPosition`) would cache a zero extent.
     */
    private layoutContent(): void {
        const { width, height } =
            this._contentSizeOverride ?? this.contentDimensions();

        this.contentContainer.layout(width, height);

        // a removed active panel stays `_activePanel` until the next one
        // opens, and a listener of the removal can lay the group out
        if (
            this._activePanel?.layout &&
            this._panels.includes(this._activePanel)
        ) {
            this._activePanel.layout(width, height);
        }
    }

    /**
     * Re-run the group's layout with its current dimensions. Used to propagate a
     * header-size change (e.g. a header that grew/shrank without the group box
     * changing) down to the content + active panel.
     */
    public relayout(): void {
        // `relayout` exists to propagate a header-size change (e.g. tabs
        // wrapping to a second row) into the content, so drop the cached extent
        // and re-measure on the next `contentDimensions`.
        this.invalidateHeaderSize();
        this.layout(this._width, this._height);
    }

    /**
     * Measure the header's extent along its occupied axis. This is the single
     * forced-reflow read; it now runs only on a cache miss (first layout after
     * a header change) and inside the header's ResizeObserver — not on every
     * layout frame.
     */
    private measureHeaderSize(): number {
        const headerEl = this.tabsContainer.element;
        const horizontal =
            this.headerPosition === 'top' || this.headerPosition === 'bottom';
        return horizontal ? headerEl.offsetHeight : headerEl.offsetWidth;
    }

    /**
     * Mount a title bar `height` px tall above the content (the pinned
     * auto-hide tool window's), or remove it with `undefined`. The group is
     * laid out as a grid with the bar above the content, spanning a side rail
     * of tabs, and panels and `always` overlays get the content box below it.
     * `skipLayout` leaves the content unsized, for a caller that lays the
     * group out next.
     * @internal
     */
    setTitleBar(
        bar: EdgeGroupTitleBar | undefined,
        options?: { skipLayout?: boolean }
    ): void {
        if (bar?.element === this._titleBar?.element) {
            return;
        }
        if (this._titleBar) {
            this._titleBar.element.classList.remove('dv-groupview-title-bar');
            this._titleBar.element.remove();
        }
        this._titleBar = bar;
        this.container.classList.toggle('dv-edge-tool-window', !!bar);
        if (bar) {
            bar.element.classList.add('dv-groupview-title-bar');
            bar.element.style.height = `${bar.height}px`;
            this.container.appendChild(bar.element);
        }
        if (this.panels.length > 0 && !options?.skipLayout) {
            this.layoutContent();
        }
    }

    /**
     * Lay the content and active panel out at `size` instead of the group's
     * own content box until cleared with `undefined`. An auto-hide edge group
     * uses it while peeking, so its panel is sized to the peek overlay rather
     * than the collapsed strip. `skipLayout` is for a caller about to lay
     * the group out anyway, so the content is not laid out twice.
     */
    setContentSizeOverride(
        size: Size | undefined,
        options?: { skipLayout?: boolean }
    ): void {
        const current = this._contentSizeOverride;
        if (
            current?.width === size?.width &&
            current?.height === size?.height
        ) {
            return;
        }
        this._contentSizeOverride = size;
        if (!options?.skipLayout && this.panels.length > 0) {
            this.layoutContent();
        }
    }

    private invalidateHeaderSize(): void {
        this._cachedHeaderSize = undefined;
    }

    /**
     * The dimensions available to the content/panel: the group box minus its
     * border, the header along its axis and the title bar height. The header
     * (`dv-tabs-and-actions-container`) is laid out top/bottom (subtract its
     * height) or left/right (subtract its width); a hidden header has
     * `display:none` so its `offset*` is 0 and nothing is subtracted.
     */
    private contentDimensions(): { width: number; height: number } {
        const horizontal =
            this.headerPosition === 'top' || this.headerPosition === 'bottom';

        const headerSize = (this._cachedHeaderSize ??=
            this.measureHeaderSize());

        const border = borderInsideSize(this.container);

        return {
            width: Math.max(
                0,
                this._width - border.width - (horizontal ? 0 : headerSize)
            ),
            height: Math.max(
                0,
                this._height -
                    border.height -
                    (horizontal ? headerSize : 0) -
                    (this._titleBar?.height ?? 0)
            ),
        };
    }

    private _removePanel(
        panel: IDockviewPanel,
        options?: {
            skipSetActive?: boolean;
            skipSetActiveGroup?: boolean;
        }
    ): IDockviewPanel {
        const isActivePanel = this._activePanel === panel;

        this.doRemovePanel(panel);

        if (this.isDisposed) {
            // a listener of the removal has removed the group
            return panel;
        }

        // removing a tab can change the header's extent (e.g. drop a wrap row)
        this.invalidateHeaderSize();

        if (isActivePanel && this.panels.length > 0) {
            const nextPanel = this.mostRecentlyUsedVisiblePanel();
            if (nextPanel) {
                this.openPanel(nextPanel, {
                    skipSetActive: options?.skipSetActive,
                    // a group that a maximise hides is never the active one
                    skipSetGroupActive:
                        options?.skipSetActiveGroup ||
                        this.accessor.isBehindMaximizedGroup(this.groupPanel),
                });
            } else if (!options?.skipSetActive) {
                // every remaining panel is hidden or collapsed away
                this.doSetActivePanel(undefined);
            }
        }

        if (!options?.skipSetActive) {
            this.updateContainer();
        }

        return panel;
    }

    private doRemovePanel(panel: IDockviewPanel): void {
        if (this._activePanel === panel) {
            this.contentContainer.closePanel();
        }

        this.tabsContainer.delete(panel.id);

        if (this.mostRecentlyUsed.includes(panel)) {
            const index = this.mostRecentlyUsed.indexOf(panel);
            this.mostRecentlyUsed.splice(index, 1);
        }

        const disposable = this._panelDisposables.get(panel.id);
        if (disposable) {
            disposable.dispose();
            this._panelDisposables.delete(panel.id);
        }

        // Take the panel out of the strip, and out of its tab group
        // (auto-destroys empty groups)
        const tabGroup = this._strip.tabGroupOf(panel.id);
        if (tabGroup) {
            this._bracketTabGroupMutation(() => {
                this._strip.remove(panel.id);
                this._applyStrip();
                tabGroup.notifyPanelChange(panel.id, 'remove');
                this._onDidRemovePanelFromTabGroup.fire({
                    tabGroup,
                    panelId: panel.id,
                });
                if (tabGroup.isEmpty) {
                    tabGroup.dispose();
                }
            });
        } else {
            this._strip.remove(panel.id);
            this._applyStrip();
        }

        // A group emptied by this removal has no active panel: clear it
        // before announcing the removal so listeners see the emptied group.
        if (this._activePanel && this._panels.length === 0) {
            this.doSetActivePanel(undefined);
        }

        this._onDidRemovePanel.fire({ panel });
    }

    private doAddPanel(
        panel: IDockviewPanel,
        index: number = this.panels.length,
        options?: {
            skipSetActive?: boolean;
            /** Where in the strip, when not top-level at `index`. */
            target?: StripTarget;
        }
    ): void {
        const hasExistingPanel = this._strip.has(panel.id);

        if (!hasExistingPanel) {
            this._strip.add(panel, options?.target ?? { index }, index);
        }

        this.tabsContainer.show();
        this.contentContainer.show();

        this.openTab(panel);

        if (panel.isHidden) {
            // no tab and no content: the panel is parked until shown again
        } else if (!options?.skipSetActive) {
            this.contentContainer.openPanel(panel);
        } else if (panel.api.renderer !== 'onlyWhenVisible') {
            this.contentContainer.renderPanel(panel, { asActive: false });
        }

        if (hasExistingPanel) {
            return;
        }

        this.updateMru(panel);
        this._panels.splice(0, this._panels.length, ...this._strip.toArray());

        this._panelDisposables.set(
            panel.id,
            new CompositeDisposable(
                panel.api.onDidTitleChange((event) =>
                    this._onDidPanelTitleChange.fire(event)
                ),
                panel.api.onDidParametersChange((event) =>
                    this._onDidPanelParametersChange.fire(event)
                ),
                panel.api.onDidRendererChange(() =>
                    this._onDidPanelRendererChange.fire()
                ),
                panel.api.onDidChangePinned(() => {
                    if (this._pinChangesBatched) {
                        return;
                    }
                    this.reconcilePinnedOrder();
                    // pinned tabs never overflow
                    this.tabsContainer.refreshOverflow();
                })
            )
        );

        this._onDidAddPanel.fire({ panel });
    }

    /**
     * Open a panel's tab where its strip position puts it. Hidden panels have
     * no tab, so the tab index is the count of visible panels ahead of it in
     * the strip rather than its flat strip index. A hidden panel gets no tab
     * at all; every path that creates a tab goes through here so a hidden tab
     * can't be resurrected. The panel must already be in the strip.
     */
    private openTab(panel: IDockviewPanel): void {
        if (panel.isHidden) {
            return;
        }

        let tabIndex = 0;
        for (const other of this._strip.toArray()) {
            if (other === panel) {
                break;
            }
            if (!other.isHidden) {
                tabIndex++;
            }
        }

        this.tabsContainer.openPanel(panel, tabIndex);
    }

    /** The most recently used panel that can be shown: not hidden, and not
     *  in a collapsed tab group. */
    private mostRecentlyUsedVisiblePanel(): IDockviewPanel | undefined {
        return this.mostRecentlyUsed.find(
            (panel) => !panel.isHidden && !this._isInCollapsedTabGroup(panel.id)
        );
    }

    updatePanelHidden(panel: IDockviewPanel): void {
        if (!this._strip.has(panel.id)) {
            // Not (yet) a member: `doAddPanel` reads the flag when it joins.
            return;
        }

        if (panel.isHidden) {
            // the tab goes first: a listener of the active panel change may
            // add a panel, whose tab index counts the panels that have one
            this.tabsContainer.delete(panel.id);
            if (this._activePanel === panel) {
                this.contentContainer.closePanel();
                // through `doSetActivePanel`, so the group announces the size
                // limits it has without this panel
                this.doSetActivePanel(this.mostRecentlyUsedVisiblePanel());
            }
        } else {
            this.openTab(panel);
            if (panel.api.renderer === 'always') {
                this.contentContainer.renderPanel(panel, { asActive: false });
            }
            if (!this._activePanel) {
                // The watermark was showing; this is the only thing to show.
                this.doSetActivePanel(panel);
            }
        }

        // the strip gained or lost a tab (e.g. a wrap row)
        this.invalidateHeaderSize();
        this.updateContainer();
        this.updateAccessibleLabel();
    }

    private doSetActivePanel(panel: IDockviewPanel | undefined): void {
        if (this._activePanel === panel) {
            return;
        }

        this._activePanel = panel;

        if (panel) {
            this._syncActiveTab();

            this.contentContainer.openPanel(panel);

            this.layoutContent();

            this.updateMru(panel);

            // Refresh focus state to handle programmatic activation without DOM focus change
            this.contentContainer.refreshFocusState();

            this._onDidActivePanelChange.fire({
                panel,
                // `currentOrigin` is always present on the real component;
                // default to 'user' for minimal test accessors.
                origin: this.accessor.currentOrigin?.() ?? 'user',
            });
        } else {
            this.tabsContainer.setActivePanel(undefined);
            this._onDidClearActivePanel.fire();
        }

        this.updateAccessibleLabel();
    }

    /** Label the group region with its active panel's title (the WAI-ARIA region name). */
    private updateAccessibleLabel(): void {
        const title = this._activePanel?.title;
        if (title) {
            this.container.setAttribute('aria-label', title);
        } else {
            this.container.removeAttribute('aria-label');
        }
    }

    private updateMru(panel: IDockviewPanel): void {
        if (this.mostRecentlyUsed.includes(panel)) {
            this.mostRecentlyUsed.splice(
                this.mostRecentlyUsed.indexOf(panel),
                1
            );
        }
        this.mostRecentlyUsed = [panel, ...this.mostRecentlyUsed];
    }

    private updateContainer(): void {
        this.panels.forEach((panel) => panel.runEvents());

        const shouldShowWatermark = this.isEmpty || !this._activePanel;

        if (shouldShowWatermark && !this.watermark) {
            const watermark = this.accessor.createWatermarkComponent();
            watermark.init({
                containerApi: this._api,
                group: this.groupPanel,
            });
            this.watermark = watermark;

            addDisposableListener(
                this.watermark.element,
                'pointerdown',
                (event) => {
                    if (event.defaultPrevented) {
                        return;
                    }
                    if (!this.isActive) {
                        this.accessor.doSetGroupActive(this.groupPanel);
                    }
                }
            );

            this.contentContainer.element.appendChild(this.watermark.element);
        }
        if (!shouldShowWatermark && this.watermark) {
            this.watermark.element.remove();
            this.watermark.dispose?.();
            this.watermark = undefined;
        }
    }

    canDisplayOverlay(
        event: DragEvent | PointerEvent,
        position: Position,
        target: DockviewGroupDropLocation
    ): boolean {
        const firedEvent = new DockviewUnhandledDragOverEvent(
            event,
            target,
            position,
            getPanelData,
            this.accessor.getPanel(this.id)
        );

        this._onUnhandledDragOver.fire(firedEvent);

        return firedEvent.isAccepted;
    }

    /**
     * Whether a user gesture may move panels into this group at `position`.
     * `locked: true` allows only the splits around it, `'no-drop-target'`
     * nothing. API calls are not limited by `locked`. An edge group can't be
     * split.
     */
    acceptsUserDrop(position: Position): boolean {
        return (
            (position === 'center' || this.location.type !== 'edge') &&
            this._isUnlocked(position)
        );
    }

    private _isUnlocked(position: Position): boolean {
        if (this.locked === 'no-drop-target') {
            return false;
        }
        return !(this.locked && position === 'center');
    }

    /**
     * Whether a content drop at `position` is allowed: the locked rules, the
     * shift-to-not-drop gesture, the same-component shortcut, then the
     * `canDisplayOverlay` veto. The single source of truth for the content drop
     * target (`content.ts`) and the compass cell gating (`canDropOnGroup`).
     */
    canDisplayContentOverlay(
        event: DragEvent | PointerEvent,
        position: Position
    ): boolean {
        // Only the lock: `position` can be one on the edge of the whole layout.
        if (!this._isUnlocked(position)) {
            return false;
        }

        const data = getPanelData();

        if (!data && event.shiftKey && this.location.type !== 'floating') {
            return false;
        }

        if (data?.viewId === this.accessor.id) {
            return true;
        }

        return this.canDisplayOverlay(event, position, 'content');
    }

    /** The tab group of this group that `at` names, if any. */
    private _tabGroupNamedBy(
        at: TabStripTarget | undefined
    ): TabGroup | undefined {
        const tabGroup = tabGroupOfTarget(at);
        if (tabGroup === undefined) {
            return undefined;
        }
        return this._tabGroupMap.get(
            typeof tabGroup === 'string' ? tabGroup : tabGroup.id
        );
    }

    /**
     * A header drop reports where it landed as a position among the tabs.
     * Hidden panels have no tab, so map that to the flat strip index the move
     * primitives take: the strip index of the visible panel at `tabIndex`, or
     * the end. Both sides count without the dragged panel when it is in this
     * group, matching the strip's own convention. Identity when nothing is
     * hidden.
     */
    private _stripIndexForTabIndex(
        tabIndex: number,
        draggedPanelId: string | null
    ): number {
        let visible = 0;
        let stripIndex = 0;
        for (const panel of this._strip.toArray()) {
            if (panel.id === draggedPanelId) {
                continue;
            }
            if (!panel.isHidden) {
                if (visible === tabIndex) {
                    return stripIndex;
                }
                visible++;
            }
            stripIndex++;
        }
        return stripIndex;
    }

    /**
     * A drop takes a pinned tab into a tab group only when it unpins the
     * tab (PinnedTabs' flip across the boundary). Otherwise the tab stays
     * pinned, at the drop's index.
     */
    private _pinnedSafeTarget(
        draggedPanelId: string | null,
        drop: TabDropResolution,
        target: TabStripTarget<ITabGroup> | undefined
    ): TabStripTarget<ITabGroup> | undefined {
        // from this group or another of this dockview
        const dragged = draggedPanelId
            ? this.accessor.getGroupPanel(draggedPanelId)
            : undefined;
        if (
            dragged?.api.isPinned &&
            drop.pinned !== false &&
            tabGroupOfTarget(target) !== undefined
        ) {
            return { index: drop.index };
        }
        return target;
    }

    /** Whether landing at `at` moves `panelId` into or out of a tab group. */
    private _changesTabGroup(
        panelId: string,
        at: TabStripTarget<ITabGroup>
    ): boolean {
        return tabGroupOfTarget(at) !== this._strip.tabGroupOf(panelId);
    }

    /**
     * Where a tab drop asks to land, if it says which tab group: in the one
     * it names, or top-level at `index` for none (or one this group no
     * longer has).
     */
    private _tabDropTarget(
        event: TabDropIndexEvent,
        index: number
    ): TabStripTarget<ITabGroup> | undefined {
        const { targetTabGroupId, indexInTabGroup } = event;
        if (targetTabGroupId === undefined) {
            return undefined;
        }
        const tabGroup =
            targetTabGroupId === null
                ? undefined
                : this._tabGroupMap.get(targetTabGroupId);
        return tabGroup
            ? { tabGroup, index: indexInTabGroup ?? tabGroup.size }
            : { index };
    }

    /**
     * Whether a tab group (chip) drop on the header at `index` goes ahead,
     * checked as a tab drop is: a locked group refuses one from elsewhere,
     * `onWillDrop` may cancel it, and one from another dockview fires
     * `onDidDrop` and changes nothing here. `data` is the drag's payload,
     * read before the chip's drag source clears it.
     */
    confirmTabGroupDrop(
        event: DragEvent | PointerEvent,
        index: number,
        data: PanelTransfer | undefined
    ): boolean {
        if (this.locked === 'no-drop-target') {
            return false;
        }
        if (this.locked && data?.groupId !== this.id) {
            return false;
        }
        const details = {
            nativeEvent: event,
            position: 'center' as Position,
            panel: this.panels[index],
            index,
            at: { index },
            getData: () => data,
            group: this.groupPanel,
            api: this._api,
        };
        const willDrop = new DockviewWillDropEvent({ ...details, kind: 'tab' });
        this._onWillDrop.fire(willDrop);
        if (willDrop.defaultPrevented) {
            return false;
        }
        // No data left means this strip's own drag, whose data is cleared
        // on drag end.
        if (data && data.viewId !== this.accessor.id) {
            this._onDidDrop.fire(new DockviewDidDropEvent(details));
            return false;
        }
        return true;
    }

    private handleDropEvent(
        type: 'header' | 'content',
        event: DragEvent | PointerEvent,
        position: Position,
        index?: number,
        edge?: boolean,
        edgeGroup?: boolean,
        tabDrop?: {
            /** Where it asks to land, when it says which tab group. */
            target?: TabStripTarget<ITabGroup>;
            /** The pinned state the dropped tab takes, if it changes. */
            pinned?: boolean;
        }
    ): boolean {
        const tabDropTarget = tabDrop?.target;
        if (this.locked === 'no-drop-target') {
            return false;
        }

        // A locked group takes no new panels from a header drop.
        if (
            this.locked &&
            type === 'header' &&
            getPanelData()?.groupId !== this.id
        ) {
            return false;
        }

        // An `edge` content drop (a resolver's outer "dock to the layout edge"
        // cell) docks against the whole layout, not this group.
        if (type === 'content' && edge) {
            this.accessor.dockToLayoutEdge(event, position, edgeGroup);
            return false;
        }

        function getKind(): DockviewGroupDropLocation {
            switch (type) {
                case 'header':
                    return typeof index === 'number' ? 'tab' : 'header_space';
                case 'content':
                    return 'content';
            }
        }

        const panel =
            typeof index === 'number' ? this.panels[index] : undefined;

        const at =
            type === 'header' && typeof index === 'number'
                ? (tabDropTarget ?? { index })
                : undefined;

        const willDropEvent = new DockviewWillDropEvent({
            nativeEvent: event,
            position,
            panel,
            index,
            at,
            getData: () => getPanelData(),
            kind: getKind(),
            group: this.groupPanel,
            api: this._api,
        });

        this._onWillDrop.fire(willDropEvent);

        if (willDropEvent.defaultPrevented) {
            return false;
        }

        const data = getPanelData();

        if (data?.viewId === this.accessor.id) {
            if (type === 'content') {
                if (data.groupId === this.id) {
                    // don't allow to drop on self for center position

                    if (position === 'center') {
                        return false;
                    }

                    if (data.panelId === null && !data.tabGroupId) {
                        // Full-group drops on self are a no-op.
                        // Tab-group drags are partial moves: an edge drop
                        // splits the layout and creates a new group.
                        return false;
                    }
                }
            }

            if (type === 'header') {
                if (data.groupId === this.id) {
                    if (data.panelId === null && !data.tabGroupId) {
                        return false;
                    }
                }
            }

            if (data.panelId === null) {
                // this is a group move dnd event
                const { groupId } = data;

                this._onMove.fire({
                    target: position,
                    groupId: groupId,
                    at: index === undefined ? undefined : { index },
                    tabGroupId: data.tabGroupId,
                });
                return false;
            }

            const fromSameGroup = this._strip.has(data.panelId);

            // a lone panel cannot split its own group when the emptied
            // group would be removed; with `closeEmptyGroups: false` the
            // group stays, so the split is allowed
            if (
                fromSameGroup &&
                this._panels.length === 1 &&
                this.accessor.options.closeEmptyGroups !== false &&
                !(
                    type === 'header' &&
                    tabDropTarget !== undefined &&
                    this._changesTabGroup(data.panelId, tabDropTarget)
                )
            ) {
                return false;
            }

            const { groupId, panelId } = data;
            const isSameGroup = this.id === groupId;
            if (isSameGroup && !position) {
                const oldIndex = this._panels.findIndex(
                    (p) => p.id === panelId
                );
                if (oldIndex === index) {
                    return false;
                }
            }

            if (tabDrop?.pinned !== undefined) {
                // Pin first: the move then places the tab by the drop.
                const dragged = this._panels.find((p) => p.id === data.panelId);
                dragged?.api.setPinned(tabDrop.pinned);
            }

            this._onMove.fire({
                target: position,
                groupId: data.groupId,
                itemId: data.panelId,
                at,
            });
            return true;
        } else {
            this._onDidDrop.fire(
                new DockviewDidDropEvent({
                    nativeEvent: event,
                    position,
                    panel,
                    index,
                    at,
                    getData: () => getPanelData(),
                    group: this.groupPanel,
                    api: this._api,
                })
            );
        }
        return false;
    }

    updateDragAndDropState(): void {
        this.tabsContainer.updateDragAndDropState();
    }

    public dispose(): void {
        super.dispose();

        this.watermark?.element.remove();
        this.watermark?.dispose?.();
        this.watermark = undefined;

        // Iterate a copy: dispose removes entries from _tabGroups as it goes.
        for (const tabGroup of [...this._tabGroups]) {
            tabGroup.dispose();
        }
        for (const disposable of this._tabGroupDisposables.values()) {
            disposable.dispose();
        }
        this._tabGroupDisposables.clear();

        // Dispose any microtask-deferred disposables that haven't run yet
        for (const disposable of this._pendingMicrotaskDisposables) {
            disposable.dispose();
        }
        this._pendingMicrotaskDisposables.clear();

        for (const panel of this.panels) {
            panel.dispose();
        }

        this.tabsContainer.dispose();
        this.contentContainer.dispose();
    }
}
