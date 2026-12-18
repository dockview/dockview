import {
    DockviewCompositeDisposable as CompositeDisposable,
    defineModule,
    type DockviewComponent,
    type DockviewModule,
    type IContentLifecycleService,
    type IDockviewPanel,
    type IDisposable,
} from 'dockview';

interface Entry {
    readonly panel: IDockviewPanel;
    readonly disposable: IDisposable;
    /** Monotonic tick of the last time the panel was shown. */
    lastShown: number;
    timer?: ReturnType<typeof setTimeout>;
}

/**
 * `renderer: 'lazy'`: a panel's content is created the first time the panel
 * is shown and then kept like `'always'`. With `keepAlive` limits, hidden
 * panels' content is released (least recently shown first, or after a time
 * hidden) and created again on the next show.
 */
export class KeepAliveService implements IContentLifecycleService {
    private readonly entries = new Map<IDockviewPanel, Entry>();
    private readonly disposable: CompositeDisposable;
    private tick = 0;

    constructor(private readonly host: DockviewComponent) {
        this.disposable = new CompositeDisposable(
            host.onDidRemovePanel((panel) => this.untrack(panel)),
            host.onDidOptionsChange(() => this.enforceCount())
        );
    }

    deferContent(panel: IDockviewPanel): boolean | undefined {
        this.track(panel);
        if (panel.api.renderer !== 'lazy') {
            return undefined;
        }
        // `isVisible` is not settled while the panel is being added or
        // restored; read it once the operation has finished.
        queueMicrotask(() => this.createIfShown(panel));
        return true;
    }

    dispose(): void {
        for (const entry of this.entries.values()) {
            this.clearTimer(entry);
            entry.disposable.dispose();
        }
        this.entries.clear();
        this.disposable.dispose();
    }

    private track(panel: IDockviewPanel): void {
        if (this.entries.has(panel)) {
            return;
        }
        const entry: Entry = {
            panel,
            lastShown: panel.api.isVisible ? ++this.tick : 0,
            disposable: new CompositeDisposable(
                panel.api.onDidVisibilityChange(({ isVisible }) => {
                    if (isVisible) {
                        this.shown(entry);
                    } else {
                        this.hidden(entry);
                    }
                }),
                panel.api.onDidRendererChange(({ renderer }) => {
                    // Leaving 'lazy' restores the renderer's eager creation.
                    if (renderer !== 'lazy') {
                        this.clearTimer(entry);
                        panel.api.createContent();
                    }
                })
            ),
        };
        this.entries.set(panel, entry);
    }

    private untrack(panel: IDockviewPanel): void {
        const entry = this.entries.get(panel);
        if (entry) {
            this.clearTimer(entry);
            entry.disposable.dispose();
            this.entries.delete(panel);
        }
    }

    private createIfShown(panel: IDockviewPanel): void {
        const entry = this.entries.get(panel);
        if (entry && panel.api.isVisible) {
            this.shown(entry);
        }
    }

    private shown(entry: Entry): void {
        this.clearTimer(entry);
        entry.lastShown = ++this.tick;
        if (entry.panel.api.renderer === 'lazy') {
            entry.panel.api.createContent();
        }
    }

    private hidden(entry: Entry): void {
        if (!this.evictable(entry.panel)) {
            return;
        }
        const ms = this.host.options.keepAlive?.maxHiddenMs;
        if (ms !== undefined) {
            this.clearTimer(entry);
            entry.timer = setTimeout(() => {
                entry.timer = undefined;
                if (!entry.panel.api.isVisible) {
                    entry.panel.api.releaseContent();
                }
            }, ms);
        }
        this.enforceCount();
    }

    private evictable(panel: IDockviewPanel): boolean {
        return panel.api.renderer === 'lazy' && panel.api.isContentCreated;
    }

    private enforceCount(): void {
        const max = this.host.options.keepAlive?.maxHidden;
        if (max === undefined) {
            return;
        }
        const hidden = [...this.entries.values()]
            .filter((e) => !e.panel.api.isVisible && this.evictable(e.panel))
            .sort((a, b) => a.lastShown - b.lastShown);
        for (const entry of hidden.slice(0, Math.max(0, hidden.length - max))) {
            this.clearTimer(entry);
            entry.panel.api.releaseContent();
        }
    }

    private clearTimer(entry: Entry): void {
        if (entry.timer !== undefined) {
            clearTimeout(entry.timer);
            entry.timer = undefined;
        }
    }
}

export const KeepAliveModule: DockviewModule<DockviewComponent> = defineModule<
    'contentLifecycleService',
    DockviewComponent
>({
    name: 'KeepAlive',
    options: ['keepAlive', 'defaultRenderer'],
    serviceKey: 'contentLifecycleService',
    create: (host) => new KeepAliveService(host),
});
