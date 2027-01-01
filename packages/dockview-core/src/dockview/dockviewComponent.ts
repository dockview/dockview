import {
    getRelativeLocation,
    getDirectionOrientation,
    getLocationOrientation,
    SerializedGridObject,
    getGridLocation,
    ISerializedLeafNode,
    ISerializedNode,
    orthogonal,
    Gridview,
    GridNode,
    IGridView,
    isGridBranchNode,
    SerializedGridview,
} from '../gridview/gridview';
import {
    directionToPosition,
    DroptargetEvent,
    DroptargetOptions,
    WillShowOverlayEvent,
    DroptargetOverlayModel,
    Position,
    PositionResolver,
} from '../dnd/droptarget';
import { tail, sequenceEquals } from '../array';
import { DndCapabilities, resolveDndCapabilities } from './dndCapabilities';
import { DockviewPanel, IDockviewPanel } from './dockviewPanel';
import { activeLast } from './panelRemovalOrder';
import {
    CompositeDisposable,
    Disposable,
    IDisposable,
    MutableDisposable,
} from '../lifecycle';
import { Event, Emitter, addDisposableListener } from '../events';
import { Watermark } from './components/watermark/watermark';
import { canMiddleClickCloseTab } from './components/tab/tabCloseGestures';
import { IWatermarkRenderer, GroupviewPanelState } from './types';
import { sequentialNumberGenerator } from '../math';
import { DefaultDockviewDeserialzier } from './deserializer';
import {
    AddGroupOptions,
    AddGroupFromJSONOptions,
    AddPanelFromJSONOptions,
    AddPanelOptions,
    DockviewComponentOptions,
    DockviewDndOverlayEvent,
    DockviewOptions,
    DockviewUnhandledDragOverEvent,
    isGroupOptionsWithGroup,
    isGroupOptionsWithPanel,
    isPanelOptionsWithGroup,
    isPanelOptionsWithPanel,
    MovementOptions,
    DockviewHeaderPosition,
    SmartGuidesOptions,
    isEdgeGroupEnabled,
    EdgeGroupPinnedTabPosition,
    TabStripTarget,
} from './options';
import {
    BaseGrid,
    Direction,
    IBaseGrid,
    toTarget,
} from '../gridview/baseComponentGridview';
import { DockviewApi } from '../api/component.api';
import { ISplitviewStyles, Orientation, Sizing } from '../splitview/splitview';
import { resolveMessages } from './accessibilityMessages';
import { DefaultTab } from './components/tab/defaultTab';
import {
    GroupOptions,
    GroupPanelViewState,
    DockviewDidDropEvent,
    DockviewWillDropEvent,
} from './dockviewGroupPanelModel';
import {
    DockviewWillShowOverlayLocationEvent,
    DockviewTabGroupChangeEvent,
    DockviewTabGroupCollapsedChangeEvent,
    DockviewTabGroupPanelChangeEvent,
    DockviewGroupDropLocation,
} from './events';
import { DockviewGroupPanel } from './dockviewGroupPanel';
import { DockviewPanelModel } from './dockviewPanelModel';
import { getPanelData } from '../dnd/dataTransfer';
import { Parameters } from '../panel/types';
import {
    Overlay,
    OverlayDragContext,
    OverlaySizeLimits,
} from '../overlay/overlay';
import {
    Classnames,
    getDockviewTheme,
    onDidWindowResizeEnd,
    onDidWindowMoveEnd,
    toggleClass,
} from '../dom';
import { DockviewFloatingGroupPanel } from './dockviewFloatingGroupPanel';
import {
    GroupDragEvent,
    TabDragEvent,
} from './components/titlebar/tabsContainer';
import { FloatingTitleBar } from './components/titlebar/floatingTitleBar';
import {
    assertModule,
    DockviewModule,
    getRegisteredModules,
    logMissingModule,
    missingModuleMessage,
    ModuleRegistry,
} from './modules';
import { validateOptionModules } from './optionsModules';
import { AllModules } from './allModules';
import { IFloatingGroupHost } from './floatingGroupService';
import { IPopoutWindowHost, PopoutGroupEntry } from './popoutWindowService';
import { IWatermarkHost } from './watermarkService';
import { IEdgeGroupServiceHost } from './edgeGroupService';
import {
    IKeyboardNavigationHost,
    IAdvancedDnDHost,
    EdgeGroupTitleBar,
    IAutoHideEdgeGroupHost,
    IContextMenuHost,
    IContextMenuService,
    IDndCompassHost,
    ILayoutHistoryHost,
    LayoutHistoryChangeEvent,
    IMultiRowTabsHost,
    ILazyRenderingHost,
    ISmartGuidesHost,
    SmartGuidesSnapEvent,
    SmartGuidesSnapTogetherEvent,
    ITabGroupChipsHost,
    IPinnedTabsService,
    IAdvancedOverflowService,
} from './moduleContracts';
import { IHeaderActionsHost } from './headerActionsService';
import {
    AnchoredBox,
    AnchorPosition,
    Box,
    LayoutChangeReason,
    Size,
} from '../types';
import { Transaction } from '../transaction';
import { ITabGroup, SerializedTabGroup } from './tabGroup';
import {
    flatIndexOfTarget,
    resolvePanelPlacement,
    tabGroupOfTarget,
} from './panelPlacement';
import {
    DEFAULT_FLOATING_GROUP_OVERFLOW_SIZE,
    DEFAULT_FLOATING_GROUP_POSITION,
    DESERIALIZATION_POPOUT_DELAY_MS,
} from '../constants';
import {
    DockviewPanelRenderer,
    OverlayRenderContainer,
} from '../overlay/overlayRenderContainer';
import {
    getPopoutUrlError,
    PopoutWindow,
    PopoutWindowEvent,
    PopoutWindowFailure,
} from '../popoutWindow';
import { StrictEventsSequencing } from './strictEventsSequencing';
import { PopupService } from './components/popupService';
import { IRootDropTargetHost } from './rootDropTargetService';
import { ILiveRegionHost } from './liveRegionService';
import { html5Backend, IDragGhostSpec, pointerBackend } from '../dnd/backend';
import { DropTargetAnchorContainer } from '../dnd/dropTargetAnchorContainer';
import { DockviewTheme, ResolvedDockviewThemeSettings } from './theme';
import {
    effectiveTheme,
    resolveThemeSettings,
    themeSettingsOf,
} from './themeSettings';
import {
    EdgeGroupPosition,
    AddEdgeGroupOptions,
    SerializedEdgeGroups,
    ShellManager,
    IEdgeGroupHost,
    isHorizontal,
} from './dockviewShell';
import { DockviewGroupPanelApi } from '../api/dockviewGroupPanelApi';
import {
    DEFAULT_TAB_GROUP_COLORS,
    DockviewTabGroupColorEntry,
    TabGroupColorPalette,
} from './tabGroupAccent';

/** The leaf a saved grid maximises, if its location names one. */
function maximizedLeafOf<T>(
    grid: SerializedGridview<T>
): ISerializedLeafNode | undefined {
    const location = grid.maximizedNode?.location;
    if (!location) {
        return undefined;
    }
    let node = grid.root as ISerializedNode | undefined;
    for (const index of location) {
        node = node?.type === 'branch' ? node.data[index] : undefined;
    }
    return node?.type === 'leaf' ? node : undefined;
}

/**
 * `node` with `visible: true` dropped from every leaf but `keep`, so a leaf
 * the deserializer starts hidden is not shown again by the gridview.
 */
function withoutShownLeaves<T>(
    node: SerializedGridObject<T>,
    keep: ISerializedLeafNode
): SerializedGridObject<T> {
    if (node.type === 'branch') {
        return {
            ...node,
            data: (node.data as SerializedGridObject<T>[]).map((child) =>
                withoutShownLeaves(child, keep)
            ),
        };
    }
    if (node === keep || node.visible !== true) {
        return node;
    }
    const { visible: _visible, ...leaf } = node;
    return leaf;
}

/**
 * An error says the most about why, so it wins; a blocked window has none, and
 * its usual cause is more useful than its name.
 */
function logFailedPopout(failure: PopoutWindowFailure): void {
    if (failure.error) {
        console.error('dockview: failed to create popout.', failure.error);
    } else if (failure.reason === 'blocked') {
        console.error(
            'dockview: failed to create popout. perhaps you need to allow pop-ups for this website'
        );
    } else {
        console.error(`dockview: failed to create popout (${failure.reason}).`);
    }
}

function buildTabGroupColorPalette(options: {
    tabGroupColors?: DockviewTabGroupColorEntry[];
    tabGroupAccent?: 'palette' | 'off';
}): TabGroupColorPalette {
    const entries = options.tabGroupColors ?? DEFAULT_TAB_GROUP_COLORS;
    const enabled = options.tabGroupAccent !== 'off';
    return new TabGroupColorPalette(entries, enabled);
}

/** What a group's tab groups are made of, to make them again elsewhere. */
function describeTabGroups(group: DockviewGroupPanel) {
    return group.model.getTabGroups().map((tabGroup) => ({
        options: {
            label: tabGroup.label,
            color: tabGroup.color,
            collapsed: tabGroup.collapsed,
            componentParams: tabGroup.componentParams,
        },
        panelIds: [...tabGroup.panelIds],
    }));
}

/** Make `tabGroups` again in `group`, which their panels have moved to. */
function recreateTabGroups(
    group: DockviewGroupPanel,
    tabGroups: ReturnType<typeof describeTabGroups>
): void {
    for (const { options, panelIds } of tabGroups) {
        const { id } = group.model.createTabGroup(options);
        for (const panelId of panelIds) {
            group.model.addPanelToTabGroup(id, panelId);
        }
    }
}

function moveGroupWithoutDestroying(options: {
    from: DockviewGroupPanel;
    to: DockviewGroupPanel;
    /** Leave the active panel of `to`, if it has one, as it is. */
    keepActivePanel?: boolean;
}) {
    const activePanel =
        (options.keepActivePanel && options.to.activePanel) ||
        options.from.activePanel;
    const tabGroups = describeTabGroups(options.from);
    const panels = [...options.from.panels];
    for (const panel of activeLast(panels)) {
        options.from.model.removePanel(panel);
        options.from.model.renderContainer.detatch(panel);
    }

    panels.forEach((panel) => {
        options.to.model.openPanel(panel, {
            skipSetActive: activePanel !== panel,
            skipSetGroupActive: true,
        });
    });
    recreateTabGroups(options.to, tabGroups);
}

export interface DockviewPopoutGroupOptions {
    /**
     * The position of the popout group
     */
    position?: Box;
    /**
     * The same-origin path at which the popout window will be created
     *
     * Defaults to `/popout.html` if not provided
     */
    popoutUrl?: string;
    /**
     * Called once this popout's window has opened, before its group is moved in.
     * Scoped to this call; `onDidAddPopoutGroup` covers every popout.
     */
    onDidOpen?: (event: PopoutWindowEvent) => void;
    /**
     * Called while this popout's window is still open, as dockview lets go of
     * it. Scoped to this call; `onWillClosePopoutWindow` covers every popout.
     */
    onWillClose?: (event: PopoutWindowEvent) => void;
    /**
     * Extra `window.open` features for this popout, over
     * `popoutWindowFeatures`. Not restored with the layout.
     */
    extraWindowFeatures?: Record<string, string | number | boolean>;
}

interface DockviewPopoutGroupOptionsInternal
    extends DockviewPopoutGroupOptions {
    referenceGroup?: DockviewGroupPanel;
    overridePopoutGroup?: DockviewGroupPanel;
    /**
     * Restore into a pre-built nested gridview (multi-group popout window)
     * rather than creating one around a single group.
     */
    overridePopoutGridview?: Gridview;
    /** Leave the active group as it is once the window opens. */
    skipActiveGroup?: boolean;
    /**
     * A window that cannot open returns its groups behind a maximised group,
     * keeping the maximise. Set by `fromJSON`, which restores the maximise.
     */
    behindMaximizedGroup?: boolean;
}

export interface PanelReference {
    update: (event: { params: { [key: string]: any } }) => void;
    remove: () => void;
}

export interface SerializedFloatingGroup {
    /**
     * Legacy single-group form. Still written when a floating window hosts a
     * single group (for stable round-trips) and always accepted on read.
     */
    data?: GroupPanelViewState;
    /**
     * Nested layout of the floating window. Written when the window hosts more
     * than one group; mutually exclusive with `data`.
     */
    grid?: SerializedGridview<GroupPanelViewState>;
    position: AnchoredBox;
}

export interface SerializedPopoutGroup {
    /**
     * Legacy single-group form. Still written when a popout window hosts a
     * single group (for stable round-trips) and always accepted on read.
     */
    data?: GroupPanelViewState;
    /**
     * Nested layout of the popout window. Written when the window hosts more
     * than one group; mutually exclusive with `data`.
     */
    grid?: SerializedGridview<GroupPanelViewState>;
    url?: string;
    gridReferenceGroup?: string;
    position: Box | null;
}

export interface SerializedDockview {
    grid: {
        root: SerializedGridObject<GroupPanelViewState>;
        height: number;
        width: number;
        orientation: Orientation;
    };
    panels: Record<string, GroupviewPanelState>;
    activeGroup?: string;
    floatingGroups?: SerializedFloatingGroup[];
    popoutGroups?: SerializedPopoutGroup[];
    edgeGroups?: SerializedEdgeGroups;
}

/**
 * One group together with the state of every panel it holds, as a
 * self-contained unit that can be rehydrated into another layout, or another
 * dockview instance, with `addGroupFromJSON`.
 *
 * `group.views` lists panel ids in tab order and `panels` holds the state for
 * each of them, mirroring the split between a grid leaf and the `panels` map
 * of a whole `SerializedDockview`. The group's size is deliberately absent:
 * it only has meaning in the grid the group came from.
 */
export interface SerializedDockviewGroup {
    group: GroupPanelViewState;
    panels: Record<string, GroupviewPanelState>;
}

export interface MovePanelEvent {
    panel: IDockviewPanel;
    from: DockviewGroupPanel;
    /**
     * The group the panel now belongs to. Equal to `from` when the panel kept
     * its group and the group itself was relocated.
     */
    to: DockviewGroupPanel;
    /** Where the panel now is in `to`'s tab strip. */
    at: TabStripTarget<ITabGroup>;
}

/**
 * A pending {@link MovePanelEvent}, collected while a relocation is in flight
 * and fired once it has settled.
 */
type MovedPanel = { panel: IDockviewPanel; from: DockviewGroupPanel };

type MoveGroupOptions = {
    from: { group: DockviewGroupPanel };
    to: { group: DockviewGroupPanel; position: Position };
    skipSetActive?: boolean;
};

/** What to move, by id: a panel or tab group of the group, or with neither
 *  the group itself. */
export interface DockviewMoveSource {
    groupId: string;
    panelId?: string | null;
    tabGroupId?: string;
}

export interface DockviewRevealEdgeGroupOptions {
    /** Whether an edge group it creates auto-hides. Absent = inherit the
     *  `autoHideEdgeGroups` option. */
    autoHide?: boolean;
}

export interface DockviewRemovePanelOptions {
    /** Overrides the `closeEmptyGroups` option for this call. */
    removeEmptyGroup?: boolean;
}

export interface DockviewFromJSONOptions {
    /** Keep the panels that are also in the new layout, rather than create
     *  them again. */
    reuseExistingPanels: boolean;
}

type MoveGroupOrPanelOptions = {
    from: {
        groupId: string;
        panelId?: string;
        tabGroupId?: string;
    };
    to: {
        group: DockviewGroupPanel;
        position: Position;
        /** Shorthand for `at: { index }`. */
        index?: number;
        /** Where a moved panel lands in `group`'s tab strip. */
        at?: TabStripTarget;
    };
    skipSetActive?: boolean;
    keepEmptyGroups?: boolean;
};

export interface FloatingGroupOptions {
    x?: number;
    y?: number;
    height?: number;
    width?: number;
    position?: AnchorPosition;
    /**
     * Override the component-level `floatingGroupDragHandle` option for this
     * group only. See {@link DockviewOptions.floatingGroupDragHandle}.
     */
    dragHandle?: 'titlebar' | 'tabbar';
    /**
     * Exclude this floating group from Smart Guides so it never snaps and shows
     * no guides when dragged (e.g. a pinned HUD). See
     * {@link DockviewOptions.smartGuides}.
     */
    disableSmartGuides?: boolean;
}

interface FloatingGroupOptionsInternal extends FloatingGroupOptions {
    skipRemoveGroup?: boolean;
    inDragMode?: boolean;
    skipActiveGroup?: boolean;
}

export interface DockviewMaximizedGroupChangeEvent {
    group: DockviewGroupPanel;
    isMaximized: boolean;
}

/** The coarse kind of a structural layout mutation (see `onWillMutateLayout`). */
export type DockviewLayoutMutationKind =
    | 'add'
    | 'remove'
    | 'move'
    | 'float'
    | 'popout'
    | 'maximize'
    | 'tab-group'
    | 'load'
    | 'clear';

/**
 * Who caused an operation: `'user'` for changes driven by direct interaction
 * (drag-and-drop, tab UI, keyboard docking) and `'api'` for those entered
 * through a {@link DockviewApi} method called by application code. Lets
 * consumers (e.g. an undo stack, or a context-sync listener) treat the app's
 * own programmatic changes differently from end-user gestures.
 */
export type DockviewOrigin = 'user' | 'api';

export interface DockviewLayoutMutationEvent {
    readonly kind: DockviewLayoutMutationKind;
    readonly origin: DockviewOrigin;
}

/**
 * Fired by `onDidActivePanelChange` when the active panel changes. Carries the
 * {@link DockviewOrigin} so consumers can distinguish a user clicking a tab
 * from a programmatic `setActive` call (e.g. to avoid feedback loops when
 * syncing context off the active panel).
 */
export interface DockviewActivePanelChangeEvent {
    readonly panel: IDockviewPanel | undefined;
    readonly origin: DockviewOrigin;
}

/**
 * Fired by `onDidPanelPinnedChange` when a panel is pinned or unpinned via the
 * PinnedTabs module. `isPinned` is the new state.
 */
export interface DockviewPanelPinnedChangeEvent {
    readonly panel: IDockviewPanel;
    readonly isPinned: boolean;
}

/**
 * Fired by `onDidPanelHiddenChange` when a panel is hidden or shown via
 * `panel.api.setHidden`. `isHidden` is the new state.
 */
export interface DockviewPanelHiddenChangeEvent {
    readonly panel: IDockviewPanel;
    readonly isHidden: boolean;
}

export interface PopoutGroupChangeSizeEvent {
    width: number;
    height: number;
    group: DockviewGroupPanel;
}

export interface PopoutGroupChangePositionEvent {
    screenX: number;
    screenY: number;
    group: DockviewGroupPanel;
}

/** A spatial (visual) direction for group-to-group navigation. */
export type GroupNavigationDirection = 'left' | 'right' | 'up' | 'down';

/**
 * A popout group currently open in its own window. `window` is the live
 * `Window` handle of the popout, so consumers can route focus, attach
 * per-document listeners, or place the window.
 */
export interface PopoutGroup {
    readonly id: string;
    readonly group: DockviewGroupPanel;
    readonly window: Window;
}

/** A theme class or one of the layout parts that combine with it. */
function isThemeClass(cls: string): boolean {
    return (
        cls.startsWith('dockview-theme-') ||
        cls === 'dockview-spaced' ||
        cls === 'dockview-tabs-connected' ||
        cls === 'dockview-base-colors'
    );
}

/**
 * The theme classes of the `className` option. They go on the shell with the
 * theme, so edge groups and drop previews (which mount outside the component
 * root) follow them too.
 */
function themeClassesOf(className: string | undefined): string[] {
    return (className ?? '').split(/\s+/).filter(isThemeClass);
}

/**
 * The shell's theme classes: a theme applied through `className` replaces the
 * theme object's class, and layout parts in `className` add to it.
 */
function shellThemeClassName(
    theme: DockviewTheme | undefined,
    className: string | undefined
): string | undefined {
    const fromClassName = themeClassesOf(className);
    const replacesTheme = fromClassName.some((cls) =>
        cls.startsWith('dockview-theme-')
    );
    const classes = replacesTheme
        ? fromClassName
        : [theme?.className, ...fromClassName];
    return classes.filter(Boolean).join(' ') || undefined;
}

export interface IDockviewComponent extends IBaseGrid<DockviewGroupPanel> {
    /** The active theme's settings, with defaults for those it leaves unset. */
    readonly themeSettings: ResolvedDockviewThemeSettings;
    readonly activePanel: IDockviewPanel | undefined;
    readonly totalPanels: number;
    readonly panels: IDockviewPanel[];
    readonly orientation: Orientation;
    readonly onDidDrop: Event<DockviewDidDropEvent>;
    readonly onWillDrop: Event<DockviewWillDropEvent>;
    readonly onWillMutateLayout: Event<DockviewLayoutMutationEvent>;
    readonly onDidMutateLayout: Event<DockviewLayoutMutationEvent>;
    currentOrigin(): DockviewOrigin;
    withOrigin<T>(origin: DockviewOrigin, func: () => T): T;
    readonly onWillShowOverlay: Event<DockviewWillShowOverlayLocationEvent>;
    readonly onDidRemovePanel: Event<IDockviewPanel>;
    readonly onDidAddPanel: Event<IDockviewPanel>;
    readonly onDidLayoutFromJSON: Event<void>;
    readonly onDidActivePanelChange: Event<DockviewActivePanelChangeEvent>;
    readonly onDidPanelPinnedChange: Event<DockviewPanelPinnedChangeEvent>;
    readonly onDidPanelHiddenChange: Event<DockviewPanelHiddenChangeEvent>;
    readonly onWillDragPanel: Event<TabDragEvent>;
    readonly onWillDragGroup: Event<GroupDragEvent>;
    readonly onDidRemoveGroup: Event<DockviewGroupPanel>;
    readonly onDidAddGroup: Event<DockviewGroupPanel>;
    readonly onDidActiveGroupChange: Event<DockviewGroupPanel | undefined>;
    readonly onUnhandledDragOver: Event<DockviewDndOverlayEvent>;
    readonly onDidMovePanel: Event<MovePanelEvent>;
    readonly onDidMaximizedGroupChange: Event<DockviewMaximizedGroupChangeEvent>;
    readonly onDidPopoutGroupSizeChange: Event<PopoutGroupChangeSizeEvent>;
    readonly onDidPopoutGroupPositionChange: Event<PopoutGroupChangePositionEvent>;
    readonly onDidAddPopoutGroup: Event<PopoutGroup>;
    readonly onDidRemovePopoutGroup: Event<PopoutGroup>;
    readonly onDidOpenPopoutWindowFail: Event<PopoutWindowFailure>;
    readonly onWillClosePopoutWindow: Event<PopoutWindowEvent>;
    getPopouts(): PopoutGroup[];
    readonly onDidCreateTabGroup: Event<DockviewTabGroupChangeEvent>;
    readonly onDidDestroyTabGroup: Event<DockviewTabGroupChangeEvent>;
    readonly onDidAddPanelToTabGroup: Event<DockviewTabGroupPanelChangeEvent>;
    readonly onDidRemovePanelFromTabGroup: Event<DockviewTabGroupPanelChangeEvent>;
    readonly onDidTabGroupChange: Event<DockviewTabGroupChangeEvent>;
    readonly onDidTabGroupCollapsedChange: Event<DockviewTabGroupCollapsedChangeEvent>;
    readonly options: DockviewComponentOptions;
    readonly dndCapabilities: DndCapabilities;
    readonly tabGroupColorPalette: TabGroupColorPalette;
    updateOptions(options: DockviewOptions): void;
    moveGroupOrPanel(options: MoveGroupOrPanelOptions): void;
    moveGroup(options: MoveGroupOptions): void;
    setPanelPinned(panel: DockviewPanel, pinned: boolean): void;
    setPanelHidden(panel: DockviewPanel, hidden: boolean): void;
    /** Whether pinning is on: `pinnedTabs.enabled` with the PinnedTabs
     *  module registered. A panel's pin flag counts only while it is. */
    readonly isPinningActive: boolean;
    doSetGroupActive: (group: DockviewGroupPanel, skipFocus?: boolean) => void;
    removeGroup: (group: DockviewGroupPanel) => void;
    addPanel<T extends object = Parameters>(
        options: AddPanelOptions<T>
    ): IDockviewPanel;
    removePanel(
        panel: IDockviewPanel,
        options?: DockviewRemovePanelOptions
    ): void;
    getGroupPanel: (id: string) => IDockviewPanel | undefined;
    createWatermarkComponent(): IWatermarkRenderer;
    // lifecycle
    addGroup(options?: AddGroupOptions): DockviewGroupPanel;
    serializeGroup(group: DockviewGroupPanel): SerializedDockviewGroup;
    addGroupFromJSON(
        data: SerializedDockviewGroup,
        options?: AddGroupFromJSONOptions
    ): DockviewGroupPanel;
    addPanelFromJSON(
        state: GroupviewPanelState,
        options?: AddPanelFromJSONOptions
    ): IDockviewPanel;
    closeAllGroups(): void;
    adjacentGroupInDirection(
        group: DockviewGroupPanel,
        direction: GroupNavigationDirection
    ): DockviewGroupPanel | undefined;
    // events
    activateNext(options?: MovementOptions): void;
    activatePrevious(options?: MovementOptions): void;
    setActivePanel(panel: IDockviewPanel): void;
    focus(): void;
    toJSON(): SerializedDockview;
    fromJSON(data: SerializedDockview): void;
    //
    addFloatingGroup(
        item: IDockviewPanel | DockviewGroupPanel,
        options?: FloatingGroupOptions
    ): void;
    addPopoutGroup(
        item: IDockviewPanel | DockviewGroupPanel,
        options?: DockviewPopoutGroupOptions
    ): Promise<boolean>;
    fromJSON(data: any, options?: DockviewFromJSONOptions): void;
    addEdgeGroup(
        position: EdgeGroupPosition,
        options: AddEdgeGroupOptions
    ): DockviewGroupPanelApi;
    revealEdgeGroupWithData(
        position: EdgeGroupPosition,
        data: DockviewMoveSource,
        options?: DockviewRevealEdgeGroupOptions
    ): void;
    getEdgeGroup(
        position: EdgeGroupPosition
    ): DockviewGroupPanelApi | undefined;
    setEdgeGroupVisible(position: EdgeGroupPosition, visible: boolean): void;
    isEdgeGroupVisible(position: EdgeGroupPosition): boolean;
    removeEdgeGroup(position: EdgeGroupPosition): void;
    getEdgeGroupPanel(
        position: EdgeGroupPosition
    ): DockviewGroupPanel | undefined;
    pinEdgeGroup(position: EdgeGroupPosition): void;
    autoHideEdgeGroup(position: EdgeGroupPosition): void;
    peekEdgeGroup(position: EdgeGroupPosition, peek: boolean): void;
    isEdgeGroupAutoHide(group: DockviewGroupPanel): boolean;
    setEdgeGroupAutoHide(
        group: DockviewGroupPanel,
        value: boolean | undefined
    ): void;
    readonly onDidEdgeGroupAutoHideChange: Event<DockviewGroupPanel>;
    getEdgeGroupPinnedTabPosition(
        group: DockviewGroupPanel
    ): EdgeGroupPinnedTabPosition;
    setEdgeGroupPinnedTabPosition(
        group: DockviewGroupPanel,
        value: EdgeGroupPinnedTabPosition | undefined
    ): void;
    readonly onDidEdgeGroupPinnedTabPositionChange: Event<DockviewGroupPanel>;
    readonly overlayRoot: HTMLElement;
    getEdgeGroupExpandedSize(position: EdgeGroupPosition): number;
    // layout history (undo / redo)
    undo(): void;
    redo(): void;
    readonly canUndo: boolean;
    readonly canRedo: boolean;
    clearHistory(): void;
    readonly onDidChangeHistory: Event<LayoutHistoryChangeEvent>;
    readonly popoutRestorationPromise: Promise<void>;
    // smart guides
    readonly smartGuidesEnabled: boolean;
    setSmartGuidesEnabled(enabled: boolean): void;
    updateSmartGuidesOptions(options: Partial<SmartGuidesOptions>): void;
    readonly onDidSnapFloat: Event<SmartGuidesSnapEvent>;
    readonly onDidSnapTogether: Event<SmartGuidesSnapTogetherEvent>;
}

/** A never-firing event, the fallback the api returns when the backing module
 *  is absent, so the api events are always valid and subscribable. */
const NO_EVENT: Event<any> = () => ({
    dispose: () => {
        // noop, nothing ever fires
    },
});

/** A never-firing history-change event, the fallback `onDidChangeHistory`
 *  returns when the LayoutHistory module is absent. */
const NO_LAYOUT_HISTORY_CHANGES: Event<LayoutHistoryChangeEvent> = NO_EVENT;

/** How many live ids a custom `groupIdGenerator` may return before giving up. */
const MAX_GROUP_ID_ATTEMPTS = 100;

/**
 * Splits `initialWidth` / `initialHeight` for a group added along an outer
 * edge at `position`: the size along the edge's axis, which the add itself
 * applies, and the other dimension, left for `setSize`.
 */
function splitEdgeSize(
    position: Position,
    initial: { width?: number; height?: number }
): { along?: number; across: { width?: number; height?: number } } {
    switch (position) {
        case 'left':
        case 'right':
            return { along: initial.width, across: { height: initial.height } };
        case 'top':
        case 'bottom':
            return { along: initial.height, across: { width: initial.width } };
        default:
            return { across: initial };
    }
}

export class DockviewComponent
    extends BaseGrid<DockviewGroupPanel>
    implements
        IDockviewComponent,
        IFloatingGroupHost,
        IPopoutWindowHost,
        IWatermarkHost,
        IEdgeGroupServiceHost,
        ITabGroupChipsHost,
        IContextMenuHost,
        IRootDropTargetHost,
        IHeaderActionsHost,
        IAdvancedDnDHost,
        ILiveRegionHost,
        IKeyboardNavigationHost,
        ILayoutHistoryHost,
        IDndCompassHost,
        ISmartGuidesHost,
        IAutoHideEdgeGroupHost,
        IMultiRowTabsHost,
        ILazyRenderingHost
{
    private readonly nextGroupId = sequentialNumberGenerator();
    private readonly _deserializer = new DefaultDockviewDeserialzier(this);
    private readonly _api: DockviewApi;
    private readonly _moduleRegistry = new ModuleRegistry<DockviewComponent>();
    private _options: Exclude<DockviewComponentOptions, 'orientation'>;
    private readonly _tabGroupColorPalette: TabGroupColorPalette;
    private readonly _shellThemeClassnames: Classnames | undefined;

    readonly overlayRenderContainer: OverlayRenderContainer;
    readonly popupService: PopupService;
    readonly rootDropTargetContainer: DropTargetAnchorContainer;
    /**
     * Shell-level anchor container dedicated to floating groups. Unlike
     * {@link rootDropTargetContainer} it is never disabled by the
     * `dndOverlayMounting: 'relative'` theme setting: a floating group cannot
     * use an in-place ('relative') overlay because the overlay would be
     * appended inside the floating window's stacking context
     * (`.dv-resize-container`, a lower z-index than the shell-level render
     * overlay that hosts the floating panel's content) and be painted over.
     * Routing floating groups through this always-anchored container keeps
     * their drop overlays visible in both mounting modes.
     */
    readonly floatingDropTargetContainer: DropTargetAnchorContainer;

    private readonly _onWillDragPanel = new Emitter<TabDragEvent>();
    readonly onWillDragPanel: Event<TabDragEvent> = this._onWillDragPanel.event;

    private readonly _onWillDragGroup = new Emitter<GroupDragEvent>();
    readonly onWillDragGroup: Event<GroupDragEvent> =
        this._onWillDragGroup.event;

    private readonly _onDidDrop = new Emitter<DockviewDidDropEvent>();
    readonly onDidDrop: Event<DockviewDidDropEvent> = this._onDidDrop.event;

    private readonly _onWillDrop = new Emitter<DockviewWillDropEvent>();
    readonly onWillDrop: Event<DockviewWillDropEvent> = this._onWillDrop.event;

    // Transaction boundary bracketing each top-level structural mutation.
    // Compound operations (e.g. a drag that relocates a panel) nest and
    // bracket as a single transaction. See `mutation()`.
    private readonly _transaction =
        new Transaction<DockviewLayoutMutationEvent>({
            onDidBegin: (e) => this._onWillMutateLayout.fire(e),
            onWillCommit: () => {
                this.releaseDisposedActiveGroup();
                if (!this.isDisposed) {
                    this._shellManager?.settle();
                }
            },
            onDidCommit: (e) => {
                this._onDidMutateLayout.fire(e);
                // here rather than in each operation, so none goes unreported
                this.fireLayoutChange('structure');
            },
        });
    // Popout windows that are gone, to report once their panels are placed.
    // Not left to `_transaction`: that can stay open while another window
    // loads, and is not open for a window the user closes.
    private _removedPopouts: PopoutGroup[] = [];
    // the groups of those not to report yet: one being popped out again waits
    // for its new window, and a new one is not reported before it is added
    private readonly _heldPopouts = new Set<DockviewGroupPanel>();
    // reports the window that is being opened, if it is not reported yet
    private _reportOpenedPopout: (() => void) | undefined;
    private _isClearingForLoad = false;
    // depth of `removingPopouts()` calls
    private _popoutRemovalDepth = 0;
    // depth of synchronous `mutation()` calls only
    private _syncMutationDepth = 0;
    // restored groups that stay, though emptied, until the restore is done
    private readonly _restoringGroups = new Map<
        DockviewGroupPanel,
        { isEmptied: boolean }
    >();
    // popout windows still opening, closed on dispose
    private readonly _openingPopoutWindows = new Set<IDisposable>();
    // every popout window not yet closed, opening or open; updateTheme
    // keeps their themes in step with the main window's
    private readonly _livePopoutWindows = new Set<PopoutWindow>();
    // Current operation origin. Defaults to `'user'`; the DockviewApi boundary
    // flips it to `'api'` for the duration of a programmatic call via
    // `withOrigin`. Nested operations inherit the outermost origin (tracked by
    // `_originDepth`, independent of mutation bracketing so it also covers
    // active-panel changes that are not structural mutations).
    private _origin: DockviewOrigin = 'user';
    private _originDepth = 0;
    private readonly _onWillMutateLayout =
        new Emitter<DockviewLayoutMutationEvent>();
    readonly onWillMutateLayout: Event<DockviewLayoutMutationEvent> =
        this._onWillMutateLayout.event;
    private readonly _onDidMutateLayout =
        new Emitter<DockviewLayoutMutationEvent>();
    readonly onDidMutateLayout: Event<DockviewLayoutMutationEvent> =
        this._onDidMutateLayout.event;

    private readonly _onWillShowOverlay =
        new Emitter<DockviewWillShowOverlayLocationEvent>();
    readonly onWillShowOverlay: Event<DockviewWillShowOverlayLocationEvent> =
        this._onWillShowOverlay.event;

    private readonly _onUnhandledDragOver =
        new Emitter<DockviewDndOverlayEvent>();
    readonly onUnhandledDragOver: Event<DockviewDndOverlayEvent> =
        this._onUnhandledDragOver.event;

    private readonly _onDidRemovePanel = new Emitter<IDockviewPanel>();
    readonly onDidRemovePanel: Event<IDockviewPanel> =
        this._onDidRemovePanel.event;

    private readonly _onDidAddPanel = new Emitter<IDockviewPanel>();
    readonly onDidAddPanel: Event<IDockviewPanel> = this._onDidAddPanel.event;

    private readonly _onDidPopoutGroupSizeChange =
        new Emitter<PopoutGroupChangeSizeEvent>();
    readonly onDidPopoutGroupSizeChange: Event<PopoutGroupChangeSizeEvent> =
        this._onDidPopoutGroupSizeChange.event;

    private readonly _onDidPopoutGroupPositionChange =
        new Emitter<PopoutGroupChangePositionEvent>();
    readonly onDidPopoutGroupPositionChange: Event<PopoutGroupChangePositionEvent> =
        this._onDidPopoutGroupPositionChange.event;

    private readonly _onDidAddPopoutGroup = new Emitter<PopoutGroup>();
    readonly onDidAddPopoutGroup: Event<PopoutGroup> =
        this._onDidAddPopoutGroup.event;

    private readonly _onDidRemovePopoutGroup = new Emitter<PopoutGroup>();
    readonly onDidRemovePopoutGroup: Event<PopoutGroup> =
        this._onDidRemovePopoutGroup.event;

    private readonly _onDidChangePopouts = new Emitter<void>();
    /** Fires whenever a popout window opens or closes, i.e. the set of popout
     *  documents changed. Used by accessibility services that mirror per-window
     *  state (e.g. a live region in each popout). */
    readonly onDidChangePopouts: Event<void> = this._onDidChangePopouts.event;

    private readonly _onDidOpenPopoutWindowFail =
        new Emitter<PopoutWindowFailure>();
    readonly onDidOpenPopoutWindowFail: Event<PopoutWindowFailure> =
        this._onDidOpenPopoutWindowFail.event;

    private readonly _onWillClosePopoutWindow =
        new Emitter<PopoutWindowEvent>();
    /** Fires for every popout window this component opened, however it was
     *  opened, while that window is still there. See `DockviewApi`. */
    readonly onWillClosePopoutWindow: Event<PopoutWindowEvent> =
        this._onWillClosePopoutWindow.event;

    private readonly _onDidStartFloatingGroupDrag =
        new Emitter<DockviewGroupPanel>();
    /** Fires with the dragged group when a floating group move-drag first moves.
     *  Consumed by the Smart Guides service (`ISmartGuidesHost`) to start each
     *  drag from a clean slate (a redock long-press aborts with no end event). */
    readonly onDidStartFloatingGroupDrag: Event<DockviewGroupPanel> =
        this._onDidStartFloatingGroupDrag.event;

    private readonly _onDidEndFloatingGroupDrag =
        new Emitter<DockviewGroupPanel>();
    /** Fires with the dragged group when a floating group's move/resize drag
     *  ends. Consumed by the Smart Guides service (`ISmartGuidesHost`) to tear
     *  down its per-drag guides. */
    readonly onDidEndFloatingGroupDrag: Event<DockviewGroupPanel> =
        this._onDidEndFloatingGroupDrag.event;

    private readonly _onDidLayoutFromJSON = new Emitter<void>();
    readonly onDidLayoutFromJSON: Event<void> = this._onDidLayoutFromJSON.event;

    private readonly _onDidActivePanelChange =
        new Emitter<DockviewActivePanelChangeEvent>({ replay: true });
    readonly onDidActivePanelChange: Event<DockviewActivePanelChangeEvent> =
        this._onDidActivePanelChange.event;

    private readonly _onDidPanelPinnedChange =
        new Emitter<DockviewPanelPinnedChangeEvent>();
    readonly onDidPanelPinnedChange: Event<DockviewPanelPinnedChangeEvent> =
        this._onDidPanelPinnedChange.event;

    private readonly _onDidPanelHiddenChange =
        new Emitter<DockviewPanelHiddenChangeEvent>();
    readonly onDidPanelHiddenChange: Event<DockviewPanelHiddenChangeEvent> =
        this._onDidPanelHiddenChange.event;

    private readonly _onDidMovePanel = new Emitter<MovePanelEvent>();
    readonly onDidMovePanel = this._onDidMovePanel.event;

    private readonly _onDidCreateTabGroup =
        new Emitter<DockviewTabGroupChangeEvent>();
    readonly onDidCreateTabGroup: Event<DockviewTabGroupChangeEvent> =
        this._onDidCreateTabGroup.event;

    private readonly _onDidDestroyTabGroup =
        new Emitter<DockviewTabGroupChangeEvent>();
    readonly onDidDestroyTabGroup: Event<DockviewTabGroupChangeEvent> =
        this._onDidDestroyTabGroup.event;

    private readonly _onDidAddPanelToTabGroup =
        new Emitter<DockviewTabGroupPanelChangeEvent>();
    readonly onDidAddPanelToTabGroup: Event<DockviewTabGroupPanelChangeEvent> =
        this._onDidAddPanelToTabGroup.event;

    private readonly _onDidRemovePanelFromTabGroup =
        new Emitter<DockviewTabGroupPanelChangeEvent>();
    readonly onDidRemovePanelFromTabGroup: Event<DockviewTabGroupPanelChangeEvent> =
        this._onDidRemovePanelFromTabGroup.event;

    private readonly _onDidTabGroupChange =
        new Emitter<DockviewTabGroupChangeEvent>();
    readonly onDidTabGroupChange: Event<DockviewTabGroupChangeEvent> =
        this._onDidTabGroupChange.event;

    private readonly _onDidTabGroupCollapsedChange =
        new Emitter<DockviewTabGroupCollapsedChangeEvent>();
    readonly onDidTabGroupCollapsedChange: Event<DockviewTabGroupCollapsedChangeEvent> =
        this._onDidTabGroupCollapsedChange.event;

    fireDidCreateTabGroup(event: DockviewTabGroupChangeEvent): void {
        this._onDidCreateTabGroup.fire(event);
    }

    fireDidDestroyTabGroup(event: DockviewTabGroupChangeEvent): void {
        this._onDidDestroyTabGroup.fire(event);
    }

    fireDidAddPanelToTabGroup(event: DockviewTabGroupPanelChangeEvent): void {
        this._onDidAddPanelToTabGroup.fire(event);
    }

    fireDidRemovePanelFromTabGroup(
        event: DockviewTabGroupPanelChangeEvent
    ): void {
        this._onDidRemovePanelFromTabGroup.fire(event);
    }

    fireDidTabGroupChange(event: DockviewTabGroupChangeEvent): void {
        this._onDidTabGroupChange.fire(event);
    }

    fireDidTabGroupCollapsedChange(
        event: DockviewTabGroupCollapsedChangeEvent
    ): void {
        this._onDidTabGroupCollapsedChange.fire(event);
    }

    private readonly _onDidMaximizedGroupChange =
        new Emitter<DockviewMaximizedGroupChangeEvent>();
    readonly onDidMaximizedGroupChange = this._onDidMaximizedGroupChange.event;

    private readonly _shellManager: ShellManager | undefined;
    private readonly _floatingOverlayHost: HTMLDivElement | undefined;
    private _inShellLayout = false;

    private readonly _onDidRemoveGroup = new Emitter<DockviewGroupPanel>();
    readonly onDidRemoveGroup: Event<DockviewGroupPanel> =
        this._onDidRemoveGroup.event;

    private readonly _onDidEdgeGroupAutoHideChange =
        new Emitter<DockviewGroupPanel>();
    readonly onDidEdgeGroupAutoHideChange: Event<DockviewGroupPanel> =
        this._onDidEdgeGroupAutoHideChange.event;

    private readonly _onDidEdgeGroupPinnedTabPositionChange =
        new Emitter<DockviewGroupPanel>();
    readonly onDidEdgeGroupPinnedTabPositionChange: Event<DockviewGroupPanel> =
        this._onDidEdgeGroupPinnedTabPositionChange.event;

    protected readonly _onDidAddGroup = new Emitter<DockviewGroupPanel>();
    readonly onDidAddGroup: Event<DockviewGroupPanel> =
        this._onDidAddGroup.event;

    private readonly _strictEvents =
        new MutableDisposable<StrictEventsSequencing>();

    private readonly _onDidOptionsChange = new Emitter<void>();
    readonly onDidOptionsChange: Event<void> = this._onDidOptionsChange.event;

    /** A group's location changed. Fires once per transaction, as it closes. */
    private readonly _onDidGroupLocationChange = new Emitter<void>();
    readonly onDidGroupLocationChange: Event<void> =
        this._onDidGroupLocationChange.event;

    get themeSettings(): ResolvedDockviewThemeSettings {
        return themeSettingsOf(this._options.theme);
    }

    /** Theme classes in `className` go on the shell instead; see updateTheme. */
    protected override rootClassName(className: string | undefined): string {
        return (className ?? '')
            .split(/\s+/)
            .filter((cls) => cls && !isThemeClass(cls))
            .join(' ');
    }

    private readonly _onDidActiveGroupChange = new Emitter<
        DockviewGroupPanel | undefined
    >();
    readonly onDidActiveGroupChange: Event<DockviewGroupPanel | undefined> =
        this._onDidActiveGroupChange.event;

    get orientation(): Orientation {
        return this.gridview.orientation;
    }

    get totalPanels(): number {
        return this.panels.length;
    }

    get panels(): IDockviewPanel[] {
        return this.groups.flatMap((group) => group.panels);
    }

    /** `dndStrategy` resolved against this device; see `DockviewApi`. */
    get dndCapabilities(): DndCapabilities {
        return resolveDndCapabilities(this.options);
    }

    get options(): DockviewComponentOptions {
        return this._options;
    }

    get tabGroupColorPalette(): TabGroupColorPalette {
        return this._tabGroupColorPalette;
    }

    get activePanel(): IDockviewPanel | undefined {
        const activeGroup = this.activeGroup;

        if (!activeGroup) {
            return undefined;
        }

        return activeGroup.activePanel;
    }

    get renderer(): DockviewPanelRenderer {
        return this.options.defaultRenderer ?? 'onlyWhenVisible';
    }

    /**
     * Whether a panel being added or restored starts without content, which
     * the content lifecycle service decides.
     */
    shouldDeferContent(panel: IDockviewPanel): boolean {
        return (
            this._moduleRegistry.services.contentLifecycleService?.deferContent(
                panel
            ) ?? false
        );
    }

    /** See {@link ILazyRenderingHost.createContent}. */
    createContent(panel: IDockviewPanel): void {
        (panel as DockviewPanel).createContent();
    }

    /** See {@link ILazyRenderingHost.releaseContent}. */
    releaseContent(panel: IDockviewPanel): void {
        (panel as DockviewPanel).releaseContent();
    }

    /**
     * Dispose a panel that never reached a group, as when its `init` throws
     * or a restore fails, and drop what modules hold for it.
     */
    discardPanel(panel: IDockviewPanel): void {
        this._moduleRegistry.services.contentLifecycleService?.forgetPanel?.(
            panel
        );
        panel.dispose();
    }

    get defaultHeaderPosition(): DockviewHeaderPosition {
        return this.options.defaultHeaderPosition ?? 'top';
    }

    get api(): DockviewApi {
        return this._api;
    }

    get floatingGroups(): readonly DockviewFloatingGroupPanel[] {
        return (
            this._moduleRegistry?.services.floatingGroupService
                ?.floatingGroups ?? []
        );
    }

    /**
     * Resolve the floating window hosting `group`, matched by membership so it
     * finds nested (non-anchor) members too — a floating window can host a
     * whole nested gridview, not just its anchor group. Returns `undefined`
     * when the group isn't in any floating window. `floatingGroups` alone only
     * exposes each window's anchor, so consumers that must act on any member
     * (e.g. lifting an `always`-rendered panel's overlay above the window)
     * should use this instead of a `.find(f => f.group === group)`.
     */
    getFloatingWindowForGroup(
        group: DockviewGroupPanel
    ): DockviewFloatingGroupPanel | undefined {
        return this._floatingGroupService?.findByGroup(group);
    }

    /**
     * Boxes of the floating groups other than `exclude`, in coordinates
     * relative to the floating overlay container. Supplied to a
     * `transformFloatingGroupDrag` callback as `context.others` so it can
     * align the dragged float against its siblings.
     */
    private _gatherFloatingGroupBoxes(
        exclude: DockviewGroupPanel
    ): readonly Box[] {
        // Same geometry as the snap-together snapshot, minus the group identity.
        return this.getFloatingGroupSnapshots(exclude).map((s) => s.box);
    }

    /**
     * ISmartGuidesHost: the positioning parent floats are placed in, also the
     * coordinate space the Smart Guides overlay draws its alignment lines in.
     */
    getFloatingContainer(): HTMLElement {
        return this._floatingOverlayHost ?? this.gridview.element;
    }

    /** ISmartGuidesHost: the other floats' group identity + container-relative
     *  box, for the snap-together detector. Windows hidden because all their
     *  groups are hidden are left out: they have no box on screen. */
    getFloatingGroupSnapshots(
        exclude: DockviewGroupPanel
    ): readonly { group: DockviewGroupPanel; box: Box }[] {
        const container = this.getFloatingContainer();
        const containerRect = container.getBoundingClientRect();
        return this.floatingGroups
            .filter(
                (floating) =>
                    floating.group !== exclude && floating.overlay.isVisible
            )
            .map((floating) => {
                const rect = floating.overlay.element.getBoundingClientRect();
                return {
                    group: floating.group,
                    box: {
                        left: rect.left - containerRect.left,
                        top: rect.top - containerRect.top,
                        width: rect.width,
                        height: rect.height,
                    },
                };
            });
    }

    /** ISmartGuidesHost: dock/merge a dragged float into a target group via the
     *  existing move primitive (so events + undo cover it). */
    mergeFloatInto(
        dragged: DockviewGroupPanel,
        target: DockviewGroupPanel,
        position: Position
    ): void {
        // The target was captured at drag start; it may have been closed /
        // removed before the drop committed. Bail rather than move into a dead
        // group (a self-drop is also a no-op).
        if (dragged === target || !this.getPanel(target.id)) {
            return;
        }
        this.moveGroupOrPanel({
            from: { groupId: dragged.id },
            to: { group: target, position },
        });
    }

    /** ISmartGuidesHost: the main grid's splitter (sash) rectangles, in the
     *  floating container's coordinate space, for the optional splitter target. */
    getGridSplitterRects(): Box[] {
        const origin = this.getFloatingContainer().getBoundingClientRect();
        const result: Box[] = [];
        this.gridview.element.querySelectorAll('.dv-sash').forEach((sash) => {
            const r = sash.getBoundingClientRect();
            result.push({
                left: r.left - origin.left,
                top: r.top - origin.top,
                width: r.width,
                height: r.height,
            });
        });
        return result;
    }

    private get _smartGuidesService() {
        // Optional like every module service; `?.`-guarded everywhere so the
        // module can be removed without crashing the float drag loop.
        return this._moduleRegistry.services.smartGuidesService;
    }

    /** Whether Smart Guides snapping is currently active. */
    get smartGuidesEnabled(): boolean {
        return this._smartGuidesService?.enabled ?? false;
    }

    /** Toggle Smart Guides snapping at runtime (no-op if the module is absent). */
    setSmartGuidesEnabled(enabled: boolean): void {
        assertModule(
            this._smartGuidesService,
            'SmartGuides',
            'api.setSmartGuidesEnabled'
        )?.setEnabled(enabled);
    }

    /** Merge a partial Smart Guides option override in at runtime. */
    updateSmartGuidesOptions(options: Partial<SmartGuidesOptions>): void {
        assertModule(
            this._smartGuidesService,
            'SmartGuides',
            'api.updateSmartGuidesOptions'
        )?.updateOptions(options);
    }

    /** Fires when a dragged float commits an alignment snap on drop. */
    get onDidSnapFloat(): Event<SmartGuidesSnapEvent> {
        return this._smartGuidesService?.onDidSnapFloat ?? NO_EVENT;
    }

    /** Fires when a dragged float commits a dock/merge on drop. */
    get onDidSnapTogether(): Event<SmartGuidesSnapTogetherEvent> {
        return this._smartGuidesService?.onDidSnapTogether ?? NO_EVENT;
    }

    /**
     * Compose the float drag-position transform from the public
     * `transformFloatingGroupDrag` option and the optional Smart Guides module,
     * so an app and the module can both nudge a single drag rather than one
     * clobbering the other. Returns `undefined` only when the app option is
     * unset and the module is absent (the removability case); then no transform
     * is installed and the sibling-box snapshot is skipped, so the drag loop is
     * truly byte-for-byte unchanged. When the module is present but `smartGuides`
     * is unset it installs a cheap pass-through (the service snaps nothing and
     * early-returns), so observable drag behaviour is still unchanged.
     */
    private _buildFloatingDragTransform(
        getAnchorGroup: () => DockviewGroupPanel,
        disableSmartGuides: boolean
    ):
        | ((
              context: OverlayDragContext
          ) => { top: number; left: number } | void)
        | undefined {
        const publicTransform = this.options.transformFloatingGroupDrag;
        // Per-float opt-out: this window never consults the module.
        const useGuides = !disableSmartGuides;
        if (!publicTransform && !(useGuides && this._smartGuidesService)) {
            return undefined;
        }
        return (context) => {
            // 1. the app's transform runs first on the raw proposed box...
            const appResult = publicTransform?.({
                group: getAnchorGroup(),
                proposed: context.proposed,
                container: context.container,
                others: context.others,
                modifiers: context.modifiers,
            });
            // 2. ...then the module snaps the (possibly) app-adjusted position,
            //    so its guides reflect the final on-screen alignment.
            const proposed = appResult
                ? { ...context.proposed, ...appResult }
                : context.proposed;
            const snapped = useGuides
                ? this._smartGuidesService?.transformFloatingGroupDrag({
                      group: getAnchorGroup(),
                      proposed,
                      container: context.container,
                      others: context.others,
                      modifiers: context.modifiers,
                  })
                : undefined;
            return snapped ?? appResult ?? undefined;
        };
    }

    private get _floatingGroupService() {
        return this._moduleRegistry.services.floatingGroupService;
    }

    private get _popoutWindowService() {
        return this._moduleRegistry.services.popoutWindowService;
    }

    private get _watermarkService() {
        // Tier 1 module, optional. Callers must `?.`-guard so the module
        // can be removed from AllModules without crashing the component.
        return this._moduleRegistry.services.watermarkService;
    }

    private get _edgeGroupService() {
        return this._moduleRegistry.services.edgeGroupService;
    }

    private get _rootDropTargetService() {
        // Optional like every other module service; RootDropTargetModule can be
        // removed from the registered set without crashing the component.
        return this._moduleRegistry.services.rootDropTargetService;
    }

    private get _advancedDnDService() {
        // Optional; callers `?.`-guard so the module can be removed from
        // AllModules. When absent the onWill* hooks don't fire (≡ no
        // subscriber), which is invisible to apps not customising DnD.
        return this._moduleRegistry.services.advancedDnDService;
    }

    private get _dndCompassService() {
        return this._moduleRegistry.services.dndCompassService;
    }

    /** IDndCompassHost: whether a content drop at `position` on `group` is
     *  allowed, for compass cell gating (only legal cells are shown). The same
     *  predicate the content drop target uses, so the compass and the real drop
     *  agree. */
    canDropOnGroup(
        group: DockviewGroupPanel,
        position: Position,
        event: DragEvent | PointerEvent
    ): boolean {
        return group.model.canDisplayContentOverlay(event, position);
    }

    /** IDndCompassHost: the frame the content drop target measures (mirrors the
     *  `getOverlayOutline` rule in `content.ts`): the whole group when
     *  `dndPanelOverlay === 'group'`, else just the content. The compass paints
     *  in this frame so its cells align with where a drop resolves. */
    getDropOverlayElement(group: DockviewGroupPanel): HTMLElement | undefined {
        const content = group.element.querySelector<HTMLElement>(
            '.dv-content-container'
        );
        if (!content) {
            return undefined;
        }
        return this.themeSettings.dndPanelOverlay === 'group'
            ? (content.parentElement ?? content)
            : content;
    }

    /** IMultiRowTabsHost: the group's scrollable tab list (`.dv-tabs-container`),
     *  the element the wrap controller toggles + measures. */
    getTabsListElement(group: DockviewGroupPanel): HTMLElement | undefined {
        return group.model.header.hidden
            ? undefined
            : group.model.tabsListElement;
    }

    /** IMultiRowTabsHost: re-run a group's layout so a wrapped-header height
     *  change propagates to the content + active panel. */
    relayoutGroup(group: DockviewGroupPanel): void {
        group.relayout();
    }

    /** IMultiRowTabsHost: force the wrap controller's surplus set (rows beyond
     *  `overflow.maxRows`) into the group's overflow dropdown. */
    setForcedOverflow(
        group: DockviewGroupPanel,
        fn: (panelId: string) => boolean
    ): void {
        group.model.header.setForcedOverflow(fn);
    }

    /** IDndCompassHost: the layout root (`.dv-dockview`, a positioned element),
     *  the surface the outer-cell landing preview is drawn over. */
    getLayoutElement(): HTMLElement {
        return this.gridview.element;
    }

    /**
     * The drop-position resolver installed on the group content drop targets:
     * the app's `dropPositionResolver` option if set, else the DnD compass
     * module's compass resolver (undefined when the compass is disabled). Read
     * live by the content drop targets; undefined ⇒ default cursor-quadrant.
     */
    getDropPositionResolver(): PositionResolver | undefined {
        if (this.options.dropPositionResolver) {
            return this.options.dropPositionResolver;
        }
        const compass = this._dndCompassService?.resolver;
        const autoEdge = this._moduleRegistry.services.autoEdgeGroupService;
        // With both the compass and auto edge groups on, compose them: the true
        // outer edge reveals an edge group, everything else (inner split cells,
        // the compass's grid-edge outer ring) falls through to the compass, so
        // a drop can target either the layout edge or an edge group.
        if (compass && autoEdge) {
            return {
                resolve: (args) =>
                    autoEdge.resolveEdge(args) ?? compass.resolve(args),
            };
        }
        return compass ?? autoEdge?.resolver;
    }

    /**
     * Route a layout-edge drop target's events: its overlay raises the public
     * `kind: 'edge'` overlay event and its drop docks at the layout edge.
     */
    private wireEdgeDropTarget(target: {
        readonly onWillShowOverlay: Event<WillShowOverlayEvent>;
        readonly onDrop: Event<DroptargetEvent>;
    }): IDisposable[] {
        return [
            target.onWillShowOverlay((event) => {
                if (this.gridview.length > 0 && event.position === 'center') {
                    // option only available when no panels in primary grid
                    return;
                }
                this._onWillShowOverlay.fire(
                    new DockviewWillShowOverlayLocationEvent(event, {
                        kind: 'edge',
                        panel: undefined,
                        api: this._api,
                        group: undefined,
                        getData: getPanelData,
                    })
                );
            }),
            target.onDrop((event) =>
                this.dockToLayoutEdge(
                    event.nativeEvent,
                    event.position,
                    event.edgeGroup
                )
            ),
        ];
    }

    createEdgeDropTarget(
        element: HTMLElement,
        position: EdgeGroupPosition
    ): IDisposable {
        const options: DroptargetOptions = {
            acceptedTargetZones: [position],
            canDisplayOverlay: () => getPanelData()?.viewId === this.id,
            // An `edge` cell: the target keeps the position for the drop but
            // renders no overlay; the caller owns the highlight.
            getPositionResolver: () => ({
                resolve: () => ({ position, edge: true, edgeGroup: true }),
            }),
        };
        const targets = [
            html5Backend.createDropTarget(element, options),
            pointerBackend.createDropTarget(element, options),
        ];
        const disposables = new CompositeDisposable(...targets);
        for (const target of targets) {
            disposables.addDisposables(...this.wireEdgeDropTarget(target));
        }
        return disposables;
    }

    /**
     * Dock the dragged item against the whole-layout edge at `position` (the
     * orthogonalized root group), as the layout-edge drop zones do. Shared by
     * the root drop target and by an `edge`-flagged drop on a group content
     * target (a position resolver that marks an outer "dock to the layout edge"
     * cell). No-op when there is no active drag data. `edgeGroup` marks a drop
     * from an edge-group drop zone; it is passed on in the `onWillDrop` event.
     */
    dockToLayoutEdge(
        nativeEvent: DragEvent | PointerEvent,
        position: Position,
        edgeGroup = false
    ): void {
        const willDropEvent = new DockviewWillDropEvent({
            nativeEvent,
            position,
            panel: undefined,
            api: this._api,
            group: undefined,
            getData: getPanelData,
            kind: 'edge',
            edgeGroup,
        });

        this._onWillDrop.fire(willDropEvent);

        if (willDropEvent.defaultPrevented) {
            return;
        }

        const data = getPanelData();

        // No `dockToEdgeGroups` handling here: docking a dragged panel to an
        // edge is an AutoEdgeGroup (enterprise) feature, and that module owns
        // edge-drop routing entirely: it preempts its outer "dock as edge
        // group" band via `onWillDrop.preventDefault` above and lets the inner
        // "split the grid" band fall through to the move below. Without the
        // module a root-edge drop splits the grid, exactly as when the option
        // is unset; the option's only other effect, widening the activation
        // band, is gated on the same service (see rootDropTargetService).

        if (data) {
            this.validateMoveSource(data);
            // the group made for the drop is part of the move, so of its undo
            // step
            this.mutation('move', () =>
                this.moveGroupOrPanel({
                    from: {
                        groupId: data.groupId,
                        panelId: data.panelId ?? undefined,
                        tabGroupId: data.tabGroupId,
                    },
                    to: {
                        group: this.orthogonalize(position),
                        position: 'center',
                    },
                })
            );
        } else {
            this._onDidDrop.fire(
                new DockviewDidDropEvent({
                    nativeEvent,
                    position,
                    panel: undefined,
                    api: this._api,
                    group: undefined,
                    getData: getPanelData,
                })
            );
        }
    }

    get headerActionsService() {
        return this._moduleRegistry.services.headerActionsService;
    }

    private get _layoutHistoryService() {
        // Optional like every other module service; `?.`-guarded so the module
        // can be removed from AllModules without crashing the component.
        return this._moduleRegistry.services.layoutHistoryService;
    }

    /** Undo the previous recorded layout mutation (no-op if nothing to undo or
     *  the LayoutHistory module is absent). Requires `layoutHistory.enabled`. */
    undo(): void {
        assertModule(
            this._layoutHistoryService,
            'LayoutHistory',
            'api.undo'
        )?.undo();
    }

    /** Re-apply the next layout mutation (no-op if nothing to redo). */
    redo(): void {
        assertModule(
            this._layoutHistoryService,
            'LayoutHistory',
            'api.redo'
        )?.redo();
    }

    get canUndo(): boolean {
        return this._layoutHistoryService?.canUndo ?? false;
    }

    get canRedo(): boolean {
        return this._layoutHistoryService?.canRedo ?? false;
    }

    /** Drop both undo and redo stacks. */
    clearHistory(): void {
        this._layoutHistoryService?.clear();
    }

    get onDidChangeHistory(): Event<LayoutHistoryChangeEvent> {
        return (
            this._layoutHistoryService?.onDidChangeHistory ??
            NO_LAYOUT_HISTORY_CHANGES
        );
    }

    /**
     * Whether the two-band edge drag-reveal affordance is registered. See
     * {@link IRootDropTargetHost.hasEdgeDragReveal}; must not be read during
     * module initialisation, only from `init`/postConstruct onwards.
     */
    get hasEdgeDragReveal(): boolean {
        return !!this._moduleRegistry.services.autoEdgeGroupService;
    }

    isPlacedByGroup(event: DragEvent | PointerEvent): boolean {
        if (this._dndCompassService?.resolver) {
            return true;
        }
        const { left, top, width, height } =
            this.element.getBoundingClientRect();
        return !!this._moduleRegistry.services.autoEdgeGroupService?.resolveEdge(
            {
                x: event.clientX - left,
                y: event.clientY - top,
                width,
                height,
                zones: new Set<Position>(['left', 'right', 'top', 'bottom']),
                event,
            }
        );
    }

    isGridEmpty(): boolean {
        return this.gridview.length === 0;
    }

    rootDropTargetOverrideTarget() {
        return this.rootDropTargetContainer?.model;
    }

    dispatchUnhandledDragOver(
        nativeEvent: DragEvent | PointerEvent,
        position: Position
    ): boolean {
        const event = new DockviewUnhandledDragOverEvent(
            nativeEvent,
            'edge',
            position,
            getPanelData
        );
        this._onUnhandledDragOver.fire(event);
        return event.isAccepted;
    }

    // IAdvancedDnDHost: the emitters stay here so the public onWill* event
    // shape is unchanged; AdvancedDnDService routes the per-group fires
    // through these. Engine guards (e.g. disableDnd) run on the component
    // ahead of the dispatch.
    fireWillDragPanel(event: TabDragEvent): void {
        this._onWillDragPanel.fire(event);
    }

    fireWillDragGroup(event: GroupDragEvent): void {
        this._onWillDragGroup.fire(event);
    }

    fireWillDrop(event: DockviewWillDropEvent): void {
        this._onWillDrop.fire(event);
    }

    fireWillShowOverlay(event: DockviewWillShowOverlayLocationEvent): void {
        this._onWillShowOverlay.fire(event);
    }

    /**
     * Resolve the custom group drag ghost (via the AdvancedDnD module), or
     * `undefined` to fall back to the default chip. Returns `undefined` when
     * the module is absent, and the default ghost then renders.
     */
    buildGroupDragGhost(group: DockviewGroupPanel): IDragGhostSpec | undefined {
        return this._advancedDnDService?.buildGroupDragGhost(group);
    }

    /**
     * Resolve the app-supplied drop overlay model (via the AdvancedDnD module)
     * for a group drop target, or `undefined` to keep the target's default.
     */
    resolveDropOverlayModel(
        location: DockviewGroupDropLocation,
        group?: DockviewGroupPanel
    ): DroptargetOverlayModel | undefined {
        return this._advancedDnDService?.resolveOverlayModel(location, group);
    }

    // IKeyboardNavigationHost: keyboard docking reaches the AdvancedDnD preview +
    // LiveRegion announcer through these so the service stays decoupled.
    /** Outermost element: the shell (incl. edge groups) once built, else the gridview. */
    get rootElement(): HTMLElement {
        return this._shellManager?.element ?? this.element;
    }

    /**
     * Does this dock own `node`, in any of its windows? True when the node is
     * inside the main shell, or inside one of this component's popout documents.
     * A popout window hosts only this component's content, so whole-document
     * membership is sufficient there; the main document may hold sibling docks,
     * so it must be a containment check. A same-document popout (the jsdom mock)
     * is already covered by the main check and contributes nothing.
     */
    ownsElement(node: Node): boolean {
        if (this.rootElement.contains(node)) {
            return true;
        }
        const mainDoc = this.rootElement.ownerDocument;
        const doc = node.ownerDocument;
        if (!doc || doc === mainDoc) {
            return false;
        }
        return this.getPopoutWindows().some((win) => win.document === doc);
    }

    /**
     * The next / previous group in gridview (spatial) order, wrapping round,
     * within the gridview that hosts `group` (the main grid, or its floating /
     * popout window). The keyboard accessibility module's navigation is built
     * on this primitive, the only piece that needs the grid internals.
     */
    adjacentGroup(
        group: DockviewGroupPanel,
        reverse: boolean
    ): DockviewGroupPanel | undefined {
        const gridview = this.getGridviewForGroup(group);
        // an edge group is hosted outside every gridview
        if (!gridview.element.contains(group.element)) {
            return undefined;
        }
        const location = getGridLocation(group.element);
        const next = (
            reverse ? gridview.previous(location) : gridview.next(location)
        ).view as DockviewGroupPanel;
        // a lone group in a floating / popout window has no neighbour
        if (gridview !== this.gridview && next === group) {
            return undefined;
        }
        return next;
    }

    /**
     * The nearest grid group in a spatial direction from `group`, by
     * comparing group centre points. Floating and popout groups sit outside
     * the grid's geometry and are ignored. Returns `undefined` when there is
     * no group in that direction.
     */
    adjacentGroupInDirection(
        group: DockviewGroupPanel,
        direction: GroupNavigationDirection
    ): DockviewGroupPanel | undefined {
        if (group.api.location.type !== 'grid') {
            return undefined;
        }
        const from = group.element.getBoundingClientRect();
        const fromX = from.left + from.width / 2;
        const fromY = from.top + from.height / 2;

        let best: DockviewGroupPanel | undefined;
        let bestDistance = Number.POSITIVE_INFINITY;
        for (const candidate of this.groups) {
            if (candidate === group || candidate.api.location.type !== 'grid') {
                continue;
            }
            const rect = candidate.element.getBoundingClientRect();
            const dx = rect.left + rect.width / 2 - fromX;
            const dy = rect.top + rect.height / 2 - fromY;
            // Require the candidate to sit predominantly in the asked-for
            // direction (dominant axis), so 'left' ignores a group that's
            // mostly above/below.
            let inDirection: boolean;
            switch (direction) {
                case 'left':
                    inDirection = dx < 0 && Math.abs(dx) >= Math.abs(dy);
                    break;
                case 'right':
                    inDirection = dx > 0 && Math.abs(dx) >= Math.abs(dy);
                    break;
                case 'up':
                    inDirection = dy < 0 && Math.abs(dy) >= Math.abs(dx);
                    break;
                default:
                    // 'down'
                    inDirection = dy > 0 && Math.abs(dy) >= Math.abs(dx);
                    break;
            }
            if (!inDirection) {
                continue;
            }
            const distance = dx * dx + dy * dy;
            if (distance < bestDistance) {
                bestDistance = distance;
                best = candidate;
            }
        }
        return best;
    }

    showDropPreview(
        group: DockviewGroupPanel,
        position: Position
    ): IDisposable {
        return (
            this._advancedDnDService?.showPreviewOverlay(group, position) ??
            Disposable.NONE
        );
    }

    announce(message: string): void {
        this._moduleRegistry.services.liveRegionService?.announce(message);
    }

    dockPanel(
        panel: IDockviewPanel,
        group: DockviewGroupPanel,
        position: Position
    ): void {
        this.moveGroupOrPanel({
            from: { groupId: panel.group.id, panelId: panel.id },
            to: { group, position },
        });
    }

    floatPanel(panel: IDockviewPanel): void {
        if (this.options.disableFloatingGroups) {
            throw new Error('dockview: floating groups are disabled');
        }
        // The accessibility host surface speaks in the public `IDockviewPanel`;
        // the runtime instance is always a concrete `DockviewPanel`.
        this.addFloatingGroup(panel as DockviewPanel);
    }

    get contextMenuService(): IContextMenuService | undefined {
        // Owned by ContextMenuModule; undefined when the module is not
        // registered, so callers must `?.`-guard.
        return this._moduleRegistry.services.contextMenuService;
    }

    /** Whether a middle-click closes a tab in `group` (see
     *  `tabCloseGestures.middleClick`). */
    middleClickClosesTab(group: DockviewGroupPanel): boolean {
        return canMiddleClickCloseTab(this, group);
    }

    get pinnedTabsService(): IPinnedTabsService | undefined {
        // Owned by PinnedTabsModule; undefined when the module is not
        // registered, so callers must `?.`-guard.
        return this._moduleRegistry.services.pinnedTabsService;
    }

    get isPinningActive(): boolean {
        return !!this.options.pinnedTabs?.enabled && !!this.pinnedTabsService;
    }

    get advancedOverflowService(): IAdvancedOverflowService | undefined {
        // Owned by AdvancedOverflowModule; undefined when the module is not
        // registered, so callers must `?.`-guard (the free flat overflow list
        // renders in that case).
        return this._moduleRegistry.services.advancedOverflowService;
    }

    /**
     * Pin/unpin a panel's tab. The single gated entry point behind
     * `panel.api.setPinned`. Dormant unless `pinnedTabs.enabled` is set (a
     * silent no-op), and a silent no-op when the PinnedTabs module is not
     * registered: reaching past the `enabled` check means the option was set,
     * so the option rule has already named the missing module. When active it
     * mutates the panel's pinned flag (which fires
     * `panel.api.onDidChangePinned`) and the component-level
     * `onDidPanelPinnedChange`; the module reacts to enforce pinned-first
     * ordering.
     */
    setPanelPinned(panel: DockviewPanel, pinned: boolean): void {
        // Not routed through assertModule: with `pinnedTabs.enabled` set, the
        // option rule in optionsModules.ts has already reported a missing
        // module, and warning here would report it twice.
        if (panel.hasStoredPin === pinned || !this.isPinningActive) {
            return;
        }

        panel.setPinned(pinned);
        this._onDidPanelPinnedChange.fire({ panel, isPinned: pinned });
    }

    /**
     * Hide or show a panel in place. The flag is set on the panel first (so
     * the group's tab/active-panel bookkeeping reads the new state), then the
     * group drops or restores the tab and re-picks its active panel. Fires the
     * panel-level `onDidHiddenChange` and the component-level
     * `onDidPanelHiddenChange`, which in turn fires `onDidLayoutChange` with
     * the `'panelHidden'` reason since the serialized state moved.
     */
    setPanelHidden(panel: DockviewPanel, hidden: boolean): void {
        if (panel.isHidden === hidden) {
            return;
        }

        panel.setHidden(hidden);
        panel.group.model.updatePanelHidden(panel);

        this._onDidPanelHiddenChange.fire({ panel, isHidden: hidden });
    }

    get mountElement(): HTMLElement {
        return this.gridview.element;
    }

    hasVisibleGridGroup(): boolean {
        return this.groups.some(
            (group) => group.api.location.type === 'grid' && group.api.isVisible
        );
    }

    /**
     * Whether `group` is the only group in the grid. Edge, floating and popout
     * groups live outside the grid: they are never the last group, nor count
     * toward it (`noPanelsOverlay: 'emptyGroup'` keeps the grid non-empty).
     */
    isLastGridGroup(group: DockviewGroupPanel): boolean {
        if (group.api.location.type !== 'grid') {
            return false;
        }
        return !this.groups.some(
            (other) => other !== group && other.api.location.type === 'grid'
        );
    }

    /** How many popout windows of a loaded layout are opening. */
    private _restoringPopouts = 0;

    get isRestoringPopouts(): boolean {
        return this._restoringPopouts > 0;
    }

    /** Ping `onDidLayoutChange` (coalesced) with why the layout changed. */
    fireLayoutChange(reason: LayoutChangeReason): void {
        this._bufferOnDidLayoutChange.fire(reason);
    }

    fireAppResize(): void {
        this._layoutHistoryService?.absorbResize();
        this.fireLayoutChange('geometry');
    }

    /**
     * Promise that resolves when all popout groups from the last fromJSON call are restored.
     * Useful for tests that need to wait for delayed popout creation.
     */
    get popoutRestorationPromise(): Promise<void> {
        return (
            this._popoutWindowService?.restorationPromise ?? Promise.resolve()
        );
    }

    constructor(container: HTMLElement, options: DockviewComponentOptions) {
        super(container, {
            proportionalLayout: options.proportionalLayout ?? true,
            orientation: Orientation.HORIZONTAL,
            styles: options.hideBorders
                ? { separatorBorder: 'transparent' }
                : undefined,
            disableAutoResizing: options.disableAutoResizing,
            locked: options.locked,
            margin: themeSettingsOf(options.theme).gap,
            className: options.className,
            visibilityDistribution: options.visibilityDistribution,
            disableSashDoubleClick: options.disableSashDoubleClick,
        });

        this._options = options;
        this._tabGroupColorPalette = buildTabGroupColorPalette(options);

        // Internal seam: defaults to the full set, but tests can supply a
        // subset to assert every module is independently removable (and the
        // opt-in module API will build on this later). Not part of the public
        // options surface.
        const explicitModules = (options as { modules?: DockviewModule<any>[] })
            .modules;
        const modules = explicitModules ?? [
            ...AllModules,
            ...getRegisteredModules(),
        ];
        for (const module of modules) {
            this._moduleRegistry.register(module);
        }
        this._moduleRegistry.initialize(this);

        this.reportMissingOptionModules(options);

        // Surface popout removal symmetrically with `onDidAddPopoutGroup`. The
        // service is the single point every removal path funnels through, both
        // a genuine window close and an explicit removal, and it suppresses
        // the event during component teardown. A removal happens part way
        // through, before the window's groups are back in the layout, so the
        // event waits for the end.
        const popoutWindowService = this._popoutWindowService;
        if (popoutWindowService) {
            this.addDisposables(
                popoutWindowService.onDidRemove((entry) => {
                    this._removedPopouts.push({
                        id: entry.popoutGroup.id,
                        group: entry.popoutGroup,
                        window: entry.getWindow(),
                    });
                    this._onDidChangePopouts.fire();
                })
            );
        }

        this.popupService = new PopupService(this.element);
        this.addDisposables(
            this.popupService,
            Disposable.from(() => {
                for (const opening of this._openingPopoutWindows) {
                    opening.dispose();
                }
                this._openingPopoutWindows.clear();
            })
        );
        this._api = new DockviewApi(this);

        // The shell always wraps the dockview element so edge groups can be
        // added at any time via addEdgeGroup() without re-parenting the DOM.
        this.disableResizing = true;
        this.element.remove();

        this._shellManager = new ShellManager(
            container,
            this.element,
            (w, h) => this._layoutFromShell(w, h),
            themeSettingsOf(options.theme).gap,
            themeSettingsOf(options.theme).edgeGroupCollapsedSize,
            this.gridview
        );
        // The base grid took `locked` from the options; the shell's splitviews
        // host the edge groups and need it too.
        this._shellManager.locked = !!options.locked;
        // the edge groups' sizes are serialized too
        this._shellManager.onDidSashEnd(() =>
            this.fireLayoutChange('geometry')
        );
        // The shell wraps the dockview element, so move the popup anchor
        // into the shell so overflow dropdowns in edge groups position correctly
        this.popupService.updateRoot(this._shellManager.element);
        this._shellThemeClassnames = new Classnames(this._shellManager.element);

        // Anchor the overlay container to the shell element so that edge groups
        // (which live outside this.element in the shell layout) are covered when
        // dndOverlayMounting is 'absolute'.
        this.rootDropTargetContainer = new DropTargetAnchorContainer(
            this._shellManager.element,
            { disabled: true }
        );
        // Floating groups always anchor their drop overlays at the shell level
        // (see the field docs): in-place overlays would be trapped beneath the
        // floating panel's render overlay, so this container stays enabled
        // regardless of the `dndOverlayMounting` mode.
        this.floatingDropTargetContainer = new DropTargetAnchorContainer(
            this._shellManager.element,
            { disabled: false }
        );
        this.overlayRenderContainer = new OverlayRenderContainer(
            this._shellManager.element,
            this
        );

        // Hosted in the shell (not inside `.dv-dockview`) so floating overlays
        // share a stacking context with `dv-render-overlay` panels; sized to
        // mirror the gridview rect so saved positions remain valid.
        this._floatingOverlayHost = document.createElement('div');
        this._floatingOverlayHost.className = 'dv-floating-overlay-host';
        this._shellManager.element.appendChild(this._floatingOverlayHost);

        toggleClass(this.gridview.element, 'dv-dockview', true);
        this.updateDebug();

        this.updateTheme();

        this.addDisposables(
            this._strictEvents,
            // drops what still waits for a transaction to commit
            this._transaction,
            this.rootDropTargetContainer,
            this.floatingDropTargetContainer,
            // Safety net for a stale anchored drop overlay after an HTML5 drag.
            // `dragend` fires only on the drag *source* element, and each drop
            // target clears only its own group's container. When a drag shows an
            // overlay in one shell-level container but ends via a source bound to
            // a different one — e.g. dragging a grid tab (whose disabled root
            // container renders in-place) over a floating group's tab (anchored
            // in `floatingDropTargetContainer`), then releasing over the grid —
            // nothing clears the first container and its overlay lingers.
            // `dragend` fires at the end of every HTML5 drag (drop or cancel),
            // so clearing both shell containers here guarantees no overlay
            // survives the drag. The pointer backend clears on drag-leave already
            // and doesn't emit `dragend`, so this is HTML5-only by construction.
            addDisposableListener(
                this._shellManager.element,
                'dragend',
                () => {
                    this.rootDropTargetContainer.model?.clear();
                    this.floatingDropTargetContainer.model?.clear();
                },
                true
            ),
            this.overlayRenderContainer,
            this._onWillDragPanel,
            this._onWillDragGroup,
            this._onWillShowOverlay,
            this._onDidActivePanelChange,
            this._onDidPanelPinnedChange,
            this._onDidPanelHiddenChange,
            this.gridview.onDidChange((event) => {
                if (event?.isLimitChange) {
                    this.settleEdgeGroups();
                    // a setting, though it may resize groups
                    this._layoutHistoryService?.absorbResize();
                }
            }),
            this.onDidPanelPinnedChange(() =>
                this.fireLayoutChange('panelPinned')
            ),
            this.onDidPanelHiddenChange(() =>
                this.fireLayoutChange('panelHidden')
            ),
            this._onDidAddPanel,
            this._onDidRemovePanel,
            this._onDidLayoutFromJSON,
            this._onDidDrop,
            this._onWillDrop,
            this._onWillMutateLayout,
            this._onDidMutateLayout,
            this._onDidMovePanel,
            this._onDidMovePanel.event(() => {
                /**
                 * Update overlay positions after DOM layout completes to prevent 0×0 dimensions.
                 * With defaultRenderer="always" this results in panel content not showing after move operations.
                 * Debounced to avoid multiple calls when moving groups with multiple panels.
                 */
                this.debouncedUpdateAllPositions();
            }),
            Disposable.from(() => this.cancelUpdateAllPositions()),
            this._onDidAddGroup,
            this._onDidRemoveGroup,
            this._onDidEdgeGroupAutoHideChange,
            this._onDidEdgeGroupPinnedTabPositionChange,
            this._onDidActiveGroupChange,
            this._onUnhandledDragOver,
            this._onDidMaximizedGroupChange,
            this._onDidPopoutGroupSizeChange,
            this._onDidPopoutGroupPositionChange,
            this._onDidAddPopoutGroup,
            this._onDidRemovePopoutGroup,
            this._onDidChangePopouts,
            // Coalesce popout add/remove into a single "the popout set changed"
            // signal for per-window accessibility state.
            this._onDidAddPopoutGroup.event(() =>
                this._onDidChangePopouts.fire()
            ),
            this._onDidOpenPopoutWindowFail,
            this._onDidStartFloatingGroupDrag,
            this._onDidEndFloatingGroupDrag,
            this._onDidCreateTabGroup,
            this._onDidDestroyTabGroup,
            this._onDidAddPanelToTabGroup,
            this._onDidRemovePanelFromTabGroup,
            this._onDidTabGroupChange,
            this._onDidTabGroupCollapsedChange,
            Event.any<unknown>(
                this.onDidPopoutGroupSizeChange,
                this.onDidPopoutGroupPositionChange
            )(() => {
                // Popout window size/position persists as a layout change.
                this.fireLayoutChange('geometry');
            }),
            Event.any<unknown>(
                this.onDidCreateTabGroup,
                this.onDidDestroyTabGroup,
                this.onDidAddPanelToTabGroup,
                this.onDidRemovePanelFromTabGroup,
                this.onDidTabGroupChange,
                this.onDidTabGroupCollapsedChange
            )(() => {
                // Tab-group mutations persist as layout changes.
                this.fireLayoutChange('structure');
            }),
            this._onDidOptionsChange,
            this._onDidGroupLocationChange,
            this.onDidAdd((event) => {
                if (!this._moving) {
                    this._onDidAddGroup.fire(event);
                }
            }),
            this.onDidRemove((event) => {
                if (!this._moving) {
                    this._onDidRemoveGroup.fire(event);
                }
            }),
            this.onDidActiveChange((event) => {
                if (!this._moving) {
                    this._onDidActiveGroupChange.fire(event);
                }
            }),
            this.onDidMaximizedChange((event) => {
                this._onDidMaximizedGroupChange.fire({
                    group: event.panel,
                    isMaximized: event.isMaximized,
                });
            }),
            Event.any<unknown>(
                this.onDidAddPanel,
                this.onDidRemovePanel,
                this.onDidAddGroup,
                this.onDidRemove,
                this.onDidRemoveGroup,
                this.onDidMovePanel
            )(() => {
                this._bufferOnDidLayoutChange.fire('structure');
            }),
            this.onDidActivePanelChange(() => {
                this._bufferOnDidLayoutChange.fire('activePanel');
            }),
            Disposable.from(() => {
                // Registry disposes init() subscriptions then every module
                // service that implements IDisposable. The order matters so
                // init handlers stop firing into services about to be torn
                // down. Includes popout-restoration timer cancellation that
                // resolves promises so awaiters of popoutRestorationPromise
                // don't hang. See issue #851.
                this._moduleRegistry.dispose();
                this._shellManager?.dispose();
            }),
            // Disposed after the registry above, which closes any open popout
            // windows: its listeners have to outlive that step, and disposables
            // run in registration order.
            this._onWillClosePopoutWindow
        );

        // Root edge-drop wiring lives with its (optional) module; guard it so
        // the module is independently removable.
        const rootDropTarget = this._rootDropTargetService;
        if (rootDropTarget) {
            this.addDisposables(...this.wireEdgeDropTarget(rootDropTarget));
        }

        // Final module wiring: runs after the host is fully constructed.
        // Modules subscribe to host events here so the component doesn't
        // need to manually invoke them at scattered call sites.
        this._moduleRegistry.postConstruct(this);

        // Seed the layout now that construction is complete, so anything built
        // before the shell's ResizeObserver first reports - panels added
        // straight after `createDockview` - sizes against the real dimensions
        // rather than zero. The shell owns sizing here; this component's own
        // Resizable observer is disabled above.
        this._shellManager.layoutFromElement();
    }

    override setVisible(panel: DockviewGroupPanel, visible: boolean): void {
        switch (panel.api.location.type) {
            case 'grid':
                super.setVisible(panel, visible);
                this.settleEdgeGroups();
                break;
            case 'floating': {
                const item = this.getFloatingWindowForGroup(panel);
                if (!item || this.isHiddenLeaf(panel) !== visible) {
                    break;
                }
                // the window is on screen before the group reports visible
                if (visible) {
                    item.overlay.setVisible(true);
                }
                item.gridview.setViewVisible(
                    getGridLocation(panel.element),
                    visible
                );
                // the window's layout is serialized, so this is a layout change
                this._bufferOnDidLayoutChange.fire('geometry');
                this.fitFloatingWindow(item);
                break;
            }
            case 'popout':
                if (visible && this.isHiddenLeaf(panel)) {
                    this.showHiddenLeaf(panel);
                    break;
                }
                if (!visible) {
                    console.warn(
                        'dockview: You cannot hide a group that is in a popout window'
                    );
                }
                break;
            case 'edge':
                // Edge group visibility is managed via setEdgeGroupVisible
                break;
        }
    }

    /** Whether `group` is hidden in the layout of its floating or popout window. */
    private isHiddenLeaf(group: DockviewGroupPanel): boolean {
        return !this.getGridviewForGroup(group).isViewVisible(
            getGridLocation(group.element)
        );
    }

    /** Shows `group` in the layout of its floating or popout window. */
    private showHiddenLeaf(group: DockviewGroupPanel): void {
        this.getGridviewForGroup(group).setViewVisible(
            getGridLocation(group.element),
            true
        );
        // the window's layout is serialized, so this is a layout change
        this._bufferOnDidLayoutChange.fire('geometry');
    }

    /**
     * The group to anchor a floating window laid out by `gridview` and
     * holding `members`: `current` while it is one of them and not hidden in
     * the window's layout, else a shown member when there is one.
     */
    private floatingAnchorFor(
        gridview: Gridview,
        members: DockviewGroupPanel[],
        current: DockviewGroupPanel
    ): DockviewGroupPanel {
        const inWindow = members.includes(current);
        if (
            inWindow &&
            gridview.isViewVisible(getGridLocation(current.element))
        ) {
            return current;
        }
        return (
            members.find((member) => member.api.isVisible) ??
            (inWindow ? current : members[0])
        );
    }

    /**
     * Fits a floating window to the groups in it: it is shown while any of
     * them is shown, and anchored by {@link floatingAnchorFor}.
     */
    private fitFloatingWindow(item: DockviewFloatingGroupPanel): void {
        const members = this.groups.filter((group) =>
            item.gridview.element.contains(group.element)
        );
        const anchor = this.floatingAnchorFor(
            item.gridview,
            members,
            item.group
        );
        if (anchor !== item.group) {
            item.setAnchorGroup(anchor);
        }
        item.overlay.setVisible(members.some((member) => member.api.isVisible));
        this.constrainFloatingWindow(item);
    }

    /**
     * Resizes a floating window that the limits of its groups don't allow. A
     * transaction does this once, as it commits: on the way, a group can be
     * alone in the window whose limits don't count in the end.
     */
    private constrainFloatingWindow(item: DockviewFloatingGroupPanel): void {
        this._transaction.beforeCommit(item, () => {
            if (
                this.floatingGroups.includes(item) &&
                item.overlay.constrainSize()
            ) {
                this.fireAppResize();
            }
        });
    }

    /**
     * The limits the groups shown in a floating window put on its size. The
     * default minimum of a group only counts beside one that was asked for: a
     * window of groups with no minimum of their own can be made smaller.
     */
    private floatingSizeLimits(gridview: Gridview): OverlaySizeLimits {
        const shown = this.groups.filter(
            (group) =>
                gridview.element.contains(group.element) &&
                gridview.isViewVisible(getGridLocation(group.element))
        );
        if (shown.length === 0) {
            return {};
        }
        const minimum = (axis: 'minimumWidth' | 'minimumHeight') =>
            shown.some((group) => group.hasOwnMinimum(axis))
                ? gridview[axis]
                : undefined;
        return {
            minimumWidth: minimum('minimumWidth'),
            maximumWidth: gridview.maximumWidth,
            minimumHeight: minimum('minimumHeight'),
            maximumHeight: gridview.maximumHeight,
        };
    }

    /**
     * Returns the {@link PopupService} that should host popovers (context
     * menus, tab overflow menus) for the given group. Popout groups have their
     * own service rooted in their popout window so the popover renders there
     * and dismisses on events from that window.
     */
    getPopupServiceForGroup(group: DockviewGroupPanel): PopupService {
        // Resolve by window membership (DOM containment), not the anchor id, so
        // every group in a multi-group popout (anchor or not, original or
        // promoted after the anchor left) uses that window's popup service
        // rather than falling back to the main window.
        return (
            this._popoutWindowService?.findByGroup(group)?.popupService ??
            this.popupService
        );
    }

    addPopoutGroup(
        itemToPopout: DockviewPanel | DockviewGroupPanel,
        options?: DockviewPopoutGroupOptionsInternal
    ): Promise<boolean> {
        // The popout window opens asynchronously, and the panels are only
        // rehomed once it has, so the transaction has to stay open until the
        // promise settles - otherwise the move it brackets lands outside it.
        return this.mutationAsync('popout', () =>
            this._doAddPopoutGroup(itemToPopout, options)
        );
    }

    /** Enumerate the popout groups currently open in their own windows. */
    getPopouts(): PopoutGroup[] {
        return (
            this._popoutWindowService?.entries.map((entry) => ({
                id: entry.popoutGroup.id,
                group: entry.popoutGroup,
                window: entry.getWindow(),
            })) ?? []
        );
    }

    /** The live popout `Window` handles, one per open popout group. The
     *  narrow surface accessibility services need to mirror per-window state. */
    getPopoutWindows(): Window[] {
        // one that is closing has no window, though its panels may still be in it
        return this.getPopouts().flatMap(({ window }) => window ?? []);
    }

    private _doAddPopoutGroup(
        itemToPopout: DockviewPanel | DockviewGroupPanel,
        options?: DockviewPopoutGroupOptionsInternal
    ): Promise<boolean> {
        const service = assertModule(
            this._popoutWindowService,
            'PopoutWindow',
            'api.addPopoutGroup'
        );
        if (!service) {
            return Promise.resolve(false);
        }

        if (
            itemToPopout instanceof DockviewGroupPanel &&
            itemToPopout.model.location.type === 'edge'
        ) {
            // edge groups are permanent structural elements and cannot be popped out
            return Promise.resolve(false);
        }

        // a lone panel takes its whole group along, unless that group is to
        // stay in place as an empty group
        if (
            itemToPopout instanceof DockviewPanel &&
            itemToPopout.group.size === 1 &&
            // an edge group stays, so its last tab goes on its own
            itemToPopout.group.model.location.type !== 'edge' &&
            this.closeEmptyGroups
        ) {
            return this.addPopoutGroup(itemToPopout.group, options).then(
                (isOpen) => {
                    if (isOpen) {
                        this.showMovedPanel(
                            itemToPopout.group,
                            itemToPopout.id
                        );
                    }
                    return isOpen;
                }
            );
        }

        // The main window's theme classes, as updateTheme puts on the shell.
        const theme =
            shellThemeClassName(
                effectiveTheme(this._options.theme),
                this._options.className
            ) ?? getDockviewTheme(this.gridview.element);
        const element = this.element;

        // Always returns absolute *screen* coordinates. A caller-supplied /
        // restored `position` is already in screen space; it originates from
        // PopoutWindow.dimensions() (screenX/screenY). A fresh popout is
        // positioned from the source element's viewport-relative rect, so it
        // is offset here by the opener window's own screen position. Doing the
        // normalisation in one place keeps the window construction below
        // coordinate-space agnostic, and avoids double-offsetting a restored
        // popout when the opener sits on a non-primary monitor (screenX/Y != 0).
        function getBox(): Box {
            if (options?.position) {
                return options.position;
            }

            const sourceElement =
                itemToPopout instanceof DockviewGroupPanel
                    ? itemToPopout.element
                    : (itemToPopout.group?.element ?? element);

            const rect = sourceElement.getBoundingClientRect();

            return {
                left: window.screenX + rect.left,
                top: window.screenY + rect.top,
                width: rect.width,
                height: rect.height,
            };
        }

        const box: Box = getBox();

        const groupId =
            options?.overridePopoutGroup?.id ?? this.getNextGroupId();

        // Resolve the configured popout URL once (per-call override → global
        // option). Recorded on the entry / group locations so it survives
        // serialization; the '/popout.html' default is applied only when
        // actually opening the window, not baked into saved layouts.
        const resolvedPopoutUrl = options?.popoutUrl ?? this.options?.popoutUrl;

        const popoutUrl = resolvedPopoutUrl ?? '/popout.html';

        const _window = new PopoutWindow(
            `${this.id}-${groupId}`, // unique id
            theme ?? '',
            {
                url: popoutUrl,
                left: box.left,
                top: box.top,
                width: box.width,
                height: box.height,
                onDidOpen: options?.onDidOpen,
                onWillClose: (event) => {
                    // the call's own callback first, then the component-wide event
                    options?.onWillClose?.(event);
                    this._onWillClosePopoutWindow.fire(event);
                },
                nonce: this.options?.nonce,
                styleRoot: () => this.element.getRootNode(),
                extraFeatures:
                    this.options?.popoutWindowFeatures ||
                    options?.extraWindowFeatures
                        ? {
                              ...this.options?.popoutWindowFeatures,
                              ...options?.extraWindowFeatures,
                          }
                        : undefined,
                windowFactory: this.options?.popoutWindowFactory,
            }
        );

        _window.updateTheme(theme ?? '', this.themeStyleProperties());
        this._livePopoutWindows.add(_window);

        const popoutWindowDisposable = new CompositeDisposable(
            _window,
            _window.onDidClose(() => {
                popoutWindowDisposable.dispose();
            }),
            Disposable.from(() => {
                this._livePopoutWindows.delete(_window);
            })
        );
        this._openingPopoutWindows.add(popoutWindowDisposable);

        // A URL the guard refuses - a packaged desktop shell serving the app
        // from a custom protocol, say - is settled here rather than by catching
        // the rejection from `open()`, so it reaches the same blocked-window
        // fallback below and the group is returned to the grid instead of being
        // left registered but unparented. Chaining a `.catch` would instead add
        // a microtask hop to the path where the window does open.
        const openError = getPopoutUrlError(popoutUrl);

        return (openError ? Promise.resolve(null) : _window.open())
            .then((popoutContainer) => {
                this._openingPopoutWindows.delete(popoutWindowDisposable);

                if (this.isDisposed) {
                    popoutWindowDisposable.dispose();
                    return false;
                }

                if (_window.isDisposed) {
                    // Gone while opening, so nothing has left the grid and there
                    // is no group to return - but the caller is owed the reason,
                    // unless this component is itself being disposed.
                    const failure = _window.failure;
                    if (failure && !this.isDisposed) {
                        logFailedPopout(failure);
                        this._onDidOpenPopoutWindowFail.fire(failure);
                    }
                    // A window gone before it opened may never fire onDidClose.
                    popoutWindowDisposable.dispose();
                    return false;
                }

                const referenceGroup =
                    options?.referenceGroup ??
                    (itemToPopout instanceof DockviewPanel
                        ? itemToPopout.group
                        : itemToPopout);

                const referenceLocation = itemToPopout.api.location.type;

                /**
                 * The group that is being added doesn't already exist within the DOM, the most likely occurrence
                 * of this case is when being called from the `fromJSON(...)` method.
                 * A restored window whose saved grid group is missing, unknown or
                 * one of its own groups uses a group in the window's detached
                 * gridview: that is not a group in the DOM to return to either.
                 */
                const isGroupAddedToDom =
                    referenceGroup.element.parentElement !== null &&
                    !options?.overridePopoutGridview?.element.contains(
                        referenceGroup.element
                    );

                let group: DockviewGroupPanel;

                if (options?.overridePopoutGridview) {
                    // Restoring a multi-group window: the anchor group is
                    // already built inside the supplied gridview.
                    group = options.overridePopoutGroup ?? referenceGroup;
                } else if (!isGroupAddedToDom) {
                    group = referenceGroup;
                } else if (options?.overridePopoutGroup) {
                    group = options.overridePopoutGroup;
                } else {
                    const itemGroup =
                        itemToPopout instanceof DockviewPanel
                            ? itemToPopout.group
                            : undefined;
                    group = this.createGroup({ id: groupId });

                    if (popoutContainer) {
                        this._onDidAddGroup.fire(group);
                        if (
                            !this.isInLayout(itemToPopout) ||
                            (itemGroup &&
                                (itemToPopout as DockviewPanel).group !==
                                    itemGroup)
                        ) {
                            // a listener has closed or moved it
                            this.doRemoveGroup(group);
                            popoutWindowDisposable.dispose();
                            return false;
                        }
                    }
                }

                if (popoutContainer === null) {
                    this.handleBlockedPopout({
                        group,
                        referenceGroup,
                        options,
                        popoutWindowDisposable,
                        failure: openError
                            ? { reason: 'url-refused', error: openError }
                            : (_window.failure ?? { reason: 'blocked' }),
                    });
                    return false;
                }

                const gready = document.createElement('div');
                gready.className = 'dv-overlay-render-container';

                const overlayRenderContainer = new OverlayRenderContainer(
                    gready,
                    this
                );

                group.model.renderContainer = overlayRenderContainer;

                // The popout window hosts its own gridview so it can grow into
                // a nested splitview layout. The window starts with the single
                // anchor group; further groups arrive via drag-and-drop. On
                // restore a pre-populated gridview is supplied instead.
                const popoutGridview =
                    options?.overridePopoutGridview ??
                    this.createNestedGridview();
                if (options?.overridePopoutGridview) {
                    // A restored gridview was built when fromJSON ran, before
                    // the window opened; the lock may have changed in between.
                    popoutGridview.locked = this.gridview.locked;
                } else {
                    popoutGridview.addView(group, Sizing.Distribute, [0]);
                }
                // Fill the popout window. Unlike the main grid (explicit px) and
                // floating windows (CSS inside .dv-resize-container), the popout
                // gridview has no sizing context, so without this it collapses
                // to 0 height and nothing renders.
                popoutGridview.element.style.width = '100%';
                popoutGridview.element.style.height = '100%';
                popoutGridview.layout(
                    _window.window!.innerWidth,
                    _window.window!.innerHeight
                );

                // Guarded so the teardown's re-entrant paths (window close
                // re-enters via the anchor's doRemoveGroup) never double-dispose.
                let popoutGridviewDisposed = false;
                const disposePopoutGridview = () => {
                    if (!popoutGridviewDisposed) {
                        popoutGridviewDisposed = true;
                        popoutGridview.dispose();
                    }
                };

                let floatingBox: AnchoredBox | undefined;

                /**
                 * Popping out rehomes panels into `group`, so like the floating
                 * case it owes the caller an `onDidMovePanel` per panel. The
                 * events are deferred until the window is wired up so listeners
                 * observe the panels' final `popout` location.
                 */
                let movedPanels: MovedPanel[] = [];

                if (
                    !options?.overridePopoutGroup &&
                    !options?.overridePopoutGridview &&
                    isGroupAddedToDom
                ) {
                    if (itemToPopout instanceof DockviewPanel) {
                        const sourceGroup = itemToPopout.group;

                        this.movingLock(() => {
                            const panel =
                                referenceGroup.model.removePanel(itemToPopout);
                            group.model.openPanel(panel);
                        });

                        movedPanels = [
                            { panel: itemToPopout, from: sourceGroup },
                        ];
                    } else {
                        this.movingLock(() =>
                            moveGroupWithoutDestroying({
                                from: referenceGroup,
                                to: group,
                            })
                        );

                        // a popped-out group is rebuilt as a new group in the
                        // new window, so every panel really does change group
                        movedPanels = group.panels.map((panel) => ({
                            panel,
                            from: referenceGroup,
                        }));

                        switch (referenceLocation) {
                            case 'grid':
                                referenceGroup.api.setVisible(false);
                                break;
                            case 'floating':
                            case 'popout':
                                floatingBox =
                                    this.getFloatingWindowForGroup(
                                        itemToPopout
                                    )?.overlay.toJSON();

                                this._heldPopouts.add(referenceGroup);
                                this.removeGroup(referenceGroup);

                                break;
                        }
                    }
                }

                popoutContainer.classList.add('dv-dockview');
                popoutContainer.style.overflow = 'hidden';
                popoutContainer.appendChild(gready);

                popoutContainer.appendChild(popoutGridview.element);

                const anchor = document.createElement('div');
                const dropTargetContainer = new DropTargetAnchorContainer(
                    anchor,
                    { disabled: this.rootDropTargetContainer.disabled }
                );
                popoutContainer.appendChild(anchor);

                group.model.dropTargetContainer = dropTargetContainer;

                // Each popout window needs its own popover service so that
                // tab context menus, chip menus, and tab overflow menus
                // render in the popout window (not the main window) and
                // their pointerdown/keydown listeners fire on the right
                // window for outside-click and Escape dismissal. It is stored
                // on the entry below and resolved per-member via
                // `findByGroup`, so it is shared by every group in the window.
                const popoutPopupService = new PopupService(
                    popoutContainer,
                    _window.window!
                );
                popoutWindowDisposable.addDisposables(popoutPopupService);

                group.model.location = {
                    type: 'popout',
                    getWindow: () => _window.window!,
                    popoutUrl: resolvedPopoutUrl,
                };

                const members = options?.overridePopoutGridview
                    ? this.groups.filter((candidate) =>
                          popoutGridview.element.contains(candidate.element)
                      )
                    : [group];

                if (options?.overridePopoutGridview) {
                    // Restored multi-group window. Wire every member (including
                    // the anchor) to this window's containers and popout
                    // location now that the gridview is attached and laid out.
                    // Re-setting renderContainer forces a re-render at the right
                    // time so 'always'-rendered content positions in this
                    // window rather than where it was first created.
                    for (const member of members) {
                        member.model.renderContainer = overlayRenderContainer;
                        member.model.dropTargetContainer = dropTargetContainer;
                        member.model.location = {
                            type: 'popout',
                            getWindow: () => _window.window!,
                            popoutUrl: resolvedPopoutUrl,
                        };
                    }
                }

                if (
                    isGroupAddedToDom &&
                    itemToPopout.api.location.type === 'grid'
                ) {
                    itemToPopout.api.setVisible(false);
                }

                for (const member of members) {
                    // A member saved hidden in a restored window stays hidden.
                    if (
                        !options?.overridePopoutGridview ||
                        popoutGridview.isViewVisible(
                            getGridLocation(member.element)
                        )
                    ) {
                        this.showRestoredGroup(member, popoutGridview);
                    }
                }

                const resizeObserverDisposable = service.observeGridviewSize(
                    _window,
                    popoutGridview,
                    overlayRenderContainer
                );
                if (resizeObserverDisposable) {
                    popoutWindowDisposable.addDisposables(
                        resizeObserverDisposable
                    );
                }

                // Focus routing follows the window's *current* anchor group.
                // Hold it in a mutable disposable so it can be rebound to a new
                // anchor when the original is dragged out of a multi-group
                // popout (see `setAnchorGroup` on the entry below).
                const focusRoutingDisposable = new MutableDisposable();
                popoutWindowDisposable.addDisposables(focusRoutingDisposable);
                const bindFocusRouting = (anchor: DockviewGroupPanel): void => {
                    focusRoutingDisposable.value = new CompositeDisposable(
                        anchor.api.onDidActiveChange((event) => {
                            if (event.isActive) {
                                _window.window?.focus();
                            }
                        }),
                        anchor.api.onWillFocus(() => {
                            _window.window?.focus();
                        })
                    );
                };

                // Holder so the close teardown (extracted below) can publish
                // the group that was returned to the main grid back to the
                // entry's `dispose()` contract.
                const closeResult: { returnedGroup?: DockviewGroupPanel } = {};

                const isValidReferenceGroup =
                    isGroupAddedToDom &&
                    referenceGroup &&
                    this.getPanel(referenceGroup.id);

                const value: PopoutGroupEntry = {
                    window: _window,
                    popoutGroup: group,
                    gridview: popoutGridview,
                    overlayRenderContainer,
                    dropTargetContainer,
                    getWindow: () => _window.window!,
                    popoutUrl: resolvedPopoutUrl,
                    referenceGroup: isValidReferenceGroup
                        ? referenceGroup.id
                        : undefined,
                    popupService: popoutPopupService,
                    setAnchorGroup: (newAnchor: DockviewGroupPanel) => {
                        value.popoutGroup = newAnchor;
                        // Size/position events read `value.popoutGroup` live, so
                        // only the focus subscription needs re-binding here.
                        bindFocusRouting(newAnchor);
                    },
                    disposable: {
                        dispose: () => {
                            popoutWindowDisposable.dispose();
                            return closeResult.returnedGroup;
                        },
                    },
                };

                const _onDidWindowPositionChange = onDidWindowMoveEnd(
                    _window.window!
                );

                popoutWindowDisposable.addDisposables(
                    _onDidWindowPositionChange,
                    onDidWindowResizeEnd(_window.window!, () => {
                        this._onDidPopoutGroupSizeChange.fire({
                            width: _window.window!.innerWidth,
                            height: _window.window!.innerHeight,
                            // the window's current anchor, which may have been
                            // reassigned after the original anchor left
                            group: value.popoutGroup,
                        });
                    }),
                    _onDidWindowPositionChange.event(() => {
                        this._onDidPopoutGroupPositionChange.fire({
                            screenX: _window.window!.screenX,
                            screenY: _window.window!.screenY,
                            group: value.popoutGroup,
                        });
                    }),
                    addDisposableListener(_window.window!, 'resize', () => {
                        popoutGridview.layout(
                            _window.window!.innerWidth,
                            _window.window!.innerHeight
                        );
                    }),
                    overlayRenderContainer,
                    Disposable.from(() =>
                        this.removingPopouts(() =>
                            this.disposePopoutWindow({
                                group,
                                referenceGroup,
                                popoutGridview,
                                isGroupAddedToDom,
                                floatingBox,
                                disposePopoutGridview,
                                closeResult,
                            })
                        )
                    )
                );

                service.add(value);

                this.reportOpenedPopout(value, {
                    previous: referenceGroup,
                    activate: options?.skipActiveGroup ? undefined : group,
                    // not before, as the new window has focus already
                    onDidActivate: () => {
                        if (!popoutWindowDisposable.isDisposed) {
                            bindFocusRouting(value.popoutGroup);
                        }
                    },
                });

                for (const { panel, from } of movedPanels) {
                    this.fireDidMovePanel(panel, from);
                }

                return true;
            })
            .catch((err) => {
                this._openingPopoutWindows.delete(popoutWindowDisposable);
                // Its setup failed part way, so stop updating its theme.
                this._livePopoutWindows.delete(_window);
                console.error('dockview: failed to create popout.', err);
                if (itemToPopout instanceof DockviewGroupPanel) {
                    this.reportFailedReopen(itemToPopout);
                }
                return false;
            });
    }

    /**
     * Report a popout window that is now open, after the one that `previous`
     * was in if it was popped out again.
     */
    private reportOpenedPopout(
        entry: PopoutGroupEntry,
        options: {
            previous: DockviewGroupPanel;
            activate: DockviewGroupPanel | undefined;
            onDidActivate: () => void;
        }
    ): void {
        const { previous, activate, onDidActivate } = options;
        const window = entry.getWindow();
        const { popoutGroup } = entry;
        let isAdded = false;
        const report = () => {
            this._heldPopouts.delete(previous);
            try {
                this.reportRemovedPopouts(previous);
            } finally {
                this._heldPopouts.delete(popoutGroup);
                if (!isAdded) {
                    isAdded = true;
                    const group = entry.popoutGroup;
                    this._onDidAddPopoutGroup.fire({
                        id: group.id,
                        group,
                        window,
                    });
                }
            }
        };
        this._heldPopouts.add(popoutGroup);
        this._reportOpenedPopout = report;
        this.removingPopouts(() => {
            // whatever a listener throws, the window is open
            try {
                // not before the window is registered, as listeners can change
                // the layout
                if (activate) {
                    this.doSetGroupAndPanelActive(activate);
                }
            } finally {
                onDidActivate();
                try {
                    report();
                } finally {
                    this._reportOpenedPopout = undefined;
                }
            }
        });
    }

    /** The window that `group` was in is gone, though no new one opened. */
    private reportFailedReopen(group: DockviewGroupPanel): void {
        this._heldPopouts.delete(group);
        try {
            this.reportRemovedPopouts(group);
        } catch (err) {
            console.error(
                'dockview: an onDidRemovePopoutGroup listener failed.',
                err
            );
        }
    }

    /**
     * The popout window never opened - blocked by the browser's popup blocker
     * (common when restoring popouts on load), or refused outright because its
     * URL failed the same-origin guard. Fall back gracefully so the group(s)
     * end up valid and visible in the main grid rather than as orphans that
     * render nothing and later crash clear()/remove().
     */
    private handleBlockedPopout(params: {
        group: DockviewGroupPanel;
        referenceGroup: DockviewGroupPanel;
        options?: DockviewPopoutGroupOptionsInternal;
        popoutWindowDisposable: CompositeDisposable;
        /** Which way the window failed, reported to consumers. */
        failure: PopoutWindowFailure;
    }): void {
        const {
            group,
            referenceGroup,
            options,
            popoutWindowDisposable,
            failure,
        } = params;

        logFailedPopout(failure);

        popoutWindowDisposable.dispose();
        this._onDidOpenPopoutWindowFail.fire(failure);

        const behindMaximize =
            options?.behindMaximizedGroup === true && this.hasMaximizedGroup();

        if (options?.overridePopoutGridview) {
            this.redockBlockedPopoutGridview(
                options.overridePopoutGridview,
                referenceGroup,
                behindMaximize
            );
            return;
        }

        if (group === referenceGroup) {
            // No separate grid group to return to (e.g. restoring a popout
            // straight from JSON), so dock this group into the main grid.
            if (!this.gridview.element.contains(group.element)) {
                this.movingLock(() => {
                    if (behindMaximize) {
                        this.dockBehindMaximizedGroup(group);
                    } else {
                        this.doAddGroup(group, [0]);
                    }
                });
                group.model.location = { type: 'grid' };
            }
            this.showRestoredGroup(group, this.gridview, behindMaximize);
        } else {
            // A fresh group was created for the popout, so return its panels to
            // the reference group and discard the now-empty popout group so it
            // doesn't linger as an orphan.
            this.returnPanelsToGroup(group, referenceGroup, {
                behindMaximize,
            });

            if (group.model.size === 0 && this._groups.has(group.id)) {
                group.dispose();
                this._groups.delete(group.id);
                this._onDidRemoveGroup.fire(group);
            }
        }

        this.showGroup(referenceGroup, behindMaximize);
    }

    /**
     * Restoring a multi-group popout window whose window never opened: its
     * nested gridview was built up-front but never attached to a window. Dock
     * every member into the main grid so no group is lost, then discard the
     * detached gridview.
     */
    private redockBlockedPopoutGridview(
        blockedGridview: Gridview,
        referenceGroup: DockviewGroupPanel,
        behindMaximize: boolean
    ): void {
        const members = this.groups.filter((candidate) =>
            blockedGridview.element.contains(candidate.element)
        );
        for (const member of members) {
            // a member saved hidden in the window stays hidden
            const savedVisible = blockedGridview.isViewVisible(
                getGridLocation(member.element)
            );
            this.movingLock(() => {
                blockedGridview.remove(member);
                if (behindMaximize) {
                    this.bindToMainGrid(member);
                    this.dockBehindMaximizedGroup(member);
                } else {
                    this.redockGroupToMainGrid(member);
                }
            });
            if (savedVisible) {
                this.showRestoredGroup(member, this.gridview, behindMaximize);
            }
        }
        blockedGridview.dispose();

        // the grid group the window was taken from, unless the window had
        // none and `referenceGroup` is its own anchor
        if (!members.includes(referenceGroup)) {
            this.showGroup(referenceGroup, behindMaximize);
        }
    }

    /**
     * Show a group that `fromJSON` left hidden for its popout window, in
     * `gridview`, the layout it is in: it was added there hidden with no
     * room. A visible group is left alone. With `behindMaximize` it is shown
     * when the maximise ends instead.
     */
    private showRestoredGroup(
        group: DockviewGroupPanel,
        gridview: Gridview,
        behindMaximize = false
    ): void {
        if (group.api.isVisible) {
            return;
        }
        const location = getGridLocation(group.element);
        if (behindMaximize) {
            this.showBehindMaximizedGroup(group, gridview);
        } else if (gridview.isViewVisible(location)) {
            group.api._onDidVisibilityChange.fire({ isVisible: true });
        } else {
            gridview.setViewVisible(location, true);
        }
    }

    /**
     * Whether `group` is the empty group that marks where the panels of the
     * popout window holding `source` came from. It is hidden unless the app
     * has shown it.
     */
    private isPlaceholderOf(
        group: DockviewGroupPanel,
        source: DockviewGroupPanel
    ): boolean {
        return (
            group.size === 0 &&
            this._popoutWindowService?.findByGroup(source)?.referenceGroup ===
                group.id
        );
    }

    /**
     * Remove `source`, whose last panels are on their way into `target`. When
     * that is the placeholder they left behind it is kept, and shown.
     *
     * Returns the group to put them in: a new one if a listener of the removal
     * has removed `target`.
     */
    private removeEmptiedGroup(
        source: DockviewGroupPanel,
        target: DockviewGroupPanel
    ): DockviewGroupPanel {
        if (this.keepWhileRestoring(source)) {
            return target;
        }
        // one that holds panels for a load is not
        const isInLayout = this.hasGroup(target);
        const isPlaceholder = this.isPlaceholderOf(target, source);
        this.doRemoveGroup(source, {
            skipActive: true,
            skipPopoutAssociated: isPlaceholder,
        });
        if (isInLayout && !this.hasGroup(target)) {
            return this.createGroupAtLocation([0]);
        }
        if (isPlaceholder) {
            this.showGroup(target, this.hasMaximizedGroup());
        }
        return target;
    }

    /**
     * Show the placeholder of a popout window once it holds a panel. A group
     * hidden later on stays hidden, whatever is added to it.
     */
    private showFilledPlaceholder(group: DockviewGroupPanel): void {
        const isPlaceholder = this._popoutWindowService?.entries.some(
            (entry) => entry.referenceGroup === group.id
        );
        if (isPlaceholder && group.size === 1) {
            this.showGroup(group, this.hasMaximizedGroup());
        }
    }

    /**
     * Show `group` if it is hidden. With `behindMaximize`, a group in the
     * main grid is shown when the maximise ends instead.
     */
    private showGroup(
        group: DockviewGroupPanel,
        behindMaximize: boolean
    ): void {
        if (group.api.isVisible) {
            return;
        }
        if (behindMaximize && this.gridview.element.contains(group.element)) {
            this.showBehindMaximizedGroup(group, this.gridview);
        } else {
            group.api.setVisible(true);
        }
    }

    /**
     * Gives a hidden group room in `gridview`'s layout behind the maximised
     * group, which tells it nothing until the maximise ends, so a size held
     * for it applies here, once it has its room. (Showing a group applies
     * it while the room is being made, so the space it frees can land on
     * other groups than here.)
     */
    private showBehindMaximizedGroup(
        group: DockviewGroupPanel,
        gridview: Gridview
    ): void {
        gridview.showViewBehindMaximizedView(getGridLocation(group.element));
        group.api.applyHeldSize();
    }

    /**
     * Moves every panel of a popout group back into the group it came from.
     * That group is shown first, so its active panel never reads as hidden on
     * the way back.
     */
    private returnPanelsToGroup(
        from: DockviewGroupPanel,
        to: DockviewGroupPanel,
        options?: { behindMaximize?: boolean; keepActivePanel?: boolean }
    ): void {
        this.showGroup(to, options?.behindMaximize === true);
        this.movingLock(() =>
            moveGroupWithoutDestroying({
                from,
                to,
                keepActivePanel: options?.keepActivePanel,
            })
        );
    }

    /**
     * Wire a group that has been displaced from a floating / popout window back
     * to the main grid's render & drop-target containers and dock it at the
     * root. The caller is responsible for first detaching it from its old
     * gridview; the detach strategy differs between the window-teardown path
     * (`doRemoveGroup`) and the blocked-window path (`gridview.remove`).
     */
    private redockGroupToMainGrid(group: DockviewGroupPanel): void {
        this.bindToMainGrid(group);
        this.doAddGroup(group, [0]);
    }

    /** Points a group's render and drop-target containers at the main grid. */
    private bindToMainGrid(group: DockviewGroupPanel): void {
        group.model.renderContainer = this.overlayRenderContainer;
        group.model.dropTargetContainer = this.rootDropTargetContainer;
        group.model.location = { type: 'grid' };
    }

    /**
     * Docks `group` at the root of the main grid, hidden behind the
     * maximised group, keeping the maximise.
     */
    private dockBehindMaximizedGroup(group: DockviewGroupPanel): void {
        this.gridview.addViewBehindMaximizedView(group, Sizing.Distribute, [0]);
    }

    /**
     * Teardown for a popout window's `popoutWindowDisposable`. Runs when the
     * window closes (by user, by `removeGroup` / `moveGroup`, or by component
     * disposal). On a genuine close it relocates every member group back to
     * the main grid (or to a floating window when the anchor came from one),
     * then disposes the nested gridview; whatever was active stays active. On an
     * explicit removal it only hands the anchor back and disposes the nested
     * gridview: the remover places the group itself.
     * `closeResult.returnedGroup` is read by the entry's `dispose()` contract.
     */
    private disposePopoutWindow(params: {
        group: DockviewGroupPanel;
        referenceGroup: DockviewGroupPanel;
        popoutGridview: Gridview;
        isGroupAddedToDom: boolean;
        floatingBox: AnchoredBox | undefined;
        disposePopoutGridview: () => void;
        closeResult: { returnedGroup?: DockviewGroupPanel };
    }): void {
        const {
            group,
            referenceGroup,
            popoutGridview,
            isGroupAddedToDom,
            floatingBox,
            disposePopoutGridview,
            closeResult,
        } = params;

        if (this.isDisposed) {
            // cleanup may run after instance is disposed; just tear down the
            // nested gridview.
            disposePopoutGridview();
            return;
        }

        // Distinguish a genuine window close from an explicit `removeGroup` /
        // `moveGroup`: the explicit-removal paths remove the service entry
        // *before* this disposable runs. Key off the stable `popoutGridview`
        // rather than the captured `group`, which may no longer be the window's
        // anchor (it can have been dragged out, promoting another member to
        // anchor).
        const genuineClose = !!this._popoutWindowService?.entries.find(
            (entry) => entry.gridview === popoutGridview
        );

        // The groups still living in this window, resolved from the gridview so
        // a reassigned anchor doesn't hide surviving members.
        const members = this.groups.filter((candidate) =>
            popoutGridview.element.contains(candidate.element)
        );
        const anchorPresent = members.includes(group);
        const anchorIsSoleMember = anchorPresent && members.length === 1;

        if (!genuineClose) {
            // An explicit `removeGroup` / `moveGroup` owns the group's
            // placement: hand the anchor back on the main containers and tear
            // down only the window-local gridview. The service entry is
            // already gone, so `doRemoveGroup` could not resolve it here.
            if (anchorPresent && this.getPanel(group.id)) {
                group.model.renderContainer = this.overlayRenderContainer;
                group.model.dropTargetContainer = this.rootDropTargetContainer;
                closeResult.returnedGroup = group;
            }

            disposePopoutGridview();
            return;
        }

        /**
         * Popping a group out fires `onDidMovePanel` per panel, so closing the
         * window owes the caller the same: every panel in it is rehomed, into
         * the reference group the popout left behind or into a fresh grid slot.
         * `movingLock` suppresses onDidAddPanel / onDidRemovePanel on these
         * paths, so `onDidMovePanel` is the only event that can carry it. The
         * events are deferred to the end so listeners observe the panels at
         * their final group and location.
         */
        const movedPanels: MovedPanel[] = [];

        // Relocate every member that ISN'T the captured anchor back to the main
        // grid. The captured anchor (if still here) gets the reference-return /
        // re-float treatment below.
        for (const member of members) {
            if (member === group) {
                continue;
            }
            this.movingLock(() => {
                this.doRemoveGroup(member, {
                    skipDispose: true,
                    skipActive: true,
                    skipPopoutReturn: true,
                });
                this.redockGroupToMainGrid(member);
            });

            // the group is relocated intact and keeps its panels, so `to`
            // equals `from`, matching how a group dragged to a new grid
            // slot reports
            for (const panel of member.panels) {
                movedPanels.push({ panel, from: member });
            }
        }

        if (
            anchorPresent &&
            isGroupAddedToDom &&
            this.getPanel(referenceGroup.id)
        ) {
            // the popout group is rebuilt on the way out and discarded here,
            // so its panels genuinely change group
            const rehomed = [...group.panels];
            this.returnPanelsToGroup(group, referenceGroup, {
                keepActivePanel: this.activeGroup === referenceGroup,
            });

            for (const panel of rehomed) {
                movedPanels.push({ panel, from: group });
            }

            if (
                this.activeGroup === group ||
                this.activeGroup === referenceGroup
            ) {
                // before the group is removed: removing the active group
                // activates the first group
                this.doSetGroupActive(referenceGroup);
            }

            if (this.getPanel(group.id)) {
                this.doRemoveGroup(group, {
                    skipPopoutAssociated: true,
                });
            }
        } else if (anchorPresent && this.getPanel(group.id)) {
            group.model.renderContainer = this.overlayRenderContainer;
            group.model.dropTargetContainer = this.rootDropTargetContainer;
            closeResult.returnedGroup = group;

            // Re-float only restores the pre-popout state of a SINGLE popped-out
            // group. A multi-group window must not be split (anchor re-floats
            // while the rest dock to the grid), so dock the anchor to the grid
            // alongside the other members once they're no longer alone.
            if (floatingBox && anchorIsSoleMember) {
                // one change to the layout, with what a listener does
                this.mutation('float', () => {
                    // the re-float path reports the moves itself
                    this.addFloatingGroup(group, {
                        height: floatingBox.height,
                        width: floatingBox.width,
                        position: floatingBox,
                        skipActiveGroup: true,
                    });
                    this.reportRemovedPopouts(group);
                });
            } else {
                this.doRemoveGroup(group, {
                    skipDispose: true,
                    skipActive: true,
                    skipPopoutReturn: true,
                });

                group.model.location = { type: 'grid' };

                this.movingLock(() => {
                    // suppress group add events since the group already exists
                    this.doAddGroup(group, [0]);
                });

                // relocated intact, so `to` equals `from`
                for (const panel of group.panels) {
                    movedPanels.push({ panel, from: group });
                }
            }
        }

        // All members have been relocated out; tear down the window's nested
        // gridview (does not dispose the leaf views, whose lifecycle stays
        // with `_groups`).
        disposePopoutGridview();

        for (const { panel, from } of movedPanels) {
            this.fireDidMovePanel(panel, from);
        }
    }

    addFloatingGroup(
        item: DockviewPanel | DockviewGroupPanel,
        options?: FloatingGroupOptionsInternal
    ): void {
        this.mutation('float', () => this._doAddFloatingGroup(item, options));
    }

    /** The empty group a popped out `group` left behind to return to. */
    private findPopoutPlaceholder(
        group: DockviewGroupPanel
    ): DockviewGroupPanel | undefined {
        const id = this._popoutWindowService?.findReferenceGroupId(group);
        const referenceGroup = id ? this.getPanel(id) : undefined;
        // an edge group stays in its edge, and one that still has panels is
        // not a placeholder
        return referenceGroup?.model.isEmpty &&
            referenceGroup.api.location.type !== 'edge'
            ? referenceGroup
            : undefined;
    }

    private _doAddFloatingGroup(
        item: DockviewPanel | DockviewGroupPanel,
        options?: FloatingGroupOptionsInternal
    ): void {
        const service = assertModule(
            this._floatingGroupService,
            'FloatingGroup',
            'api.addFloatingGroup'
        );
        if (!service) {
            return;
        }

        if (
            item instanceof DockviewGroupPanel &&
            item.model.location.type === 'edge'
        ) {
            // edge groups are permanent structural elements and cannot be floated
            return;
        }

        let group: DockviewGroupPanel;

        /**
         * Floating relocates panels exactly like a drop onto the grid does, so
         * it owes the caller an `onDidMovePanel` per panel. The events are
         * deferred until the window is mounted below: only then do the panels
         * report their final `floating` location.
         */
        let movedPanels: MovedPanel[] = [];

        if (item instanceof DockviewPanel) {
            const sourceGroup = item.group;

            group = this.createGroup();
            this._onDidAddGroup.fire(group);
            if (item.group !== sourceGroup || !this.isInLayout(item)) {
                // a listener has closed or moved it
                this.doRemoveGroup(group);
                return;
            }

            this.movingLock(() =>
                this.removePanel(item, {
                    removeEmptyGroup: false,
                    skipDispose: true,
                    skipSetActiveGroup: true,
                })
            );

            // outside `movingLock`: this group is destroyed rather than
            // relocated, so its removal is owed an event
            this.removeGroupIfEmpty(sourceGroup);

            this.movingLock(() =>
                group.model.openPanel(item, { skipSetGroupActive: true })
            );

            movedPanels = [{ panel: item, from: sourceGroup }];
        } else {
            group = item;

            const popoutReferenceGroup = this.findPopoutPlaceholder(group);

            const skip =
                typeof options?.skipRemoveGroup === 'boolean' &&
                options.skipRemoveGroup;

            if (!skip) {
                if (popoutReferenceGroup) {
                    // Taken out of the grid while hidden, so its siblings are
                    // laid out once, then shown before the panels arrive, so
                    // the active panel never reads as hidden.
                    this.doRemoveGroup(popoutReferenceGroup, {
                        skipDispose: true,
                    });
                    popoutReferenceGroup.setVisible(true);
                    this.movingLock(() =>
                        moveGroupWithoutDestroying({
                            from: item,
                            to: popoutReferenceGroup,
                        })
                    );
                    this.doRemoveGroup(item, {
                        skipPopoutReturn: true,
                        skipPopoutAssociated: true,
                    });
                    group = popoutReferenceGroup;

                    // the group's panels were rehomed into the reference group
                    movedPanels = group.panels.map((panel) => ({
                        panel,
                        from: item,
                    }));
                } else {
                    this.doRemoveGroup(item, {
                        skipDispose: true,
                        skipActive: options?.skipActiveGroup,
                        skipPopoutReturn: true,
                        skipPopoutAssociated: false,
                    });

                    // the group itself is being relocated and keeps its panels,
                    // so `from` and `to` are the same group. This matches how
                    // `moveGroup` reports dragging a group to a new grid slot.
                    movedPanels = group.panels.map((panel) => ({
                        panel,
                        from: group,
                    }));
                }
            }
        }

        function getAnchoredBox(): AnchoredBox {
            if (options?.position) {
                const result: any = {};

                if ('left' in options.position) {
                    result.left = Math.max(options.position.left, 0);
                } else if ('right' in options.position) {
                    result.right = Math.max(options.position.right, 0);
                } else {
                    result.left = DEFAULT_FLOATING_GROUP_POSITION.left;
                }
                if ('top' in options.position) {
                    result.top = Math.max(options.position.top, 0);
                } else if ('bottom' in options.position) {
                    result.bottom = Math.max(options.position.bottom, 0);
                } else {
                    result.top = DEFAULT_FLOATING_GROUP_POSITION.top;
                }
                if (typeof options.width === 'number') {
                    result.width = Math.max(options.width, 0);
                } else {
                    result.width = DEFAULT_FLOATING_GROUP_POSITION.width;
                }
                if (typeof options.height === 'number') {
                    result.height = Math.max(options.height, 0);
                } else {
                    result.height = DEFAULT_FLOATING_GROUP_POSITION.height;
                }
                return result as AnchoredBox;
            }

            return {
                left:
                    typeof options?.x === 'number'
                        ? Math.max(options.x, 0)
                        : DEFAULT_FLOATING_GROUP_POSITION.left,
                top:
                    typeof options?.y === 'number'
                        ? Math.max(options.y, 0)
                        : DEFAULT_FLOATING_GROUP_POSITION.top,
                width:
                    typeof options?.width === 'number'
                        ? Math.max(options.width, 0)
                        : DEFAULT_FLOATING_GROUP_POSITION.width,
                height:
                    typeof options?.height === 'number'
                        ? Math.max(options.height, 0)
                        : DEFAULT_FLOATING_GROUP_POSITION.height,
            };
        }

        const anchoredBox = getAnchoredBox();

        // The floating window hosts its own gridview so it can grow into a
        // nested splitview layout. The window starts with the single anchor
        // group; further groups are added via drag-and-drop.
        const floatingGridview = this.createNestedGridview();
        floatingGridview.addView(group, Sizing.Distribute, [0]);

        this.mountFloatingWindow(
            floatingGridview,
            group,
            [group],
            anchoredBox,
            {
                dragHandle: options?.dragHandle,
                inDragMode: options?.inDragMode,
                skipActiveGroup: options?.skipActiveGroup,
                disableSmartGuides: options?.disableSmartGuides,
            }
        );

        for (const { panel, from } of movedPanels) {
            this.fireDidMovePanel(panel, from);
        }
    }

    /** The `closeEmptyGroups` option: remove a group once it empties. */
    private get closeEmptyGroups(): boolean {
        return this.options.closeEmptyGroups !== false;
    }

    /** Whether a move leaves its emptied source group in place. */
    private keepEmptyGroups(options: { keepEmptyGroups?: boolean }): boolean {
        return options.keepEmptyGroups ?? !this.closeEmptyGroups;
    }

    private removeGroupIfEmpty(group: DockviewGroupPanel): void {
        if (
            group.model.size === 0 &&
            this.closeEmptyGroups &&
            !this.keepWhileRestoring(group)
        ) {
            this.doRemoveGroup(group, { skipActive: true });
        }
    }

    /**
     * Locks the main grid, the shell whose splitviews host the edge groups,
     * and the nested gridviews of floating and popout windows. The base
     * setter stops at the main grid; `updateOptions` reaches this override.
     */
    override get locked(): boolean {
        return this.gridview.locked;
    }

    override set locked(value: boolean) {
        this.gridview.locked = value;
        if (this._shellManager) {
            this._shellManager.locked = value;
        }
        for (const gridview of this.nestedGridviews()) {
            gridview.locked = value;
        }
    }

    /** The gridviews hosted by open floating and popout windows. */
    private nestedGridviews(): Gridview[] {
        return [
            ...this.floatingGroups.map((floating) => floating.gridview),
            ...(this._popoutWindowService?.entries ?? []).map(
                (entry) => entry.gridview
            ),
        ];
    }

    /**
     * Build an empty gridview configured to match the main grid's styling and
     * resize behaviour, for hosting a nested layout inside a floating or popout
     * window.
     */
    private createNestedGridview(
        orientation: Orientation = Orientation.HORIZONTAL
    ): Gridview {
        const gridview = new Gridview(
            this.gridview.proportionalLayout,
            this.gridviewStyles,
            orientation,
            this.gridview.locked,
            this.themeSettings.gap,
            this.gridview.visibilityDistribution,
            // shared, so `updateOptions` reaches open windows as it is
            this.gridview.sashSettings
        );
        // sizes inside a floating or popout window are serialized too
        gridview.onDidChange((event) => {
            if (!event?.isSashEnd) {
                this._layoutHistoryService?.absorbResize();
            }
            this.fireLayoutChange('geometry');
        });
        return gridview;
    }

    /**
     * Wrap a (populated) floating gridview in an overlay window: title bar /
     * move handle, drag wiring, the floating-group service entry and the
     * `floating` location tag for every member group.
     */
    private mountFloatingWindow(
        floatingGridview: Gridview,
        anchorGroup: DockviewGroupPanel,
        members: DockviewGroupPanel[],
        anchoredBox: AnchoredBox,
        options?: {
            dragHandle?: 'titlebar' | 'tabbar';
            inDragMode?: boolean;
            skipActiveGroup?: boolean;
            disableSmartGuides?: boolean;
        }
    ): void {
        const service = assertModule(
            this._floatingGroupService,
            'FloatingGroup',
            'api.addFloatingGroup'
        );
        if (!service) {
            return;
        }

        anchorGroup = this.floatingAnchorFor(
            floatingGridview,
            members,
            anchorGroup
        );

        const overlay = new Overlay({
            container: this._floatingOverlayHost ?? this.gridview.element,
            content: floatingGridview.element,
            ...anchoredBox,
            minimumInViewportWidth:
                this.options.floatingGroupBounds === 'boundedWithinViewport'
                    ? undefined
                    : (this.options.floatingGroupBounds
                          ?.minimumWidthWithinViewport ??
                      DEFAULT_FLOATING_GROUP_OVERFLOW_SIZE),
            minimumInViewportHeight:
                this.options.floatingGroupBounds === 'boundedWithinViewport'
                    ? undefined
                    : (this.options.floatingGroupBounds
                          ?.minimumHeightWithinViewport ??
                      DEFAULT_FLOATING_GROUP_OVERFLOW_SIZE),
            // the window's anchor can be reassigned, so read it on each drag
            transformDragPosition: this._buildFloatingDragTransform(
                () => floatingGroupPanel.group,
                options?.disableSmartGuides ?? false
            ),
            getSiblingBoxes: () =>
                this._gatherFloatingGroupBoxes(floatingGroupPanel.group),
        });

        const floatingGroupPanel = service.add(
            anchorGroup,
            overlay,
            floatingGridview,
            options?.dragHandle
        );
        this.updateFloatingDragHandle(floatingGroupPanel);
        // after the title bar, which the limits leave room for
        overlay.getSizeLimits = () => this.floatingSizeLimits(floatingGridview);
        this.fitFloatingWindow(floatingGroupPanel);

        overlay.setupDrag(floatingGroupPanel.dragHandle, {
            inDragMode: options?.inDragMode === true,
        });

        // Surface the start + end of a move drag so the Smart Guides module can
        // (re)build then tear down its per-drag guides. Start (re)sets a clean
        // slate even if a prior drag aborted without an end (redock long-press);
        // end fires on pointerup/cancel (and harmlessly on resize-end). No-ops
        // when the module is absent.
        floatingGroupPanel.addDisposables(
            floatingGridview.onDidChange((event) => {
                if (event.isLimitChange) {
                    this.constrainFloatingWindow(floatingGroupPanel);
                }
            }),
            overlay.onDidStartMoving(() =>
                this._onDidStartFloatingGroupDrag.fire(floatingGroupPanel.group)
            ),
            overlay.onDidChangeEnd(() =>
                this._onDidEndFloatingGroupDrag.fire(floatingGroupPanel.group)
            )
        );

        for (const member of members) {
            member.model.location = { type: 'floating' };
        }

        if (!options?.skipActiveGroup) {
            this.doSetGroupAndPanelActive(anchorGroup);
        }
    }

    /** Gives a floating window the title bar its drag handle setting asks for,
     *  or takes it away. */
    private updateFloatingDragHandle(window: DockviewFloatingGroupPanel): void {
        const mode =
            window.dragHandleMode ??
            this.options.floatingGroupDragHandle ??
            'titlebar';
        if ((mode === 'titlebar') === window.hasTitleBar) {
            return;
        }
        if (window.hasTitleBar) {
            window.setTitleBar(undefined);
            return;
        }

        const titleBar = new FloatingTitleBar(this, window.group);
        // The same public event as a drag from the tab bar's empty space.
        titleBar.onDragStart((nativeEvent) => {
            this._onWillDragGroup.fire({ nativeEvent, group: window.group });
        });
        window.setTitleBar(titleBar);
    }

    /**
     * Creates a group along an outer edge of the grid, at `size` (taken from
     * the group it is added next to) when one is given, otherwise sharing
     * the row or column evenly.
     */
    private orthogonalize(
        position: Position,
        options?: GroupOptions,
        size?: number
    ): DockviewGroupPanel {
        this.gridview.normalize();

        switch (position) {
            case 'top':
            case 'bottom':
                if (this.gridview.orientation === Orientation.HORIZONTAL) {
                    // we need to add to a vertical splitview but the current root is a horizontal splitview.
                    // insert a vertical splitview at the root level and add the existing view as a child
                    this.gridview.insertOrthogonalSplitviewAtRoot();
                }
                break;
            case 'left':
            case 'right':
                if (this.gridview.orientation === Orientation.VERTICAL) {
                    // we need to add to a horizontal splitview but the current root is a vertical splitview.
                    // insert a horiziontal splitview at the root level and add the existing view as a child
                    this.gridview.insertOrthogonalSplitviewAtRoot();
                }
                break;
            default:
                break;
        }

        switch (position) {
            case 'center':
                return this.createGroupAtLocation([0], undefined, options); // insert into first position
            case 'top':
            case 'left':
                return this.createGroupAtLocation(
                    [0],
                    this.sizingForAdd(size, [0]),
                    options
                ); // insert into first position
            case 'bottom':
            case 'right':
                return this.createGroupAtLocation(
                    [this.gridview.length],
                    this.sizingForAdd(size, [this.gridview.length - 1]),
                    options
                ); // insert into last position
            default:
                throw new Error(`dockview: unsupported position ${position}`);
        }
    }

    /**
     * Passes the layout options that `super.updateOptions` has set on the
     * main grid on to the nested grids.
     */
    private updateNestedGridviews(
        options: Partial<DockviewComponentOptions>
    ): void {
        if ('proportionalLayout' in options) {
            const proportionalLayout = this.gridview.proportionalLayout;
            for (const gridview of this.nestedGridviews()) {
                gridview.proportionalLayout = proportionalLayout;
            }
        }

        if ('visibilityDistribution' in options) {
            const visibilityDistribution = this.gridview.visibilityDistribution;
            for (const gridview of this.nestedGridviews()) {
                gridview.visibilityDistribution = visibilityDistribution;
            }
        }
    }

    override updateOptions(options: Partial<DockviewComponentOptions>): void {
        const autoHideBefore =
            'autoHideEdgeGroups' in options
                ? this.edgeGroupAutoHideStates()
                : undefined;

        super.updateOptions(options);

        // Validate what the caller passed, not the merged result: every key of
        // DockviewOptions is present (as `undefined`) on `this.options`, so a
        // presence test there would fire for every rule.
        this.reportMissingOptionModules(options);

        this._floatingGroupService?.updateBounds(options);

        this._rootDropTargetService?.setOptions(options);

        const previous = this.options;
        const wasPinningActive = this.isPinningActive;
        this._options = { ...this.options, ...options };
        const newDisableDnd = this.options.disableDnd;
        const newDndStrategy = this.options.dndStrategy;

        if (
            previous.disableDnd !== newDisableDnd ||
            previous.dndStrategy !== newDndStrategy
        ) {
            this.updateDragAndDropState();
        }

        this.updateNestedGridviews(options);

        this.updateCreationOptions(options, previous);

        // `className` can apply or remove a theme's drop-preview styling.
        if ('theme' in options || 'className' in options) {
            this.updateTheme();
        }

        if (
            'createRightHeaderActionComponent' in options ||
            'createLeftHeaderActionComponent' in options ||
            'createPrefixHeaderActionComponent' in options
        ) {
            this.headerActionsService?.refreshAll();
        }

        if ('createWatermarkComponent' in options) {
            this._watermarkService?.refresh();
            for (const group of this.groups) {
                group.model.refreshWatermark();
            }
        }

        if ('tabGroupColors' in options || 'tabGroupAccent' in options) {
            this._tabGroupColorPalette.setEntries(
                this._options.tabGroupColors ?? DEFAULT_TAB_GROUP_COLORS
            );
            this._tabGroupColorPalette.enabled =
                this._options.tabGroupAccent !== 'off';
            for (const group of this.groups) {
                group.model.refreshTabGroupAccent();
            }
        }

        if (this.isPinningActive !== wasPinningActive) {
            // Flagged tabs gain or lose their pin; each group's strip moves
            // them as their pin state changes.
            for (const group of this.groups) {
                group.model.batchPinChanges(() => {
                    for (const panel of group.panels) {
                        if (
                            panel.hasStoredPin &&
                            panel instanceof DockviewPanel
                        ) {
                            const isPinned = panel.api.isPinned;
                            panel.api._onDidChangePinned.fire({ isPinned });
                            this._onDidPanelPinnedChange.fire({
                                panel,
                                isPinned,
                            });
                        }
                    }
                });
            }
        }

        if (autoHideBefore) {
            this.fireEdgeGroupAutoHideChanges(autoHideBefore);
        }

        this._onDidOptionsChange.fire();

        this._layoutFromShell(this.gridview.width, this.gridview.height);
    }

    /**
     * Logs a missing-module error for a panel's own `renderer: 'lazy'` when
     * the LazyRendering module isn't registered. The panel renders as `'always'`.
     */
    reportLazyRenderer(): void {
        if (!this._moduleRegistry.has('LazyRendering')) {
            logMissingModule('LazyRendering', "renderer: 'lazy'");
        }
    }

    /**
     * Report any option the caller set whose module isn't registered. Logs
     * once per module+reason; never throws, matching the module system's
     * degrade-to-no-op contract.
     */
    private reportMissingOptionModules(
        options: Partial<DockviewComponentOptions>
    ): void {
        validateOptionModules(options, (moduleName) =>
            this._moduleRegistry.has(moduleName)
        );
    }

    override layout(
        width: number,
        height: number,
        forceResize?: boolean | undefined
    ): void {
        // A zero size (a hidden tab, a collapsed parent) keeps the last real
        // one, so the groups aren't clamped to their minimums. Before the
        // first real size the splitviews hold any sizes asked for.
        if (
            (width <= 0 || height <= 0) &&
            !this._inShellLayout &&
            this.hasHadUsableSize
        ) {
            return;
        }

        if (this._shellManager && !this._inShellLayout) {
            this._shellManager.layout(width, height);
        } else {
            super.layout(width, height, forceResize);
        }

        this._syncFloatingOverlayHost();

        // a title bar, a theme or a first layout can leave a window too small
        // or too large for its groups
        for (const window of this.floatingGroups) {
            this.constrainFloatingWindow(window);
        }

        // floatingGroupService may be undefined during super() (BaseGrid calls
        // layout(0, 0) before subclass field initialisers run).
        this._moduleRegistry?.services.floatingGroupService?.constrainBounds();
    }

    /**
     * Whether the component has had a non-zero size. Every size reaches the
     * shell, from `layout`, its ResizeObserver or `layoutFromElement`.
     */
    private get hasHadUsableSize(): boolean {
        return !!this._shellManager?.hasHadSize;
    }

    /**
     * The size to lay a restored grid out at: the size it was saved at,
     * until the component has had a real size of its own.
     */
    private sizeToRestoreAt(grid: { width: number; height: number }): {
        width: number;
        height: number;
    } {
        if (!this.hasHadUsableSize && grid.width > 0 && grid.height > 0) {
            return { width: grid.width, height: grid.height };
        }
        return { width: this.width, height: this.height };
    }

    private _syncFloatingOverlayHost(): void {
        if (!this._floatingOverlayHost || !this._shellManager) {
            return;
        }
        const shellRect = this._shellManager.element.getBoundingClientRect();
        const gridRect = this.element.getBoundingClientRect();
        const host = this._floatingOverlayHost;
        host.style.left = `${gridRect.left - shellRect.left}px`;
        host.style.top = `${gridRect.top - shellRect.top}px`;
        host.style.width = `${gridRect.width}px`;
        host.style.height = `${gridRect.height}px`;
    }

    private _layoutFromShell(width: number, height: number): void {
        this._inShellLayout = true;
        this.layout(width, height, true);
        this._inShellLayout = false;
    }

    protected override forceRelayout(): void {
        if (this._shellManager) {
            this._layoutFromShell(this.width, this.height);
        } else {
            super.forceRelayout();
        }
    }

    addEdgeGroup(
        position: EdgeGroupPosition,
        options: AddEdgeGroupOptions
    ): DockviewGroupPanelApi {
        const service = this._edgeGroupService;
        if (!service) {
            // Throws rather than degrading to a no-op like every other module
            // entry point: the return type is non-optional, so there is no
            // group to hand back. Not routed through assertModule: that would
            // log and then throw, reporting the same problem twice.
            throw new Error(
                missingModuleMessage('EdgeGroup', 'api.addEdgeGroup')
            );
        }
        if (service.has(position)) {
            throw new Error(
                `dockview: edge group already exists at position '${position}'`
            );
        }

        return this.mutation('add', () => {
            const group = this.createGroup({ id: options.id });
            group.model.location = { type: 'edge', position };
            group.model.headerPosition = position;

            // `setSize` surfaces as the group's `onDidChange` — consumed by a
            // gridview LeafNode for a grid group, the overlay for a floating
            // one, and the shell splitview for an edge group.
            const resizeDisposable = group.onDidChange((event) => {
                if (!event) {
                    // constraint change, not a size request
                    return;
                }
                const size = isHorizontal(position)
                    ? event.width
                    : event.height;
                if (typeof size !== 'number') {
                    // cross axis, which the shell splitview does not own
                    return;
                }
                const previous = this.getEdgeGroupExpandedSize(position);
                this._shellManager?.resizeEdgeGroup(position, size);
                if (this.getEdgeGroupExpandedSize(position) !== previous) {
                    this.fireAppResize();
                }
            });

            // When the group becomes empty: an auto-reveal edge tears down to
            // zero footprint; every other edge group collapses to its strip.
            const autoCollapseDisposable = group.model.onDidRemovePanel(() => {
                if (!group.model.isEmpty) {
                    return;
                }
                if (service.isAutoReveal(group)) {
                    this.scheduleEdgeTeardown(group, position);
                } else {
                    this.setEdgeGroupCollapsed(group, true);
                }
            });

            service.add(
                position,
                group,
                new CompositeDisposable(
                    autoCollapseDisposable,
                    resizeDisposable
                )
            );
            if (options.autoHide !== undefined) {
                service.setAutoHide(group, options.autoHide);
            }
            if (options.autoReveal !== undefined) {
                service.setAutoReveal(group, options.autoReveal);
            }
            if (options.pinnedTabPosition !== undefined) {
                service.setPinnedTabPosition(group, options.pinnedTabPosition);
            }
            this._onDidAddGroup.fire(group);

            const host: IEdgeGroupHost = {
                element: group.element,
                get headerPosition() {
                    return group.model.headerPosition;
                },
                layout: (width, height) => group.layout(width, height),
            };
            this._shellManager!.addEdgeView(position, options, host);
            this.syncEdgeGroupVisibility(group);

            return group.api;
        });
    }

    /**
     * Reveal (create-or-fill) the edge group at `position` and move the dragged
     * item described by `data` into it. A newly created edge group is created
     * collapsed, flagged `autoReveal` so it tears down to zero footprint when
     * later emptied, and takes its auto-hide state from `options.autoHide`. If an
     * edge group already exists there it is reused: the panel is added to its
     * tabs and its collapsed/toggled *and auto-hide* state are left as-is (never
     * re-created; `addEdgeGroup` throws on a duplicate position). This keeps a
     * drag-reveal from silently converting a static edge group into an
     * auto-hiding one; to change an existing group's auto-hide, call
     * `api.getEdgeGroup(position)?.setAutoHide(...)` directly. No-op if the
     * EdgeGroup module is absent.
     *
     * This is the primitive behind the dock-to-edge groups: the two-band
     * drag-reveal affordance routes its outer-band drops here.
     */
    revealEdgeGroupWithData(
        position: EdgeGroupPosition,
        data: DockviewMoveSource,
        options?: DockviewRevealEdgeGroupOptions
    ): void {
        const service = this._edgeGroupService;
        if (!service) {
            return;
        }
        this.validateMoveSource(data);
        this.mutation('add', () => {
            let group = service.get(position);
            if (!group) {
                // A newly revealed edge group is created collapsed, so the drop
                // adds a tab to its strip rather than popping the group open.
                this.addEdgeGroup(position, {
                    id: this.getNextGroupId(),
                    autoReveal: true,
                    autoHide: options?.autoHide,
                    collapsed: true,
                });
                group = service.get(position);
            }
            // An existing edge group is reused with its auto-hide state left
            // as-is: a drag-reveal must not flip a static edge group into an
            // auto-hiding one. Programmatic callers that intend to change it use
            // `api.getEdgeGroup(position)?.setAutoHide(...)`.
            if (!group) {
                return;
            }
            // Add the panel to the edge group's tabs WITHOUT changing its
            // collapsed/toggled state (leave it as the user last had it).
            this.moveGroupOrPanel({
                from: {
                    groupId: data.groupId,
                    panelId: data.panelId ?? undefined,
                    tabGroupId: data.tabGroupId,
                },
                to: {
                    group,
                    position: 'center',
                },
            });
        });
    }

    getEdgeGroup(
        position: EdgeGroupPosition
    ): DockviewGroupPanelApi | undefined {
        return this._edgeGroupService?.get(position)?.api;
    }

    /** The edge group panel at a position (the model, not the api). */
    getEdgeGroupPanel(
        position: EdgeGroupPosition
    ): DockviewGroupPanel | undefined {
        return this._edgeGroupService?.get(position);
    }

    /** Pin (expand) the edge group at a position. Reports the missing module if
     *  AutoHideEdgeGroup is absent, since this command is reachable without the
     *  `autoHideEdgeGroups` option that would otherwise have named it. */
    pinEdgeGroup(position: EdgeGroupPosition): void {
        assertModule(
            this._moduleRegistry.services.autoHideEdgeGroupService,
            'AutoHideEdgeGroup',
            'api.pinEdgeGroup'
        )?.pin(position);
    }

    /** Auto-hide (collapse to strip) the edge group at a position. */
    autoHideEdgeGroup(position: EdgeGroupPosition): void {
        assertModule(
            this._moduleRegistry.services.autoHideEdgeGroupService,
            'AutoHideEdgeGroup',
            'api.autoHideEdgeGroup'
        )?.autoHide(position);
    }

    /** Peek (slide out) / close the collapsed edge group at a position. */
    peekEdgeGroup(position: EdgeGroupPosition, peek: boolean): void {
        assertModule(
            this._moduleRegistry.services.autoHideEdgeGroupService,
            'AutoHideEdgeGroup',
            'api.peekEdgeGroup'
        )?.peek(position, peek);
    }

    /** The auto-hide peek mounts on the shell, the same element the
     *  `OverlayRenderContainer` roots on, so `always` content re-anchors in the
     *  peek's coordinate space. */
    get overlayRoot(): HTMLElement {
        return this.rootElement;
    }

    /** Viewport rect of the docked content area (the element the root/group drop
     *  targets hit-test against), used by the two-band drag-reveal affordance to
     *  classify a pointer's distance from each edge. This is the gridview/center
     *  container, which is inset when edge groups are present, so the outer band
     *  sits at the boundary of the content area (adjacent to any existing edge
     *  group) rather than at the shell's outer edge. */
    getDropZoneRect(): DOMRect {
        return this.element.getBoundingClientRect();
    }

    /** The size an edge group expands to (pre-collapse); sizes the peek. */
    getEdgeGroupExpandedSize(position: EdgeGroupPosition): number {
        return this._shellManager?.getEdgeGroupExpandedSize(position) ?? 0;
    }

    /** Reposition a single `renderer:'always'` panel's overlay over its
     *  reference container, optionally forcing it visible (the auto-hide peek
     *  slides an `always` panel out without reparenting it or touching its
     *  visibility state). No-op for non-overlay-rendered panels. */
    repositionPanelOverlay(
        panel: IDockviewPanel,
        forceVisible: boolean,
        clip?: DOMRect
    ): void {
        this.overlayRenderContainer.repositionPanelOverlay(
            panel.api.id,
            forceVisible,
            clip
        );
    }

    setEdgeGroupVisible(position: EdgeGroupPosition, visible: boolean): void {
        if (!visible) {
            // a peek is anchored to the edge's strip, so it goes with it
            this._moduleRegistry.services.autoHideEdgeGroupService?.peek(
                position,
                false
            );
        }
        const didChange = this.isEdgeGroupVisible(position) !== visible;
        this._shellManager!.setEdgeGroupVisible(position, visible);
        const group = this._edgeGroupService?.get(position);
        if (group) {
            if (didChange) {
                this.fireLayoutChange('edgeGroupSettings');
            }
            this.syncEdgeGroupVisibility(group);
            // a collapsed group is already hidden, so only a peeking panel
            // changes here and the group fires nothing
            group.activePanel?.updateVisibility();
        }
    }

    /**
     * An edge group's `api.isVisible` is whether its content area is on
     * screen: the edge is shown and expanded. A collapsed group shows only its
     * tab strip, so it reports `false`. Its panels follow the group.
     */
    private syncEdgeGroupVisibility(group: DockviewGroupPanel): void {
        const position = this._edgeGroupService?.findPositionOf(group);
        if (!position) {
            return;
        }
        const isVisible =
            this._shellManager!.isEdgeGroupVisible(position) &&
            !this._shellManager!.isEdgeGroupCollapsed(position);
        if (group.api.isVisible !== isVisible) {
            group.api._onDidVisibilityChange.fire({ isVisible });
        }
    }

    isEdgeGroupVisible(position: EdgeGroupPosition): boolean {
        return this._shellManager!.isEdgeGroupVisible(position);
    }

    removeEdgeGroup(position: EdgeGroupPosition): void {
        const service = assertModule(
            this._edgeGroupService,
            'EdgeGroup',
            'api.removeEdgeGroup'
        );
        if (!service) {
            return;
        }
        const group = service.get(position);
        if (!group) {
            throw new Error(
                `dockview: no edge group exists at position '${position}'`
            );
        }

        // One transaction; the per-panel removals below nest via the depth
        // counter, so consumers see a single edge-group removal.
        this.mutation('remove', () => {
            // Remove panels inside the group first.
            for (const panel of activeLast(group.panels)) {
                this.removePanel(panel, {
                    removeEmptyGroup: false,
                    skipDispose: false,
                });
            }

            // Remove from the shell splitview
            this._shellManager!.removeEdgeView(position);

            // Clean up service-tracked state + group itself
            service.remove(position);
            group.dispose();
            this._groups.delete(group.id);
            this._onDidRemoveGroup.fire(group);

            this.activateFallbackGroupIfRemoved(group);
        });
    }

    isEdgeGroupRestored(position: EdgeGroupPosition): boolean {
        const group = this._edgeGroupService?.get(position);
        return !!group && this._edgeGroupService!.isRestored(group);
    }

    setEdgeGroupRestored(position: EdgeGroupPosition, value: boolean): void {
        const group = this._edgeGroupService?.get(position);
        if (group) {
            this._edgeGroupService!.setRestored(group, value);
        }
    }

    setEdgeGroupCollapsed(group: DockviewGroupPanel, collapsed: boolean): void {
        const position = this._edgeGroupService?.findPositionOf(group);
        if (!position) {
            return;
        }
        if (this._shellManager!.isEdgeGroupCollapsed(position) === collapsed) {
            // Skip the splitview resize on a no-op: with non-zero theme gap,
            // redundant resizeView calls accumulate rounding drift that
            // gradually shrinks the group.
            return;
        }
        if (!collapsed) {
            // A peek's content size stops applying once the group docks. The
            // shell lays the group out at its docked size next, so drop the
            // size without a layout of its own.
            group.model.setContentSizeOverride(undefined, { skipLayout: true });
        }
        this._shellManager!.setEdgeGroupCollapsed(position, collapsed);
        this.syncEdgeGroupVisibility(group);
        group.api._onDidCollapsedChange.fire({ isCollapsed: collapsed });
        // The collapsed state is serialized, so it persists as a layout change.
        this.fireLayoutChange('edgeGroupSettings');
    }

    isEdgeGroupCollapsed(group: DockviewGroupPanel): boolean {
        const position = this._edgeGroupService?.findPositionOf(group);
        return position
            ? this._shellManager!.isEdgeGroupCollapsed(position)
            : false;
    }

    /** Edge groups currently peeking (auto-hide). The peek state is owned by the
     *  auto-hide module; the component just records it so `group.api.isPeeking()`
     *  / `onDidPeekChange` work. */
    private readonly _peekingGroups = new Set<DockviewGroupPanel>();

    isEdgeGroupPeeking(group: DockviewGroupPanel): boolean {
        return this._peekingGroups.has(group);
    }

    /** Set the peek state and fire the group's `onDidPeekChange` (called by the
     *  auto-hide service). */
    setEdgeGroupPeeking(group: DockviewGroupPanel, peeking: boolean): void {
        if (this._peekingGroups.has(group) === peeking) {
            return;
        }
        if (peeking) {
            this._peekingGroups.add(group);
        } else {
            this._peekingGroups.delete(group);
        }
        group.api._onDidPeekChange.fire({ isPeeking: peeking });
    }

    /** Set or clear a peeking edge group's content size (called by the
     *  auto-hide service); does nothing for any other group. */
    setEdgeGroupPeekSize(
        group: DockviewGroupPanel,
        size: Size | undefined
    ): void {
        if (this._edgeGroupService?.includes(group)) {
            group.model.setContentSizeOverride(size);
        }
    }

    /** Mount or remove a pinned edge group's title bar (called by the
     *  auto-hide service). Mounts only on an edge group; removal always
     *  applies, as a removed edge group is torn down after it leaves the
     *  service. */
    setEdgeGroupTitleBar(
        group: DockviewGroupPanel,
        bar: EdgeGroupTitleBar | undefined,
        options?: { skipLayout?: boolean }
    ): void {
        if (!bar || this._edgeGroupService?.includes(group)) {
            group.model.setTitleBar(bar, options);
        }
    }

    /** Whether the auto-hide service shows `group` pinned: auto-hide and
     *  expanded. It then owns the group's header, which holds the tabs at
     *  the pinned tab position. */
    private isEdgeGroupPinned(group: DockviewGroupPanel): boolean {
        return (
            !!this._moduleRegistry.services.autoHideEdgeGroupService &&
            this.isEdgeGroupAutoHide(group) &&
            !group.api.isCollapsed()
        );
    }

    /** Each edge group with its resolved auto-hide state. */
    /**
     * Fires `onDidEdgeGroupAutoHideChange` for each edge group whose resolved
     * auto-hide state differs from `before`, so a group that inherits the
     * option docks or undocks as if its own flag had changed.
     */
    private fireEdgeGroupAutoHideChanges(
        before: [DockviewGroupPanel, boolean][]
    ): void {
        for (const [group, autoHide] of before) {
            if (this.isEdgeGroupAutoHide(group) !== autoHide) {
                this._onDidEdgeGroupAutoHideChange.fire(group);
            }
        }
    }

    /**
     * The header position an edge group saves, or `undefined` when it is on
     * the group's edge. A pinned auto-hide group saves its edge, not the
     * pinned tab position, which a restore where it isn't auto-hide would keep.
     */
    private savedHeaderPosition(
        group: DockviewGroupPanel,
        position: EdgeGroupPosition
    ): DockviewHeaderPosition | undefined {
        if (this.isEdgeGroupPinned(group)) {
            return undefined;
        }
        const headerPosition = group.model.headerPosition;
        return headerPosition === position ? undefined : headerPosition;
    }

    private edgeGroupAutoHideStates(): [DockviewGroupPanel, boolean][] {
        return Array.from(this._edgeGroupService?.entries() ?? [], ([, g]) => [
            g,
            this.isEdgeGroupAutoHide(g),
        ]);
    }

    /**
     * Resolve whether an edge group should behave as an auto-hide (pinnable)
     * tool window: the per-group flag when set, otherwise the per-edge
     * `autoHideEdgeGroups` option for the group's edge. This is what lets a
     * static edge group and an auto-hiding one co-exist in the same layout.
     */
    isEdgeGroupAutoHide(group: DockviewGroupPanel): boolean {
        const perGroup = this._edgeGroupService?.isAutoHide(group);
        if (perGroup !== undefined) {
            return perGroup;
        }
        const position = this._edgeGroupService?.findPositionOf(group);
        if (position === undefined) {
            return false;
        }
        return isEdgeGroupEnabled(this.options.autoHideEdgeGroups, position);
    }

    /**
     * Set (or clear, via `undefined`) the per-group auto-hide flag and notify
     * the auto-hide module so it can dock/undock the group at runtime.
     */
    setEdgeGroupAutoHide(
        group: DockviewGroupPanel,
        value: boolean | undefined
    ): void {
        const service = this._edgeGroupService;
        if (!service?.includes(group)) {
            return;
        }
        const changed = service.isAutoHide(group) !== value;
        service.setAutoHide(group, value);
        this._onDidEdgeGroupAutoHideChange.fire(group);
        if (changed) {
            this.fireLayoutChange('edgeGroupSettings');
        }
    }

    /**
     * Where a pinned auto-hide edge group puts its tabs: the per-group
     * setting, else `edgeGroupPeek.pinnedTabPosition`, else `'bottom'`.
     */
    getEdgeGroupPinnedTabPosition(
        group: DockviewGroupPanel
    ): EdgeGroupPinnedTabPosition {
        return (
            this._edgeGroupService?.getPinnedTabPosition(group) ??
            this.options.edgeGroupPeek?.pinnedTabPosition ??
            'bottom'
        );
    }

    /**
     * Set (or clear, via `undefined`) the per-group pinned tab position and
     * notify the auto-hide module so it can move a pinned group's tabs.
     */
    setEdgeGroupPinnedTabPosition(
        group: DockviewGroupPanel,
        value: EdgeGroupPinnedTabPosition | undefined
    ): void {
        const service = this._edgeGroupService;
        if (!service?.includes(group)) {
            return;
        }
        if (service.getPinnedTabPosition(group) === value) {
            return;
        }
        service.setPinnedTabPosition(group, value);
        this._onDidEdgeGroupPinnedTabPositionChange.fire(group);
        this.fireLayoutChange('edgeGroupSettings');
    }

    /** Applies the options that are read when something is created to what
     *  already exists. */
    private updateCreationOptions(
        options: Partial<DockviewComponentOptions>,
        previous: DockviewComponentOptions
    ): void {
        if ('hideBorders' in options) {
            const styles = this.gridviewStyles;
            for (const gridview of [this.gridview, ...this.nestedGridviews()]) {
                gridview.styles = styles;
            }
        }

        if ('floatingGroupDragHandle' in options) {
            for (const window of this._floatingGroupService?.floatingGroups ??
                []) {
                this.updateFloatingDragHandle(window);
            }
        }

        if ('messages' in options) {
            this.updateTabMessages();
        }

        if (
            this.options.createTabGroupChipComponent !==
            previous.createTabGroupChipComponent
        ) {
            for (const group of this.groups) {
                group.model.recreateTabGroupChips();
            }
        }

        if ('debug' in options) {
            this.updateDebug();
        }
    }

    private updateTabMessages(): void {
        const messages = resolveMessages(this.options.messages);
        for (const { view } of this.panels) {
            if (view.tab instanceof DefaultTab) {
                view.tab.setMessages(messages);
            }
        }
    }

    private get gridviewStyles(): ISplitviewStyles | undefined {
        return this.options.hideBorders
            ? { separatorBorder: 'transparent' }
            : undefined;
    }

    private updateDebug(): void {
        const isDebug = !!this.options.debug;
        toggleClass(this.element, 'dv-debug', isDebug);
        if (isDebug !== !!this._strictEvents.value) {
            this._strictEvents.value = isDebug
                ? new StrictEventsSequencing(this)
                : undefined;
        }
    }

    private updateDragAndDropState(): void {
        // Update draggable state for all tabs, void containers and title bars
        for (const group of this.groups) {
            group.model.updateDragAndDropState();
        }
        for (const window of this._floatingGroupService?.floatingGroups ?? []) {
            window.updateDragAndDropState();
        }
    }

    focus(): void {
        this.activeGroup?.focus();
    }

    getGroupPanel(id: string): IDockviewPanel | undefined {
        return this.panels.find((panel) => panel.id === id);
    }

    setActivePanel(panel: IDockviewPanel): void {
        if (panel.isHidden) {
            // Mirrors `panel.api.setActive()`: a hidden panel can't be shown
            // until it is unhidden.
            return;
        }
        panel.group.model.openPanel(panel);
        this.doSetGroupAndPanelActive(panel.group);
    }

    activateNext(options: MovementOptions = {}): void {
        if (!options.group) {
            if (!this.activeGroup) {
                return;
            }
            options.group = this.activeGroup;
        }

        if (options.includePanel && options.group) {
            const panels = options.group.model.visiblePanels;
            if (options.group.activePanel !== panels[panels.length - 1]) {
                options.group.model.moveToNext({ suppressRoll: true });
                return;
            }
        }

        const next = this.activationTarget(options.group, false);
        if (next) {
            this.doSetGroupAndPanelActive(next);
        }
    }

    activatePrevious(options: MovementOptions = {}): void {
        if (!options.group) {
            if (!this.activeGroup) {
                return;
            }
            options.group = this.activeGroup;
        }

        if (options.includePanel && options.group) {
            const panels = options.group.model.visiblePanels;
            if (options.group.activePanel !== panels[0]) {
                options.group.model.moveToPrevious({ suppressRoll: true });
                return;
            }
        }

        const next = this.activationTarget(options.group, true);
        if (next) {
            this.doSetGroupAndPanelActive(next);
        }
    }

    /**
     * The group `activateNext` / `activatePrevious` lands on when leaving
     * `group`. A group traverses the gridview that hosts it; a group hosted
     * outside any gridview (edge) or alone in its floating / popout window
     * falls through to the main grid's first / last visible leaf.
     */
    private activationTarget(
        group: DockviewGroupPanel,
        reverse: boolean
    ): DockviewGroupPanel | undefined {
        const gridview = this.getGridviewForGroup(group);

        if (gridview.element.contains(group.element)) {
            const location = getGridLocation(group.element);
            const leaf = reverse
                ? gridview.previous(location)
                : gridview.next(location);
            const next = leaf.view as DockviewGroupPanel;
            if (gridview === this.gridview || next !== group) {
                return next;
            }
        }

        const leaves: DockviewGroupPanel[] = [];
        const collect = (node: GridNode<IGridView>): void => {
            if (isGridBranchNode(node)) {
                node.children.forEach(collect);
            } else {
                leaves.push(node.view as DockviewGroupPanel);
            }
        };
        collect(this.gridview.getView());
        const visible = leaves.filter((leaf) => leaf.api.isVisible);
        return visible[reverse ? visible.length - 1 : 0];
    }

    /**
     * Serialize the current state of the layout
     *
     * @returns A JSON respresentation of the layout
     */
    toJSON(): SerializedDockview {
        const data = this.gridview.serialize();

        const panels = this.panels.reduce(
            (collection, panel) => {
                collection[panel.id] = panel.toJSON();
                return collection;
            },
            {} as { [key: string]: GroupviewPanelState }
        );

        const floats: SerializedFloatingGroup[] =
            this._floatingGroupService?.serialize() ?? [];

        const popoutGroups: SerializedPopoutGroup[] =
            this._popoutWindowService?.serialize() ?? [];

        const result: SerializedDockview = {
            grid: data,
            panels,
            activeGroup: this.activeGroup?.id,
        };

        if (floats.length > 0) {
            result.floatingGroups = floats;
        }

        if (popoutGroups.length > 0) {
            result.popoutGroups = popoutGroups;
        }

        const edgeGroups = this._serializeEdgeGroups();
        if (edgeGroups) {
            result.edgeGroups = edgeGroups;
        }

        return result;
    }

    /**
     * Serialize the edge groups, augmenting each shell entry with the serialized
     * group state + the component-owned per-group presentation flags (the shell
     * only knows geometry/collapse). Returns `undefined` when there are none.
     */
    private _serializeEdgeGroups():
        | SerializedDockview['edgeGroups']
        | undefined {
        if (!this._edgeGroupService?.hasAny()) {
            return undefined;
        }
        const shellSerialized = this._shellManager!.toJSON();

        for (const [position, group] of this._edgeGroupService.entries()) {
            const entry = shellSerialized[position];
            if (!entry) {
                continue;
            }
            // Don't persist a transient empty auto-reveal edge (it's
            // mid-teardown to zero footprint, and the deferred removeEdgeGroup
            // hasn't run yet). Restoring it would recreate an edge
            // that can never tear itself down, since nothing is ever removed
            // from it to fire onDidRemovePanel.
            if (
                this._edgeGroupService.isAutoReveal(group) &&
                group.model.isEmpty
            ) {
                delete shellSerialized[position];
                continue;
            }
            entry.group = group.toJSON();
            const headerPosition = this.savedHeaderPosition(group, position);
            if (headerPosition) {
                entry.headerPosition = headerPosition;
            }
            if (this._edgeGroupService.isAutoReveal(group)) {
                entry.autoReveal = true;
            }
            const autoHide = this._edgeGroupService.isAutoHide(group);
            if (autoHide !== undefined) {
                entry.autoHide = autoHide;
            }
            const pinnedTabPosition =
                this._edgeGroupService.getPinnedTabPosition(group);
            if (pinnedTabPosition !== undefined) {
                entry.pinnedTabPosition = pinnedTabPosition;
            }
        }

        return shellSerialized;
    }

    fromJSON(
        data: SerializedDockview,
        options?: DockviewFromJSONOptions
    ): void {
        // One 'load' transaction for the whole deserialization; the many
        // nested add/remove mutations join it.
        this.mutation('load', () => this._doFromJSON(data, options));
    }

    private _doFromJSON(
        data: SerializedDockview,
        options?: DockviewFromJSONOptions
    ): void {
        // Cancel any popout-restoration timers queued by a previous fromJSON
        // that haven't fired yet. The cancel path also disposes orphan groups
        // registered in _groups synchronously but never parented into a popout
        // window; otherwise the upcoming clear() would call gridview.remove()
        // on an unparented element and throw "Invalid grid element". See
        // issue #1304.
        this._popoutWindowService?.cancelPendingRestorations();

        // Validate the input shape *before* mutating the live layout. Both the
        // reuseExistingPanels setup below and clear() destroy the current
        // layout, so any validation that runs after them (and outside the
        // restoration try/catch) would leave the component empty on malformed
        // input instead of failing safely.
        if (typeof data !== 'object' || data === null) {
            throw new Error(
                'dockview: serialized layout must be a non-null object'
            );
        }

        if (
            !data.grid ||
            data.grid.root?.type !== 'branch' ||
            !Array.isArray(data.grid.root.data)
        ) {
            throw new Error('dockview: root must be of type branch');
        }

        const existingPanels = new Map<string, IDockviewPanel>();
        const temporaryGroups = new Map<string, DockviewGroupPanel>();
        const temporaryGroupDisposables: IDisposable[] = [];
        const othersRestoring = new Set(this._restoringGroups.keys());
        const reusable = options?.reuseExistingPanels
            ? this.panels.map((panel) => ({ panel, from: panel.group }))
            : [];

        /**
         * The staging groups are detached from `_groups` and never enter the
         * grid, so nothing else will ever tear them down.
         *
         * `dispose()` reaches consumer `IContentRenderer.dispose()`, so one
         * throwing renderer must not abort the rest of the cleanup — that would
         * re-introduce the very leak this reclaims — nor replace the
         * deserialization error the caller is being given. Draining the list
         * also makes this safe to call more than once.
         */
        const disposeTemporaryGroups = () => {
            for (const disposable of temporaryGroupDisposables) {
                try {
                    disposable.dispose();
                } catch (err) {
                    console.error(
                        'dockview: failed to dispose a temporary group created for reuseExistingPanels',
                        err
                    );
                }
            }
            temporaryGroupDisposables.length = 0;
        };

        if (options?.reuseExistingPanels) {
            /**
             * Staging and the clear below run before the deserialization
             * `try`, so a throw here (a consumer `onDidRemovePanel` handler, a
             * renderer teardown during `clear`) would escape without reclaiming
             * the staging groups already created.
             *
             * The creation loop is inside the guard too, not just the moves and
             * the clear: `createGroup()` reaches consumer code of its own —
             * `initialize()` mounts the watermark through
             * `createWatermarkComponent()` — so a throw on the n-th panel would
             * otherwise strand the n-1 staging groups already built.
             */
            try {
                this.stageReusedPanels(Object.keys(data.panels), {
                    existingPanels,
                    temporaryGroups,
                    disposables: temporaryGroupDisposables,
                });
                this.clearForLoad();
            } catch (err) {
                this.removeStagedPanels(new Set(temporaryGroups.values()));
                disposeTemporaryGroups();
                throw err;
            }
        } else {
            this.clearForLoad();
        }

        const { grid, panels, activeGroup } = data;

        try {
            // First, as they take room from the grid and a group in `grid` may
            // have the id of one of them.
            this.removeRestoredEdgeGroups(data.edgeGroups);

            const { width, height } = this.sizeToRestoreAt(grid);

            const createGroupFromSerializedState = (
                data: GroupPanelViewState,
                visible?: boolean,
                /** Runs on the new group before its panels open. */
                onCreate?: (group: DockviewGroupPanel) => void
            ) => {
                const {
                    id,
                    locked,
                    hideHeader,
                    headerPosition,
                    views,
                    activeView,
                } = data;

                if (typeof id !== 'string') {
                    throw new TypeError(
                        'dockview: group id must be of type string'
                    );
                }

                const group = this.createGroup({
                    id,
                    // `locked` is `boolean | 'no-drop-target'`; coercing it
                    // to a boolean would restore `'no-drop-target'` as a
                    // plain `true` and re-enable dropping on the group.
                    locked: locked ?? false,
                    hideHeader: !!hideHeader,
                    headerPosition,
                });
                onCreate?.(group);

                // Hide the group before it is announced and before its panels
                // open, so neither it nor its active panel reports visible,
                // then hidden.
                if (visible === false) {
                    group.setVisible(false);
                }
                this._onDidAddGroup.fire(group);

                /**
                 * Skip any view whose panel state is missing from the panels
                 * map rather than passing `undefined` to the deserializer
                 * (which would dereference `panelData.id` and throw, aborting
                 * the whole layout restore). Mirrors the guard on the
                 * edge-group deserialization path.
                 */
                const presentViews = views.filter(
                    (child: string) => panels[child]
                );

                // Built before any 'add' event, since corrupt input fails here.
                const createdPanels = this.buildGroupPanels(
                    presentViews,
                    panels,
                    group,
                    { existingPanels, temporaryGroups }
                );

                this.openRestoredPanels(group, createdPanels, {
                    activeView,
                    tabGroups: data.tabGroups,
                    existingPanels,
                });

                return group;
            };

            // groups behind a maximised group start hidden, as they end up
            const maximizedLeaf = maximizedLeafOf(grid);
            const restoredGrid = maximizedLeaf
                ? {
                      ...grid,
                      root: withoutShownLeaves(grid.root, maximizedLeaf),
                  }
                : grid;
            this.gridview.deserialize(restoredGrid, {
                fromJSON: (node: ISerializedLeafNode<GroupPanelViewState>) => {
                    return createGroupFromSerializedState(
                        node.data,
                        maximizedLeaf && node !== maximizedLeaf
                            ? false
                            : node.visible
                    );
                },
            });

            this._layoutFromShell(width, height);

            if (data.edgeGroups) {
                this.deserializeEdgeGroups(
                    data.edgeGroups,
                    panels,
                    existingPanels,
                    temporaryGroups
                );
            }

            this.deserializeFloatingWindows(
                data.floatingGroups ?? [],
                createGroupFromSerializedState
            );

            const popoutPromises = this.deserializePopoutWindows(
                data.popoutGroups ?? [],
                // Start hidden, before the panels open, so none reports visible
                // until the window attaches the group.
                (state, visible) =>
                    createGroupFromSerializedState(state, visible, (group) =>
                        group.api._onDidVisibilityChange.fire({
                            isVisible: false,
                        })
                    )
            );
            this._popoutWindowService?.finishRestoration(popoutPromises);

            this._floatingGroupService?.constrainBounds();

            this.removeGroupsOfReplacedGrid();
            this.settleRestoredGroups(othersRestoring);

            if (typeof activeGroup === 'string') {
                const panel = this.getPanel(activeGroup);
                if (panel) {
                    this.doSetGroupAndPanelActive(panel);
                }
            }

            // `gridview.deserialize()` rebuilds the grid without firing the
            // BaseGrid add events the watermark module reacts to, so the
            // watermark mounted during `clear()` would otherwise persist over
            // the restored layout. Re-evaluate now the layout is in place.
            this._watermarkService?.update();
        } catch (err) {
            console.error(
                'dockview: failed to deserialize layout. Reverting changes',
                err
            );
            for (const group of this._restoringGroups.keys()) {
                if (!othersRestoring.has(group)) {
                    this._restoringGroups.delete(group);
                }
            }

            /**
             * Takes all the successfully created groups and remove all of their panels.
             */
            for (const group of this.groups) {
                for (const panel of activeLast(group.panels)) {
                    this.removePanel(panel, {
                        removeEmptyGroup: false,
                        skipDispose: false,
                    });
                }
            }
            this.removeStagedPanels(new Set(temporaryGroups.values()));

            /**
             * To remove a group we cannot call this.removeGroup(...) since this makes assumptions about
             * the underlying HTMLElement existing in the Gridview.
             *
             * Edge groups are structural (owned by the edge-group service and
             * the shell, not the grid), so they are skipped here exactly as
             * `_doClear` and `doRemoveGroup` skip them. Disposing one would
             * leave the service holding a dead group: `addEdgeGroup` at that
             * position reports it as existing, `addPanel` against it fails,
             * and a later good `fromJSON` restores nothing into it. The panel
             * loop above has already emptied them and the `clear()` below
             * keeps them registered: the same state a successful restore of a
             * layout without that edge group leaves them in.
             */
            for (const group of this.groups) {
                if (this._edgeGroupService?.includes(group)) {
                    continue;
                }
                group.dispose();
                this._groups.delete(group.id);
                this._onDidRemoveGroup.fire(group);
            }

            this._floatingGroupService?.disposeAll();

            // the groups above were disposed without leaving the grid
            this.gridview.clear();
            // fires clean-up events
            this.clear();

            /**
             * even though we have cleaned-up we still want to inform the caller of their error
             * and we'll do this through re-throwing the original error since afterall you would
             * expect trying to load a corrupted layout to result in an error and not silently fail...
             */
            throw err;
        } finally {
            disposeTemporaryGroups();
        }

        // Force position updates for always visible panels after DOM layout is complete
        this.debouncedUpdateAllPositions();

        for (const { panel, from } of reusable) {
            if (this.getGroupPanel(panel.id) === panel) {
                this.fireDidMovePanel(panel, from);
            }
        }

        this._onDidLayoutFromJSON.fire();
    }

    /**
     * Remove and dispose the reused panels a failed `fromJSON` left in its
     * staging groups, as the failure does to the panels it had restored.
     */
    private removeStagedPanels(groups: Set<DockviewGroupPanel>): void {
        for (const group of groups) {
            for (const panel of activeLast(group.panels)) {
                group.model.removePanel(panel);
                group.model.renderContainer.detatch(panel);
                panel.dispose();
            }
        }
    }

    /**
     * The panels for `views` of a group `fromJSON` restores: a panel staged
     * for reuse is reclaimed, the rest are built. Building comes first, so a
     * failure leaves the staged panels as they were and discards the built
     * ones, which were never opened.
     */
    private buildGroupPanels(
        views: string[],
        panels: Record<string, GroupviewPanelState>,
        group: DockviewGroupPanel,
        staging: {
            existingPanels: Map<string, IDockviewPanel>;
            temporaryGroups: Map<string, DockviewGroupPanel>;
        }
    ): IDockviewPanel[] {
        const built: IDockviewPanel[] = [];
        const reclaimed: {
            id: string;
            panel: IDockviewPanel;
            from: DockviewGroupPanel;
        }[] = [];
        let result: IDockviewPanel[];
        try {
            result = views.map((id) => {
                const existingPanel = staging.existingPanels.get(id);
                const temporaryGroup = staging.temporaryGroups.get(id);
                if (existingPanel && temporaryGroup) {
                    reclaimed.push({
                        id,
                        panel: existingPanel,
                        from: temporaryGroup,
                    });
                    return existingPanel;
                }
                const panel = this._deserializer.fromJSON(panels[id], group);
                built.push(panel);
                return panel;
            });
        } catch (err) {
            for (const panel of built) {
                this.discardPanel(panel);
            }
            throw err;
        }

        for (const { id, panel, from } of reclaimed) {
            this.movingLock(() => {
                from.model.removePanel(panel, { skipSetActiveGroup: true });
            });
            panel.updateFromStateModel(panels[id]);
        }
        return result;
    }

    /**
     * Move the panels `fromJSON` will reuse into staging groups, kept out of
     * `_groups` so the clear that follows leaves them alone, and remove the
     * rest. Each visible panel gets a staging group of its own, so it stays
     * active and shown; hidden panels share one that reports itself hidden.
     * Hidden panels move first, then the dropped panels are removed, then
     * the visible panels move: a group opens another panel when its active
     * one leaves, and this order leaves it none to open. So no panel reads
     * as hidden or shown when it is not (a lazy panel would release or create
     * its content). The moves leave the active group as it is, since
     * activating a staging group would end a maximise and show the groups
     * behind it.
     */
    private stageReusedPanels(
        panelIds: string[],
        staging: {
            existingPanels: Map<string, IDockviewPanel>;
            temporaryGroups: Map<string, DockviewGroupPanel>;
            disposables: IDisposable[];
        }
    ): void {
        let hiddenTemporaryGroup: DockviewGroupPanel | undefined;
        const createTemporaryGroup = () => {
            const temporaryGroup = this.createGroup();
            /**
             * Removing the group from `_groups` also drops the record's
             * `CompositeDisposable`, so capture it first and tear both it
             * and the group down with the other staging disposables. Left undisposed a
             * staging group leaks its `ResizeObserver`, its
             * `onDidOptionsChange` subscription (retained by this
             * component's emitter) and the watermark its model mounts when
             * the group empties, once per staging group, per `fromJSON`.
             */
            const record = this._groups.get(temporaryGroup.api.id);
            this._groups.delete(temporaryGroup.api.id);
            staging.disposables.push(
                Disposable.from(() => {
                    /**
                     * Reclaim the group's own resources, never its panels.
                     * Staging is driven by the ids in `data.panels` while
                     * reclaiming is driven by the group `views` that
                     * reference them, so a panel whose state is present but
                     * unreferenced is still staged here — and `dispose()`
                     * on a non-empty group reaches the consumer's
                     * `IContentRenderer.dispose()`. Emptying the group
                     * first leaves those panels untouched, and keeps this
                     * safe if a panel is rebuilt under an id that is live in
                     * the new layout.
                     */
                    this.movingLock(() => {
                        // `activeLast` iterates a copy of the live array
                        // `removePanel` splices, and removes the active
                        // panel last so the group opens no other panel.
                        for (const panel of activeLast(temporaryGroup.panels)) {
                            temporaryGroup.model.removePanel(panel, {
                                skipSetActiveGroup: true,
                            });
                        }
                    });
                    record?.disposable.dispose();
                    this.headerActionsService?.disposeGroup(temporaryGroup);
                    temporaryGroup.dispose();
                })
            );
            return temporaryGroup;
        };

        const hidden: { panel: IDockviewPanel; group: DockviewGroupPanel }[] =
            [];
        const visible: { panel: IDockviewPanel; group: DockviewGroupPanel }[] =
            [];
        for (const panel of this.panels) {
            if (!panelIds.includes(panel.api.id)) {
                continue;
            }
            staging.existingPanels.set(panel.api.id, panel);
            let group: DockviewGroupPanel;
            // a peek closes once its panel leaves the group, so a peeking
            // panel is staged hidden
            if (panel.api.isVisible && !panel.group.api.isPeeking()) {
                group = createTemporaryGroup();
                visible.push({ panel, group });
            } else {
                if (!hiddenTemporaryGroup) {
                    hiddenTemporaryGroup = createTemporaryGroup();
                    hiddenTemporaryGroup.setVisible(false);
                }
                group = hiddenTemporaryGroup;
                hidden.push({ panel, group });
            }
            staging.temporaryGroups.set(panel.api.id, group);
        }

        const stage = (staged: typeof hidden) =>
            this.movingLock(() => {
                for (const { panel, group } of staged) {
                    this.moveGroupOrPanel({
                        from: {
                            groupId: panel.api.group.api.id,
                            panelId: panel.api.id,
                        },
                        to: { group, position: 'center' },
                        keepEmptyGroups: true,
                        skipSetActive: true,
                    });
                }
            });

        stage(hidden);
        const dropped = this.panels.filter(
            (panel) => !staging.existingPanels.has(panel.api.id)
        );
        for (const panel of activeLast(dropped)) {
            this.removePanel(panel, { removeEmptyGroup: false });
        }
        stage(visible);
    }

    /**
     * Rebuild a floating / popout window's nested gridview from its serialized
     * tree, collecting the member groups (in deserialization order) so the
     * caller can mount or restore the window.
     */
    private deserializeNestedGridview(
        grid: SerializedGridview<GroupPanelViewState>,
        createGroup: (
            state: GroupPanelViewState,
            visible?: boolean
        ) => DockviewGroupPanel
    ): { gridview: Gridview; members: DockviewGroupPanel[] } {
        const gridview = this.createNestedGridview(grid.orientation);
        const members: DockviewGroupPanel[] = [];
        gridview.deserialize(grid, {
            fromJSON: (node: ISerializedLeafNode<GroupPanelViewState>) => {
                // created hidden when saved hidden, so it never reports
                // visible first
                const group = createGroup(node.data, node.visible);
                members.push(group);
                return group;
            },
        });
        return { gridview, members };
    }

    /**
     * Apply the serialized edge shell state (sizes, visibility, collapsed).
     * The shell sets it without events, so the changes are reported here.
     */
    private applyEdgeShellState(edgeGroups: SerializedEdgeGroups): void {
        const before = Array.from(
            this._edgeGroupService?.entries() ?? [],
            ([, group]) => ({
                group,
                collapsed: this.isEdgeGroupCollapsed(group),
            })
        );
        this._shellManager!.fromJSON(edgeGroups);
        for (const { group, collapsed } of before) {
            this.syncEdgeGroupVisibility(group);
            const isCollapsed = this.isEdgeGroupCollapsed(group);
            if (isCollapsed !== collapsed) {
                group.api._onDidCollapsedChange.fire({ isCollapsed });
            }
        }
    }

    /**
     * Remove the edge groups an earlier `fromJSON` created that `edgeGroups`
     * doesn't have. The restore has emptied them, and nothing else would take
     * them away. Those the app added itself stay, so a layout saved before the
     * app had them can still be restored.
     */
    private removeRestoredEdgeGroups(
        edgeGroups: SerializedEdgeGroups | undefined
    ): void {
        const service = this._edgeGroupService;
        for (const [position, group] of Array.from(service?.entries() ?? [])) {
            if (service?.isRestored(group) && !edgeGroups?.[position]) {
                this.removeEdgeGroup(position);
            }
        }
    }

    private deserializeEdgeGroups(
        edgeGroups: SerializedEdgeGroups,
        panels: Record<string, GroupviewPanelState>,
        /**
         * The `reuseExistingPanels` staging maps, so an edge panel is reclaimed
         * by id exactly as a grid panel is. Empty on the ordinary restore path.
         */
        existingPanels: Map<string, IDockviewPanel>,
        temporaryGroups: Map<string, DockviewGroupPanel>
    ): void {
        const edgeService = assertModule(
            this._edgeGroupService,
            'EdgeGroup',
            'fromJSON edge restoration'
        );
        if (!edgeService) {
            return;
        }

        // Groups whose pinned tab position the restore changes. Reported once
        // their collapse state is restored, so a group the restore collapses
        // doesn't move its tabs first.
        const movedTabs: DockviewGroupPanel[] = [];

        // Auto-create edge groups for positions in the serialized state that
        // don't already have a group registered (e.g. when fromJSON is called
        // before the user has called addEdgeGroup).
        for (const _position of [
            'top',
            'bottom',
            'left',
            'right',
        ] as EdgeGroupPosition[]) {
            const fixedData = edgeGroups[_position];
            if (!fixedData) {
                continue;
            }
            const existingGroup = edgeService.get(_position);
            if (existingGroup) {
                // It takes its auto-hide flag and pinned tab position from the
                // saved layout, where a missing value clears its own setting so
                // it follows the option. Its `autoReveal` and size limits are
                // its own and are left alone.
                // The tab position goes first, so a group that starts to
                // auto-hide here docks with the saved one. Both ping
                // `edgeGroupSettings`; the tab position's own event waits for
                // the restored collapse state below.
                if (
                    edgeService.getPinnedTabPosition(existingGroup) !==
                    fixedData.pinnedTabPosition
                ) {
                    edgeService.setPinnedTabPosition(
                        existingGroup,
                        fixedData.pinnedTabPosition
                    );
                    movedTabs.push(existingGroup);
                    this.fireLayoutChange('edgeGroupSettings');
                }
                if (
                    edgeService.isAutoHide(existingGroup) !== fixedData.autoHide
                ) {
                    this.setEdgeGroupAutoHide(
                        existingGroup,
                        fixedData.autoHide
                    );
                }
            } else {
                const groupState = fixedData.group as
                    | GroupPanelViewState
                    | undefined;
                const id = groupState?.id ?? `${_position}-group`;
                // Trust the serialized per-group flags. Absent → unset (a
                // static edge collapses to a strip; auto-hide inherits the
                // per-edge option). We deliberately don't fall back to the
                // `dockToEdgeGroups` option here, so a static edge group in a
                // saved layout is never silently turned into a self-tearing-
                // down one just because the option is on this session.
                this.addEdgeGroup(_position, {
                    id,
                    autoReveal: fixedData.autoReveal,
                    autoHide: fixedData.autoHide,
                    pinnedTabPosition: fixedData.pinnedTabPosition,
                    // Restore the per-group geometry constraints; without these
                    // the auto-created group reverts to defaults (maximumSize
                    // Infinity, minimumSize collapsedSize+50).
                    minimumSize: fixedData.minimumSize,
                    maximumSize: fixedData.maximumSize,
                    collapsedSize: fixedData.collapsedSize,
                });
                this.setEdgeGroupRestored(_position, true);
            }
        }

        // before the panels open, so the active panel of a collapsed group
        // never reports visible
        this.applyEdgeShellState(edgeGroups);
        for (const group of movedTabs) {
            this._onDidEdgeGroupPinnedTabPositionChange.fire(group);
        }

        // Restore panel contents of edge groups
        for (const [position, edgeGroup] of edgeService.entries()) {
            const edgeData = edgeGroups[position];
            const groupState = edgeData?.group as
                | GroupPanelViewState
                | undefined;
            if (groupState) {
                const { views, activeView, locked, hideHeader } = groupState;
                // `addEdgeGroup` builds the group with defaults; the saved
                // group state is the authority, as on the grid path.
                edgeGroup.locked = locked ?? false;
                edgeGroup.header.hidden = !!hideHeader;
                // The header comes from the edge entry: the group state's
                // holds a pinned auto-hide group's docked tabs. A group pinned
                // here keeps its tabs at the pinned tab position, restored
                // above.
                const headerPosition = edgeData?.headerPosition ?? position;
                if (
                    !this.isEdgeGroupPinned(edgeGroup) &&
                    edgeGroup.model.headerPosition !== headerPosition
                ) {
                    edgeGroup.model.headerPosition = headerPosition;
                }
                const createdPanels = this.buildGroupPanels(
                    views.filter((panelId) => panels[panelId]),
                    panels,
                    edgeGroup,
                    { existingPanels, temporaryGroups }
                );

                this.openRestoredPanels(edgeGroup, createdPanels, {
                    activeView,
                    tabGroups: groupState.tabGroups,
                    existingPanels,
                });
            }
        }
    }

    /**
     * Open the panels made for a restored group, then its tab groups. The
     * group stays until `settleRestoredGroups`, even if a listener closes the
     * panels opened so far: there may be more to come, and `fromJSON` has yet
     * to put the group in the grid.
     */
    private openRestoredPanels(
        group: DockviewGroupPanel,
        panels: readonly IDockviewPanel[],
        options: {
            activeView?: string;
            tabGroups?: SerializedTabGroup[];
            existingPanels?: ReadonlyMap<string, IDockviewPanel>;
        }
    ): void {
        const { activeView, tabGroups, existingPanels } = options;
        this._restoringGroups.set(group, { isEmptied: false });

        for (const panel of panels) {
            const open = () =>
                group.model.openPanel(panel, {
                    skipSetActive: panel.id !== activeView,
                    skipSetGroupActive: true,
                });
            // A reclaimed panel is being re-homed, not added, so its
            // add/remove events are kept internal.
            if (existingPanels?.has(panel.id)) {
                this.movingLock(open);
            } else {
                open();
            }
        }

        // Before a fallback panel is opened, so that collapsed tab groups can
        // clear the active panel.
        if (tabGroups && tabGroups.length > 0) {
            group.model.restoreTabGroups(tabGroups);
        }

        this.openFallbackPanel(group);
    }

    /**
     * Remove the groups a listener added to the grid that a load has since
     * replaced: no longer on screen, they would still be listed.
     */
    private removeGroupsOfReplacedGrid(): void {
        for (const group of this.groups) {
            if (
                !this._restoringGroups.has(group) &&
                group.api.location.type === 'grid' &&
                !this.gridview.element.contains(group.element)
            ) {
                this.removeGroup(group, { skipActive: true });
            }
        }
    }

    /**
     * Whether `group`, just emptied, is one being restored. It then stays
     * until `settleRestoredGroups`, as there may be more panels to come.
     */
    private keepWhileRestoring(group: DockviewGroupPanel): boolean {
        const restoring = this._restoringGroups.get(group);
        if (restoring) {
            restoring.isEmptied = true;
        }
        return !!restoring;
    }

    /**
     * The end of a restore: remove the groups it restored that were emptied
     * meanwhile. Those in `others` belong to a restore this one runs inside.
     */
    private settleRestoredGroups(
        others: ReadonlySet<DockviewGroupPanel>
    ): void {
        for (const [group, { isEmptied }] of this._restoringGroups) {
            if (others.has(group)) {
                continue;
            }
            this._restoringGroups.delete(group);
            if (isEmptied && group.size === 0 && this.hasGroup(group)) {
                this.removeGroup(group, { skipActive: true });
            }
        }
    }

    /** Open the last tab of a restored group that has no active one. Tabs in a
     *  collapsed tab group are hidden, so none of those, and a hidden panel
     *  has no tab at all. */
    private openFallbackPanel(group: DockviewGroupPanel): void {
        if (group.activePanel) {
            return;
        }
        const panel = [...group.panels]
            .reverse()
            .find(
                (candidate) =>
                    !candidate.isHidden &&
                    !group.model.getTabGroupForPanel(candidate.id)?.collapsed
            );
        if (panel) {
            group.model.openPanel(panel, { skipSetGroupActive: true });
        }
    }

    private deserializeFloatingWindows(
        serialized: SerializedFloatingGroup[],
        createGroup: (
            state: GroupPanelViewState,
            visible?: boolean
        ) => DockviewGroupPanel
    ): void {
        for (const serializedFloatingGroup of serialized) {
            const { data, grid, position } = serializedFloatingGroup;

            if (grid) {
                // Multi-group window: rebuild the window's nested gridview from
                // its serialized tree.
                const { gridview: floatingGridview, members } =
                    this.deserializeNestedGridview(grid, createGroup);

                if (members.length === 0) {
                    continue;
                }

                this.mountFloatingWindow(
                    floatingGridview,
                    members[0],
                    members,
                    position,
                    { inDragMode: false, skipActiveGroup: true }
                );
            } else if (data) {
                const group = createGroup(data);

                this.addFloatingGroup(group, {
                    position: position,
                    width: position.width,
                    height: position.height,
                    skipRemoveGroup: true,
                    inDragMode: false,
                    skipActiveGroup: true,
                });
            }
        }
    }

    private deserializePopoutWindows(
        serialized: SerializedPopoutGroup[],
        createGroup: (
            state: GroupPanelViewState,
            visible?: boolean
        ) => DockviewGroupPanel
    ): Promise<void>[] {
        const popoutService =
            serialized.length > 0
                ? assertModule(
                      this._popoutWindowService,
                      'PopoutWindow',
                      'fromJSON popout restoration'
                  )
                : this._popoutWindowService;

        if (!popoutService) {
            return [];
        }

        // the windows open later, but as part of what loads the layout
        const origin = this._origin;

        // Queue popup group creation with delays to avoid browser blocking
        return serialized.flatMap((serializedPopoutGroup, index) => {
            const { data, grid, position, gridReferenceGroup, url } =
                serializedPopoutGroup;

            // Multi-group popout windows rebuild their nested gridview from the
            // serialized tree; single-group windows use the legacy single-group
            // path.
            let overridePopoutGridview: Gridview | undefined;
            let members: DockviewGroupPanel[] = [];

            if (grid) {
                const built = this.deserializeNestedGridview(grid, createGroup);
                overridePopoutGridview = built.gridview;
                members = built.members;

                if (members.length === 0) {
                    // A serialized window with no groups: nothing to restore.
                    // Mirror the floating path's guard and discard the empty
                    // gridview rather than passing an undefined anchor to
                    // addPopoutGroup.
                    overridePopoutGridview.dispose();
                    return [];
                }
            }

            const group = grid ? members[0] : createGroup(data!);

            return popoutService.scheduleRestoration(
                index * DESERIALIZATION_POPOUT_DELAY_MS,
                async () => {
                    const anchor = this.remainingPopoutGroup(
                        overridePopoutGridview ? members : [group],
                        overridePopoutGridview
                    );
                    if (!anchor) {
                        const isShared = serialized.some(
                            (other) =>
                                other !== serializedPopoutGroup &&
                                other.gridReferenceGroup === gridReferenceGroup
                        );
                        if (gridReferenceGroup && !isShared) {
                            this.removeUnusedPlaceholder(gridReferenceGroup);
                        }
                        return;
                    }
                    this._restoringPopouts++;
                    try {
                        await this.withOrigin(origin, () =>
                            this.addPopoutGroup(anchor, {
                                position: position ?? undefined,
                                overridePopoutGroup: gridReferenceGroup
                                    ? anchor
                                    : undefined,
                                overridePopoutGridview,
                                referenceGroup: gridReferenceGroup
                                    ? this.getPanel(gridReferenceGroup)
                                    : undefined,
                                popoutUrl: url,
                                skipActiveGroup: true,
                                behindMaximizedGroup: true,
                            })
                        );
                    } finally {
                        this._restoringPopouts--;
                    }
                },
                () => {
                    // The group was registered in _groups synchronously but the
                    // timer that would parent it into the popout window never
                    // ran. Dispose the orphan here so the next clear() doesn't
                    // trip over an unparented element. See issue #1304.
                    for (const orphan of members.length > 0
                        ? members
                        : [group]) {
                        if (
                            !this.isDisposed &&
                            this._groups.has(orphan.id) &&
                            orphan.element.parentElement === null
                        ) {
                            for (const panel of activeLast(orphan.panels)) {
                                this.removePanel(panel, {
                                    removeEmptyGroup: false,
                                });
                            }
                            orphan.dispose();
                            this._groups.delete(orphan.id);
                            this._onDidRemoveGroup.fire(orphan);
                        }
                    }
                }
            );
        });
    }

    /**
     * The group to open a restored popout window with: the first of `groups`
     * not removed while the window waited to open. Those removed are taken out
     * of the window's `gridview`, and with none left it is disposed.
     */
    private remainingPopoutGroup(
        groups: readonly DockviewGroupPanel[],
        gridview: Gridview | undefined
    ): DockviewGroupPanel | undefined {
        const remaining = groups.filter((group) => this.hasGroup(group));
        if (remaining.length === 0) {
            gridview?.dispose();
            return undefined;
        }
        for (const group of groups) {
            if (!this.hasGroup(group)) {
                gridview?.remove(group);
            }
        }
        return remaining[0];
    }

    /** Remove the hidden, empty group kept in the grid for a popout window
     *  that is not going to open. */
    private removeUnusedPlaceholder(groupId: string): void {
        const group = this.getPanel(groupId);
        if (group?.size === 0 && !group.api.isVisible) {
            this.removeGroup(group, { skipActive: true });
        }
    }

    clear(): void {
        this.mutation('clear', () => this._doClear());
    }

    private _doClear(): void {
        const groups = Array.from(this._groups.values()).map((_) => _.value);

        const hasActiveGroup = !!this.activeGroup;

        /**
         * Removing a grid group ends a maximise, which shows the groups
         * behind it with their active panels, so those are emptied first.
         */
        if (this.hasMaximizedGroup()) {
            for (const group of groups) {
                if (this.isMaximizedGroup(group)) {
                    continue;
                }
                for (const panel of activeLast(group.panels)) {
                    this.removePanel(panel, { removeEmptyGroup: false });
                }
            }
        }

        for (const group of groups) {
            if (!this.hasGroup(group)) {
                // gone with the popout that it held the place of
                continue;
            }
            if (this._edgeGroupService?.includes(group)) {
                // Edge groups are structural - only clear their panels, not the group itself
                for (const panel of activeLast(group.panels)) {
                    this.removePanel(panel, { removeEmptyGroup: false });
                }
                continue;
            }
            // remove the group will automatically remove the panels
            this.removeGroup(group, { skipActive: true });
        }

        // a listener of the removals can have added groups, which stay
        if (hasActiveGroup && !this.activePanel) {
            this.doSetGroupAndPanelActive(undefined);
        }
        if (this.gridview.length === 0) {
            this.gridview.clear();
        }
    }

    closeAllGroups(): void {
        // One transaction; the per-panel removals inside nest via the depth
        // counter, so consumers (undo, announcements) see a single mutation.
        this.mutation('remove', () => {
            const groups = Array.from(this._groups.values()).map(
                (_) => _.value
            );
            for (const group of groups) {
                // closing one group can remove another (e.g. a popout's
                // hidden reference group)
                if (!this._groups.has(group.id)) {
                    continue;
                }

                const keepLast =
                    this.options.noPanelsOverlay === 'emptyGroup' &&
                    this.isLastGridGroup(group);

                // closing the (zero) panels of an already-empty group would
                // remove the group itself, which `noPanelsOverlay` keeps
                if (keepLast && group.model.size === 0) {
                    continue;
                }

                group.model.closeAllPanels();

                // with `closeEmptyGroups: false` the panels' removal leaves
                // the group behind; closing all groups still removes it,
                // keeping the last one when `noPanelsOverlay` asks for it
                if (
                    !this.closeEmptyGroups &&
                    !keepLast &&
                    this._groups.has(group.id) &&
                    group.model.size === 0
                ) {
                    this.removeGroup(group, { skipActive: true });
                }
            }
        });
    }

    addPanel<T extends object = Parameters>(
        options: AddPanelOptions<T>
    ): DockviewPanel {
        if (
            options.floating &&
            !options.position &&
            this.options.disableFloatingGroups
        ) {
            console.warn(
                'dockview: addPanel ignores floating while disableFloatingGroups is set'
            );
            options = { ...options, floating: false };
        }
        this.validateAddPanelPlacement(options);
        return this.mutation('add', () => this._doAddPanel(options));
    }

    /** Throw, before anything changes, for a `position` whose tab group
     *  placement is invalid. A missing reference is left to `_doAddPanel`. */
    private validateAddPanelPlacement(
        options?: Pick<AddPanelOptions, 'position' | 'floating'>
    ): void {
        const position = options?.position;
        if (
            !position ||
            !(
                isPanelOptionsWithPanel(position) ||
                isPanelOptionsWithGroup(position)
            )
        ) {
            return;
        }
        const tabGroup = tabGroupOfTarget(resolvePanelPlacement(position));
        if (tabGroup === undefined) {
            return;
        }
        let referenceGroup: DockviewGroupPanel | undefined;
        if (isPanelOptionsWithPanel(position)) {
            const referencePanel =
                typeof position.referencePanel === 'string'
                    ? this.getGroupPanel(position.referencePanel)
                    : position.referencePanel;
            referenceGroup = referencePanel
                ? this.findGroup(referencePanel)
                : undefined;
        } else {
            referenceGroup =
                typeof position.referenceGroup === 'string'
                    ? this._groups.get(position.referenceGroup)?.value
                    : position.referenceGroup;
        }
        if (!referenceGroup) {
            return;
        }
        const target = toTarget(<Direction>position.direction || 'within');
        this.validateTabGroupPlacement(
            referenceGroup,
            !options?.floating &&
                (referenceGroup.api.location.type === 'edge' ||
                    target === 'center'),
            tabGroup
        );
    }

    /**
     * Add a panel from its `toJSON()` state, placed as `addPanel` places
     * one: the counterpart to `panel.toJSON()` for a single tab moving
     * between layouts or instances, as `addGroupFromJSON` is to
     * `serializeGroup`. Throws before changing anything if the panel id is
     * already in use.
     */
    addPanelFromJSON(
        state: GroupviewPanelState,
        options?: AddPanelFromJSONOptions
    ): DockviewPanel {
        if (!state.contentComponent) {
            throw new Error(
                `dockview: serialized panel ${state.id} has no contentComponent`
            );
        }

        this.validateAddPanelPlacement(options);

        return this.mutation('add', () => {
            const panel = this._doAddPanel({
                ...options,
                id: state.id,
                component: state.contentComponent,
                tabComponent: state.tabComponent,
                title: state.title,
                renderer: state.renderer,
                params: state.params,
                minimumWidth: state.minimumWidth,
                minimumHeight: state.minimumHeight,
                maximumWidth: state.maximumWidth,
                maximumHeight: state.maximumHeight,
            } as AddPanelOptions);

            // As on load, the stored flag is kept whether or not pinning is
            // on; it counts only while it is.
            if (state.pinned) {
                if (this.isPinningActive) {
                    this.setPanelPinned(panel, true);
                } else {
                    panel.setPinned(true);
                }
            }

            if (state.hidden) {
                this.setPanelHidden(panel, true);
            }

            return panel;
        });
    }

    private _doAddPanel<T extends object = Parameters>(
        options: AddPanelOptions<T>
    ): DockviewPanel {
        if (this.panels.some((_) => _.id === options.id)) {
            throw new Error(
                `dockview: panel with id ${options.id} already exists`
            );
        }

        let referenceGroup: DockviewGroupPanel | undefined;

        if (options.position && options.floating) {
            throw new Error(
                'dockview: you can only provide one of: position, floating as arguments to .addPanel(...)'
            );
        }

        const initial = {
            width: options.initialWidth,
            height: options.initialHeight,
        };

        let at: TabStripTarget | undefined;

        const shouldSkipSetActive = (group: DockviewGroupPanel) =>
            !!options.inactive && group.model.size > 0;

        const activate = (group: DockviewGroupPanel, added: DockviewPanel) => {
            // a listener of the add can have closed or moved the panel
            if (!options.inactive && group.model.containsPanel(added)) {
                this.doSetGroupAndPanelActive(group);
            }
        };

        if (options.position) {
            if (isPanelOptionsWithPanel(options.position)) {
                const referencePanel =
                    typeof options.position.referencePanel === 'string'
                        ? this.getGroupPanel(options.position.referencePanel)
                        : options.position.referencePanel;
                at = resolvePanelPlacement(options.position);

                if (!referencePanel) {
                    const referenceId =
                        typeof options.position.referencePanel === 'string'
                            ? options.position.referencePanel
                            : options.position.referencePanel?.id;
                    throw new Error(
                        `dockview: referencePanel '${referenceId}' does not exist`
                    );
                }

                referenceGroup = this.findGroup(referencePanel);
            } else if (isPanelOptionsWithGroup(options.position)) {
                referenceGroup =
                    typeof options.position.referenceGroup === 'string'
                        ? this._groups.get(options.position.referenceGroup)
                              ?.value
                        : options.position.referenceGroup;
                at = resolvePanelPlacement(options.position);

                if (!referenceGroup) {
                    const referenceId =
                        typeof options.position.referenceGroup === 'string'
                            ? options.position.referenceGroup
                            : options.position.referenceGroup?.id;
                    throw new Error(
                        `dockview: referenceGroup '${referenceId}' does not exist`
                    );
                }
            } else {
                const position = directionToPosition(
                    <Direction>options.position.direction
                );
                const { along, across } = splitEdgeSize(position, initial);
                const group = this.orthogonalize(position, undefined, along);

                const panel = this.createPanel(options, group);
                group.model.openPanel(panel, {
                    skipSetActive: shouldSkipSetActive(group),
                    skipSetGroupActive: options.inactive,
                    at,
                });

                activate(group, panel);

                // the add sized the group along its edge; only the other
                // dimension is left to apply
                group.api.setSize(across);

                return panel;
            }
        } else {
            referenceGroup = this.defaultGroup();
        }

        let panel: DockviewPanel;

        if (options.floating) {
            const group = this.createGroup();
            this._onDidAddGroup.fire(group);

            const floating =
                typeof options.floating === 'object' ? options.floating : {};
            this.addFloatingGroup(group, {
                ...floating,
                width: floating.width ?? initial.width,
                height: floating.height ?? initial.height,
                inDragMode: false,
                skipRemoveGroup: true,
                skipActiveGroup: true,
            });

            panel = this.createPanel(options, group);
            group.model.openPanel(panel, {
                skipSetActive: shouldSkipSetActive(group),
                skipSetGroupActive: options.inactive,
                at,
            });

            activate(group, panel);
        } else if (referenceGroup) {
            const target = toTarget(
                <Direction>options.position?.direction || 'within'
            );
            const isWithinGroup =
                referenceGroup.api.location.type === 'edge' ||
                target === 'center';

            if (isWithinGroup) {
                panel = this.createPanel(options, referenceGroup);
                referenceGroup.model.openPanel(panel, {
                    skipSetActive: shouldSkipSetActive(referenceGroup),
                    skipSetGroupActive: options.inactive,
                    at,
                });

                referenceGroup.api.setSize({
                    width: initial?.width,
                    height: initial?.height,
                });

                activate(referenceGroup, panel);
            } else {
                // A floating / popout reference splits its own window, the
                // same way an edge drop onto that group does.
                const referenceGridview =
                    this.getGridviewForGroup(referenceGroup);
                const location = getGridLocation(referenceGroup.element);
                const relativeLocation = getRelativeLocation(
                    referenceGridview.orientation,
                    location,
                    target
                );
                const group = this.createGroupAtLocation(
                    relativeLocation,
                    this.sizingForAdd(
                        this.orientationAtLocation(
                            relativeLocation,
                            referenceGridview
                        ) === Orientation.VERTICAL
                            ? initial?.height
                            : initial?.width,
                        location
                    ),
                    undefined,
                    referenceGridview
                );
                panel = this.createPanel(options, group);
                group.model.openPanel(panel, {
                    skipSetActive: shouldSkipSetActive(group),
                    skipSetGroupActive: options.inactive,
                    at,
                });

                activate(group, panel);
            }
        } else {
            const group = this.createGroupAtLocation(
                [0],
                this.sizingForAdd(
                    this.gridview.orientation === Orientation.VERTICAL
                        ? initial?.height
                        : initial?.width
                )
            );
            panel = this.createPanel(options, group);
            group.model.openPanel(panel, {
                skipSetActive: shouldSkipSetActive(group),
                skipSetGroupActive: options.inactive,
                at,
            });

            activate(group, panel);
        }

        return panel;
    }

    removePanel(
        panel: IDockviewPanel,
        options?: DockviewRemovePanelOptions & {
            skipDispose?: boolean;
            skipSetActiveGroup?: boolean;
        }
    ): void {
        this.mutation('remove', () =>
            this._doRemovePanel(panel, {
                removeEmptyGroup:
                    options?.removeEmptyGroup ?? this.closeEmptyGroups,
                skipDispose: options?.skipDispose,
                skipSetActiveGroup: options?.skipSetActiveGroup,
            })
        );
    }

    private _doRemovePanel(
        panel: IDockviewPanel,
        options: {
            removeEmptyGroup: boolean;
            skipDispose?: boolean;
            skipSetActiveGroup?: boolean;
        }
    ): void {
        const group = panel.group;

        if (!group) {
            throw new Error(
                `dockview: cannot remove panel ${panel.id}. it's missing a group.`
            );
        }

        group.model.removePanel(panel, {
            skipSetActiveGroup: options.skipSetActiveGroup,
        });

        if (!options.skipDispose) {
            panel.group.model.renderContainer.detatch(panel);
            panel.dispose();
        }

        if (
            group.size === 0 &&
            options.removeEmptyGroup &&
            this.hasGroup(group)
        ) {
            if (this.keepWhileRestoring(group)) {
                return;
            }
            this.removeGroup(group, { skipActive: options.skipSetActiveGroup });
        }
    }

    createWatermarkComponent(): IWatermarkRenderer {
        if (this.options.createWatermarkComponent) {
            return this.options.createWatermarkComponent();
        }
        return new Watermark();
    }

    addGroup(options?: AddGroupOptions): DockviewGroupPanel {
        return this.mutation('add', () => this._doAddGroup(options));
    }

    /**
     * Serialize one group and the state of every panel it holds. The result
     * is self-contained: `addGroupFromJSON` on any dockview instance rebuilds
     * the group from it, with the same tab order, active tab, panel titles,
     * parameters and renderers.
     */
    serializeGroup(group: DockviewGroupPanel): SerializedDockviewGroup {
        const panels: Record<string, GroupviewPanelState> = {};

        for (const panel of group.panels) {
            panels[panel.id] = panel.toJSON();
        }

        return { group: group.model.toJSON(), panels };
    }

    /**
     * Rebuild a group from `serializeGroup` output and add it to the live
     * layout at `options` (as for `addGroup`), without touching the rest of
     * the layout. This is the counterpart to `fromJSON`, which replaces the
     * whole layout, for moving one group between layouts or instances.
     *
     * With `direction: 'within'` and a reference group or panel, no group is
     * created: the serialized panels are merged into that group, in their
     * order, at `index` if given, and the serialized active panel becomes
     * the group's. The serialized group's own shape (id, locked, header,
     * tab groups) does not apply then. This is what a drop on a group's
     * centre or tab bar calls for, and the only form that works against a
     * floating or edge group, which has no grid neighbours.
     *
     * A panel id that is already live throws, as `addPanel` does, before
     * anything is changed. A group id that is already live is reassigned with
     * a warning, as `addGroup` does.
     */
    addGroupFromJSON(
        data: SerializedDockviewGroup,
        options?: AddGroupFromJSONOptions
    ): DockviewGroupPanel {
        this.validateSerializedGroup(data);
        return this.mutation('add', () =>
            this._doAddGroupFromJSON(data, options)
        );
    }

    /**
     * Refuse an envelope that cannot be applied cleanly, before any mutation
     * is opened, so a refused call leaves no trace in the layout or its
     * events.
     */
    private validateSerializedGroup(data: SerializedDockviewGroup): void {
        const state = data?.group;

        if (typeof state?.id !== 'string') {
            throw new TypeError('dockview: group id must be of type string');
        }

        if (!Array.isArray(state.views)) {
            throw new TypeError(
                `dockview: serialized group ${state.id} has no views`
            );
        }

        for (const id of state.views) {
            if (!data.panels?.[id]) {
                throw new Error(
                    `dockview: serialized group ${state.id} is missing panel state for ${id}`
                );
            }

            if (this.panels.some((panel) => panel.id === id)) {
                throw new Error(`dockview: panel with id ${id} already exists`);
            }
        }
    }

    private _doAddGroupFromJSON(
        data: SerializedDockviewGroup,
        options?: AddGroupFromJSONOptions
    ): DockviewGroupPanel {
        const {
            id,
            locked,
            hideHeader,
            headerPosition,
            constraints,
            activeView,
            tabGroups,
        } = data.group;

        // A reference with no direction means "within" it, as for
        // `addPanel`; an absolute `within` has nothing to be within and
        // falls through to appending the group.
        if (options && (options.direction ?? 'within') === 'within') {
            const target = this.resolveReferenceGroup(options);
            if (target) {
                return this.mergeGroupFromJSON(data, target, options);
            }
        }

        const groupOptions: GroupOptions = {
            id,
            locked: locked ?? false,
            hideHeader: !!hideHeader,
            headerPosition,
            constraints,
            initialWidth: options?.initialWidth,
            initialHeight: options?.initialHeight,
            // The group is empty until its panels are opened below; activate
            // it once it has something to activate.
            skipSetActive: true,
        };

        const group = this.addEmptyGroupAt(groupOptions, options);

        // On failure take the empty group out again so the layout is left
        // as it was found.
        let panels: IDockviewPanel[];

        try {
            panels = this.deserializePanels(data, group);
        } catch (err) {
            this.doRemoveGroup(group, { skipActive: true });
            throw err;
        }

        const othersRestoring = new Set(this._restoringGroups.keys());
        try {
            this.openRestoredPanels(group, panels, { activeView, tabGroups });
        } finally {
            this.settleRestoredGroups(othersRestoring);
        }

        if (!options?.skipSetActive && this.hasGroup(group)) {
            this.doSetGroupAndPanelActive(group);
        }

        return group;
    }

    /**
     * Add an empty group at the placement `options` names, or append it
     * when they name none.
     */
    private addEmptyGroupAt(
        groupOptions: GroupOptions,
        options?: AddGroupFromJSONOptions
    ): DockviewGroupPanel {
        const hasPlacement =
            options !== undefined &&
            (isGroupOptionsWithPanel(options) ||
                isGroupOptionsWithGroup(options) ||
                typeof options.direction === 'string');

        if (hasPlacement) {
            return this._doAddGroup({ ...options, ...groupOptions });
        }

        const group = this.createGroup(groupOptions);
        this.doAddGroup(group);
        return group;
    }

    /**
     * Create every panel of a serialized group in `group`, in tab order,
     * before any is opened, so a corrupt panel state fails before a single
     * add event has fired (the ordering `fromJSON` uses). On failure the
     * panels made so far are disposed and the error rethrown.
     */
    private deserializePanels(
        data: SerializedDockviewGroup,
        group: DockviewGroupPanel
    ): IDockviewPanel[] {
        const panels: IDockviewPanel[] = [];
        try {
            for (const child of data.group.views) {
                panels.push(
                    this._deserializer.fromJSON(data.panels[child], group)
                );
            }
        } catch (err) {
            for (const panel of panels) {
                this.discardPanel(panel);
            }
            throw err;
        }
        return panels;
    }

    /**
     * The group an `AddGroupOptions` placement names, or `undefined` for an
     * absolute placement. Throws for a reference that names nothing.
     */
    private resolveReferenceGroup(
        options: AddGroupFromJSONOptions
    ): DockviewGroupPanel | undefined {
        if (isGroupOptionsWithPanel(options)) {
            const referencePanelId =
                typeof options.referencePanel === 'string'
                    ? options.referencePanel
                    : options.referencePanel.id;
            const referencePanel = this.getGroupPanel(referencePanelId);
            if (!referencePanel) {
                throw new Error(
                    `dockview: reference panel ${referencePanelId} does not exist`
                );
            }
            return referencePanel.group;
        }
        if (isGroupOptionsWithGroup(options)) {
            const referenceId =
                typeof options.referenceGroup === 'string'
                    ? options.referenceGroup
                    : options.referenceGroup.id;
            const referenceGroup = this.getPanel(referenceId);
            if (!referenceGroup) {
                throw new Error(
                    `dockview: reference group ${referenceId} does not exist`
                );
            }
            return referenceGroup;
        }
        return undefined;
    }

    /**
     * The `direction: 'within'` form of `addGroupFromJSON`: the serialized
     * panels join `target` rather than a group of their own.
     */
    private mergeGroupFromJSON(
        data: SerializedDockviewGroup,
        target: DockviewGroupPanel,
        options: AddGroupFromJSONOptions
    ): DockviewGroupPanel {
        const { activeView } = data.group;
        const index = (options as { index?: number }).index;

        const panels = this.deserializePanels(data, target);

        let nextIndex = index;
        for (const panel of panels) {
            const landed = target.model.openPanel(panel, {
                index: nextIndex,
                skipSetActive: panel.id !== activeView,
                skipSetGroupActive: true,
            });
            nextIndex = landed + 1;
        }

        if (!options.skipSetActive) {
            this.doSetGroupAndPanelActive(target);
        }

        return target;
    }

    private _doAddGroup(options?: AddGroupOptions): DockviewGroupPanel {
        if (options) {
            let referenceGroup: DockviewGroupPanel | undefined;

            if (isGroupOptionsWithPanel(options)) {
                const referencePanel =
                    typeof options.referencePanel === 'string'
                        ? this.panels.find(
                              (panel) => panel.id === options.referencePanel
                          )
                        : options.referencePanel;

                const referencePanelId =
                    typeof options.referencePanel === 'string'
                        ? options.referencePanel
                        : options.referencePanel?.id;

                if (!referencePanel) {
                    throw new Error(
                        `dockview: reference panel ${referencePanelId} does not exist`
                    );
                }

                referenceGroup = this.findGroup(referencePanel);

                if (!referenceGroup) {
                    throw new Error(
                        `dockview: reference group for reference panel ${referencePanelId} does not exist`
                    );
                }
            } else if (isGroupOptionsWithGroup(options)) {
                referenceGroup =
                    typeof options.referenceGroup === 'string'
                        ? this._groups.get(options.referenceGroup)?.value
                        : options.referenceGroup;

                if (!referenceGroup) {
                    const referenceId =
                        typeof options.referenceGroup === 'string'
                            ? options.referenceGroup
                            : options.referenceGroup?.id;
                    throw new Error(
                        `dockview: reference group ${referenceId} does not exist`
                    );
                }
            } else {
                const position = directionToPosition(
                    <Direction>options.direction
                );
                const { along, across } = splitEdgeSize(position, {
                    width: options.initialWidth,
                    height: options.initialHeight,
                });
                const group = this.orthogonalize(position, options, along);
                if (!options.skipSetActive) {
                    this.doSetGroupAndPanelActive(group);
                }
                group.api.setSize(across);
                return group;
            }

            const target = toTarget(<Direction>options.direction || 'within');

            // An edge group is a structural slot with no grid neighbours.
            if (referenceGroup.api.location.type === 'edge') {
                throw new Error(
                    `dockview: cannot add a group relative to edge group ${referenceGroup.id}; edge groups cannot be split`
                );
            }

            // A floating / popout reference splits its own window; the new
            // group is created in, and tagged for, that gridview.
            const referenceGridview = this.getGridviewForGroup(referenceGroup);
            const location = getGridLocation(referenceGroup.element);
            const relativeLocation = getRelativeLocation(
                referenceGridview.orientation,
                location,
                target
            );

            const size =
                this.orientationAtLocation(
                    relativeLocation,
                    referenceGridview
                ) === Orientation.VERTICAL
                    ? options.initialHeight
                    : options.initialWidth;
            const group = this.createGroupAtLocation(
                relativeLocation,
                this.sizingForAdd(size, location),
                options,
                referenceGridview
            );
            if (!options.skipSetActive) {
                this.doSetGroupAndPanelActive(group);
            }
            return group;
        } else {
            const group = this.createGroup(options);

            this.doAddGroup(group);
            this.doSetGroupAndPanelActive(group);
            return group;
        }
    }

    removeGroup(
        group: DockviewGroupPanel,
        options?:
            | {
                  skipActive?: boolean;
                  skipDispose?: boolean;
                  skipPopoutAssociated?: boolean;
                  skipPopoutReturn?: boolean;
              }
            | undefined
    ): void {
        this.mutation('remove', () => this.doRemoveGroup(group, options));
    }

    /**
     * Detach a single group from the nested gridview of its floating / popout
     * window, keeping the window and its remaining members alive. A floating
     * window is then fitted to the groups left in it by
     * {@link fitFloatingWindow}, which picks its anchor and hides or shows
     * it; a popout window whose anchor left is anchored by another member.
     *
     * @returns `true` if the group was detached from a multi-member window;
     * `false` if `group` is not in a nested window, or is the window's only
     * member, in which case the caller is responsible for disposing the whole
     * window.
     */
    private detachFromNestedWindow(
        group: DockviewGroupPanel,
        sizing: Sizing | undefined
    ): boolean {
        const floating = this._floatingGroupService?.findByGroup(group);
        if (floating) {
            const members = this.nestedWindowMembers(group);
            if (members.length <= 1) {
                return false;
            }
            floating.gridview.remove(group, sizing);
            this.fitFloatingWindow(floating);
            return true;
        }

        const popout = this._popoutWindowService?.findByGroup(group);
        if (popout) {
            const members = this.nestedWindowMembers(group);
            if (members.length <= 1) {
                return false;
            }
            popout.gridview.remove(group, sizing);
            if (popout.popoutGroup === group) {
                // The anchor left; promote a remaining member and rebind the
                // window's anchor-relative state (focus routing) to it. The
                // popup service resolves per-member so needs no rebinding.
                popout.setAnchorGroup(members.find((m) => m !== group)!);
            }
            return true;
        }

        return false;
    }

    /**
     * The group for a panel added without a position. A listener of a group's
     * removal can add one while that group is still the active one.
     */
    private defaultGroup(): DockviewGroupPanel | undefined {
        const active = this.activeGroup;
        return active && !this.hasGroup(active)
            ? this._groups.values().next().value?.value
            : active;
    }

    /** Whether `item` is still in the layout. */
    private isInLayout(item: DockviewPanel | DockviewGroupPanel): boolean {
        return item instanceof DockviewPanel
            ? this.panels.includes(item)
            : this.hasGroup(item);
    }

    /** Whether `group` is still in the layout. */
    private hasGroup(group: DockviewGroupPanel): boolean {
        return this._groups.get(group.id)?.value === group;
    }

    /**
     * Dispose a group and forget it: remove it from `_groups` and fire the
     * removed event.
     */
    private disposeGroupRecord(group: DockviewGroupPanel): void {
        group.dispose();
        this._groups.delete(group.id);
        this._onDidRemoveGroup.fire(group);
    }

    /**
     * When `removed` was the active group, fall the active selection back to
     * the first remaining group (or clear it when none remain).
     */
    private activateFallbackGroupIfRemoved(
        removed: DockviewGroupPanel,
        skipActive?: boolean
    ): void {
        if (!skipActive && this._activeGroup === removed) {
            const groups = Array.from(this._groups.values());
            this.doSetGroupAndPanelActive(
                groups.length > 0 ? groups[0].value : undefined
            );
        }
    }

    protected override doRemoveGroup(
        group: DockviewGroupPanel,
        options?:
            | {
                  skipActive?: boolean;
                  skipDispose?: boolean;
                  skipPopoutAssociated?: boolean;
                  skipPopoutReturn?: boolean;
              }
            | undefined
    ): DockviewGroupPanel {
        // Edge groups are permanent structural elements - never remove them from the layout
        if (this._edgeGroupService?.includes(group)) {
            return group;
        }

        if (!options?.skipDispose) {
            for (const panel of activeLast(group.panels)) {
                this.removePanel(panel, {
                    removeEmptyGroup: false,
                    skipDispose: options?.skipDispose ?? false,
                });
            }
            if (!this.hasGroup(group)) {
                // a listener of the removals has removed it
                return group;
            }
            if (group.size > 0) {
                // a listener of the removals has put a panel in it
                if (!this._isClearingForLoad) {
                    return group;
                }
                // the layout being loaded can have a group of this id
                this.moveOutOfWay(group);
            }
        }

        const activePanel = this.activePanel;

        if (group.api.location.type === 'floating') {
            const floatingGroup =
                this._floatingGroupService?.findByGroup(group);

            if (!floatingGroup) {
                throw new Error('dockview: failed to find floating group');
            }

            if (this.detachFromNestedWindow(group, this.sizingForRemove())) {
                // The floating window hosts other groups and stays alive, so
                // finalize just this group.
                if (options?.skipDispose) {
                    // Relocation: reset location so the destination root can
                    // re-tag it.
                    group.model.location = { type: 'grid' };
                } else {
                    this.disposeGroupRecord(group);
                }

                this.activateFallbackGroupIfRemoved(group, options?.skipActive);
                return group;
            }

            // Last group leaving, so dispose the whole floating window.
            if (!options?.skipDispose) {
                this.disposeGroupRecord(group);
            }

            // floatingGroup.dispose() removes itself from the service array
            floatingGroup.dispose();

            this.activateFallbackGroupIfRemoved(group, options?.skipActive);
            return group;
        }

        if (group.api.location.type === 'popout') {
            const selectedGroup = this._popoutWindowService?.findByGroup(group);

            if (!selectedGroup) {
                throw new Error('dockview: failed to find popout group');
            }

            if (this.detachFromNestedWindow(group, this.sizingForRemove())) {
                // The popout window hosts other groups and stays alive, so
                // finalize just this group.
                if (options?.skipDispose) {
                    // Relocation: reset location so the destination root can
                    // re-tag it.
                    group.model.location = { type: 'grid' };
                } else {
                    this.disposeGroupRecord(group);
                }

                this.activateFallbackGroupIfRemoved(group, options?.skipActive);
                return group;
            }

            // Last group leaving, so tear the whole popout window down.
            if (!options?.skipDispose) {
                if (!options?.skipPopoutAssociated) {
                    const refGroup = selectedGroup.referenceGroup
                        ? this.getPanel(selectedGroup.referenceGroup)
                        : undefined;
                    if (
                        refGroup?.panels.length === 0 &&
                        (this.closeEmptyGroups || !refGroup.api.isVisible)
                    ) {
                        this.removeGroup(refGroup);
                        if (!this.hasGroup(group) || group.size > 0) {
                            // as above, a listener of that removal
                            return group;
                        }
                    }
                }

                selectedGroup.popoutGroup.dispose();

                this._groups.delete(group.id);
                this._onDidRemoveGroup.fire(group);
            }

            this._popoutWindowService?.remove(selectedGroup);

            const removedGroup = selectedGroup.disposable.dispose();

            if (!options?.skipPopoutReturn && removedGroup) {
                this.doAddGroup(removedGroup, [0]);
                this.doSetGroupAndPanelActive(removedGroup);
            }

            this.activateFallbackGroupIfRemoved(group, options?.skipActive);
            return selectedGroup.popoutGroup;
        }

        // A `grid`-location group whose element isn't actually in the gridview
        // is an orphan, e.g. a popout-destined group created during fromJSON
        // whose window hasn't opened yet, swept up by clear()/a re-entrant
        // fromJSON. `gridview.remove()` would throw "Invalid grid element", so
        // dispose it directly.
        if (!this.gridview.element.contains(group.element)) {
            if (!options?.skipDispose) {
                const item = this._groups.get(group.id);
                item?.disposable.dispose();
                this.disposeGroupRecord(group);
                // which otherwise goes by the grid's own events
                this._watermarkService?.update();
            }

            this.activateFallbackGroupIfRemoved(group, options?.skipActive);

            return group;
        }

        const re = super.doRemoveGroup(group, {
            ...options,
            sizing: this.sizingForRemove(),
        });

        if (!options?.skipActive) {
            if (this.activePanel !== activePanel) {
                this.fireActivePanelChange(this.activePanel);
            }
        }

        return re;
    }

    private _moving = false;
    private _updatePositionsFrameId: number | undefined;

    /**
     * Repositions every panel overlay on the next frame. A later call restarts
     * the wait, so this runs after the frames each operation queued for its own
     * panels and measures them again, once those have been laid out.
     */
    private debouncedUpdateAllPositions(): void {
        this.cancelUpdateAllPositions();
        if (this.isDisposed) {
            return;
        }
        this._updatePositionsFrameId = requestAnimationFrame(() => {
            this._updatePositionsFrameId = undefined;

            this.overlayRenderContainer.updateAllPositions();

            // Popout windows have their own render containers; reposition those
            // too so panels moved/split within a popout are laid out (the main
            // container only covers grid + floating, which share it).
            for (const entry of this._popoutWindowService?.entries ?? []) {
                entry.overlayRenderContainer.updateAllPositions();
            }
        });
    }

    private cancelUpdateAllPositions(): void {
        if (this._updatePositionsFrameId !== undefined) {
            cancelAnimationFrame(this._updatePositionsFrameId);
            this._updatePositionsFrameId = undefined;
        }
    }

    movingLock<T>(func: () => T): T {
        const isMoving = this._moving;

        try {
            this._moving = true;
            return func();
        } finally {
            this._moving = isMoving;
        }
    }

    /**
     * Bracket a structural mutation with `onWillMutateLayout` /
     * `onDidMutateLayout`. Re-entrant: nested calls (a compound operation such
     * as a drag that relocates a panel) join the outermost transaction, so the
     * events fire exactly once around the whole operation. `kind` reflects the
     * outermost mutation.
     */
    mutation<T>(kind: DockviewLayoutMutationKind, func: () => T): T {
        const close = this.openMutation(kind);
        this._syncMutationDepth++;
        try {
            return this.removingPopouts(func);
        } finally {
            this._syncMutationDepth--;
            try {
                // an async popout can hold the transaction open past this point
                if (this._syncMutationDepth === 0) {
                    this.releaseDisposedActiveGroup();
                }
            } finally {
                close();
            }
        }
    }

    /**
     * Report the popout windows that `func` takes away once it is done, unless
     * it does so itself as soon as their panels are placed.
     */
    private removingPopouts<T>(func: () => T): T {
        this._popoutRemovalDepth++;
        try {
            return func();
        } finally {
            this._popoutRemovalDepth--;
            if (this._popoutRemovalDepth === 0) {
                this.reportRemovedPopouts();
            }
        }
    }

    /** Clear the layout for the one being loaded, which can have the same ids. */
    private clearForLoad(): void {
        this._isClearingForLoad = true;
        try {
            this.clear();
        } finally {
            this._isClearingForLoad = false;
        }
        this.reportAllPopouts();
    }

    /** Move the panels of `group` to a new one, which the load then removes. */
    private moveOutOfWay(group: DockviewGroupPanel): void {
        const to = this.createGroupAtLocation([0], undefined, {
            // the next id can be one in the layout being loaded
            id: `replaced-${group.id}`,
        });
        this.movingLock(() => moveGroupWithoutDestroying({ from: group, to }));
    }

    /** Report every window that has opened or gone, without waiting. */
    private reportAllPopouts(): void {
        try {
            this._reportOpenedPopout?.();
        } finally {
            this._heldPopouts.clear();
            this.reportRemovedPopouts();
        }
    }

    /** Report the window of `only`, or all of them, but for those held. */
    private reportRemovedPopouts(only?: DockviewGroupPanel): void {
        const errors: unknown[] = [];
        const events = this._removedPopouts.filter(
            ({ group }) =>
                (!only || group === only) && !this._heldPopouts.has(group)
        );
        // those that a listener removes are reported on their own
        this._removedPopouts = this._removedPopouts.filter(
            (event) => !events.includes(event)
        );
        for (const event of events) {
            if (this.isDisposed) {
                break;
            }
            try {
                this._onDidRemovePopoutGroup.fire(event);
            } catch (error) {
                // must not stop the others from being reported
                errors.push(error);
            }
        }
        if (errors.length > 0) {
            throw errors[0];
        }
    }

    /**
     * `mutation()` for an operation whose work continues after the synchronous
     * call returns. The transaction stays open until the returned promise
     * settles, so everything the operation does - the group it adds, the panels
     * it relocates - lands inside the bracket, matching the synchronous
     * move / float paths.
     */
    private async mutationAsync<T>(
        kind: DockviewLayoutMutationKind,
        func: () => Promise<T>
    ): Promise<T> {
        const close = this.openMutation(kind);
        try {
            // awaited rather than returned so `close()` runs when the work
            // settles, not when the promise is handed back
            return await func();
        } finally {
            close();
        }
    }

    /**
     * Open a transaction and return the function that closes it. Shared by the
     * synchronous and asynchronous brackets; the returned function must be
     * called exactly once.
     *
     * Asynchronous transactions can *overlap* rather than nest (two
     * `addPopoutGroup` calls in flight at once, or a restore staggering
     * several). They report as one, which ends once the last of them has done
     * its structural work and has the kind of the first.
     */
    private openMutation(kind: DockviewLayoutMutationKind): () => void {
        return this._transaction.begin({ kind, origin: this._origin });
    }

    /** Run `run` once no mutation is running, in order; now if none is. */
    afterMutation(run: () => void): void {
        this._transaction.afterCommit(run);
    }

    /**
     * Removes an emptied auto-reveal edge group once the transaction that
     * emptied it is done. Disposing it here, inside the dispatch of its own
     * `onDidRemovePanel`, would corrupt that emitter.
     */
    private scheduleEdgeTeardown(
        group: DockviewGroupPanel,
        position: EdgeGroupPosition
    ): void {
        const tearDown = (): void => {
            // the same transaction can have filled or removed it since
            if (
                group.model.isEmpty &&
                this._edgeGroupService?.includes(group)
            ) {
                this.removeEdgeGroup(position);
            }
        };
        if (this._transaction.isOpen) {
            // part of the change that emptied it, so of its undo step
            this._transaction.beforeCommit(group, tearDown);
        } else {
            queueMicrotask(tearDown);
        }
    }

    /**
     * Has the edge groups make room for what the groups in the grid need. A
     * transaction does this once, as it closes.
     */
    private settleEdgeGroups(): void {
        if (!this._transaction.isOpen && !this.isDisposed) {
            this._shellManager?.settle();
        }
    }

    /** Covers removals with `skipActive` that disposed the active group. */
    private releaseDisposedActiveGroup(): void {
        if (!this.isDisposed && this._activeGroup?.model.isDisposed) {
            this.activateFallbackGroupIfRemoved(this._activeGroup);
        }
    }

    /**
     * Coalesce a panel's `onDidLocationChange` to the end of the enclosing
     * transaction, or fire it immediately when no transaction is in flight.
     *
     * Relocating a panel touches its location twice: once as it is reparented
     * into the destination group - which, when that group has just been created
     * for a floating or popout window, has not been told where it lives yet -
     * and once as the group is tagged with its final location. Reporting each
     * signal as it happens therefore leaks an intermediate `grid` location the
     * panel was never in, at a moment when it belongs to neither group's panel
     * list and so is missing from `api.panels`.
     *
     * Deferring collapses those signals into a single event carrying the
     * settled location. Note the signals are deliberately *not* compared
     * against the panel's previous location: a panel can move between two
     * floating windows without its location type changing, and this event is
     * the only signal `OverlayRenderContainer` has to re-resolve the panel's
     * z-index against its new host window.
     *
     * A listener that changes the layout does so as part of the transaction,
     * as one that hears any other event of it does.
     */
    deferLocationChange(key: object, fire: () => void): void {
        this._transaction.beforeCommit(key, fire);
    }

    /**
     * The origin of the operation currently in progress (`'user'` by default).
     * Read inside a `mutation()` or active-panel change to learn whether the
     * change was driven by application code (via the {@link DockviewApi}) or a
     * user gesture.
     */
    currentOrigin(): DockviewOrigin {
        return this._origin;
    }

    /**
     * Run `func` with the operation origin set to `origin`, restoring the
     * previous value afterwards. Used by the DockviewApi boundary to tag
     * programmatic operations as `'api'`, and by user-gesture handlers to tag
     * `'user'`. Only the outermost caller sets the origin; a nested call (or a
     * call made while a mutation is already in flight) keeps whatever the
     * enclosing operation established, so the trigger always wins.
     */
    withOrigin<T>(origin: DockviewOrigin, func: () => T): T {
        if (this._originDepth > 0 || this._transaction.isOpen) {
            return func();
        }
        const previous = this._origin;
        this._origin = origin;
        this._originDepth++;
        try {
            return func();
        } finally {
            this._originDepth--;
            this._origin = previous;
        }
    }

    /**
     * Fire `onDidActivePanelChange` with the panel and the current operation
     * {@link DockviewOrigin}. Callers keep their own dedupe guards.
     */
    private fireActivePanelChange(panel: IDockviewPanel | undefined): void {
        this._onDidActivePanelChange.fire({ panel, origin: this._origin });
    }

    /**
     * Announce that `panel` has finished relocating. Must be called once the
     * move has settled: `to` is read from the panel's current group, so an
     * early call would report the source group as the destination. A staging
     * group of `fromJSON` is not part of the layout, so a move into one is not
     * announced.
     */
    private fireDidMovePanel(
        panel: IDockviewPanel | undefined,
        from: DockviewGroupPanel
    ): void {
        if (!panel || !this.hasGroup(panel.group)) {
            // a listener has closed it
            return;
        }
        this._onDidMovePanel.fire({
            panel,
            from,
            to: panel.group,
            at: panel.group.model.tabStripTargetOf(panel.id),
        });
    }

    moveGroupOrPanel(options: MoveGroupOrPanelOptions): void {
        const tabGroup = tabGroupOfTarget(options.to.at);
        if (tabGroup !== undefined) {
            this.validateTabGroupPlacement(
                options.to.group,
                !options.to.position || options.to.position === 'center',
                tabGroup
            );
        }
        const { group, position } = options.to;
        const isOwnPlace =
            options.from.groupId === group.id &&
            !options.from.panelId &&
            !options.from.tabGroupId;
        if (!isOwnPlace) {
            this.validateSplit(group, position);
        }
        this.mutation('move', () => this._doMoveGroupOrPanel(options));
    }

    /**
     * Throw, before a group is made for it, if what is to move is gone: a
     * drag can outlast what it drags.
     */
    private validateMoveSource(from: DockviewMoveSource): void {
        const { groupId, panelId, tabGroupId } = from;
        const group = this.getPanel(groupId);
        if (!group) {
            throw new Error(`dockview: Failed to find group id ${groupId}`);
        }
        if (panelId && !group.panels.some(({ id }) => id === panelId)) {
            throw new Error(`dockview: No panel with id ${panelId}`);
        }
        if (tabGroupId) {
            this.validateTabGroup(group, tabGroupId);
        }
    }

    /** Throw if `group` has no such tab group. */
    private validateTabGroup(
        group: DockviewGroupPanel,
        tabGroupId: string
    ): void {
        if (!group.model.getTabGroups().some(({ id }) => id === tabGroupId)) {
            throw new Error(
                `dockview: tab group ${tabGroupId} does not exist in group ${group.id}`
            );
        }
    }

    /** Throw, before anything changes, if `group` can't be split. */
    private validateSplit(
        group: DockviewGroupPanel,
        position: Position | undefined
    ): void {
        if (
            position &&
            position !== 'center' &&
            group.api.location.type === 'edge'
        ) {
            throw new Error(
                `dockview: cannot move to the ${position} of edge group ${group.id}; edge groups cannot be split`
            );
        }
    }

    /** Throw, before anything changes, if `tabGroup` can't take the panel. */
    private validateTabGroupPlacement(
        group: DockviewGroupPanel,
        isWithinGroup: boolean,
        tabGroup: ITabGroup | string
    ): void {
        const tabGroupId =
            typeof tabGroup === 'string' ? tabGroup : tabGroup.id;
        if (!isWithinGroup) {
            throw new Error(
                'dockview: a tab group can only be given when placing a panel within a group'
            );
        }
        this.validateTabGroup(group, tabGroupId);
    }

    /**
     * Open a panel taken from another group. The group is made active inside
     * `openPanel`, once the panel is its active panel, so a panel that stays
     * active does not report inactive in between. The moving lock holds back
     * the active group event, so it is fired here.
     */
    private openMovedPanel(
        group: DockviewGroupPanel,
        panel: IDockviewPanel,
        options: {
            at?: TabStripTarget;
            skipSetActive?: boolean;
            skipSetGroupActive?: boolean;
        }
    ): void {
        const previousActiveGroup = this.activeGroup;
        // an outer moving lock (a layout restore) holds the event back too
        const wasMoving = this._moving;
        this.movingLock(() => group.model.openPanel(panel, options));
        if (!wasMoving && this.activeGroup !== previousActiveGroup) {
            this._onDidActiveGroupChange.fire(this.activeGroup);
        }
    }

    /**
     * Show a panel that moved along with the group it is alone in. Like a
     * panel moved into a new group it is always shown, so it doesn't stay in
     * a collapsed tab group.
     */
    private showMovedPanel(group: DockviewGroupPanel, panelId: string): void {
        const panel = group.panels.find(({ id }) => id === panelId);
        if (panel && group.activePanel !== panel) {
            group.model.openPanel(panel, { skipSetGroupActive: true });
        }
    }

    /** Whether the active group has panels. It may show none of them, when all
     *  are in collapsed tab groups. */
    private isActiveGroupFilled(): boolean {
        return !!this.activeGroup && this.activeGroup.size > 0;
    }

    /**
     * Make `group`, where a move landed, active. With `skipSetActive` that is
     * done only when the move emptied the group that was active.
     */
    private activateMoveTarget(
        group: DockviewGroupPanel,
        wasActive: boolean,
        skipSetActive: boolean | undefined
    ): void {
        if (!skipSetActive) {
            this.doSetGroupAndPanelActive(group);
            return;
        }
        if (this._moving) {
            // part of a layout load, which sets what is active when it ends
            return;
        }
        if (wasActive && !this.isActiveGroupFilled()) {
            this.doSetGroupAndPanelActive(group);
        } else {
            // reports a neighbour that took over from the moved panel
            this.doSetGroupActive(this.activeGroup);
        }
    }

    /** Move a panel into `options.to.group`, optionally into one of its tab
     *  groups. */
    private movePanelIntoGroup(
        options: MoveGroupOrPanelOptions,
        sourceGroup: DockviewGroupPanel,
        sourceItemId: string
    ): void {
        const at = resolvePanelPlacement(options.to);
        const wasActive = this.isActiveGroupFilled();

        if (sourceGroup === options.to.group) {
            // A reorder within the group: the panel stays put, only its place
            // in the tab strip changes.
            const panel = sourceGroup.panels.find((p) => p.id === sourceItemId);
            if (!panel) {
                throw new Error(`dockview: No panel with id ${sourceItemId}`);
            }
            this.movingLock(() =>
                sourceGroup.model.movePanel(panel, {
                    at,
                    skipSetActive: options.skipSetActive,
                })
            );
            if (!options.skipSetActive) {
                this.doSetGroupAndPanelActive(sourceGroup);
            }
            this.fireDidMovePanel(panel, sourceGroup);
            return;
        }

        const removedPanel: IDockviewPanel | undefined = this.movingLock(() =>
            sourceGroup.model.removePanel(sourceItemId, {
                skipSetActive: false,
                skipSetActiveGroup: true,
            })
        );

        if (!removedPanel) {
            throw new Error(`dockview: No panel with id ${sourceItemId}`);
        }

        let destinationGroup = options.to.group;
        if (!this.keepEmptyGroups(options) && sourceGroup.model.size === 0) {
            // remove the group and do not set a new group as active
            destinationGroup = this.removeEmptiedGroup(
                sourceGroup,
                destinationGroup
            );
        }

        // Check if destination group is empty - if so, force render the component
        const isDestinationGroupEmpty = destinationGroup.model.size === 0;

        this.openMovedPanel(destinationGroup, removedPanel, {
            at,
            skipSetActive:
                (options.skipSetActive ?? false) && !isDestinationGroupEmpty,
            skipSetGroupActive: options.skipSetActive ?? false,
        });
        this.activateMoveTarget(
            destinationGroup,
            wasActive,
            options.skipSetActive
        );

        this.fireDidMovePanel(removedPanel, sourceGroup);
    }

    private _doMoveGroupOrPanel(options: MoveGroupOrPanelOptions): void {
        const destinationGroup = options.to.group;
        const sourceGroupId = options.from.groupId;
        const sourceItemId = options.from.panelId;
        const destinationTarget = options.to.position;
        const destinationIndex =
            options.to.index ?? flatIndexOfTarget(options.to.at);

        const sourceGroup = sourceGroupId
            ? this._groups.get(sourceGroupId)?.value
            : undefined;

        if (!sourceGroup) {
            throw new Error(
                `dockview: Failed to find group id ${sourceGroupId}`
            );
        }

        if (sourceItemId === undefined) {
            if (options.from.tabGroupId) {
                /**
                 * Moving a tab group (subset of panels) into another group
                 */
                this.moveTabGroupToGroup({
                    sourceGroup,
                    tabGroupId: options.from.tabGroupId,
                    destinationGroup,
                    destinationTarget,
                    destinationIndex,
                    skipSetActive: options.skipSetActive,
                    keepEmptyGroups: options.keepEmptyGroups,
                });
            } else {
                /**
                 * Moving an entire group into another group
                 */
                this.moveGroup({
                    from: { group: sourceGroup },
                    to: {
                        group: destinationGroup,
                        position: destinationTarget,
                    },
                    skipSetActive: options.skipSetActive,
                });
            }
            return;
        }

        if (!destinationTarget || destinationTarget === 'center') {
            this.movePanelIntoGroup(options, sourceGroup, sourceItemId);
        } else {
            /**
             * Dropping a panel to the extremities of a group which will place that panel
             * into an adjacent group
             */

            // The destination group may live in the main grid or in a floating
            // window's nested gridview, so resolve which root we are dropping
            // into so locations/orientation are computed against it.
            const destinationGridview =
                this.getGridviewForGroup(destinationGroup);
            const wasActive = this.isActiveGroupFilled();

            const referenceLocation = getGridLocation(destinationGroup.element);
            const targetLocation = getRelativeLocation(
                destinationGridview.orientation,
                referenceLocation,
                destinationTarget
            );

            if (sourceGroup.size < 2 && !this.keepEmptyGroups(options)) {
                /**
                 * If we are moving from a group which only has one panel left we will consider
                 * moving the group itself rather than moving the panel into a newly created group.
                 * When empty groups are kept the group must stay where it is, so the panel is
                 * moved into a newly created group like any other panel.
                 */

                if (sourceGroup === destinationGroup) {
                    // A lone panel cannot split its own group: removing the
                    // group would leave nothing to re-attach to, so no-op.
                    return;
                }

                const [targetParentLocation, to] = tail(targetLocation);

                if (
                    sourceGroup.api.location.type === 'grid' &&
                    destinationGridview === this.gridview
                ) {
                    const sourceLocation = getGridLocation(sourceGroup.element);
                    const [sourceParentLocation, from] = tail(sourceLocation);

                    // Under 'distribute' a sibling reorder re-shares the
                    // branch like any other drop, so skip the size-preserving
                    // moveView unless the drop is on the group's own edge.
                    if (
                        (this.options.dropSizing !== 'distribute' ||
                            sourceGroup === destinationGroup) &&
                        sequenceEquals(
                            sourceParentLocation,
                            targetParentLocation
                        )
                    ) {
                        // special case when 'swapping' two views within same grid location
                        // if a group has one tab - we are essentially moving the 'group'
                        // which is equivalent to swapping two views in this case
                        this.gridview.moveView(sourceParentLocation, from, to);
                        this.showMovedPanel(sourceGroup, sourceItemId);

                        this.fireDidMovePanel(
                            this.getGroupPanel(sourceItemId),
                            sourceGroup
                        );

                        return;
                    }
                }

                if (
                    sourceGroup.api.location.type === 'popout' &&
                    this.nestedWindowMembers(sourceGroup).length <= 1
                ) {
                    /**
                     * the source group is the only group in a popout window and
                     * has a single panel
                     *
                     * 1. remove the panel from the group without triggering any events
                     * 2. remove the popout group; this may cascade-remove the empty
                     *    reference group it left behind in the main grid (see
                     *    doRemoveGroup for popout groups), which can shift grid indices.
                     *    A reference group that is the target goes last instead
                     * 3. recompute the target location now that the grid is stable
                     * 4. create a new group at the recomputed location and add that panel
                     *
                     * Multi-group popout windows fall through to the generic
                     * detach-and-re-add path so the window stays alive.
                     */

                    const popoutGroup =
                        this._popoutWindowService?.findByGroup(sourceGroup);
                    if (!popoutGroup) {
                        return;
                    }

                    const removedPanel: IDockviewPanel | undefined =
                        this.movingLock(() =>
                            popoutGroup.popoutGroup.model.removePanel(
                                popoutGroup.popoutGroup.panels[0],
                                {
                                    skipSetActive: true,
                                    skipSetActiveGroup: true,
                                }
                            )
                        );

                    const isTargetPlaceholder = this.isPlaceholderOf(
                        destinationGroup,
                        sourceGroup
                    );
                    this.doRemoveGroup(sourceGroup, {
                        skipActive: true,
                        skipPopoutAssociated: isTargetPlaceholder,
                    });

                    // a listener can have removed the target
                    const newGroup = this.hasGroup(destinationGroup)
                        ? this.createGroupBeside(
                              destinationGroup,
                              destinationTarget
                          )
                        : this.createGroupAtLocation([0]);
                    this.openMovedPanel(newGroup, removedPanel, {
                        skipSetGroupActive: options.skipSetActive,
                    });
                    if (isTargetPlaceholder) {
                        this.doRemoveGroup(destinationGroup, {
                            skipActive: true,
                        });
                    }
                    this.activateMoveTarget(
                        newGroup,
                        wasActive,
                        options.skipSetActive
                    );

                    this.fireDidMovePanel(
                        this.getGroupPanel(sourceItemId),
                        sourceGroup
                    );
                    return;
                }

                if (sourceGroup.api.location.type === 'edge') {
                    /**
                     * Edge groups are permanent structural elements; never move the
                     * group itself. Instead extract the panel and create a new grid group,
                     * leaving the edge slot intact (same behaviour as the size >= 2 path).
                     */
                    const removedPanel: IDockviewPanel | undefined =
                        this.movingLock(() =>
                            sourceGroup.model.removePanel(sourceItemId, {
                                skipSetActive: false,
                                skipSetActiveGroup: true,
                            })
                        );

                    if (!removedPanel) {
                        throw new Error(
                            `dockview: No panel with id ${sourceItemId}`
                        );
                    }

                    const newGroup = this.createGroupAtLocation(
                        targetLocation,
                        this.sizingForDrop(referenceLocation),
                        undefined,
                        destinationGridview
                    );
                    this.openMovedPanel(newGroup, removedPanel, {
                        skipSetGroupActive: options.skipSetActive,
                    });
                    this.activateMoveTarget(
                        newGroup,
                        wasActive,
                        options.skipSetActive
                    );

                    this.fireDidMovePanel(removedPanel, sourceGroup);
                    return;
                }

                // source group will become empty so delete the group
                const targetGroup = this.movingLock(() =>
                    this.doRemoveGroup(sourceGroup, {
                        skipActive: true,
                        skipDispose: true,
                    })
                );

                // after deleting the group we need to re-evaulate the ref location
                const updatedReferenceLocation = getGridLocation(
                    destinationGroup.element
                );

                const location = getRelativeLocation(
                    destinationGridview.orientation,
                    updatedReferenceLocation,
                    destinationTarget
                );
                this.movingLock(() =>
                    this.doAddGroup(
                        targetGroup,
                        location,
                        this.sizingForDrop(updatedReferenceLocation),
                        destinationGridview
                    )
                );
                this.setGroupLocationForRoot(targetGroup, destinationGridview);
                this.showMovedPanel(targetGroup, sourceItemId);
                this.activateMoveTarget(
                    targetGroup,
                    wasActive,
                    options.skipSetActive
                );

                this.fireDidMovePanel(
                    this.getGroupPanel(sourceItemId),
                    sourceGroup
                );
            } else {
                /**
                 * The group we are removing from has many panels, we need to remove the panels we are moving,
                 * create a new group, add the panels to that new group and add the new group in an appropiate position
                 */
                const removedPanel: IDockviewPanel | undefined =
                    this.movingLock(() =>
                        sourceGroup.model.removePanel(sourceItemId, {
                            skipSetActive: false,
                            skipSetActiveGroup: true,
                        })
                    );

                if (!removedPanel) {
                    throw new Error(
                        `dockview: No panel with id ${sourceItemId}`
                    );
                }

                const dropLocation = getRelativeLocation(
                    destinationGridview.orientation,
                    referenceLocation,
                    destinationTarget
                );

                const group = this.createGroupAtLocation(
                    dropLocation,
                    this.sizingForDrop(referenceLocation),
                    undefined,
                    destinationGridview
                );
                this.openMovedPanel(group, removedPanel, {
                    skipSetGroupActive: options.skipSetActive,
                });
                this.activateMoveTarget(
                    group,
                    wasActive,
                    options.skipSetActive
                );

                this.fireDidMovePanel(removedPanel, sourceGroup);
            }
        }
    }

    private moveTabGroupToGroup(options: {
        sourceGroup: DockviewGroupPanel;
        tabGroupId: string;
        destinationGroup: DockviewGroupPanel;
        destinationTarget: Position;
        destinationIndex?: number;
        skipSetActive?: boolean;
        keepEmptyGroups?: boolean;
    }): void {
        const {
            sourceGroup,
            tabGroupId,
            destinationGroup,
            destinationTarget,
            destinationIndex,
        } = options;

        const tabGroup = sourceGroup.model
            .getTabGroups()
            .find((tg) => tg.id === tabGroupId);
        if (!tabGroup || tabGroup.panelIds.length === 0) {
            return;
        }

        // Snapshot tab group metadata before removing panels
        const label = tabGroup.label;
        const color = tabGroup.color;
        const collapsed = tabGroup.collapsed;
        const componentParams = tabGroup.componentParams;
        const panelIds = [...tabGroup.panelIds];

        // Capture the destination's grid location BEFORE potentially
        // removing the source group, in case source === destination and
        // the source becomes empty after panel removal.
        const referenceLocation =
            destinationTarget && destinationTarget !== 'center'
                ? getGridLocation(destinationGroup.element)
                : undefined;

        const wasActive = this.isActiveGroupFilled();

        // Remove panels from the source group, the active one last so no
        // other member is shown on the way out.
        const removedPanels = panelIds
            .map((pid) => sourceGroup.panels.find((p) => p.id === pid))
            .filter((p): p is IDockviewPanel => p !== undefined);
        this.movingLock(() => {
            for (const panel of activeLast(removedPanels)) {
                sourceGroup.model.removePanel(panel, {
                    skipSetActive: false,
                    skipSetActiveGroup: true,
                });
            }
        });

        if (removedPanels.length === 0) {
            return;
        }

        const addPanelsToGroup = (targetGroup: DockviewGroupPanel) => {
            this.movingLock(() => {
                let index = destinationIndex;
                for (const panel of removedPanels) {
                    const landed = targetGroup.model.openPanel(panel, {
                        index,
                        skipSetActive: true,
                        skipSetGroupActive: true,
                    });
                    index = landed + 1;
                }
            });

            // Recreate the tab group in the destination, under its own id
            // unless the destination already has a tab group with it
            const idTaken = targetGroup.model
                .getTabGroups()
                .some((tg) => tg.id === tabGroupId);
            const newTabGroup = targetGroup.model.createTabGroup({
                id: idTaken ? undefined : tabGroupId,
                label,
                color,
                collapsed,
                componentParams,
            });
            for (const panel of removedPanels) {
                targetGroup.model.addPanelToTabGroup(newTabGroup.id, panel.id);
            }

            this.activateMoveTarget(
                targetGroup,
                wasActive,
                options.skipSetActive
            );

            for (const panel of removedPanels) {
                this.fireDidMovePanel(panel, sourceGroup);
            }
        };

        let targetGroup: DockviewGroupPanel;
        if (
            !destinationTarget ||
            destinationTarget === 'center' ||
            !referenceLocation
        ) {
            targetGroup = destinationGroup;
        } else {
            // referenceLocation is relative to the gridview that owns the
            // destination (main, floating or popout), so the new group must
            // be created in that same gridview.
            const destinationGridview =
                this.getGridviewForGroup(destinationGroup);
            const dropLocation = getRelativeLocation(
                destinationGridview.orientation,
                referenceLocation,
                destinationTarget
            );
            targetGroup = this.createGroupAtLocation(
                dropLocation,
                this.sizingForDrop(referenceLocation),
                undefined,
                destinationGridview
            );
        }

        // Remove the source group if it became empty. We compare against
        // the actual targetGroup (which is a freshly-created group for
        // edge drops) rather than the originally-passed destinationGroup,
        // so a tab-group drag onto its own group's edge still cleans up
        // the now-empty source.
        if (
            !this.keepEmptyGroups(options) &&
            sourceGroup.model.size === 0 &&
            sourceGroup !== targetGroup
        ) {
            targetGroup = this.removeEmptiedGroup(sourceGroup, targetGroup);
        }

        addPanelsToGroup(targetGroup);
    }

    moveGroup(options: MoveGroupOptions): void {
        const { group, position } = options.to;
        if (options.from.group !== group) {
            this.validateSplit(group, position);
        }
        this.mutation('move', () => this._doMoveGroup(options));
    }

    // Bracket maximize/restore as a 'maximize' transaction. The maximized node
    // is serialized by the gridview (`SerializedGridview.maximizedNode`), so
    // the state round-trips through toJSON/fromJSON and is restorable on undo.
    // When the exit is a side-effect of another bracketed operation (e.g. a
    // move that activates a different group) it joins that one.
    override maximizeGroup(panel: DockviewGroupPanel): void {
        if (panel.api.location.type !== 'grid') {
            // only a group in the main grid can be maximised: its location in
            // another grid would be that of an unrelated group in this one
            console.warn(
                'dockview: You can only maximize a group that is in the main grid'
            );
            return;
        }
        if (this.isMaximizedGroup(panel)) {
            // not a change of layout, but another group may be active
            this.doSetGroupActive(panel);
            return;
        }
        this.mutation('maximize', () => super.maximizeGroup(panel));
    }

    override exitMaximizedGroup(): void {
        if (!this.hasMaximizedGroup()) {
            return;
        }
        this.mutation('maximize', () => super.exitMaximizedGroup());
    }

    /**
     * Whether `group` is hidden only by another group's maximise: its place
     * in the grid's layout is shown, so the layout goes on sizing it.
     */
    isBehindMaximizedGroup(group: DockviewGroupPanel): boolean {
        const maximized = this.gridview.maximizedView();
        return (
            maximized !== undefined &&
            maximized !== group &&
            group.api.location.type === 'grid' &&
            this.gridview.element.contains(group.element) &&
            this.gridview.isViewVisible(getGridLocation(group.element))
        );
    }

    private _doMoveGroup(options: MoveGroupOptions): void {
        const from = options.from.group;
        let to = options.to.group;
        const target = options.to.position;

        // A group cannot be placed relative to itself: detaching it first
        // would leave no reference to re-attach to.
        if (from === to) {
            return;
        }

        const wasActive = this.isActiveGroupFilled();

        // The group whose panels end up at the target. For non-edge moves
        // we relocate `from` itself; for edge moves we move panels into a
        // freshly created group so the edge slot stays anchored.
        let source: DockviewGroupPanel = from;

        // The panels to report once the move has settled. Relocating a group
        // leaves its panels in it, so they can be read off `source` at the end;
        // merging into another group empties `from` into `to`, so they have to
        // be captured as they are rehomed - reading `source.panels` there finds
        // an empty group and reports nothing at all.
        let mergedPanels: IDockviewPanel[] | undefined;

        if (target === 'center') {
            const activePanel = from.activePanel;

            // Snapshot tab group metadata before removing panels so we
            // can recreate the tab groups in the destination after the
            // panels are merged in.
            const tabGroups = describeTabGroups(from);

            const panels = this.movingLock(() =>
                [...from.panels].map((p) =>
                    from.model.removePanel(p.id, {
                        skipSetActive: true,
                        skipSetActiveGroup: true,
                    })
                )
            );

            if (from?.model.size === 0) {
                to = this.removeEmptiedGroup(from, to);
            }

            // as when moving a panel, `to` goes on showing the panel it shows
            const keepsActivePanel =
                !!options.skipSetActive && !!to.activePanel;

            this.movingLock(() => {
                for (const panel of panels) {
                    to.model.openPanel(panel, {
                        skipSetActive:
                            keepsActivePanel || panel !== activePanel,
                        skipSetGroupActive: true,
                    });
                }
            });

            mergedPanels = panels;

            recreateTabGroups(to, tabGroups);

            this.activateMoveTarget(to, wasActive, options.skipSetActive);
        } else {
            // A pure reorder: `from` and `to` are siblings in one branch and
            // the drop runs along that branch's grain, so the branch loses and
            // regains exactly the moved group's size. Read before the detach
            // below, which invalidates both grid locations.
            const isReorderWithinBranch = ((): boolean => {
                // Edge groups are structural slots, never branch siblings,
                // and sit outside any gridview root.
                if (
                    from.api.location.type === 'edge' ||
                    to.api.location.type === 'edge'
                ) {
                    return false;
                }
                // A floating or popout window has a gridview of its own, so
                // require the same root: locations from two roots are not
                // comparable and match by coincidence — every top-level group
                // has `[]` for a parent path, in every root.
                const root = this.getGridviewForGroup(from);
                if (root !== this.getGridviewForGroup(to)) {
                    return false;
                }
                let fromLocation: number[];
                let toLocation: number[];
                try {
                    fromLocation = getGridLocation(from.element);
                    toLocation = getGridLocation(to.element);
                } catch {
                    // Throws for an element detached from its root, which a
                    // group mid-move through a floating window can briefly be.
                    return false;
                }
                if (fromLocation.length === 0 || toLocation.length === 0) {
                    return false;
                }
                return (
                    sequenceEquals(
                        tail(fromLocation)[0],
                        tail(toLocation)[0]
                    ) &&
                    getLocationOrientation(root.orientation, toLocation) ===
                        getDirectionOrientation(target)
                );
            })();

            // the target cannot go until the group is placed beside it
            const isTargetPlaceholder = this.isPlaceholderOf(to, from);

            // The room the moved group takes along the branch when shown: a
            // hidden group has none, so it carries the size kept for it.
            const reorderSize = ((): number | undefined => {
                if (!isReorderWithinBranch) {
                    return undefined;
                }
                const [parentLocation, index] = tail(
                    getGridLocation(from.element)
                );
                const parent =
                    this.getGridviewForGroup(from).getView(parentLocation);
                const rendered =
                    getDirectionOrientation(target) === Orientation.HORIZONTAL
                        ? from.api.width
                        : from.api.height;
                return isGridBranchNode(parent)
                    ? (parent.children[index].cachedVisibleSize ?? rendered)
                    : rendered;
            })();

            if (from.api.location.type === 'edge') {
                /**
                 * Edge groups are permanent structural elements and must
                 * stay anchored in their edge slot. Move the panels into a
                 * new group; the auto-collapse listener registered in
                 * addEdgeGroup will collapse the now-empty edge slot once
                 * the last panel leaves. The placement code below then
                 * positions `source` like any other moved group.
                 */
                const activePanel = from.activePanel;

                const tabGroups = describeTabGroups(from);
                const movedPanels = this.movingLock(() =>
                    [...from.panels].map((p) =>
                        from.model.removePanel(p.id, {
                            skipSetActive: true,
                            skipSetActiveGroup: true,
                        })
                    )
                );
                source = this.createGroup();
                // The new source group enters the layout via gridview.addView
                // below, which bypasses doAddGroup and so doesn't fire
                // BaseGrid._onDidAdd. Modules (TabGroupChips, etc.) drive
                // per-group attachment off _onDidAddGroup, so we fire it
                // explicitly here, matching the pattern in addFloatingGroup
                // and addEdgeGroup.
                this._onDidAddGroup.fire(source);
                this.movingLock(() => {
                    for (const panel of movedPanels) {
                        source.model.openPanel(panel, {
                            skipSetActive: panel !== activePanel,
                            skipSetGroupActive: true,
                        });
                    }
                });

                recreateTabGroups(source, tabGroups);
            } else {
                // a reorder is re-added below at its own size, which only
                // nets out when the removal applies no sizing
                const sizing = isReorderWithinBranch
                    ? undefined
                    : this.sizingForRemove();

                switch (from.api.location.type) {
                    case 'grid':
                        this.gridview.removeView(
                            getGridLocation(from.element),
                            sizing
                        );
                        break;
                    case 'floating': {
                        const selectedFloatingGroup =
                            this._floatingGroupService?.findByGroup(from);
                        if (!selectedFloatingGroup) {
                            throw new Error(
                                'dockview: failed to find floating group'
                            );
                        }

                        // Detach just this group from the floating window's
                        // nested gridview, keeping the window (and its other
                        // groups) alive. If it was the only member, dispose the
                        // whole window.
                        if (!this.detachFromNestedWindow(from, sizing)) {
                            selectedFloatingGroup.dispose();
                        }
                        break;
                    }
                    case 'popout': {
                        const selectedPopoutGroup =
                            this._popoutWindowService?.findByGroup(from);
                        if (!selectedPopoutGroup) {
                            throw new Error(
                                'dockview: failed to find popout group'
                            );
                        }

                        // Detach just this group from the popout window's
                        // nested gridview, keeping the window + its other groups
                        // alive. Destination containers/location are applied by
                        // the placement block below.
                        if (this.detachFromNestedWindow(from, sizing)) {
                            break;
                        }

                        // Last group leaving, so tear the window down. Remove from
                        // the service first to prevent automatic restoration.
                        this._popoutWindowService?.remove(selectedPopoutGroup);

                        // Clean up the reference group (ghost) if it exists, is hidden
                        // and holds no panels
                        if (
                            selectedPopoutGroup.referenceGroup &&
                            !isTargetPlaceholder
                        ) {
                            const referenceGroup = this.getPanel(
                                selectedPopoutGroup.referenceGroup
                            );
                            if (
                                referenceGroup?.size === 0 &&
                                !referenceGroup.api.isVisible
                            ) {
                                this.doRemoveGroup(referenceGroup, {
                                    skipActive: true,
                                });
                            }
                        }

                        // Dispose the window without triggering restoration. The
                        // placement block below applies the destination
                        // location and containers to `from`.
                        selectedPopoutGroup.window.dispose();

                        break;
                    }
                }
            }

            // Place `source` next to `to`, in whichever gridview root `to`
            // lives in. When `to` is inside a floating / popout window this
            // splits that window's nested layout rather than spawning a new one.
            if (!this.hasGroup(source)) {
                // a listener has removed it
                return;
            }
            if (!this.hasGroup(to)) {
                // a listener has removed it
                this.movingLock(() => this.redockGroupToMainGrid(source));
            } else if (
                to.api.location.type === 'grid' ||
                to.api.location.type === 'floating' ||
                to.api.location.type === 'popout'
            ) {
                const destGridview = this.getGridviewForGroup(to);
                const referenceLocation = getGridLocation(to.element);
                const dropLocation = getRelativeLocation(
                    destGridview.orientation,
                    referenceLocation,
                    target
                );

                // A reorder keeps its own size unless drops distribute.
                let size: number | Sizing;

                if (
                    reorderSize !== undefined &&
                    this.options.dropSizing !== 'distribute'
                ) {
                    size = reorderSize;
                } else {
                    size = this.sizingForDrop(referenceLocation);
                }

                destGridview.addView(source, size, dropLocation);
                this.setGroupLocationForRoot(source, destGridview);

                if (
                    isTargetPlaceholder &&
                    !to.api.isVisible &&
                    !this._popoutWindowService?.entries.some(
                        (entry) => entry.referenceGroup === to.id
                    )
                ) {
                    this.doRemoveGroup(to, { skipActive: true });
                }
            }
        }

        (mergedPanels ?? source.panels).forEach((panel) => {
            this.fireDidMovePanel(panel, from);
        });

        this.debouncedUpdateAllPositions();

        // Ensure group becomes active after move
        if (options.skipSetActive === false) {
            // Only activate when explicitly requested (skipSetActive: false):
            // the group that now holds the moved panels
            this.doSetGroupAndPanelActive(target === 'center' ? to : source);
        } else if (source !== from) {
            // Edge group moves create a fresh `source` group; activate it
            // by default so the moved panels receive focus.
            this.activateMoveTarget(source, wasActive, options.skipSetActive);
        }
    }

    override doSetGroupActive(group: DockviewGroupPanel | undefined): void {
        super.doSetGroupActive(group);

        const activePanel = this.activePanel;

        if (
            !this._moving &&
            activePanel !== this._onDidActivePanelChange.value?.panel
        ) {
            this.fireActivePanelChange(activePanel);
        }
    }

    doSetGroupAndPanelActive(group: DockviewGroupPanel | undefined): void {
        super.doSetGroupActive(group);

        const activePanel = this.activePanel;

        if (
            group &&
            this.hasMaximizedGroup() &&
            !this.isMaximizedGroup(group)
        ) {
            this.exitMaximizedGroup();
        }

        if (
            !this._moving &&
            activePanel !== this._onDidActivePanelChange.value?.panel
        ) {
            this.fireActivePanelChange(activePanel);
        }
    }

    /**
     * The id for a group created without one: from `groupIdGenerator` when
     * the option is set, else the sequential counter. An id already in use is
     * skipped. The counter never repeats, so it can skip any number of live
     * ids (a restored layout may hold many); a custom generator is given a
     * bounded number of tries so a broken one cannot hang the call.
     */
    private getNextGroupId(): string {
        const generate = this.options.groupIdGenerator;

        if (!generate) {
            let id = this.nextGroupId.next();
            while (this._groups.has(id)) {
                id = this.nextGroupId.next();
            }
            return id;
        }

        for (let attempt = 0; attempt < MAX_GROUP_ID_ATTEMPTS; attempt++) {
            const id = generate();

            if (typeof id !== 'string' || id.length === 0) {
                throw new TypeError(
                    'dockview: groupIdGenerator must return a non-empty string'
                );
            }

            if (!this._groups.has(id)) {
                return id;
            }
        }

        throw new Error(
            `dockview: groupIdGenerator returned an id already in use ${MAX_GROUP_ID_ATTEMPTS} times in a row`
        );
    }

    createGroup(options?: GroupOptions): DockviewGroupPanel {
        options ??= {};

        let id = options?.id;

        if (id && this._groups.has(options.id!)) {
            console.warn(
                `dockview: Duplicate group id ${options?.id}. reassigning group id to avoid errors`
            );
            id = undefined;
        }

        if (!id) {
            id = this.getNextGroupId();
        }

        const view = new DockviewGroupPanel(this, id, options);
        view.init({ params: {}, accessor: this });

        if (!this._groups.has(view.id)) {
            const disposable = new CompositeDisposable(
                view.model.onTabDragStart((event) => {
                    this._advancedDnDService?.dispatchWillDragPanel(event);
                }),
                view.model.onGroupDragStart((event) => {
                    this._advancedDnDService?.dispatchWillDragGroup(event);
                }),
                view.model.onMove((event) => {
                    const { groupId, itemId, target, tabGroupId, at } = event;
                    this.moveGroupOrPanel({
                        from: {
                            groupId: groupId,
                            panelId: itemId,
                            tabGroupId,
                        },
                        to: {
                            group: view,
                            position: target,
                            at,
                        },
                    });
                }),
                view.model.onDidDrop((event) => {
                    this._onDidDrop.fire(event);
                }),
                view.model.onWillDrop((event) => {
                    this._advancedDnDService?.dispatchWillDrop(event);
                }),
                view.model.onWillShowOverlay((event) => {
                    if (this.options.disableDnd) {
                        // Engine policy; stays in core, ahead of any
                        // customisation dispatch.
                        event.preventDefault();
                        return;
                    }

                    this._advancedDnDService?.dispatchWillShowOverlay(event);
                }),
                view.model.onUnhandledDragOver((event) => {
                    this._onUnhandledDragOver.fire(event);
                }),
                view.model.onDidAddPanel((event) => {
                    this.showFilledPlaceholder(view);
                    if (this._moving) {
                        return;
                    }
                    this._onDidAddPanel.fire(event.panel);
                }),
                view.model.onDidRemovePanel((event) => {
                    if (this._moving) {
                        return;
                    }
                    this._onDidRemovePanel.fire(event.panel);
                }),
                view.model.onDidActivePanelChange((event) => {
                    // The group reports new limits, but not a minimum that is
                    // now asked for and equals the default.
                    const window = this.getFloatingWindowForGroup(view);
                    if (window) {
                        this.constrainFloatingWindow(window);
                    }

                    if (this._moving) {
                        return;
                    }

                    if (event.panel !== this.activePanel) {
                        return;
                    }

                    if (
                        this._onDidActivePanelChange.value?.panel !==
                        event.panel
                    ) {
                        this.fireActivePanelChange(event.panel);
                    }
                }),
                view.model.onDidClearActivePanel(() => {
                    // an emptied group is reported by what empties it
                    if (
                        !this._moving &&
                        view === this.activeGroup &&
                        view.size > 0
                    ) {
                        this.fireActivePanelChange(undefined);
                    }
                }),
                view.model.onDidPanelTitleChange(() => {
                    this._bufferOnDidLayoutChange.fire('panelTitle');
                }),
                view.model.onDidPanelParametersChange(() => {
                    this._bufferOnDidLayoutChange.fire('panelParameters');
                }),
                view.model.onDidPanelRendererChange(() => {
                    this._bufferOnDidLayoutChange.fire('panelRenderer');
                }),
                view.model.onDidSettingsChange(() => {
                    this._bufferOnDidLayoutChange.fire('groupSettings');
                }),
                view.api.onDidLocationChange(() => {
                    this._transaction.beforeCommit(
                        this._onDidGroupLocationChange,
                        () => this._onDidGroupLocationChange.fire()
                    );
                })
            );

            this._groups.set(view.id, { value: view, disposable });
        }

        // TODO: must be called after the above listeners have been setup, not an ideal pattern
        view.initialize();

        return view;
    }

    private createPanel(
        options: AddPanelOptions,
        group: DockviewGroupPanel
    ): DockviewPanel {
        const contentComponent = options.component;
        const tabComponent =
            options.tabComponent ?? this.options.defaultTabComponent;

        const view = new DockviewPanelModel(
            this,
            options.id,
            contentComponent,
            tabComponent
        );

        const panel = new DockviewPanel(
            options.id,
            contentComponent,
            tabComponent,
            this,
            this._api,
            group,
            view,
            {
                renderer: options.renderer,
                minimumWidth: options.minimumWidth,
                minimumHeight: options.minimumHeight,
                maximumWidth: options.maximumWidth,
                maximumHeight: options.maximumHeight,
            }
        );

        panel.init({
            title: options.title ?? options.id,
            params: options?.params ?? {},
        });

        return panel;
    }

    /**
     * Sizing for a group added through the API with `initialWidth` /
     * `initialHeight` next to the group at `referenceLocation`: exactly that
     * size, taken from the reference group first, then outward.
     * Without a size the add distributes.
     */
    private sizingForAdd(
        size: number | undefined,
        referenceLocation?: number[]
    ): Sizing | undefined {
        if (size === undefined) {
            return undefined;
        }
        return Sizing.Exact(
            size,
            referenceLocation && referenceLocation.length > 0
                ? referenceLocation[referenceLocation.length - 1]
                : undefined
        );
    }

    private sizingForRemove(): Sizing {
        return this.options.removeSizing === 'adjacent'
            ? Sizing.Adjacent
            : Sizing.Distribute;
    }

    /**
     * Sizing for a group created by a drop next to `referenceLocation`.
     * Gridview rewrites the index to 0 when a cross-axis drop wraps the
     * reference in a new branch, so one split index serves both paths.
     */
    private sizingForDrop(referenceLocation: number[]): Sizing {
        if (this.options.dropSizing === 'distribute') {
            return Sizing.Distribute;
        }
        return Sizing.Split(
            referenceLocation.length === 0
                ? 0
                : referenceLocation[referenceLocation.length - 1]
        );
    }

    private createGroupBeside(
        group: DockviewGroupPanel,
        position: Position
    ): DockviewGroupPanel {
        const gridview = this.getGridviewForGroup(group);
        const location = getGridLocation(group.element);
        return this.createGroupAtLocation(
            getRelativeLocation(gridview.orientation, location, position),
            this.sizingForDrop(location),
            undefined,
            gridview
        );
    }

    private createGroupAtLocation(
        location: number[],
        size?: number | Sizing,
        options?: GroupOptions,
        gridview: Gridview = this.gridview
    ): DockviewGroupPanel {
        const group = this.createGroup(options);
        this.doAddGroup(group, location, size, gridview);
        this.setGroupLocationForRoot(group, gridview);
        return group;
    }

    /**
     * Tag a group with the location and render / drop-target containers
     * matching the gridview root it now lives in: the main grid, a floating
     * window (shares the main containers), or a popout window (uses its own
     * window-local containers).
     */
    private setGroupLocationForRoot(
        group: DockviewGroupPanel,
        gridview: Gridview
    ): void {
        const popout = this._popoutWindowService?.entries.find(
            (entry) => entry.gridview === gridview
        );

        if (popout) {
            if (group.model.renderContainer !== popout.overlayRenderContainer) {
                group.model.renderContainer = popout.overlayRenderContainer;
            }
            group.model.dropTargetContainer = popout.dropTargetContainer;
            group.model.location = {
                type: 'popout',
                getWindow: popout.getWindow,
                popoutUrl: popout.popoutUrl,
            };
            return;
        }

        // grid / floating both render through the main containers
        if (group.model.renderContainer !== this.overlayRenderContainer) {
            group.model.renderContainer = this.overlayRenderContainer;
        }
        group.model.dropTargetContainer = this.rootDropTargetContainer;
        if (gridview === this.gridview) {
            group.model.location = { type: 'grid' };
            return;
        }
        group.model.location = { type: 'floating' };
        const floating = this.floatingGroups.find(
            (item) => item.gridview === gridview
        );
        if (floating) {
            this.fitFloatingWindow(floating);
        }
    }

    /**
     * Resolve which gridview root currently owns a group: the main grid, or
     * the nested gridview of the floating / popout window it lives in.
     */
    getGridviewForGroup(group: DockviewGroupPanel): Gridview {
        const floating = this._floatingGroupService?.findByGroup(group);
        if (floating) {
            return floating.gridview;
        }
        // Use findByGroup (anchor-identity or containment) for symmetry with
        // the floating branch; it also resolves an anchor whose element is
        // briefly detached from the gridview during a move/restore.
        const popout = this._popoutWindowService?.findByGroup(group);
        if (popout) {
            return popout.gridview;
        }
        return this.gridview;
    }

    /**
     * The groups that live within the same floating / popout window as `group`
     * (including `group` itself). Empty when `group` is in the main grid.
     */
    private nestedWindowMembers(
        group: DockviewGroupPanel
    ): DockviewGroupPanel[] {
        const gridview = this.getGridviewForGroup(group);
        if (gridview === this.gridview) {
            return [];
        }
        return this.groups.filter((candidate) =>
            gridview.element.contains(candidate.element)
        );
    }

    private findGroup(panel: IDockviewPanel): DockviewGroupPanel | undefined {
        return Array.from(this._groups.values()).find((group) =>
            group.value.model.containsPanel(panel)
        )?.value;
    }

    private orientationAtLocation(
        location: number[],
        gridview: Gridview = this.gridview
    ) {
        const rootOrientation = gridview.orientation;
        return location.length % 2 == 1
            ? rootOrientation
            : orthogonal(rootOrientation);
    }

    /** The custom properties the theme object sets inline on the shell. */
    private themeStyleProperties(): Record<string, string | undefined> {
        const theme = effectiveTheme(this._options.theme);
        return {
            // Lets the spaced layouts pad the dock by the same gap. Left unset
            // when the theme object has no gap, so their own padding applies.
            '--dv-group-gap':
                theme.gap === undefined
                    ? undefined
                    : `${resolveThemeSettings(theme).gap}px`,
            // Deprecated but still honoured. Inline, so it overrides the
            // theme's CSS; prefer setting `--dv-drag-over-border` in CSS.
            '--dv-drag-over-border': theme.dndOverlayBorder, // NOSONAR
        };
    }

    private updateTheme(): void {
        const theme = effectiveTheme(this._options.theme);
        // Theme classes go only on the shell so edge groups, drop previews and
        // the main grid all inherit its CSS custom properties. Re-declaring
        // them on `.dv-dockview` would block consumer overrides set on the
        // shell from reaching the dockview subtree.
        const themeClassName =
            shellThemeClassName(theme, this._options.className) ?? '';
        this._shellThemeClassnames?.setClassNames(themeClassName);

        const shell = this._shellManager?.element;
        const settings = resolveThemeSettings(theme);

        const gap = settings.gap;
        this.gridview.margin = gap;
        for (const gridview of this.nestedGridviews()) {
            gridview.margin = gap;
        }
        this._shellManager?.updateTheme(gap, settings.edgeGroupCollapsedSize);
        const properties = this.themeStyleProperties();
        for (const [name, value] of Object.entries(properties)) {
            if (value === undefined) {
                shell?.style.removeProperty(name);
            } else {
                shell?.style.setProperty(name, value);
            }
        }
        // Popout windows follow too, including any still opening.
        for (const popout of this._livePopoutWindows) {
            popout.updateTheme(themeClassName, properties);
        }

        switch (settings.dndOverlayMounting) {
            case 'absolute':
                this.rootDropTargetContainer.disabled = false;
                break;
            case 'relative':
            default:
                this.rootDropTargetContainer.disabled = true;
                break;
        }

        // Toggle a CSS class so theme stylesheets can scope pure-CSS
        // tab group indicator rules to the 'none' mode only.
        const indicatorNone = settings.tabGroupIndicator === 'none';
        toggleClass(this.element, 'dv-tab-group-indicator-none', indicatorNone);
        if (this._shellManager) {
            toggleClass(
                this._shellManager.element,
                'dv-tab-group-indicator-none',
                indicatorNone
            );
        }

        // Re-render tab group indicators so the new tabGroupIndicator mode takes effect
        for (const group of this.groups) {
            group.model.updateTabGroups();
        }
    }
}
