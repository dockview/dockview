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

/** What the header tab renderer last passed to `setTooltip`. */
export interface TabTooltipState {
    value?: string;
    shouldDisplay?: () => boolean;
}

const NOOP_SET_TOOLTIP = (): void => {
    // overflow-dropdown renderers get no tooltip
};

export interface IDockviewPanelModel extends IDisposable {
    readonly contentComponent: string;
    readonly tabComponent?: string;
    readonly content: IContentRenderer;
    readonly tab: ITabRenderer;
    update(event: PanelUpdateEvent): void;
    layout(width: number, height: number): void;
    init(params: GroupPanelPartInitParameters): void;
    createTabRenderer(tabLocation: TabLocation): ITabRenderer;
    setTitle(title: string): void;
    /**
     * The header tab renderer's `setTooltip` state. Kept on the model, not
     * the `Tab`, because the strip recreates `Tab`s (moves, reorders) while
     * the renderer lives on.
     */
    readonly tabTooltip?: TabTooltipState | undefined;
}

export class DockviewPanelModel implements IDockviewPanelModel {
    private readonly _content: IContentRenderer;
    private readonly _tab: ITabRenderer;

    private _params: GroupPanelPartInitParameters | undefined;
    private _updateEvent: PanelUpdateEvent | undefined;
    private _tabTooltip: TabTooltipState | undefined;

    get tabTooltip(): TabTooltipState | undefined {
        return this._tabTooltip;
    }

    get content(): IContentRenderer {
        return this._content;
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
        this._content = this.createContentComponent(this.id, contentComponent);
        this._tab = this.createTabComponent(this.id, tabComponent);
    }

    createTabRenderer(tabLocation: TabLocation): ITabRenderer {
        const cmp = this.createTabComponent(this.id, this.tabComponent);
        if (this._params) {
            cmp.init({
                ...this._params,
                tabLocation,
                setTooltip: NOOP_SET_TOOLTIP,
            });
        }
        if (this._updateEvent) {
            cmp.update?.(this._updateEvent);
        }

        return cmp;
    }

    init(params: GroupPanelPartInitParameters): void {
        this._params = params;

        this.content.init(params);
        this.tab.init({
            ...params,
            tabLocation: 'header',
            setTooltip: (value?: string, shouldDisplay?: () => boolean) => {
                this._tabTooltip =
                    value === undefined && shouldDisplay === undefined
                        ? undefined
                        : { value, shouldDisplay };
            },
        });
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
        this.content.layout?.(width, height);
    }

    update(event: PanelUpdateEvent): void {
        this._updateEvent = event;

        this.content.update?.(event);
        this.tab.update?.(event);
    }

    dispose(): void {
        this.content.dispose?.();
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
