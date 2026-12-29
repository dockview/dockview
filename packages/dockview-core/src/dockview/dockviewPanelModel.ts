import { DefaultTab } from './components/tab/defaultTab';
import {
    GroupPanelPartInitParameters,
    IContentRenderer,
    ITabRenderer,
} from './types';
import { IDisposable } from '../lifecycle';
import { IDockviewComponent } from './dockviewComponent';
import { PanelUpdateEvent } from '../panel/types';
import { TabLocation } from './framework';

export interface IDockviewPanelModel extends IDisposable {
    readonly contentComponent: string;
    readonly tabComponent?: string;
    /**
     * The content renderer. While the content is deferred this is an empty
     * placeholder owned by dockview, swapped for the real renderer by
     * `createContent()`.
     */
    readonly content: IContentRenderer;
    /** Whether `createComponent` has run for the current content. */
    readonly isContentCreated: boolean;
    readonly tab: ITabRenderer;
    update(event: PanelUpdateEvent): void;
    layout(width: number, height: number): void;
    init(
        params: GroupPanelPartInitParameters,
        options?: { deferContent?: boolean }
    ): void;
    /**
     * Create and initialise the content with the latest params and size.
     * No-op when already created or before `init`.
     */
    createContent(): void;
    /** Dispose the content and return to the placeholder. */
    releaseContent(): void;
    createTabRenderer(tabLocation: TabLocation): ITabRenderer;
    setTitle(title: string): void;
}

/** Stands in for a panel's content until it is created. */
class PendingContent implements IContentRenderer {
    readonly element: HTMLElement;

    constructor() {
        this.element = document.createElement('div');
        this.element.className = 'dv-content-pending';
    }

    init(): void {
        // nothing to initialise
    }
}

export class DockviewPanelModel implements IDockviewPanelModel {
    private _content: IContentRenderer | undefined;
    private _pending: PendingContent | undefined;
    private readonly _tab: ITabRenderer;

    private _params: GroupPanelPartInitParameters | undefined;
    private _updateEvent: PanelUpdateEvent | undefined;
    private _size: { width: number; height: number } | undefined;

    get content(): IContentRenderer {
        if (this._content) {
            return this._content;
        }
        this._pending ??= new PendingContent();
        return this._pending;
    }

    get isContentCreated(): boolean {
        return this._content !== undefined;
    }

    get tab(): ITabRenderer {
        return this._tab;
    }

    constructor(
        private readonly accessor: IDockviewComponent,
        private readonly id: string,
        readonly contentComponent: string,
        readonly tabComponent?: string
    ) {
        this._tab = this.createTabComponent(this.id, tabComponent);
    }

    createTabRenderer(tabLocation: TabLocation): ITabRenderer {
        const cmp = this.createTabComponent(this.id, this.tabComponent);
        if (this._params) {
            cmp.init({ ...this._params, tabLocation });
        }
        if (this._updateEvent) {
            cmp.update?.(this._updateEvent);
        }

        return cmp;
    }

    init(
        params: GroupPanelPartInitParameters,
        options?: { deferContent?: boolean }
    ): void {
        this._params = params;

        if (!options?.deferContent) {
            this.createContent();
        }
        this.tab.init({ ...params, tabLocation: 'header' });
    }

    createContent(): void {
        if (this._content || !this._params) {
            return;
        }
        const content = this.createContentComponent(
            this.id,
            this.contentComponent
        );
        // `params` in the init parameters is the latest set, so a re-created
        // renderer starts from the panel's current state.
        content.init({
            ...this._params,
            params: this._updateEvent?.params ?? this._params.params,
        });
        this.layoutContent(content);
        this._pending?.element.remove();
        this._pending = undefined;
        this._content = content;
    }

    releaseContent(): void {
        const content = this._content;
        if (!content) {
            return;
        }
        this._content = undefined;
        content.element.remove();
        content.dispose?.();
    }

    setTitle(title: string): void {
        // keep the cached init params in sync so that tab renderers created
        // lazily after the title changes (e.g. for the header overflow
        // dropdown) see the current title rather than the stale original.
        if (this._params) {
            this._params.title = title;
        }
    }

    layout(width: number, height: number): void {
        this._size = { width, height };
        this.layoutContent(this._content);
    }

    /**
     * Content is laid out part way through changes to the layout, so an error
     * it throws is reported here instead of leaving the change half done.
     */
    private layoutContent(content: IContentRenderer | undefined): void {
        if (!this._size) {
            return;
        }
        try {
            content?.layout?.(this._size.width, this._size.height);
        } catch (err) {
            console.error(
                `dockview: the content of panel ${this.id} failed to lay out`,
                err
            );
        }
    }

    update(event: PanelUpdateEvent): void {
        this._updateEvent = event;

        this._content?.update?.(event);
        this.tab.update?.(event);
    }

    dispose(): void {
        this._content?.dispose?.();
        this.tab.dispose?.();
    }

    private createContentComponent(
        id: string,
        componentName: string
    ): IContentRenderer {
        return this.accessor.options.createComponent({
            id,
            name: componentName,
        });
    }

    private createTabComponent(
        id: string,
        componentName?: string
    ): ITabRenderer {
        const name = componentName ?? this.accessor.options.defaultTabComponent;

        if (name) {
            if (this.accessor.options.createTabComponent) {
                const component = this.accessor.options.createTabComponent({
                    id,
                    name,
                });

                if (component) {
                    return component;
                } else {
                    return new DefaultTab();
                }
            }

            console.warn(
                `dockview: tabComponent '${componentName}' was not found. falling back to the default tab.`
            );
        }

        return new DefaultTab();
    }
}
