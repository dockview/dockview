import {
    DockviewCompositeDisposable as CompositeDisposable,
    defineModule,
    type DockviewComponent,
    type DockviewModule,
    type IContentLifecycleService,
    type DockviewIDisposable as IDisposable,
    type IDockviewPanel,
} from 'dockview';

interface Entry {
    readonly panel: IDockviewPanel;
    readonly disposable: IDisposable;
    /** Order of the last show, for releasing the least recently shown. */
    lastShown: number;
    timer?: ReturnType<typeof setTimeout>;
}

/**
 * `renderer: 'lazy'`: a panel's content is created the first time the panel
 * is shown and then kept like `'always'`. With `keepAlive` limits, the content
 * of hidden lazy panels is released, least recently shown first or after a
 * time hidden, and created again on the next show.
 */
export class KeepAliveService implements IContentLifecycleService {
    private readonly entries = new Map<IDockviewPanel, Entry>();
    private readonly disposable: CompositeDisposable;
    private showCount = 0;

    constructor(private readonly host: DockviewComponent) {
        this.disposable = new CompositeDisposable(
            host.onDidRemovePanel((panel) => this.untrack(panel)),
            host.onDidOptionsChange(() => this.enforceMaxHidden())
        );
    }

    deferContent(panel: IDockviewPanel): boolean | undefined {
        this.track(panel);
        // A lazy panel is created by its first `onDidVisibilityChange`.
        return panel.api.renderer === 'lazy' ? true : undefined;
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
            lastShown: 0,
            disposable: new CompositeDisposable(
                panel.api.onDidVisibilityChange(({ isVisible }) => {
                    if (isVisible) {
                        this.shown(entry);
                    } else {
                        this.hidden(entry);
                    }
                }),
                panel.api.onDidRendererChange(({ renderer }) => {
                    if (renderer !== 'lazy') {
                        this.clearTimer(entry);
                        this.create(panel);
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

    private shown(entry: Entry): void {
        this.clearTimer(entry);
        entry.lastShown = ++this.showCount;
        if (entry.panel.api.renderer === 'lazy') {
            this.create(entry.panel);
        }
    }

    private hidden(entry: Entry): void {
        if (!this.isReleasable(entry.panel)) {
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
        this.enforceMaxHidden();
    }

    /**
     * Creating content runs the app's component code, which can throw (an
     * unknown component name, say). Log it rather than let it escape the
     * visibility event that triggered it and break the panel's activation.
     */
    private create(panel: IDockviewPanel): void {
        try {
            panel.api.createContent();
        } catch (err) {
            console.error(
                `dockview: could not create the content of panel '${panel.id}'`,
                err
            );
        }
    }

    private isReleasable(panel: IDockviewPanel): boolean {
        return panel.api.renderer === 'lazy' && panel.api.isContentCreated;
    }

    private enforceMaxHidden(): void {
        const max = this.host.options.keepAlive?.maxHidden;
        if (max === undefined) {
            return;
        }
        const hidden = [...this.entries.values()]
            .filter(
                (entry) =>
                    !entry.panel.api.isVisible && this.isReleasable(entry.panel)
            )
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
