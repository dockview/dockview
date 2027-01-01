import {
    Type,
    Injector,
    EnvironmentInjector,
    TemplateRef,
} from '@angular/core';
import {
    IContentRenderer,
    ITabRenderer,
    IWatermarkRenderer,
    IHeaderActionsRenderer,
    CreateComponentOptions,
    DockviewGroupPanel,
    GridviewPanel,
    SplitviewPanel,
    IPanePart,
} from 'dockview';
import { AngularRenderer, AngularRendererOptions } from './angular-renderer';
import { AngularHeaderActionsRenderer } from '../dockview/angular-header-actions-renderer';
import { AngularGridviewPanel } from '../gridview/angular-gridview-panel';
import { AngularSplitviewPanel } from '../splitview/angular-splitview-panel';

/**
 * Sentinel passed to dockview-core as its `defaultTabComponent` option name.
 * Core only calls `createTabComponent` when a name resolves, so the Angular
 * `defaultTabComponent` input is reached through this name (as React/Vue do).
 */
export const DEFAULT_ANGULAR_TAB = 'props.defaultTabComponent';

export class AngularFrameworkComponentFactory {
    constructor(
        private components: Record<string, Type<any> | TemplateRef<any>>,
        private readonly injector: Injector,
        private readonly environmentInjector?: EnvironmentInjector,
        private tabComponents?: Record<string, Type<any> | TemplateRef<any>>,
        private watermarkComponent?: Type<any> | TemplateRef<any>,
        private headerActionsComponents?: Record<
            string,
            Type<any> | TemplateRef<any>
        >,
        private defaultTabComponent?: Type<any> | TemplateRef<any>
    ) {}

    /**
     * Refresh the component maps in place so that rebinding an `@Input()`
     * component map (e.g. `[components]`) after init is honoured. The core
     * calls the factory live on each panel creation, so updating these
     * references is enough. No re-init required.
     */
    updateComponents(maps: {
        components: Record<string, Type<any> | TemplateRef<any>>;
        tabComponents?: Record<string, Type<any> | TemplateRef<any>>;
        watermarkComponent?: Type<any> | TemplateRef<any>;
        headerActionsComponents?: Record<string, Type<any> | TemplateRef<any>>;
        defaultTabComponent?: Type<any> | TemplateRef<any>;
    }): void {
        this.components = maps.components;
        this.tabComponents = maps.tabComponents;
        this.watermarkComponent = maps.watermarkComponent;
        this.headerActionsComponents = maps.headerActionsComponents;
        this.defaultTabComponent = maps.defaultTabComponent;
    }

    private panelOptions(
        name: string,
        bindComponentParams: boolean
    ): AngularRendererOptions {
        const component = this.components[name];
        if (!component) {
            throw new Error(
                `Component '${name}' not found in component registry`
            );
        }

        return {
            component,
            injector: this.injector,
            environmentInjector: this.environmentInjector,
            bindComponentParams,
        };
    }

    createDockviewComponent(
        options: CreateComponentOptions,
        bindComponentParams = false
    ): IContentRenderer {
        return new AngularRenderer(
            this.panelOptions(options.name, bindComponentParams)
        );
    }

    createGridviewComponent(
        options: CreateComponentOptions,
        bindComponentParams = false
    ): GridviewPanel {
        return new AngularGridviewPanel(
            options.id,
            options.name,
            this.panelOptions(options.name, bindComponentParams)
        );
    }

    createSplitviewComponent(
        options: CreateComponentOptions,
        bindComponentParams = false
    ): SplitviewPanel {
        return new AngularSplitviewPanel(
            options.id,
            options.name,
            this.panelOptions(options.name, bindComponentParams)
        );
    }

    createPaneviewComponent(
        options: CreateComponentOptions,
        bindComponentParams = false
    ): IPanePart {
        return new AngularRenderer({
            ...this.panelOptions(options.name, bindComponentParams),
            extraInputs: ['title'],
        });
    }

    createTabComponent(
        options: CreateComponentOptions
    ): ITabRenderer | undefined {
        let component =
            options.name === DEFAULT_ANGULAR_TAB
                ? this.defaultTabComponent
                : this.tabComponents?.[options.name];

        if (!component && this.defaultTabComponent) {
            component = this.defaultTabComponent;
        }

        if (!component) {
            return undefined;
        }

        const renderer = new AngularRenderer({
            component,
            injector: this.injector,
            environmentInjector: this.environmentInjector,
        });

        return renderer;
    }

    createWatermarkComponent(): IWatermarkRenderer {
        if (!this.watermarkComponent) {
            throw new Error('Watermark component not provided');
        }

        const renderer = new AngularRenderer({
            component: this.watermarkComponent,
            injector: this.injector,
            environmentInjector: this.environmentInjector,
        });

        return renderer;
    }

    createHeaderActionsComponent(
        name: string,
        group: DockviewGroupPanel
    ): IHeaderActionsRenderer | undefined {
        const component = this.headerActionsComponents?.[name];
        if (!component) {
            return undefined;
        }

        // Dedicated renderer (not AngularRenderer) so the component instance
        // receives the full IDockviewHeaderActionsProps surface and stays in
        // sync with group/panel state via event subscriptions.
        return new AngularHeaderActionsRenderer(
            component,
            group,
            this.injector,
            this.environmentInjector
        );
    }
}
