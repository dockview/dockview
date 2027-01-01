import { DockviewApi } from '../api/component.api';
import {
    DockviewPanelApi,
    DockviewPanelApiImpl,
} from '../api/dockviewPanelApi';
import { GroupviewPanelState, IGroupPanelInitParameters } from './types';
import { DockviewGroupPanel } from './dockviewGroupPanel';
import { CompositeDisposable, IDisposable } from '../lifecycle';
import { IPanel, PanelUpdateEvent, Parameters } from '../panel/types';
import { DockviewPanelModel, IDockviewPanelModel } from './dockviewPanelModel';
import { DockviewComponent } from './dockviewComponent';
import { DockviewPanelRenderer } from '../overlay/overlayRenderContainer';
import { WillFocusEvent } from '../api/panelApi';
import { Constraints } from '../gridview/gridviewPanel';

export interface IDockviewPanel extends IDisposable, IPanel {
    readonly view: IDockviewPanelModel;
    readonly group: DockviewGroupPanel;
    readonly api: DockviewPanelApi;
    readonly title: string | undefined;
    readonly params: Parameters | undefined;
    readonly minimumWidth?: number;
    readonly minimumHeight?: number;
    readonly maximumWidth?: number;
    readonly maximumHeight?: number;
    /** Whether the tab is pinned: `false` while pinning is off. The same as
     *  `api.isPinned`. */
    readonly isPinned: boolean;
    readonly isHidden: boolean;
    /** The stored pin, kept while pinning is off.
     *  @internal */
    readonly hasStoredPin: boolean;
    setPinned(pinned: boolean): void;
    setHidden(hidden: boolean): void;
    updateParentGroup(group: DockviewGroupPanel): void;
    updateFromStateModel(state: GroupviewPanelState): void;
    init(params: IGroupPanelInitParameters): void;
    toJSON(): GroupviewPanelState;
    setTitle(title: string): void;
    update(event: PanelUpdateEvent): void;
    runEvents(): void;
    updateVisibility(): void;
}

export class DockviewPanel
    extends CompositeDisposable
    implements IDockviewPanel
{
    readonly api: DockviewPanelApiImpl;

    private _group: DockviewGroupPanel;
    private _params?: Parameters;
    private _title: string | undefined;
    private _renderer: DockviewPanelRenderer | undefined;
    private _pinned = false;
    private _hidden = false;
    private _releasing = false;

    private _minimumWidth: number | undefined;
    private _minimumHeight: number | undefined;
    private _maximumWidth: number | undefined;
    private _maximumHeight: number | undefined;

    get params(): Parameters | undefined {
        return this._params;
    }

    get title(): string | undefined {
        return this._title;
    }

    get isPinned(): boolean {
        return this.api.isPinned;
    }

    /**
     * The stored pin: saved with the layout and kept while pinning is off,
     * so the pin comes back when it is turned on again.
     *
     * @internal
     */
    get hasStoredPin(): boolean {
        return this._pinned;
    }

    get isHidden(): boolean {
        return this._hidden;
    }

    get group(): DockviewGroupPanel {
        return this._group;
    }

    get renderer(): DockviewPanelRenderer {
        return this._renderer ?? this.accessor.renderer;
    }

    get minimumWidth(): number | undefined {
        return this._minimumWidth;
    }

    get minimumHeight(): number | undefined {
        return this._minimumHeight;
    }

    get maximumWidth(): number | undefined {
        return this._maximumWidth;
    }

    get maximumHeight(): number | undefined {
        return this._maximumHeight;
    }

    constructor(
        public readonly id: string,
        component: string,
        tabComponent: string | undefined,
        private readonly accessor: DockviewComponent,
        private readonly containerApi: DockviewApi,
        group: DockviewGroupPanel,
        readonly view: IDockviewPanelModel,
        options: { renderer?: DockviewPanelRenderer } & Partial<Constraints>
    ) {
        super();
        this._renderer = options.renderer;
        if (options.renderer === 'lazy') {
            accessor.reportLazyRenderer();
        }
        this._group = group;
        this._minimumWidth = options.minimumWidth;
        this._minimumHeight = options.minimumHeight;
        this._maximumWidth = options.maximumWidth;
        this._maximumHeight = options.maximumHeight;

        this.api = new DockviewPanelApiImpl(
            this,
            this._group,
            accessor,
            component,
            tabComponent
        );

        this.addDisposables(
            this.api.onActiveChange(() => {
                accessor.setActivePanel(this);
            }),
            this.api.onDidSizeChange((event) => {
                // forward the resize event to the group since if you want to resize a panel
                // you are actually just resizing the panels parent which is the group
                this.group.api.setSize(event);
            }),
            this.api.onDidRendererChange(() => {
                this.group.model.rerender(this);
            })
        );
    }

    /**
     * Create the panel's tab and, unless deferred, its content. If either
     * throws, the panel is discarded before the error is rethrown.
     */
    public init(params: IGroupPanelInitParameters): void {
        this._params = params.params;
        // set before the decision to defer the content, which may read the title
        this.setTitle(params.title);

        try {
            this.view.init(
                {
                    ...params,
                    api: this.api,
                    containerApi: this.containerApi,
                },
                { deferContent: this.accessor.shouldDeferContent(this) }
            );
        } catch (err) {
            this.accessor.discardPanel(this);
            throw err;
        }
    }

    /**
     * Create the content if it doesn't exist, mounted the way the panel's
     * renderer mounts content.
     */
    createContent(): void {
        if (this.api.isDisposed || this.view.isContentCreated) {
            return;
        }
        (this.view as DockviewPanelModel).createContent();
        this.contentChanged();
    }

    /**
     * Dispose the content (its state is lost) and leave the panel without any
     * until `createContent()` is called. The panel, its tab and its place in
     * the layout are unchanged.
     */
    releaseContent(): void {
        if (
            this._releasing ||
            this.api.isDisposed ||
            !this.view.isContentCreated
        ) {
            return;
        }
        this._releasing = true;
        try {
            this.api._onWillReleaseContent.fire({ panel: this });
        } finally {
            this._releasing = false;
        }
        // a listener may have released or disposed the panel already
        if (this.api.isDisposed || !this.view.isContentCreated) {
            return;
        }
        if (
            this.renderer === 'onlyWhenVisible' &&
            this.view.content.element.parentElement
        ) {
            this.view.content.onHide?.();
        }
        (this.view as DockviewPanelModel).releaseContent();
        this.contentChanged();
    }

    private contentChanged(): void {
        // Mount the new element (or placeholder) the way the panel's renderer
        // mounts content.
        if (this.group.model.containsPanel(this)) {
            this.group.model.rerender(this);
        }
        this.api._onDidContentChange.fire({
            isCreated: this.view.isContentCreated,
        });
    }

    focus(): void {
        const event = new WillFocusEvent();
        this.api._onWillFocus.fire(event);

        if (event.defaultPrevented) {
            return;
        }

        if (!this.api.isActive) {
            this.api.setActive();
        }
    }

    public toJSON(): GroupviewPanelState {
        return <GroupviewPanelState>{
            id: this.id,
            contentComponent: this.view.contentComponent,
            tabComponent: this.view.tabComponent,
            params:
                Object.keys(this._params || {}).length > 0
                    ? this._params
                    : undefined,
            title: this.title,
            renderer: this._renderer,
            minimumHeight: this._minimumHeight,
            maximumHeight: this._maximumHeight,
            minimumWidth: this._minimumWidth,
            maximumWidth: this._maximumWidth,
            // Emit only when pinned so existing layouts stay byte-stable.
            pinned: this._pinned ? true : undefined,
            // Likewise for hidden.
            hidden: this._hidden ? true : undefined,
        };
    }

    setTitle(title: string): void {
        const didTitleChange = title !== this.title;

        if (didTitleChange) {
            this._title = title;
            // keep the view-model's cached init params in sync so that tab
            // renderers constructed lazily (e.g. the header overflow
            // dropdown via createTabRenderer) see the updated title
            // (#914).
            this.view.setTitle(title);
            this.api._onDidTitleChange.fire({ title });
        }
    }

    /**
     * Set the stored pin flag, ungated (restore and tab group joins use it).
     * The flag counts only while pinning is active; the panel api's
     * `onDidChangePinned` fires when the pin it reports changes. The public,
     * gated entry point is `panel.api.setPinned`.
     */
    setPinned(pinned: boolean): void {
        if (this._pinned === pinned) {
            return;
        }
        const wasPinned = this.api.isPinned;
        this._pinned = pinned;
        if (this.api.isPinned !== wasPinned) {
            this.api._onDidChangePinned.fire({ isPinned: this.api.isPinned });
        }
    }

    /**
     * Low-level hidden-state mutation. Sets the flag and fires the panel-api
     * event; it does not touch the group. The public entry point is
     * `panel.api.setHidden` → `DockviewComponent.setPanelHidden`, which also
     * asks the group to drop or restore the tab and re-pick its active panel.
     * Deserialization drives this directly before the panel joins its group,
     * at which point `doAddPanel` honours the flag.
     */
    setHidden(hidden: boolean): void {
        if (this._hidden === hidden) {
            return;
        }
        this._hidden = hidden;
        this.api._onDidHiddenChange.fire({ isHidden: hidden });
    }

    setRenderer(renderer: DockviewPanelRenderer): void {
        const didChange = renderer !== this.renderer;

        if (didChange) {
            if (renderer === 'lazy') {
                this.accessor.reportLazyRenderer();
            }
            this._renderer = renderer;
            this.api._onDidRendererChange.fire({
                renderer: renderer,
            });
        }
    }

    public update(event: PanelUpdateEvent): void {
        this._params = {
            ...this._params,
            ...event.params,
        };

        /**
         * delete new keys that have a value of undefined,
         * allow values of null
         */
        for (const key of Object.keys(event.params)) {
            if (event.params[key] === undefined) {
                delete this._params[key];
            }
        }

        this.view.update({
            params: this._params,
        });
        this.accessor.fireLayoutChange('panelParameters');
    }

    updateFromStateModel(state: GroupviewPanelState): void {
        this._maximumHeight = state.maximumHeight;
        this._minimumHeight = state.minimumHeight;
        this._maximumWidth = state.maximumWidth;
        this._minimumWidth = state.minimumWidth;

        // Replace the params wholesale rather than merging via `update`:
        // deserialization must restore exactly the saved params, so stale keys
        // present on the reused live panel but absent from the saved state
        // don't leak through (matching the fresh-panel `init` path).
        this._params = state.params ?? {};
        this.view.update({ params: this._params });

        this.setTitle(state.title ?? this.id);
        this.setRenderer(state.renderer ?? this.accessor.renderer);
        // The stored flag loads whether or not pinning is on.
        this.setPinned(state.pinned ?? false);
        this.setHidden(state.hidden ?? false);

        // state.contentComponent;
        // state.tabComponent;
    }

    public updateParentGroup(group: DockviewGroupPanel): void {
        this._group = group;
        this.api.group = this._group;
        // active and visible state are reported by `runEvents`, once the
        // group has the panel
    }

    /**
     * Whether the panel is on screen in the layout: the active panel of a
     * visible group, or of a shown, collapsed edge group that is peeking. A
     * collapsed or hidden edge group reports `isVisible: false` itself.
     */
    private computeIsVisible(): boolean {
        const group = this._group;
        if (!group.model.isPanelActive(this)) {
            return false;
        }
        if (group.api.isVisible) {
            return true;
        }
        const location = group.api.location;
        return (
            location.type === 'edge' &&
            group.api.isPeeking() &&
            this.accessor.isEdgeGroupVisible(location.position)
        );
    }

    updateVisibility(): void {
        const isVisible = this.computeIsVisible();
        if (this.api.isVisible !== isVisible) {
            this.api._onDidVisibilityChange.fire({ isVisible });
        }
    }

    runEvents(): void {
        const isPanelActive = this._group.model.isPanelActive(this);
        const isActive = this.group.api.isActive && isPanelActive;

        if (this.api.isActive !== isActive) {
            this.api._onDidActiveChange.fire({ isActive });
        }

        this.updateVisibility();
    }

    public layout(width: number, height: number): void {
        // `width`/`height` are the content-area dimensions (the group box minus
        // the header), computed by DockviewGroupPanelModel.contentDimensions().
        this.api._onDidDimensionChange.fire({
            width,
            height: height,
        });

        this.view.layout(width, height);
    }

    public dispose(): void {
        this.api.dispose();
        this.view.dispose();
    }
}
