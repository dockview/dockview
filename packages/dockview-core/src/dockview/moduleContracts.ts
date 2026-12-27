/**
 * Service + host interfaces for the pluggable feature modules. Core references
 * only these interfaces, never a module's implementation, so each module is
 * decoupled from core and independently testable / removable. Keep this file
 * implementation-free.
 *
 * The `I*Host` / `I*Service` contracts are `@internal`: exported only so the
 * feature-module packages can implement them, not public API, and they may
 * change in any release.
 */
import { IDisposable } from '../lifecycle';
import { Event } from '../events';
import { DockviewKeyBinding } from '../keybinding';
import {
    DroptargetOverlayModel,
    Position,
    PositionResolver,
    PositionResolverArgs,
    PositionResolverResult,
} from '../dnd/droptarget';
import { Box, LayoutChangeEvent, Size } from '../types';
import { IDragGhostSpec } from '../dnd/backend';
import { DockviewApi } from '../api/component.api';
import { DockviewGroupPanel } from './dockviewGroupPanel';
import { IDockviewPanel } from './dockviewPanel';
import { ITabGroup } from './tabGroup';
import { TabGroupColorPalette } from './tabGroupAccent';
import { PopupService } from './components/popupService';
import {
    DockviewComponentOptions,
    EdgeGroupPinnedTabPosition,
    FloatingGroupDragContext,
    SmartGuidesOptions,
} from './options';
import {
    DockviewActivePanelChangeEvent,
    DockviewLayoutMutationEvent,
    DockviewLayoutMutationKind,
    DockviewOrigin,
    DockviewPanelPinnedChangeEvent,
    GroupNavigationDirection,
    SerializedDockview,
} from './dockviewComponent';
import { DockviewWillDropEvent } from './dockviewGroupPanelModel';
import { EdgeGroupPosition } from './dockviewShell';
import {
    GroupDragEvent,
    TabDragEvent,
} from './components/titlebar/tabsContainer';
import {
    DockviewGroupDropLocation,
    DockviewTabGroupChangeEvent,
    DockviewTabGroupPanelChangeEvent,
    DockviewTabGroupCollapsedChangeEvent,
    DockviewWillShowOverlayLocationEvent,
} from './events';

// --- ContextMenu ---

/** @internal */
export interface IContextMenuHost {
    readonly options: DockviewComponentOptions;
    readonly api: DockviewApi;
    readonly tabGroupColorPalette: TabGroupColorPalette;
    /**
     * The PinnedTabs module service, or `undefined` when that module is not
     * registered. The tab context menu auto-injects a Pin/Unpin item only when
     * this is present (and pinning is enabled); it's an optional enhancement,
     * never a hard dependency.
     */
    readonly pinnedTabsService: IPinnedTabsService | undefined;
    getPopupServiceForGroup(group: DockviewGroupPanel): PopupService;
}

/** @internal */
export interface IContextMenuService {
    show(
        panel: IDockviewPanel,
        group: DockviewGroupPanel,
        event: MouseEvent
    ): void;
    showForChip(
        tabGroup: ITabGroup,
        group: DockviewGroupPanel,
        event: MouseEvent
    ): void;
}

// --- TabGroupChips ---

/** @internal */
export interface ITabGroupChipsHost {
    readonly onDidAddGroup: Event<DockviewGroupPanel>;
    readonly onDidRemoveGroup: Event<DockviewGroupPanel>;

    fireDidCreateTabGroup(event: DockviewTabGroupChangeEvent): void;
    fireDidDestroyTabGroup(event: DockviewTabGroupChangeEvent): void;
    fireDidAddPanelToTabGroup(event: DockviewTabGroupPanelChangeEvent): void;
    fireDidRemovePanelFromTabGroup(
        event: DockviewTabGroupPanelChangeEvent
    ): void;
    fireDidTabGroupChange(event: DockviewTabGroupChangeEvent): void;
    fireDidTabGroupCollapsedChange(
        event: DockviewTabGroupCollapsedChangeEvent
    ): void;
}

/** @internal */
export interface ITabGroupChipsService extends IDisposable {
    /**
     * Subscribe to the per-group tab-group events on the given group and
     * re-fire them on the host's component-level emitters. Returns a
     * disposable that detaches the subscriptions; intended to be bundled
     * into the per-group CompositeDisposable so cleanup happens when the
     * group is removed.
     */
    attachToGroup(group: DockviewGroupPanel): IDisposable;
}

// --- FocusRestore ---

/** @internal */
export interface IFocusRestoreHost {
    /** The outermost dockview element (the shell). */
    readonly rootElement: HTMLElement;
    readonly activeGroup: DockviewGroupPanel | undefined;
    readonly groups: DockviewGroupPanel[];
    doSetGroupActive(group: DockviewGroupPanel): void;
    getPopoutWindows(): Window[];
    /** Whether `node` is in the dock, in any of its windows. */
    ownsElement(node: Node): boolean;
    readonly onWillMutateLayout: Event<DockviewLayoutMutationEvent>;
    readonly onDidMutateLayout: Event<DockviewLayoutMutationEvent>;
}

// --- Command ---

/**
 * Something the dock can do, whatever asks for it.
 *
 * @internal
 */
export interface DockviewCommand {
    readonly id: string;
    /** Whether it can run now. Always, if left out. */
    isEnabled?(): boolean;
    run(): void;
}

/** @internal */
export interface ICommandService extends IDisposable {
    /** Throws if the id is taken. */
    register(command: DockviewCommand): IDisposable;
    /** Whether the command exists and is enabled. */
    canExecute(id: string): boolean;
    /** Returns whether the command ran. */
    execute(id: string): boolean;
}

// --- Keybinding ---

/**
 * The keys that run a command.
 *
 * @internal
 */
export interface CommandKeybinding {
    /** The id of the command, which is its name in
     *  `keyboardNavigation.keymap`. */
    readonly command: string;
    /** The default keys. */
    readonly keys: DockviewKeyBinding;
    /** Whether they also work in a text field, which otherwise keeps its
     *  keys. */
    readonly inTextFields?: boolean;
    /** Whether they work during a mode, and only then. */
    readonly inMode?: boolean;
    /** Read at each key press. While `false` the key is left alone. */
    when?(): boolean;
}

/**
 * A state in which every key goes to one feature, such as a keyboard move.
 *
 * @internal
 */
export interface KeyMode {
    /** Called for each key press in any of the dock's documents, whether or not
     *  it came from the dock, unless an `inMode` keybinding takes it. A key it
     *  doesn't consume is left to the page. */
    onKey(e: KeyboardEvent): void;
    /** Focus left the dock, or another mode took over: the mode has ended.
     *  Leave focus where it is. */
    onCancel(): void;
}

/**
 * The keys that replace the defaults of the command `id`, or `undefined` to
 * keep them.
 *
 * @internal
 */
export type KeymapResolver = (id: string) => DockviewKeyBinding | undefined;

/** @internal */
export interface IKeybindingHost {
    /** The outermost dockview element (the shell). */
    readonly rootElement: HTMLElement;
    readonly commandService: ICommandService | undefined;
    getPopoutWindows(): Window[];
    readonly onDidChangePopouts: Event<void>;
    /** Whether `node` is in the dock, in any of its windows. */
    ownsElement(node: Node): boolean;
}

/** @internal */
export interface IKeybindingService extends IDisposable {
    /** Where two bindings share a key, the one registered first runs. */
    register(keybinding: CommandKeybinding): IDisposable;
    /** Let the user's keymap replace the default keys of every command. */
    useKeymap(resolver: KeymapResolver): IDisposable;
    /** Send every key to `mode` until the returned disposable is disposed or
     *  the mode is cancelled. */
    enterMode(mode: KeyMode): IDisposable;
    readonly isModeActive: boolean;
}

// --- KeyboardNavigation ---

/** @internal */
export interface IKeyboardNavigationHost {
    /**
     * The outermost dockview element (the shell, which also contains edge
     * groups). A getter: it must resolve to the shell once that exists, not
     * the inner gridview, or keydowns from edge groups are missed.
     */
    readonly rootElement: HTMLElement;
    readonly options: DockviewComponentOptions;
    readonly groups: DockviewGroupPanel[];
    readonly activeGroup: DockviewGroupPanel | undefined;
    readonly activePanel: IDockviewPanel | undefined;
    /** Undefined when `CommandModule` is not registered. */
    readonly commandService: ICommandService | undefined;
    /** Undefined when `KeybindingModule` is not registered. */
    readonly keybindingService: IKeybindingService | undefined;
    /**
     * Live popout `Window` handles + a signal when that set changes. Keyboard
     * services attach their document listeners to each popout document too, so
     * the keys work *inside* a popped-out window (a separate `document`).
     */
    getPopoutWindows(): Window[];
    readonly onDidChangePopouts: Event<void>;
    /**
     * Does this dock own `node`, in *any* of its windows? True when the node is
     * inside the main shell, or inside one of this component's popout documents.
     * Replaces a single-document `rootElement.contains` so keyboard handling and
     * focus gating recognise events/elements that live in a popout window.
     */
    ownsElement(node: Node): boolean;
    /**
     * The next / previous group in gridview (spatial) order, wrapping round and
     * skipping hidden groups.
     * This is the one piece of navigation that needs the grid internals. All
     * other focus logic lives in the service, using the public group API.
     */
    adjacentGroup(
        group: DockviewGroupPanel,
        reverse: boolean
    ): DockviewGroupPanel | undefined;
    /** The nearest grid group in a spatial direction; drives Alt+Arrow nav. */
    adjacentGroupInDirection(
        group: DockviewGroupPanel,
        direction: GroupNavigationDirection
    ): DockviewGroupPanel | undefined;
    showDropPreview(group: DockviewGroupPanel, position: Position): IDisposable;
    announce(message: string): void;
    dockPanel(
        panel: IDockviewPanel,
        group: DockviewGroupPanel,
        position: Position
    ): void;
    /**
     * Float the panel into a new floating group: the keyboard-move "float"
     * terminal action. Throws while `disableFloatingGroups` is set.
     */
    floatPanel(panel: IDockviewPanel): void;
}

/** @internal */
export interface IKeyboardNavigationService extends IDisposable {}

/**
 * Marker for the advanced keyboard docking service (spatial group focus +
 * keyboard move mode). Self-driven; the component never calls into it.
 *
 * @internal
 */
export interface IKeyboardDockingService extends IDisposable {}

// --- AdvancedDnD ---

/** @internal */
export interface IAdvancedDnDHost {
    readonly options: DockviewComponentOptions;
    readonly api: DockviewApi;
    fireWillDragPanel(event: TabDragEvent): void;
    fireWillDragGroup(event: GroupDragEvent): void;
    fireWillDrop(event: DockviewWillDropEvent): void;
    fireWillShowOverlay(event: DockviewWillShowOverlayLocationEvent): void;
}

/** @internal */
export interface IAdvancedDnDService extends IDisposable {
    dispatchWillDragPanel(event: TabDragEvent): void;
    dispatchWillDragGroup(event: GroupDragEvent): void;
    dispatchWillDrop(event: DockviewWillDropEvent): void;
    dispatchWillShowOverlay(event: DockviewWillShowOverlayLocationEvent): void;
    /**
     * Resolve the custom group drag ghost from
     * `createGroupDragGhostComponent`, or `undefined` when no factory is
     * configured (the caller then renders the default chip). Returning
     * `undefined` is also what happens when this module is absent.
     */
    buildGroupDragGhost(group: DockviewGroupPanel): IDragGhostSpec | undefined;
    /**
     * Resolve the app-supplied overlay model for a group drop target via the
     * `dropOverlayModel` option, or `undefined` to keep the target's default.
     */
    resolveOverlayModel(
        location: DockviewGroupDropLocation,
        group?: DockviewGroupPanel
    ): DroptargetOverlayModel | undefined;
    /**
     * Render the drop-preview overlay on a group at `position` (the same
     * overlay a mouse drag shows) without a live drag. Returns a disposable
     * that clears it. Used by keyboard docking so keyboard and mouse previews
     * are identical (single source of truth). Commit the move via the public
     * `api.moveGroupOrPanel({ to: { group, position } })`.
     */
    showPreviewOverlay(
        group: DockviewGroupPanel,
        position: Position
    ): IDisposable;
}

// --- LayoutHistory ---

/**
 * The narrow surface the layout-history service needs from the host
 * (`DockviewComponent`). It reads/writes whole-layout snapshots and listens to
 * the mutation-transaction boundary, the only place a *pre-image* can be taken
 * before a mutation runs.
 *
 * @internal
 */
export interface ILayoutHistoryHost {
    readonly options: DockviewComponentOptions;
    toJSON(): SerializedDockview;
    fromJSON(
        data: SerializedDockview,
        options?: { reuseExistingPanels: boolean }
    ): void;
    /** Fires before a structural mutation; used to capture the pre-image. */
    readonly onWillMutateLayout: Event<DockviewLayoutMutationEvent>;
    /** Fires after a structural mutation; used to capture the post-image. */
    readonly onDidMutateLayout: Event<DockviewLayoutMutationEvent>;
    /** Coalesced (microtask-buffered) ping after any layout change; `reasons`
     *  is the union of what changed since the last ping. The only signal for
     *  sash resize, and only a ping carrying `'geometry'` is a resize candidate. */
    readonly onDidLayoutChange: Event<LayoutChangeEvent>;
    /** Settles once any in-flight popout-window restoration (from `fromJSON`)
     *  completes. Popouts re-open asynchronously, so undo/redo holds its guard
     *  until this resolves. Already-resolved when nothing is restoring. */
    readonly popoutRestorationPromise: Promise<void>;
}

/** Entry labels: the mutation kinds plus the synthetic `'resize'` (sash drag,
 *  which has no mutation-boundary kind of its own). */
export type LayoutHistoryKind = DockviewLayoutMutationKind | 'resize';

export interface LayoutHistoryChangeEvent {
    readonly canUndo: boolean;
    readonly canRedo: boolean;
    readonly undoCount: number;
    readonly redoCount: number;
    readonly lastEntry?: {
        kind: LayoutHistoryKind;
        origin: DockviewOrigin;
    };
}

/** @internal */
export interface ILayoutHistoryService extends IDisposable {
    readonly canUndo: boolean;
    readonly canRedo: boolean;
    readonly onDidChangeHistory: Event<LayoutHistoryChangeEvent>;
    undo(): void;
    redo(): void;
    /** Drop both stacks (e.g. on document switch). */
    clear(): void;
}

// --- DndCompass ---

/**
 * The narrow surface the DnD compass service needs from the host
 * (`DockviewComponent`). The service owns the compass widget + the cell
 * hit-test resolver; the component installs that resolver at the drop-target
 * seam (`dropPositionResolver`) and surfaces the drag-over signal the widget
 * follows. It never re-implements drop resolution or the commit path.
 *
 * @internal
 */
export interface IDndCompassHost {
    readonly options: DockviewComponentOptions;
    /**
     * Fires on each drag-over with the hovered group + native event; the
     * signal the compass widget mounts/follows. The service filters for
     * `kind === 'content'`.
     */
    readonly onWillShowOverlay: Event<DockviewWillShowOverlayLocationEvent>;
    /**
     * Whether a drop at `position` on `group`'s content is actually allowed
     * (the per-position `canDisplayOverlay` veto), used to gate which compass
     * cells are shown, so only legal drops appear.
     */
    canDropOnGroup(
        group: DockviewGroupPanel,
        position: Position,
        event: DragEvent | PointerEvent
    ): boolean;
    /**
     * The element the content drop target measures its quadrants against (the
     * `dndPanelOverlay` outline: the whole group, or just its content). The
     * compass paints its cells in this frame so they line up with where a drop
     * actually resolves, not a different box.
     */
    getDropOverlayElement(group: DockviewGroupPanel): HTMLElement | undefined;
    /** The layout root element: the (positioned) surface the outer-cell
     *  landing preview is drawn over (where a whole-layout-edge dock lands). */
    getLayoutElement(): HTMLElement;
}

/** @internal */
export interface IDndCompassService extends IDisposable {
    /**
     * The cell hit-test resolver, installed by the host at the drop-target seam
     * in place of the default cursor-quadrant logic, or `undefined` when the
     * compass is disabled (`dndCompass` unset), so the default behaviour runs.
     */
    readonly resolver: PositionResolver | undefined;
}

// --- SmartGuides ---

/**
 * The narrow surface the Smart Guides service needs from the host
 * (`DockviewComponent`). The service owns candidate generation, snap resolution
 * and the guide overlay; it only reads the floating container (for guide
 * geometry) and the drag-end signal from the host, never mutating layout. The
 * per-frame snap itself is driven by the component composing the service into
 * the float drag loop's `transformFloatingGroupDrag`, so it is not a host
 * member.
 *
 * @internal
 */
export interface ISmartGuidesHost {
    readonly options: DockviewComponentOptions;
    /**
     * The positioning parent for floating groups, in whose coordinate space the
     * guide overlay is drawn (container-relative, never client/viewport space).
     * This is the same element floats are placed in
     * (`_floatingOverlayHost ?? gridview.element`).
     */
    getFloatingContainer(): HTMLElement;
    /**
     * Fires with the dragged group the first time a floating group move-drag
     * actually moves; the signal to (re)build per-drag state from a clean slate.
     * Tears down any session left over from a drag that ended without a normal
     * pointerup (e.g. a redock long-press, which aborts without an end event).
     */
    readonly onDidStartFloatingGroupDrag: Event<DockviewGroupPanel>;
    /**
     * Fires with the dragged group when a floating group's move-drag ends
     * (pointerup / cancel); the signal to tear down the guides and per-drag
     * state. A resize-end fires it too; with no active drag session that is a
     * harmless no-op.
     */
    readonly onDidEndFloatingGroupDrag: Event<DockviewGroupPanel>;
    /**
     * The floating windows on screen other than `exclude`, each with its group
     * identity and container-relative box; the snap-together detector needs
     * identity (which neighbour to dock into), not just geometry.
     */
    getFloatingGroupSnapshots(
        exclude: DockviewGroupPanel
    ): readonly { group: DockviewGroupPanel; box: Box }[];
    /**
     * The underlying grid's splitter (sash) rectangles, in the same
     * container-relative space, for the optional `snapTargets.splitters` source.
     * Empty when there are no sashes.
     */
    getGridSplitterRects(): Box[];
    /**
     * Commit a snap-together: dock / merge the dragged float into a target group
     * at `position`. Reuses the existing move primitive (`moveGroupOrPanel`) so
     * events + undo cover it; a no-op when `dragged === target`.
     */
    mergeFloatInto(
        dragged: DockviewGroupPanel,
        target: DockviewGroupPanel,
        position: SmartGuidesSnapPosition
    ): void;
}

/** Where a snapped-together float docks relative to its target. */
export type SmartGuidesSnapPosition =
    | 'left'
    | 'right'
    | 'top'
    | 'bottom'
    | 'center';

/** Fired when a dragged float commits an alignment snap on drop. */
export interface SmartGuidesSnapEvent {
    readonly group: DockviewGroupPanel;
    /** Which axes were snapped at release. */
    readonly axes: ('x' | 'y')[];
}

/** Fired when a dragged float commits a dock/merge on drop. */
export interface SmartGuidesSnapTogetherEvent {
    readonly dragged: DockviewGroupPanel;
    readonly target: DockviewGroupPanel;
    readonly position: SmartGuidesSnapPosition;
}

/** @internal */
export interface ISmartGuidesService extends IDisposable {
    /**
     * Snap the proposed drag position against the other floating groups,
     * drawing an alignment guide on the snapped edge. Returns an adjusted
     * top-left, or nothing to leave the proposed position unchanged, which is
     * also the pass-through when `smartGuides` is unset / disabled.
     */
    transformFloatingGroupDrag(
        context: FloatingGroupDragContext
    ): { top: number; left: number } | void;
    /** Whether snapping is currently active (option present + enabled). */
    readonly enabled: boolean;
    /** Toggle snapping at runtime (overrides `smartGuides.enabled`). */
    setEnabled(enabled: boolean): void;
    /** Merge a partial option override in at runtime. */
    updateOptions(options: Partial<SmartGuidesOptions>): void;
    readonly onDidSnapFloat: Event<SmartGuidesSnapEvent>;
    readonly onDidSnapTogether: Event<SmartGuidesSnapTogetherEvent>;
}

// --- AutoHideEdgeGroup ---

/** A title bar `height` px tall that a group shows above its content. */
export interface EdgeGroupTitleBar {
    readonly element: HTMLElement;
    readonly height: number;
}

/**
 * The narrow surface the auto-hide service needs from the host
 * (`DockviewComponent`). Collapse/expand is delegated to the existing free
 * edge-group machinery (`setEdgeGroupCollapsed` → shell); the module owns
 * interaction + presentation, never layout/sizing.
 *
 * @internal
 */
export interface IAutoHideEdgeGroupHost {
    readonly options: DockviewComponentOptions;
    /** Fires when any group is added; the service filters for `location.type === 'edge'`. */
    readonly onDidAddGroup: Event<DockviewGroupPanel>;
    readonly onDidRemoveGroup: Event<DockviewGroupPanel>;
    /** The edge group at a position, or undefined. */
    getEdgeGroupPanel(
        position: EdgeGroupPosition
    ): DockviewGroupPanel | undefined;
    /** Collapse/expand an edge group: the single mutate path (fires
     *  `onDidCollapsedChange`, no-op guarded). */
    setEdgeGroupCollapsed(group: DockviewGroupPanel, collapsed: boolean): void;
    /** Whether this edge group should behave as an auto-hide (pinnable) tool
     *  window: the per-group flag resolved against the global
     *  `autoHideEdgeGroups` option. Lets static and auto-hiding edge groups
     *  co-exist. */
    isEdgeGroupAutoHide(group: DockviewGroupPanel): boolean;
    /** Fires when a group's resolved auto-hide state changes at runtime
     *  (per-group `setAutoHide`, or an `autoHideEdgeGroups` change the group
     *  inherits), so a controller can dock/undock retroactively. */
    readonly onDidEdgeGroupAutoHideChange: Event<DockviewGroupPanel>;
    /** Where a pinned auto-hide edge group puts its tabs: the per-group
     *  setting resolved against `edgeGroupPeek.pinnedTabPosition`. */
    getEdgeGroupPinnedTabPosition(
        group: DockviewGroupPanel
    ): EdgeGroupPinnedTabPosition;
    /** Fires when a group's own `pinnedTabPosition` changes (the runtime
     *  setter or a layout restore). */
    readonly onDidEdgeGroupPinnedTabPositionChange: Event<DockviewGroupPanel>;
    /** Fires after `updateOptions`, including a theme switch. */
    readonly onDidOptionsChange: Event<void>;
    /** The element the slide-out peek mounts on: the shell, which is also the
     *  `OverlayRenderContainer` root, so `always`-rendered content anchors in
     *  the same coordinate space as the peek. */
    readonly overlayRoot: HTMLElement;
    /** The size an edge group expands to; sizes the peek overlay. */
    getEdgeGroupExpandedSize(position: EdgeGroupPosition): number;
    /** Record the peek state so `group.api.isPeeking()` / `onDidPeekChange`
     *  reflect it (the module owns the actual overlay). */
    setEdgeGroupPeeking(group: DockviewGroupPanel, peeking: boolean): void;
    /** Override a peeking group's content size; kept across the group's
     *  layouts until cleared with `undefined`. */
    setEdgeGroupPeekSize(
        group: DockviewGroupPanel,
        size: Size | undefined
    ): void;
    /** Mount a title bar above a pinned group's content; `undefined`
     *  removes it. `skipLayout` leaves the content unsized, for a caller
     *  that lays the group out next. */
    setEdgeGroupTitleBar(
        group: DockviewGroupPanel,
        bar: EdgeGroupTitleBar | undefined,
        options?: { skipLayout?: boolean }
    ): void;
    /** Reposition a single `renderer:'always'` panel's overlay over its
     *  reference container, optionally forcing it visible. The peek reparents a
     *  group's content container into the slide-out overlay; the always-rendered
     *  content is not reparented (its parent stays constant); it's re-anchored
     *  over the moving container and force-shown for the duration of the peek.
     *  `clip` (viewport rect) clips the overlay to the peek's reveal window so an
     *  `always` panel emerges from the strip's inner edge instead of sliding in
     *  from the screen edge; omit it to clear any clip. */
    repositionPanelOverlay(
        panel: IDockviewPanel,
        forceVisible: boolean,
        clip?: DOMRect
    ): void;
    /** Announce a message to assistive technology via the shared live region
     *  (no-op when no live-region service / `announcements: false`). */
    announce(message: string): void;
}

/** @internal */
export interface IAutoHideEdgeGroupService extends IDisposable {
    /** Peek (true) / close (false) the collapsed edge group at `position`. */
    peek(position: EdgeGroupPosition, peek: boolean): void;
    /** Pin (re-dock / expand) the edge group at `position`. */
    pin(position: EdgeGroupPosition): void;
    /** Auto-hide (collapse to strip) the edge group at `position`. */
    autoHide(position: EdgeGroupPosition): void;
}

// --- AutoEdgeGroup (drag-revealed two-band affordance) ---

/**
 * The narrow surface the two-band drag-reveal affordance needs from the host
 * (`DockviewComponent`). It reuses the existing `onWillShowOverlay` /
 * `onWillDrop` seams (no new core overlay code): on a layout-edge drag it
 * classifies the pointer into an outer "dock as edge group" band and an inner
 * "split the grid" band, drawing its own outer-band highlight and routing an
 * outer-band drop to `revealEdgeGroupWithData`. The inner band falls through to
 * core's default grid split.
 *
 * This service is what makes `dockToEdgeGroups` do anything: core implements no
 * part of it, and gates the widened activation band on this service's presence.
 *
 * @internal
 */
export interface IAutoEdgeGroupHost {
    readonly options: DockviewComponentOptions;
    /** Fires before an edge drop overlay is shown; the affordance draws its
     *  outer-band highlight (or lets the inner band render the core overlay). */
    readonly onWillShowOverlay: Event<DockviewWillShowOverlayLocationEvent>;
    /** Fires before a layout-edge drop commits; the affordance preempts the
     *  outer band and reveals an edge group. */
    readonly onWillDrop: Event<DockviewWillDropEvent>;
    /** The element the outer-band highlight mounts on (the shell / overlay root). */
    readonly overlayRoot: HTMLElement;
    /** Viewport rect of the docked content area (the drop-target element), to
     *  classify a pointer's edge band and position the highlight. */
    getDropZoneRect(): DOMRect;
    /** A panel / group drag of this dock is starting. */
    readonly onWillDragPanel: Event<TabDragEvent>;
    readonly onWillDragGroup: Event<GroupDragEvent>;
    /** Make `element` a layout-edge drop zone for `position` in both DnD
     *  backends, routed like the root edge band. Renders nothing. */
    createEdgeDropTarget(
        element: HTMLElement,
        position: EdgeGroupPosition
    ): IDisposable;
    /** The edge group at `position`, if one exists. */
    getEdgeGroupPanel(
        position: EdgeGroupPosition
    ): DockviewGroupPanel | undefined;
    /** Reveal (create-or-fill) the edge group at `position` and drop the dragged
     *  item into it. The primitive behind drag-revealed edges. */
    revealEdgeGroupWithData(
        position: EdgeGroupPosition,
        data: { groupId: string; panelId?: string | null },
        options?: { autoHide?: boolean }
    ): void;
}

/** @internal */
export interface IAutoEdgeGroupService extends IDisposable {
    /** The standalone position resolver installed on the group content drop
     *  targets: marks the outer band of the content area as an `edge` cell (so a
     *  drop there routes to `dockToLayoutEdge` → reveal) and otherwise resolves
     *  the normal cursor quadrant. `undefined` when disabled. */
    readonly resolver: PositionResolver | undefined;
    /** Edge-band detection only: an `edge` cell when the pointer is in the outer
     *  band, else `null`. Used to compose with another resolver (e.g. the
     *  DnD compass): the outer edge reveals an edge group and everything
     *  else falls through to the other resolver. */
    resolveEdge(args: PositionResolverArgs): PositionResolverResult | null;
}

// --- MultiRowTabs ---

/**
 * The narrow surface the multi-row (wrapping) tabs service needs from the host
 * (`DockviewComponent`). The wrap layout itself is CSS; the service only toggles
 * the wrap class on a group's tab list, measures the wrapped row count, and asks
 * the host to relayout so the now-taller header shrinks the content area
 * (the free header-aware content-sizing seam does the actual subtraction). It
 * owns no tab model, overflow detection, or panel sizing math.
 *
 * @internal
 */
export interface IMultiRowTabsHost {
    readonly options: DockviewComponentOptions;
    /** Fires when any group is added; the service attaches a wrap controller. */
    readonly onDidAddGroup: Event<DockviewGroupPanel>;
    readonly onDidRemoveGroup: Event<DockviewGroupPanel>;
    /** Fires after `updateOptions`; the service re-applies wrap to every group
     *  so a runtime `overflow.mode` change takes effect. */
    readonly onDidOptionsChange: Event<void>;
    /**
     * The scrollable tab list element (`.dv-tabs-container`) for a group: the
     * element the wrap class is toggled on and whose child tab geometry the
     * row-count measurement reads. Undefined if the group has no tab header.
     */
    getTabsListElement(group: DockviewGroupPanel): HTMLElement | undefined;
    /**
     * Re-run a group's layout with its current dimensions so a header-height
     * change (a new wrapped row) propagates to the content + active panel. Wraps
     * the free `DockviewGroupPanel.relayout()`.
     */
    relayoutGroup(group: DockviewGroupPanel): void;
    /**
     * Force a set of the group's panels into the overflow dropdown regardless of
     * horizontal fit: the wrap controller's surplus set (the tabs on rows
     * beyond `overflow.maxRows`). In wrap mode nothing clips horizontally, so the
     * free `OverflowObserver` never surfaces these; this seam routes them to the
     * dropdown and re-evaluates it immediately. Passing `() => false` clears the
     * forcing.
     */
    setForcedOverflow(
        group: DockviewGroupPanel,
        fn: (panelId: string) => boolean
    ): void;
}

/** @internal */
export interface IMultiRowTabsService extends IDisposable {
    /** Whether wrap mode is currently active (`overflow.mode === 'wrap'`). */
    readonly enabled: boolean;
}

// --- PinnedTabs ---

/**
 * The narrow surface the pinned-tabs service reads from the host
 * (`DockviewComponent`). Pinned state itself lives on the panel
 * (`panel.api.isPinned`, mutated through the gated
 * `DockviewComponent.setPanelPinned`); the module only observes pinned-state
 * changes and re-orders each group's tab strip so pinned tabs render first. No
 * layout or sizing is touched.
 *
 * @internal
 */
export interface IPinnedTabsHost {
    /** The owning component's id: the `viewId` a within-component drag payload
     *  (`PanelTransfer`) carries, so the pinned second row can originate a drag
     *  the main strip's drop targets accept. */
    readonly id: string;
    readonly options: DockviewComponentOptions;
    readonly onDidAddGroup: Event<DockviewGroupPanel>;
    readonly onDidRemoveGroup: Event<DockviewGroupPanel>;
    /** Fires after `updateOptions`; the service re-applies the pinned-tabs
     *  presentation (mode / sticky) to every existing group so a runtime
     *  `pinnedTabs` change takes effect. New groups pick it up in
     *  `onDidAddGroup`; this retrofits the ones that already exist. */
    readonly onDidOptionsChange: Event<void>;
    /** Fires after a panel's pinned flag is mutated via the gated
     *  `setPanelPinned`; the service's sole trigger to re-order the strip. */
    readonly onDidPanelPinnedChange: Event<DockviewPanelPinnedChangeEvent>;
    /** Fires after a `fromJSON` restore completes; the service renders its
     *  pinned second rows. */
    readonly onDidLayoutFromJSON: Event<void>;
    /** Whether a middle-click closes a tab in `group`, so the pinned second
     *  row follows `tabCloseGestures.middleClick` and locking as the main
     *  strip does. */
    middleClickClosesTab(group: DockviewGroupPanel): boolean;
}

/**
 * Pinned-tabs module service. Its presence, with `pinnedTabs.enabled`, turns
 * pinning on (`DockviewComponent.isPinningActive`). Core keeps each tab strip
 * in step with pin state; the service owns the pinned UI and drop policy.
 *
 * @internal
 */
export interface IPinnedTabsService extends IDisposable {
    /** Where a header drop of `panelId` at `index` lands against the
     *  group's pin boundary: clamped to the right side, or, when
     *  `togglePinOnCrossBoundaryDrag` is on, at `index` with the pinned
     *  state flipped. Changes nothing itself; the drop applies the result. */
    resolveDrop(
        group: DockviewGroupPanel,
        panelId: string,
        index: number
    ): TabDropResolution;
}

/** Where a header drop lands once the pin boundary is applied. */
export interface TabDropResolution {
    readonly index: number;
    /** The pinned state the dropped tab takes, when the drop changes it. */
    readonly pinned?: boolean;
}

// --- AdvancedOverflow ---

/**
 * One rendered overflow row: the free `headerOverflow` tab renderer wrapped with
 * activate-on-click, built by core and reused by the advanced overflow list so
 * the row DOM + behaviour stay identical to the free dropdown.
 */
export interface IOverflowRow {
    /** The row wrapper (`.dv-tab`). Click-to-activate is already wired. */
    readonly element: HTMLElement;
    readonly panel: IDockviewPanel;
    /**
     * Expand the panel's tab group if collapsed, activate the panel (origin
     * `'user'`) and close the popover, identical to clicking the row. Used by
     * the keyboard controller (Enter).
     */
    activate(): void;
    /** Disposes the row's tab renderer. */
    dispose(): void;
}

/**
 * Core-provided builders handed to {@link IAdvancedOverflowService.renderOverflow}
 * so the module can rebuild the free dropdown body (rows + group headers) in a
 * custom order (search-filtered, MRU-ordered) without re-implementing the row
 * DOM, the group-header DOM, or the window-bound popover open/close. The popover
 * control stays in core so it renders in the correct document for popped-out
 * groups (a `getPopupServiceForGroup(group)`-bound `PopupService`).
 */
export interface IAdvancedOverflowRenderContext {
    /** Build a single overflow row for a panel id, or `undefined` if the panel
     *  no longer exists in the group. */
    buildRow(panelId: string): IOverflowRow | undefined;
    /** Build the group-header element for an overflow tab-group id, or
     *  `undefined` when it is not an overflow group. */
    buildGroupHeader(tabGroupId: string): HTMLElement | undefined;
    /** Build the "Pinned" section header shown above the pinned overflow rows
     *  (see {@link AdvancedOverflowRenderParams.pinnedOverflowTabs}). */
    buildPinnedHeader(): HTMLElement;
    /** The overflow tab-group id a panel belongs to, or `undefined`. Used to
     *  interleave group headers against the filtered set (same rule as free). */
    overflowGroupIdForPanel(panelId: string): string | undefined;
    /** Open `body` in the group's window-bound popover at the overflow button. */
    open(body: HTMLElement): void;
    /** Close the popover. Focus in it goes back to the overflow button. */
    close(): void;
    /** Accessible name for the list. */
    readonly listLabel: string;
}

/** The argument to {@link IAdvancedOverflowService.renderOverflow}. */
export interface AdvancedOverflowRenderParams {
    readonly group: DockviewGroupPanel;
    /** Overflow panel ids in free (tab DOM) order. */
    readonly overflowTabs: string[];
    /** Overflow tab-group ids. */
    readonly overflowTabGroups: string[];
    /** Pinned panel ids whose tabs have clipped out of the strip, rendered in
     *  a dedicated "Pinned" section at the top of the dropdown, above the search
     *  box and MRU list. Empty unless the PinnedTabs module is active and the
     *  pinned block itself overflows. */
    readonly pinnedOverflowTabs: string[];
    /** Core row/header builders + popover control (see the context type). */
    readonly context: IAdvancedOverflowRenderContext;
}

/**
 * The narrow surface the advanced overflow service reads from the host
 * (`DockviewComponent`). The service self-wires MRU tracking off these events;
 * the component never calls into it except through the rendering seam
 * (`renderOverflow`).
 *
 * @internal
 */
export interface IAdvancedOverflowHost {
    readonly options: DockviewComponentOptions;
    readonly onDidAddGroup: Event<DockviewGroupPanel>;
    readonly onDidRemoveGroup: Event<DockviewGroupPanel>;
    readonly onDidActivePanelChange: Event<DockviewActivePanelChangeEvent>;
}

/**
 * Advanced overflow module service. When registered, the tab-overflow dropdown
 * upgrades in place into a command-palette tab switcher (search + MRU +
 * keyboard). Absent, core renders the free flat list unchanged.
 *
 * @internal
 */
export interface IAdvancedOverflowService extends IDisposable {
    /** Build AND open the advanced overflow popover for a group. */
    renderOverflow(params: AdvancedOverflowRenderParams): void;
}

/** What the LazyRendering module (`renderer: 'lazy'`) reads from its component. */
export interface ILazyRenderingHost {
    readonly options: DockviewComponentOptions;
    readonly onDidRemovePanel: Event<IDockviewPanel>;
    readonly onDidOptionsChange: Event<void>;
    readonly onDidMaximizedGroupChange: Event<unknown>;
    hasMaximizedGroup(): boolean;
    isMaximizedGroup(group: DockviewGroupPanel): boolean;
}

/**
 * Decides when panels' content is created. Consulted once per panel, as it
 * is added or restored, before `options.deferContent`.
 */
export interface IContentLifecycleService extends IDisposable {
    /**
     * `true` to leave the panel's content uncreated (the service then calls
     * `panel.api.createContent()` when it wants it), `false` to create it
     * now, `undefined` to leave the decision to `options.deferContent`.
     */
    deferContent(panel: IDockviewPanel): boolean | undefined;
    /**
     * Drop what the service holds for `panel`. Called for a panel disposed
     * without `onDidRemovePanel`, which happens when a restore fails partway.
     */
    forgetPanel?(panel: IDockviewPanel): void;
}
