import { PaneTransfer } from '../dnd/dataTransfer';
import { Position } from '../dnd/droptarget';
import { CreateComponentOptions } from '../dockview/options';
import { AcceptableEvent, IAcceptableEvent } from '../events';
import { IPanePart, IPaneviewPanel } from './paneviewPanel';

export interface PaneviewOptions {
    disableAutoResizing?: boolean;
    disableDnd?: boolean;
    className?: string;
    /**
     * Turns off sash double-click. By default, double-clicking a sash (or
     * double-tapping it) shares the space of the nearest expanded pane on
     * each side evenly, looking past collapsed panes, and shift-double-click
     * shares the space of every expanded pane evenly. Can be changed at
     * runtime with `updateOptions`.
     */
    disableSashDoubleClick?: boolean;
}

export interface PaneviewFrameworkOptions {
    createComponent: (options: CreateComponentOptions) => IPanePart;
    createHeaderComponent?: (
        options: CreateComponentOptions
    ) => IPanePart | undefined;
}

export type PaneviewComponentOptions = PaneviewOptions &
    PaneviewFrameworkOptions;

export const PROPERTY_KEYS_PANEVIEW: (keyof PaneviewOptions)[] = (() => {
    /**
     * by readong the keys from an empty value object TypeScript will error
     * when we add or remove new properties to `DockviewOptions`
     */
    const properties: Record<keyof PaneviewOptions, undefined> = {
        disableAutoResizing: undefined,
        disableDnd: undefined,
        className: undefined,
        disableSashDoubleClick: undefined,
    };

    return Object.keys(properties) as (keyof PaneviewOptions)[];
})();

export interface PaneviewDndOverlayEvent extends IAcceptableEvent {
    /** Narrow with `'dataTransfer' in event`: `instanceof` fails in a popout. */
    nativeEvent: DragEvent | PointerEvent;
    position: Position;
    panel: IPaneviewPanel;
    getData: () => PaneTransfer | undefined;
}

export class PaneviewUnhandledDragOverEvent
    extends AcceptableEvent
    implements PaneviewDndOverlayEvent
{
    constructor(
        readonly nativeEvent: DragEvent | PointerEvent,
        readonly position: Position,
        readonly getData: () => PaneTransfer | undefined,
        readonly panel: IPaneviewPanel
    ) {
        super();
    }
}
