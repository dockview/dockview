import { Emitter, Event } from '../events';
import { isDocumentVisible, onDidDocumentVisibilityChange } from '../dom';
import { GridviewPanelApiImpl, GridviewPanelApi } from './gridviewPanelApi';
import { DockviewGroupPanel } from '../dockview/dockviewGroupPanel';
import { CompositeDisposable, MutableDisposable } from '../lifecycle';
import { DockviewPanel, IDockviewPanel } from '../dockview/dockviewPanel';
import { DockviewComponent } from '../dockview/dockviewComponent';
import { DockviewPanelRenderer } from '../overlay/overlayRenderContainer';
import {
    DockviewGroupMoveParams,
    DockviewGroupPanelLocationChangeEvent,
} from './dockviewGroupPanelApi';
import { DockviewGroupLocation } from '../dockview/dockviewGroupPanelModel';
import { DockviewPanelPlacement } from '../dockview/options';
import { resolvePanelPlacement } from '../dockview/panelPlacement';

export interface TitleEvent {
    readonly title: string;
}

export interface PinnedChangeEvent {
    readonly isPinned: boolean;
}

export interface HiddenChangeEvent {
    readonly isHidden: boolean;
}

export interface RendererChangedEvent {
    readonly renderer: DockviewPanelRenderer;
}

export interface ContentChangeEvent {
    /** Whether the panel's content now exists. */
    readonly isCreated: boolean;
}

export interface WillReleaseContentEvent {
    readonly panel: IDockviewPanel;
}

export interface ActiveGroupEvent {
    readonly isActive: boolean;
}

export interface WindowVisibilityEvent {
    readonly isWindowVisible: boolean;
}

export interface GroupChangedEvent {
    // empty
}

export interface DockviewPanelMoveParams
    extends DockviewGroupMoveParams,
        DockviewPanelPlacement {}

export interface DockviewPanelApi
    extends Omit<
        GridviewPanelApi,
        // omit properties that do not make sense here
        'setVisible' | 'setConstraints' | 'onDidConstraintsChange'
    > {
    /**
     * The id of the tab component renderer
     *
     * Undefined if no custom tab renderer is provided
     */
    readonly tabComponent: string | undefined;
    readonly group: DockviewGroupPanel;
    readonly isGroupActive: boolean;
    readonly renderer: DockviewPanelRenderer;
    readonly title: string | undefined;
    /**
     * Whether this panel's tab is pinned. Pinned tabs render before unpinned
     * tabs, never overflow, and resist cross-boundary reorder. Needs the
     * PinnedTabs module and `pinnedTabs.enabled`: while pinning is off this
     * reads `false`, and a pin set before comes back when it is turned on
     * again (`onDidChangePinned` fires both times).
     */
    readonly isPinned: boolean;
    /**
     * Whether this panel is hidden. A hidden panel stays in its group (it
     * keeps its position, params and group membership and is still listed in
     * `group.panels` / `api.panels`) but has no tab and can't be the active
     * panel, so it is skipped by tab navigation and never rendered. It is
     * serialized as `hidden: true` so a layout round-trips it. Hiding the
     * active panel activates the group's most recently used visible panel; a
     * group whose panels are all hidden shows its watermark. Distinct from
     * {@link isVisible}, which reports whether the panel is the one currently
     * shown in its group and flips on every tab switch.
     */
    readonly isHidden: boolean;
    readonly onDidActiveGroupChange: Event<ActiveGroupEvent>;
    readonly onDidGroupChange: Event<GroupChangedEvent>;
    readonly onDidTitleChange: Event<TitleEvent>;
    readonly onDidChangePinned: Event<PinnedChangeEvent>;
    readonly onDidHiddenChange: Event<HiddenChangeEvent>;
    readonly onDidRendererChange: Event<RendererChangedEvent>;
    readonly location: DockviewGroupLocation;
    readonly onDidLocationChange: Event<DockviewGroupPanelLocationChangeEvent>;
    /**
     * Whether the window the panel is in is visible: the main window, or its
     * popout window. `false` while that window is minimised or in a background
     * tab. Browsers differ on a window covered by other windows: some report
     * it as hidden, others as visible.
     *
     * Separate from `isVisible`, which is about the layout: the panel is on
     * screen when both are `true`.
     */
    readonly isWindowVisible: boolean;
    readonly onDidWindowVisibilityChange: Event<WindowVisibilityEvent>;
    /**
     * Whether the panel's content (`createComponent` and the framework
     * component) exists. `false` while its creation is deferred, or after
     * `releaseContent()`.
     */
    readonly isContentCreated: boolean;
    /** Fires after the content is created or released. */
    readonly onDidContentChange: Event<ContentChangeEvent>;
    /**
     * Fires before the content is released, while it still exists, so the app
     * can save its state.
     */
    readonly onWillReleaseContent: Event<WillReleaseContentEvent>;
    /**
     * Create the panel's content now if it doesn't exist. It is mounted the way
     * the panel's renderer mounts content. No-op when it exists.
     */
    createContent(): void;
    /**
     * Dispose the panel's content (its state is lost) and leave the panel
     * without content until `createContent()` is called. The panel, its tab
     * and its place in the layout are unchanged. No-op when it doesn't exist.
     */
    releaseContent(): void;
    close(): void;
    setTitle(title: string): void;
    /**
     * Pin or unpin this panel's tab. No-op (warns once) when the PinnedTabs
     * module is not registered, and dormant unless `pinnedTabs.enabled` is set.
     */
    setPinned(pinned: boolean): void;
    /**
     * Hide or show this panel's tab and content without removing the panel
     * from the layout. See {@link isHidden}. Showing a panel restores its
     * tab in place; it only becomes active if its group had nothing else to
     * show. `setActive()` on a hidden panel is a no-op.
     */
    setHidden(hidden: boolean): void;
    setRenderer(renderer: DockviewPanelRenderer): void;
    moveTo(options: DockviewPanelMoveParams): void;
    maximize(): void;
    isMaximized(): boolean;
    exitMaximized(): void;
    /**
     * If you require the Window object
     */
    getWindow(): Window;
}

export class DockviewPanelApiImpl
    extends GridviewPanelApiImpl
    implements DockviewPanelApi
{
    private _group: DockviewGroupPanel;
    private readonly _tabComponent: string | undefined;

    readonly _onDidTitleChange = new Emitter<TitleEvent>();
    readonly onDidTitleChange = this._onDidTitleChange.event;

    readonly _onDidChangePinned = new Emitter<PinnedChangeEvent>();
    readonly onDidChangePinned = this._onDidChangePinned.event;

    readonly _onDidHiddenChange = new Emitter<HiddenChangeEvent>();
    readonly onDidHiddenChange = this._onDidHiddenChange.event;

    private readonly _onDidActiveGroupChange = new Emitter<ActiveGroupEvent>();
    readonly onDidActiveGroupChange = this._onDidActiveGroupChange.event;

    private readonly _onDidGroupChange = new Emitter<GroupChangedEvent>();
    readonly onDidGroupChange = this._onDidGroupChange.event;

    readonly _onDidContentChange = new Emitter<ContentChangeEvent>();
    readonly onDidContentChange = this._onDidContentChange.event;

    readonly _onWillReleaseContent = new Emitter<WillReleaseContentEvent>();
    readonly onWillReleaseContent = this._onWillReleaseContent.event;

    readonly _onDidRendererChange = new Emitter<RendererChangedEvent>();
    readonly onDidRendererChange = this._onDidRendererChange.event;

    private readonly _onDidLocationChange =
        new Emitter<DockviewGroupPanelLocationChangeEvent>();
    readonly onDidLocationChange: Event<DockviewGroupPanelLocationChangeEvent> =
        this._onDidLocationChange.event;

    private readonly _onDidWindowVisibilityChange =
        new Emitter<WindowVisibilityEvent>();
    readonly onDidWindowVisibilityChange =
        this._onDidWindowVisibilityChange.event;

    private readonly groupEventsDisposable = new MutableDisposable();
    private readonly windowVisibilityDisposable = new MutableDisposable();
    private _windowDocument!: Document;
    private _isWindowVisible = true;

    get isWindowVisible(): boolean {
        return this._isWindowVisible;
    }

    get location(): DockviewGroupLocation {
        return this.group.api.location;
    }

    get title(): string | undefined {
        return this.panel.title;
    }

    get isPinned(): boolean {
        return this.panel.hasStoredPin && this.accessor.isPinningActive;
    }

    get isHidden(): boolean {
        return this.panel.isHidden;
    }

    get isGroupActive(): boolean {
        return this.group.isActive;
    }

    get renderer(): DockviewPanelRenderer {
        return this.panel.renderer;
    }

    get isContentCreated(): boolean {
        return this.panel.view.isContentCreated;
    }

    createContent(): void {
        this.panel.createContent();
    }

    releaseContent(): void {
        this.panel.releaseContent();
    }

    set group(value: DockviewGroupPanel) {
        if (this._group !== value) {
            const wasGroupActive = this._group.isActive;

            this._group = value;

            this._onDidGroupChange.fire({});

            this.setupGroupEventListeners();

            // The old group never re-fires its state, so a panel crossing
            // groups of differing active state must report that crossing itself.
            if (wasGroupActive !== this.isGroupActive) {
                this._onDidActiveGroupChange.fire({
                    isActive: this.isGroupActive,
                });
            }

            this.fireLocationChange();
        }
    }

    get group(): DockviewGroupPanel {
        return this._group;
    }

    get tabComponent(): string | undefined {
        return this._tabComponent;
    }

    constructor(
        private readonly panel: DockviewPanel,
        group: DockviewGroupPanel,
        private readonly accessor: DockviewComponent,
        component: string,
        tabComponent?: string
    ) {
        super(panel.id, component);

        // not on screen until its group shows it, so a renderer's `init()`,
        // which runs before the panel is opened, sees `false`
        this._isVisible = false;

        this._tabComponent = tabComponent;

        this.initialize(panel);

        this._group = group;
        this.setupGroupEventListeners();
        this.trackWindowVisibility();

        this.addDisposables(
            this.groupEventsDisposable,
            this.windowVisibilityDisposable,
            this._onDidWindowVisibilityChange,
            this._onDidRendererChange,
            this._onDidContentChange,
            this._onWillReleaseContent,
            this._onDidTitleChange,
            this._onDidChangePinned,
            this._onDidHiddenChange,
            this._onDidGroupChange,
            this._onDidActiveGroupChange,
            this._onDidLocationChange
        );
    }

    getWindow(): Window {
        return this.group.api.getWindow();
    }

    override setActive(): void {
        if (this.panel.isHidden) {
            // A hidden panel has no tab to show; activating it would render
            // content the app asked to keep out of reach. Show it first.
            console.warn(
                `dockview: cannot activate hidden panel '${this.panel.id}'; call setHidden(false) first`
            );
            return;
        }

        // A bare `panel.api.setActive()` from application code is a
        // programmatic activation. Tag it `'api'` so `onDidActivePanelChange`
        // reports the correct origin; user-gesture call sites that route
        // through here wrap the call in `withOrigin('user')` first, which wins.
        this.accessor.withOrigin('api', () => super.setActive());
    }

    moveTo(options: DockviewPanelMoveParams): void {
        const at = resolvePanelPlacement(options);

        // Programmatic relocation: tag it `'api'` so the `'move'` layout
        // mutation reports the correct origin. User-gesture moves (DnD) drive
        // `accessor.moveGroupOrPanel` directly and keep the default `'user'`.
        this.accessor.withOrigin('api', () =>
            this.accessor.moveGroupOrPanel({
                from: { groupId: this._group.id, panelId: this.panel.id },
                to: {
                    group: options.group ?? this._group,
                    position: options.position ?? 'center',
                    at,
                },
                skipSetActive: options.skipSetActive,
            })
        );
    }

    /** Not in {@link DockviewPanelApi}: a panel has the size of its group. */
    override setConstraints(): void {
        throw new Error(
            'dockview: constraints apply to groups, use panel.group.api.setConstraints'
        );
    }

    setTitle(title: string): void {
        this.panel.setTitle(title);
    }

    setPinned(pinned: boolean): void {
        this.accessor.setPanelPinned(this.panel, pinned);
    }

    setHidden(hidden: boolean): void {
        this.accessor.setPanelHidden(this.panel, hidden);
    }

    setRenderer(renderer: DockviewPanelRenderer): void {
        this.panel.setRenderer(renderer);
    }

    close(): void {
        this.group.model.closePanel(this.panel);
    }

    maximize(): void {
        this.group.api.maximize();
    }

    isMaximized(): boolean {
        return this.group.api.isMaximized();
    }

    exitMaximized(): void {
        this.group.api.exitMaximized();
    }

    /**
     * Report that this panel's location may have moved.
     *
     * A relocation touches the location more than once - the panel is
     * reparented into the destination group, then that group is tagged with
     * the location it ends up at - so the event is coalesced to the end of the
     * enclosing layout mutation and reports where the panel actually settled.
     * Firing each signal as it happened surfaced an intermediate `grid`
     * location the panel was never in, at a point where it was in neither
     * group's panel list. Outside a mutation this fires straight away.
     */
    private fireLocationChange(): void {
        this.accessor.deferLocationChange(this, () => {
            if (this.isDisposed) {
                return;
            }

            this.trackWindowVisibility();
            this._onDidLocationChange.fire({ location: this.location });
        });
    }

    /**
     * Listen to the document of the window the panel's group is in: its
     * popout window's, otherwise the dock's. Read from the group's location
     * rather than from where its element is attached, which lags the location
     * while a group moves between windows. `rootElement.ownerDocument` rather
     * than `getWindow()`, which returns the script's window, not the one
     * holding a dock mounted in another document.
     */
    private trackWindowVisibility(): void {
        const location = this.group.api.location;
        const doc =
            (location.type === 'popout'
                ? location.getWindow()?.document
                : undefined) ?? this.accessor.rootElement.ownerDocument;
        if (doc !== this._windowDocument) {
            this._windowDocument = doc;
            this.windowVisibilityDisposable.value =
                onDidDocumentVisibilityChange(doc, (isVisible) =>
                    this.setWindowVisible(isVisible)
                );
        }
        this.setWindowVisible(isDocumentVisible(doc));
    }

    private setWindowVisible(isWindowVisible: boolean): void {
        if (isWindowVisible !== this._isWindowVisible) {
            this._isWindowVisible = isWindowVisible;
            this._onDidWindowVisibilityChange.fire({ isWindowVisible });
        }
    }

    private setupGroupEventListeners() {
        // Seeded from the group the panel is now in: an already-active group
        // never re-fires its active state, so a tracker seeded from anything
        // else swallows the next real change.
        let _trackGroupActive = this.isGroupActive;

        this.groupEventsDisposable.value = new CompositeDisposable(
            // Group visibility covers grid / floating hide and edge collapse
            // or hide; peek shows a collapsed edge group's active panel.
            this.group.api.onDidVisibilityChange(() => {
                this.panel.updateVisibility();
            }),
            this.group.api.onDidPeekChange(() => {
                this.panel.updateVisibility();
            }),
            this.group.api.onDidLocationChange(() => {
                if (this.group !== this.panel.group) {
                    return;
                }
                this.fireLocationChange();
            }),
            this.group.api.onDidActiveChange(() => {
                if (this.group !== this.panel.group) {
                    return;
                }

                if (_trackGroupActive !== this.isGroupActive) {
                    _trackGroupActive = this.isGroupActive;
                    this._onDidActiveGroupChange.fire({
                        isActive: this.isGroupActive,
                    });
                }
            })
        );
    }
}
