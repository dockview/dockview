import { GridviewPanel } from './gridviewPanel';
import {
    Orientation,
    type VisibilityDistribution,
} from '../splitview/splitview';
import { CreateComponentOptions } from '../dockview/options';

export interface GridviewOptions {
    disableAutoResizing?: boolean;
    proportionalLayout?: boolean;
    orientation: Orientation;
    className?: string;
    hideBorders?: boolean;
    visibilityDistribution?: VisibilityDistribution;
    /**
     * Turns off sash double-click. By default, double-clicking a sash (or
     * double-tapping it) shares the space of the views on either side of it
     * evenly, and shift-double-click shares the space of every resizable
     * view in that row or column evenly. Can be changed at runtime with
     * `updateOptions`.
     */
    disableSashDoubleClick?: boolean;
}

export interface GridviewFrameworkOptions {
    createComponent: (options: CreateComponentOptions) => GridviewPanel;
}

export type GridviewComponentOptions = GridviewOptions &
    GridviewFrameworkOptions;

export const PROPERTY_KEYS_GRIDVIEW: (keyof GridviewOptions)[] = (() => {
    /**
     * by readong the keys from an empty value object TypeScript will error
     * when we add or remove new properties to `DockviewOptions`
     */
    const properties: Record<keyof GridviewOptions, undefined> = {
        disableAutoResizing: undefined,
        proportionalLayout: undefined,
        orientation: undefined,
        hideBorders: undefined,
        className: undefined,
        visibilityDistribution: undefined,
        disableSashDoubleClick: undefined,
    };

    return Object.keys(properties) as (keyof GridviewOptions)[];
})();
