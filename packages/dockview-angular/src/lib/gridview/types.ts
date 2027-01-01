import { TemplateRef, Type } from '@angular/core';
import { GridviewOptions, GridviewApi } from 'dockview';

export interface GridviewAngularReadyEvent {
    api: GridviewApi;
}

export interface GridviewAngularOptions extends GridviewOptions {
    components: Record<string, Type<any> | TemplateRef<any>>;
    /** Bind individual params to declared inputs on newly created components. */
    bindComponentParams?: boolean;
}

export interface GridviewAngularEvents {
    ready: GridviewAngularReadyEvent;
}

// Re-export commonly used types from dockview
export { GridviewApi, GridviewOptions } from 'dockview';
