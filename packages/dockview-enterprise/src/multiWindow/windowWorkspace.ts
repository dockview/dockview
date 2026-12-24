import {
    type DockviewApi,
    DockviewCompositeDisposable as CompositeDisposable,
    DockviewDisposable as Disposable,
    type SerializedDockview,
} from 'dockview';
import type { MultiWindowTransport } from './transport';

const DEFAULT_DEBOUNCE_MS = 300;

export interface WindowWorkspaceOptions {
    buildDefaults(windowId: string): void | Promise<void>;
    debounceMs?: number;
}

export class WindowWorkspace extends CompositeDisposable {
    private readonly _api: DockviewApi;
    private readonly _transport: MultiWindowTransport;
    private readonly _debounceMs: number;
    private readonly _buildDefaults: WindowWorkspaceOptions['buildDefaults'];
    private _timer: ReturnType<typeof setTimeout> | undefined;

    constructor(
        api: DockviewApi,
        transport: MultiWindowTransport,
        options: WindowWorkspaceOptions
    ) {
        super();
        this._api = api;
        this._transport = transport;
        this._debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS;
        this._buildDefaults = options.buildDefaults;
        this.addDisposables(Disposable.from(() => clearTimeout(this._timer)));
    }

    /** Resolves once the window holds its initial layout. */
    async restore(): Promise<{ restored: boolean }> {
        const windowId = this._transport.windowId;
        let layout: SerializedDockview | null = null;
        try {
            layout = await this._transport.loadLayout();
        } catch (err: unknown) {
            console.error(
                'dockview: no layout from the orchestrator; building defaults.',
                err
            );
        }

        if (this.isDisposed) {
            return { restored: false };
        }

        let restored = false;
        let failed = false;
        if (layout) {
            try {
                this._api.fromJSON(layout);
                restored = true;
            } catch (err: unknown) {
                console.error(
                    'dockview: could not restore the layout; building defaults. The stored layout is kept until this window changes.',
                    err
                );
                failed = true;
                this._api.clear();
                await this._tryBuildDefaults(windowId);
            }
        } else {
            await this._tryBuildDefaults(windowId);
        }

        // Report only from here, so a half-built layout is never written back.
        if (!this.isDisposed) {
            if (failed) {
                this._startReportingOnChange();
            } else {
                this._startReporting();
            }
        }
        return { restored };
    }

    private _startReporting(): void {
        this.addDisposables(
            this._api.onDidLayoutChange(() => this._scheduleReport())
        );
        this._scheduleReport();
    }

    /** Defaults alone, or a resize, would overwrite the layout that failed. */
    private _startReportingOnChange(): void {
        const start = () => {
            waiting.dispose();
            this._startReporting();
        };
        const waiting = new CompositeDisposable(
            this._api.onDidAddPanel(start),
            this._api.onDidRemovePanel(start),
            this._api.onDidMovePanel(start),
            this._api.onDidAddGroup(start),
            this._api.onDidRemoveGroup(start)
        );
        this.addDisposables(waiting);
    }

    private async _tryBuildDefaults(windowId: string): Promise<void> {
        try {
            await this._buildDefaults(windowId);
        } catch (err: unknown) {
            console.error('dockview: could not build the default layout.', err);
        }
    }

    private _scheduleReport(): void {
        clearTimeout(this._timer);
        this._timer = setTimeout(() => {
            this._transport
                .reportLayout(this._api.toJSON())
                .catch((err: unknown) => {
                    console.warn('dockview: layout refused.', err);
                });
        }, this._debounceMs);
    }
}
