import {
    CompositeDisposable,
    IDisposable,
    MutableDisposable,
} from '../lifecycle';
import {
    IView,
    LayoutPriority,
    Orientation,
    Sizing,
    Splitview,
    SplitViewOptions,
} from './splitview';
import { SplitviewComponentOptions } from './options';
import { BaseComponentOptions, Parameters } from '../panel/types';
import { Emitter, Event } from '../events';
import { LayoutChangeEvent, LayoutChangeReason } from '../types';
import { SplitviewPanel, ISplitviewPanel } from './splitviewPanel';
import { Resizable } from '../resizable';
import { Classnames } from '../dom';
import { fromExtent, toExtent } from './gapShare';

export interface SerializedSplitviewPanelData {
    id: string;
    component: string;
    minimumSize?: number;
    maximumSize?: number;
    params?: { [index: string]: any };
}

export interface SerializedSplitviewPanel {
    snap?: boolean;
    priority?: LayoutPriority;
    data: SerializedSplitviewPanelData;
    size: number;
    /** Absent/true = visible; false = the panel was hidden via setVisible and
     *  `size` holds its cached pre-hide size. */
    visible?: boolean;
}

export interface SerializedSplitview {
    orientation: Orientation;
    size: number;
    activeView?: string;
    views: SerializedSplitviewPanel[];
}

export interface AddSplitviewComponentOptions<T extends Parameters = Parameters>
    extends BaseComponentOptions<T> {
    index?: number;
    minimumSize?: number;
    maximumSize?: number;
}

export interface ISplitviewComponent extends IDisposable {
    readonly minimumSize: number;
    readonly maximumSize: number;
    readonly height: number;
    readonly width: number;
    readonly length: number;
    readonly orientation: Orientation;
    readonly onDidAddView: Event<IView>;
    readonly onDidRemoveView: Event<IView>;
    readonly onDidLayoutFromJSON: Event<void>;
    readonly panels: SplitviewPanel[];
    updateOptions(options: Partial<SplitViewOptions>): void;
    addPanel<T extends object = Parameters>(
        options: AddSplitviewComponentOptions<T>
    ): ISplitviewPanel;
    layout(width: number, height: number): void;
    onDidLayoutChange: Event<LayoutChangeEvent>;
    toJSON(): SerializedSplitview;
    fromJSON(serializedSplitview: SerializedSplitview): void;
    focus(): void;
    getPanel(id: string): ISplitviewPanel | undefined;
    removePanel(panel: ISplitviewPanel, sizing?: Sizing): void;
    setVisible(panel: ISplitviewPanel, visible: boolean): void;
    movePanel(from: number, to: number): void;
    clear(): void;
}

/**
 * A high-level implementation of splitview that works using 'panels'
 */
export class SplitviewComponent
    extends Resizable
    implements ISplitviewComponent
{
    private readonly _splitviewChangeDisposable = new MutableDisposable();
    private _splitview!: Splitview;
    private _activePanel: SplitviewPanel | undefined;
    private readonly _panels = new Map<string, IDisposable>();
    private _options: SplitviewComponentOptions;

    private readonly _onDidLayoutfromJSON = new Emitter<void>();
    readonly onDidLayoutFromJSON: Event<void> = this._onDidLayoutfromJSON.event;

    private readonly _onDidAddView = new Emitter<IView>();
    readonly onDidAddView = this._onDidAddView.event;

    private readonly _onDidRemoveView = new Emitter<IView>();
    readonly onDidRemoveView = this._onDidRemoveView.event;

    private readonly _onDidLayoutChange = new Emitter<LayoutChangeEvent>();
    readonly onDidLayoutChange: Event<LayoutChangeEvent> =
        this._onDidLayoutChange.event;

    /** Why the layout changed so far in the operation that is running. */
    private _pendingReasons: Set<LayoutChangeReason> | undefined;

    private readonly _classNames: Classnames;

    get panels(): SplitviewPanel[] {
        return this.splitview.getViews();
    }

    get options(): SplitviewComponentOptions {
        return this._options;
    }

    get length(): number {
        return this._panels.size;
    }

    get orientation(): Orientation {
        return this.splitview.orientation;
    }

    get splitview(): Splitview {
        return this._splitview;
    }

    set splitview(value: Splitview) {
        if (this._splitview) {
            this._splitview.dispose();
        }

        this._splitview = value;

        this._splitviewChangeDisposable.value = new CompositeDisposable(
            this._splitview.onDidSashEnd(() =>
                this.fireLayoutChange('geometry')
            ),
            this._splitview.onDidAddView((e) => {
                this.fireLayoutChange('structure');
                this._onDidAddView.fire(e);
            }),
            this._splitview.onDidRemoveView((e) => {
                this.fireLayoutChange('structure');
                this._onDidRemoveView.fire(e);
            })
        );
    }

    get minimumSize(): number {
        return this.splitview.minimumSize;
    }

    get maximumSize(): number {
        return this.splitview.maximumSize;
    }

    get height(): number {
        return this.splitview.orientation === Orientation.HORIZONTAL
            ? this.splitview.orthogonalSize
            : this.splitview.size;
    }

    get width(): number {
        return this.splitview.orientation === Orientation.HORIZONTAL
            ? this.splitview.size
            : this.splitview.orthogonalSize;
    }

    constructor(container: HTMLElement, options: SplitviewComponentOptions) {
        super(document.createElement('div'), options.disableAutoResizing);
        this.element.style.height = '100%';
        this.element.style.width = '100%';

        this._classNames = new Classnames(this.element);
        this._classNames.setClassNames(options.className ?? '');

        // the container is owned by the third-party, do not modify/delete it
        container.appendChild(this.element);

        this._options = options;

        this.splitview = new Splitview(this.element, options);

        this.addDisposables(
            this._onDidAddView,
            this._onDidLayoutfromJSON,
            this._onDidRemoveView,
            this._onDidLayoutChange
        );

        // Seed the layout from the element now that construction is complete,
        // so anything built before the ResizeObserver first reports sizes
        // against the real dimensions rather than zero.
        this.layoutFromElement();
    }

    updateOptions(options: Partial<SplitviewComponentOptions>): void {
        if ('className' in options) {
            this._classNames.setClassNames(options.className ?? '');
        }

        if ('disableAutoResizing' in options) {
            this.disableResizing = options.disableAutoResizing ?? false;
        }

        if (
            typeof options.orientation === 'string' &&
            options.orientation !== this.splitview.orientation
        ) {
            this.splitview.orientation = options.orientation;
            // each panel maps (size, orthogonalSize) to (width, height) from
            // its own orientation, so it must follow the splitview's before
            // the relayout below
            for (const panel of this.panels) {
                panel.orientation = options.orientation;
            }
        }

        this._options = { ...this.options, ...options };

        if ('margin' in options) {
            this.splitview.margin = options.margin ?? 0;
        }

        if ('visibilityDistribution' in options) {
            this.splitview.visibilityDistribution =
                options.visibilityDistribution ?? 'last';
        }

        if ('disableSashDoubleClick' in options) {
            this.splitview.disableSashDoubleClick =
                !!options.disableSashDoubleClick;
        }

        this.splitview.layout(
            this.splitview.size,
            this.splitview.orthogonalSize
        );
    }

    /**
     * Run `operation` and report the changes it makes as one layout change
     * when it is done, so a listener never saves a layout halfway through.
     */
    private batchLayoutChanges<T>(operation: () => T): T {
        if (this._pendingReasons) {
            return operation();
        }

        const reasons = new Set<LayoutChangeReason>();
        this._pendingReasons = reasons;
        try {
            return operation();
        } finally {
            this._pendingReasons = undefined;
            if (reasons.size > 0) {
                this._onDidLayoutChange.fire({ reasons });
            }
        }
    }

    private fireLayoutChange(reason: LayoutChangeReason): void {
        this.batchLayoutChanges(() => this._pendingReasons!.add(reason));
    }

    focus(): void {
        this._activePanel?.focus();
    }

    movePanel(from: number, to: number): void {
        this.batchLayoutChanges(() => this.splitview.moveView(from, to));
    }

    setVisible(panel: SplitviewPanel, visible: boolean): void {
        const index = this.panels.indexOf(panel);
        this.splitview.setViewVisible(index, visible);
        this.fireLayoutChange('geometry');
    }

    setActive(panel: SplitviewPanel, skipFocus?: boolean): void {
        if (this._activePanel !== panel) {
            this._activePanel = panel;
            this.fireLayoutChange('activePanel');
        }

        this.panels
            .filter((v) => v !== panel)
            .forEach((v) => {
                v.api._onDidActiveChange.fire({ isActive: false });
            });
        panel.api._onDidActiveChange.fire({ isActive: true });
        if (!skipFocus) {
            panel.focus();
        }
    }

    removePanel(panel: SplitviewPanel, sizing?: Sizing): void {
        this.batchLayoutChanges(() => this.doRemovePanel(panel, sizing));
    }

    private doRemovePanel(panel: SplitviewPanel, sizing?: Sizing): void {
        const item = this._panels.get(panel.id);

        if (!item) {
            throw new Error(`unknown splitview panel ${panel.id}`);
        }

        // the view goes first: a sizing removeView rejects then changes nothing
        const index = this.panels.indexOf(panel);
        const removedView = this.splitview.removeView(index, sizing);

        item.dispose();
        this._panels.delete(panel.id);
        removedView.dispose();

        const panels = this.panels;
        if (panels.length > 0) {
            this.setActive(panels[panels.length - 1]);
        } else {
            this._activePanel = undefined;
        }
    }

    getPanel(id: string): SplitviewPanel | undefined {
        return this.panels.find((view) => view.id === id);
    }

    addPanel<T extends object = Parameters>(
        options: AddSplitviewComponentOptions<T>
    ): SplitviewPanel {
        return this.batchLayoutChanges(() => this.doAddPanel(options));
    }

    private doAddPanel<T extends object = Parameters>(
        options: AddSplitviewComponentOptions<T>
    ): SplitviewPanel {
        if (this._panels.has(options.id)) {
            throw new Error(`panel ${options.id} already exists`);
        }

        const view = this.options.createComponent({
            id: options.id,
            name: options.component,
        });

        view.orientation = this.splitview.orientation;

        view.init({
            params: options.params ?? {},
            minimumSize: options.minimumSize,
            maximumSize: options.maximumSize,
            snap: options.snap,
            priority: options.priority,
            accessor: this,
        });

        const size: Sizing | number =
            typeof options.size === 'number' ? options.size : Sizing.Distribute;
        const index =
            typeof options.index === 'number' ? options.index : undefined;

        this.splitview.addView(view, size, index);

        this.doAddView(view);
        this.setActive(view);

        return view;
    }

    layout(width: number, height: number): void {
        const [size, orthogonalSize] =
            this.splitview.orientation === Orientation.HORIZONTAL
                ? [width, height]
                : [height, width];
        this.splitview.layout(size, orthogonalSize);
    }

    private doAddView(view: SplitviewPanel): void {
        const disposable = new CompositeDisposable(
            view.api.onDidFocusChange((event) => {
                if (!event.isFocused) {
                    return;
                }
                this.setActive(view, true);
            }),
            view.api.onDidSizeChange(() => this.fireLayoutChange('geometry')),
            view.api.onDidConstraintsChangeInternal(() =>
                this.fireLayoutChange('geometry')
            ),
            view.onDidUpdate(() => this.fireLayoutChange('panelParameters'))
        );

        this._panels.set(view.id, disposable);
    }

    toJSON(): SerializedSplitview {
        const panels = this.splitview.getViews<SplitviewPanel>();

        // A view persists its extent: its rendered size plus an even share of
        // the gaps between the visible views, so the sizes sum to the
        // splitview's and do not depend on the theme's gap. A hidden view
        // persists the extent it would take if shown.
        const margin = this.splitview.margin;
        const visibleCount = panels.filter((_, i) =>
            this.splitview.isViewVisible(i)
        ).length;

        const views: SerializedSplitviewPanel[] = panels.map((view, i) => {
            // a hidden view reports size 0; its pre-hide size is cached
            const cachedVisibleSize =
                this.splitview.getViewCachedVisibleSize(i);
            const hidden = typeof cachedVisibleSize === 'number';
            return {
                size: hidden
                    ? toExtent(cachedVisibleSize, margin, visibleCount + 1)
                    : toExtent(
                          this.splitview.getViewSize(i),
                          margin,
                          visibleCount
                      ),
                data: view.toJSON(),
                snap: !!view.snap,
                priority: view.priority,
                ...(hidden ? { visible: false } : {}),
            };
        });

        return {
            views,
            activeView: this._activePanel?.id,
            size: this.splitview.size,
            orientation: this.splitview.orientation,
        };
    }

    fromJSON(serializedSplitview: SerializedSplitview): void {
        this.batchLayoutChanges(() => this.doFromJSON(serializedSplitview));
    }

    private doFromJSON(serializedSplitview: SerializedSplitview): void {
        this.clear();
        this.fireLayoutChange('structure');

        const { views, orientation, size, activeView } = serializedSplitview;

        const queue: Function[] = [];

        const width = this.width;
        const height = this.height;

        // persisted sizes are extents (see `toJSON`); lay out at the rendered
        // size they stand for
        const margin = this.options.margin ?? 0;
        const visibleCount = views.filter(
            (view) => view.visible !== false
        ).length;

        this.splitview = new Splitview(this.element, {
            orientation,
            proportionalLayout: this.options.proportionalLayout,
            styles: this.options.styles,
            margin: this.options.margin,
            visibilityDistribution: this.options.visibilityDistribution,
            disableSashDoubleClick: this.options.disableSashDoubleClick,
            descriptor: {
                size,
                views: views.map((view) => {
                    const data = view.data;

                    if (this._panels.has(data.id)) {
                        throw new Error(`panel ${data.id} already exists`);
                    }

                    const panel = this.options.createComponent({
                        id: data.id,
                        name: data.component,
                    });
                    // the views are laid out before they are initialised
                    panel.api.setConstraints({
                        minimumSize: data.minimumSize,
                        maximumSize: data.maximumSize,
                    });

                    queue.push(() => {
                        panel.init({
                            params: data.params ?? {},
                            minimumSize: data.minimumSize,
                            maximumSize: data.maximumSize,
                            snap: view.snap,
                            priority: view.priority,
                            accessor: this,
                        });
                        // the descriptor adds the view hidden without telling
                        // it, so sync the panel api's isVisible state here
                        if (view.visible === false) {
                            panel.setVisible(false);
                        }
                    });

                    panel.orientation = orientation;

                    this.doAddView(panel);
                    setTimeout(() => {
                        // the original onDidAddView events are missed since they are fired before we can subcribe to them
                        this._onDidAddView.fire(panel);
                    }, 0);

                    return {
                        size: fromExtent(
                            view.size,
                            margin,
                            view.visible === false
                                ? visibleCount + 1
                                : visibleCount
                        ),
                        view: panel,
                        visible: view.visible,
                    };
                }),
            },
        });

        this.layout(width, height);

        queue.forEach((f) => f());

        if (typeof activeView === 'string') {
            const panel = this.getPanel(activeView);
            if (panel) {
                this.setActive(panel);
            }
        }

        this._onDidLayoutfromJSON.fire();
    }

    clear(): void {
        this.batchLayoutChanges(() => this.doClear());
    }

    private doClear(): void {
        for (const disposable of this._panels.values()) {
            disposable.dispose();
        }

        this._panels.clear();
        this._activePanel = undefined;

        while (this.splitview.length > 0) {
            const view = this.splitview.removeView(0, Sizing.Distribute, true);
            view.dispose();
        }
    }

    dispose(): void {
        for (const disposable of this._panels.values()) {
            disposable.dispose();
        }

        this._panels.clear();

        const views = this.splitview.getViews();

        this._splitviewChangeDisposable.dispose();
        this.splitview.dispose();

        for (const view of views) {
            view.dispose();
        }

        this.element.remove();

        super.dispose();
    }
}
