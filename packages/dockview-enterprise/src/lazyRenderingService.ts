import {
    DockviewCompositeDisposable as CompositeDisposable,
    defineModule,
    type DockviewModule,
    type IContentLifecycleService,
    type DockviewIDisposable as IDisposable,
    type IDockviewPanel,
    type ILazyRenderingHost,
} from 'dockview';

/** Longer `setTimeout` delays overflow and fire at once. */
const MAX_TIMEOUT_MS = 2_147_483_647;

interface Entry {
    readonly panel: IDockviewPanel;
    readonly disposable: IDisposable;
    /** Order of the last hide, for releasing the one hidden longest ago. */
    lastHidden: number;
    /** The content is uncreated because this service deferred or released it. */
    pending: boolean;
    /** The renderer last seen, to act only when it moves into or out of lazy. */
    lazy: boolean;
    timer?: ReturnType<typeof setTimeout>;
}

/**
 * `renderer: 'lazy'`: a panel's content is created the first time the panel
 * is shown and then kept like `'always'`. With `lazyRendering` limits, the content
 * of hidden lazy panels is released, the one hidden longest ago first or
 * after a time hidden, and created again on the next show.
 */
export class LazyRenderingService implements IContentLifecycleService {
    private readonly entries = new Map<IDockviewPanel, Entry>();
    private readonly disposable: CompositeDisposable;
    private hideCount = 0;
    private maxCached: number | undefined;

    constructor(private readonly host: ILazyRenderingHost) {
        this.maxCached = host.options.lazyRendering?.maxCached;
        this.disposable = new CompositeDisposable(
            host.onDidRemovePanel((panel) => this.untrack(panel)),
            host.onDidOptionsChange(() => this.optionsChanged())
        );
    }

    deferContent(panel: IDockviewPanel): boolean | undefined {
        const entry = this.track(panel);
        if (panel.api.renderer !== 'lazy') {
            return undefined;
        }
        // created by the panel's first `onDidVisibilityChange`
        entry.pending = true;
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

    private track(panel: IDockviewPanel): Entry {
        const existing = this.entries.get(panel);
        if (existing) {
            return existing;
        }
        const entry: Entry = {
            panel,
            lastHidden: 0,
            pending: false,
            lazy: panel.api.renderer === 'lazy',
            disposable: new CompositeDisposable(
                panel.api.onDidVisibilityChange(({ isVisible }) => {
                    if (isVisible) {
                        this.shown(entry);
                    } else {
                        entry.lastHidden = ++this.hideCount;
                        this.hidden(entry);
                    }
                }),
                panel.api.onDidRendererChange(() => this.rendererChanged(entry))
            ),
        };
        this.entries.set(panel, entry);
        return entry;
    }

    private untrack(panel: IDockviewPanel): void {
        const entry = this.entries.get(panel);
        if (entry) {
            this.clearTimer(entry);
            entry.disposable.dispose();
            this.entries.delete(panel);
        }
    }

    private optionsChanged(): void {
        // `defaultRenderer` can move panels into or out of lazy
        for (const entry of this.entries.values()) {
            this.rendererChanged(entry);
        }
        const maxCached = this.host.options.lazyRendering?.maxCached;
        if (maxCached !== this.maxCached) {
            this.maxCached = maxCached;
            this.enforceMaxCached();
        }
    }

    private rendererChanged(entry: Entry): void {
        const lazy = entry.panel.api.renderer === 'lazy';
        if (lazy === entry.lazy) {
            return;
        }
        entry.lazy = lazy;
        if (!lazy) {
            this.clearTimer(entry);
            this.createPending(entry);
        } else if (entry.panel.api.isVisible) {
            // shown without content the app's deferContent held back
            this.create(entry);
        } else {
            this.hidden(entry);
        }
    }

    private shown(entry: Entry): void {
        this.clearTimer(entry);
        if (entry.pending || entry.panel.api.renderer === 'lazy') {
            this.create(entry);
        }
    }

    private hidden(entry: Entry): void {
        if (!this.isReleasable(entry.panel)) {
            return;
        }
        const ms = this.host.options.lazyRendering?.releaseAfterMs;
        if (ms !== undefined && ms <= MAX_TIMEOUT_MS) {
            this.clearTimer(entry);
            entry.timer = setTimeout(() => {
                entry.timer = undefined;
                this.release(entry);
            }, ms);
        }
        this.enforceMaxCached();
    }

    private createPending(entry: Entry): void {
        if (entry.pending) {
            this.create(entry);
        }
    }

    /**
     * Creating content runs the app's component code, which can throw (an
     * unknown component name, say). Log it rather than let it escape the
     * visibility event that triggered it and break the panel's activation.
     */
    private create(entry: Entry): void {
        try {
            entry.panel.api.createContent();
        } catch (err) {
            console.error(
                `dockview: could not create the content of panel '${entry.panel.id}'`,
                err
            );
        }
        entry.pending = !entry.panel.api.isContentCreated;
    }

    private release(entry: Entry): void {
        this.clearTimer(entry);
        entry.panel.api.releaseContent();
        entry.pending = true;
    }

    /**
     * A tab switch reports its panels in tab order, so the panel being shown
     * can still read as hidden while the one leaving is reported: it is
     * already its visible group's active panel.
     */
    private isHidden(panel: IDockviewPanel): boolean {
        const group = panel.api.group;
        return (
            !panel.api.isVisible &&
            !(group.activePanel === panel && group.api.isVisible)
        );
    }

    private isReleasable(panel: IDockviewPanel): boolean {
        return panel.api.renderer === 'lazy' && panel.api.isContentCreated;
    }

    private enforceMaxCached(): void {
        const max = this.host.options.lazyRendering?.maxCached;
        if (max === undefined) {
            return;
        }
        const hidden = [...this.entries.values()]
            .filter(
                (entry) =>
                    this.isHidden(entry.panel) && this.isReleasable(entry.panel)
            )
            .sort((a, b) => a.lastHidden - b.lastHidden);
        for (const entry of hidden.slice(0, Math.max(0, hidden.length - max))) {
            this.release(entry);
        }
    }

    private clearTimer(entry: Entry): void {
        if (entry.timer !== undefined) {
            clearTimeout(entry.timer);
            entry.timer = undefined;
        }
    }
}

export const LazyRenderingModule: DockviewModule<ILazyRenderingHost> =
    defineModule<'contentLifecycleService', ILazyRenderingHost>({
        name: 'LazyRendering',
        options: ['lazyRendering', 'defaultRenderer'],
        serviceKey: 'contentLifecycleService',
        create: (host) => new LazyRenderingService(host),
    });
