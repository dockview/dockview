import {
    ApplicationRef,
    ChangeDetectionStrategy,
    Component,
    ComponentRef,
    createComponent,
    EmbeddedViewRef,
    EnvironmentInjector,
    Injector,
    TemplateRef,
    Type,
    ViewChild,
    ViewContainerRef,
} from '@angular/core';
import type { IContentRenderer, IFrameworkPart, Parameters } from 'dockview';
import { setComponentInputs } from './component-inputs';

export interface AngularRendererOptions<T = unknown> {
    component: Type<T> | TemplateRef<T>;
    injector: Injector;
    environmentInjector?: EnvironmentInjector;
    /**
     * Init fields forwarded to the component on top of
     * {@link FORWARDED_INIT_KEYS} (e.g. `title` for paneview parts).
     */
    extraInputs?: readonly string[];
    /** Bind individual parameters to declared Angular inputs. */
    bindComponentParams?: boolean;
}

/**
 * Init fields every renderer forwards as component inputs. Other fields core
 * passes (e.g. a dockview panel's `title`) are not inputs in any binding.
 */
export const FORWARDED_INIT_KEYS: readonly string[] = [
    // panel / tab renderers
    'params',
    'api',
    'containerApi',
    'tabLocation',
    // context menu item renderers: tab menu (`panel`), chip menu (`tabGroup`)
    'panel',
    'tabGroup',
    'group',
    'close',
    'componentProps',
];

/**
 * An `OnPush` boundary that hosts a single dockview panel component in its
 * `ViewContainerRef`. Each panel view is attached to the application for change
 * detection; without this boundary every panel would be fully checked on every
 * CD tick, so a dockview resize/drag (which triggers ticks via zone.js) ran
 * change detection across *all* panels — O(panels) per event.
 *
 * Because the boundary is `OnPush`, a global tick that didn't touch this panel
 * finds it clean and skips it (and its hosted component) entirely. The panel is
 * still fully interactive: a DOM event inside it, an `@Input` change, or an
 * `async` pipe all mark the hosted component — and, walking up, this boundary —
 * dirty, so the next tick checks it. Panel content of any change-detection
 * strategy works, including components created outside the Angular zone.
 */
@Component({
    selector: 'dv-ng-cd-boundary',
    template: '<ng-container #vcr></ng-container>',
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: true,
    host: { style: 'display:block;height:100%;width:100%;' },
})
class DockviewCdBoundary {
    @ViewChild('vcr', { read: ViewContainerRef, static: true })
    vcr!: ViewContainerRef;
}

export class AngularRenderer<T = unknown>
    implements IContentRenderer, IFrameworkPart
{
    private componentRef: ComponentRef<T> | null = null;
    private boundaryRef: ComponentRef<DockviewCdBoundary> | null = null;
    private viewRef: EmbeddedViewRef<T> | null = null;
    private _element: HTMLElement | null = null;
    private readonly appRef: ApplicationRef;
    private readonly initKeys: readonly string[];
    private readonly boundParams?: Map<string, unknown>;
    /** Inputs dockview provides, which params can't replace. */
    private reservedInputs: readonly string[] = [];

    constructor(private readonly options: AngularRendererOptions<T>) {
        this.appRef = options.injector.get(ApplicationRef);
        this.initKeys = FORWARDED_INIT_KEYS.concat(options.extraInputs ?? []);
        this.boundParams = options.bindComponentParams ? new Map() : undefined;
    }

    get element(): HTMLElement {
        if (!this._element) {
            throw new Error('Angular renderer not initialized');
        }
        return this._element;
    }

    get component(): ComponentRef<T> | null {
        return this.componentRef;
    }
    get view(): EmbeddedViewRef<T> | null {
        return this.viewRef;
    }

    init(parameters: Parameters): void {
        const filtered: Record<string, unknown> = {};
        for (const key of this.initKeys) {
            if (key in parameters) {
                filtered[key] = parameters[key];
            }
        }

        this.reservedInputs = Object.keys(filtered);

        if (this._element) {
            this.update(filtered);
        } else {
            this.render(filtered);
        }
    }

    update(params: Parameters): void {
        const ref = this.componentRef;
        if (ref) {
            setComponentInputs(
                ref,
                params,
                this.boundParams,
                this.reservedInputs
            );
        }
    }

    private render(parameters: Parameters): void {
        try {
            if (this.options.component instanceof TemplateRef) {
                this.setupView(this.options.component);
            } else {
                this.setupComponent(this.options.component, parameters);
            }
        } catch (error) {
            console.error('dockview: error creating Angular component', error);
            try {
                this.dispose();
            } catch (cleanupError) {
                console.error(
                    'dockview: error disposing Angular component',
                    cleanupError
                );
            }
            throw error;
        }
    }

    private setupComponent(component: Type<T>, parameters: Parameters): void {
        const environmentInjector =
            this.options.environmentInjector ||
            (this.options.injector as EnvironmentInjector);

        // Create the OnPush boundary and attach *it* (not the panel component)
        // to the application. Global CD ticks that don't touch this panel find
        // the boundary clean and skip it and the hosted component.
        this.boundaryRef = createComponent(DockviewCdBoundary, {
            environmentInjector,
            elementInjector: this.options.injector,
        });
        this.appRef.attachView(this.boundaryRef.hostView);
        // resolve the `@ViewChild` ViewContainerRef
        this.boundaryRef.changeDetectorRef.detectChanges();

        // Host the panel component inside the boundary's ViewContainerRef so it
        // is a CD child of the boundary (its markForCheck walks up to it).
        this.componentRef = this.boundaryRef.instance.vcr.createComponent(
            component,
            {
                injector: this.options.injector,
                environmentInjector,
            }
        );

        // Set before the first render, so `ngOnInit` sees the values.
        this.update(parameters);

        this.viewRef = this.componentRef.hostView as EmbeddedViewRef<T>;
        // The panel's DOM node is the boundary's host element (which contains
        // the hosted component); dockview positions this.
        this._element = (this.boundaryRef.hostView as EmbeddedViewRef<unknown>)
            .rootNodes[0] as HTMLElement;

        // initial render of the hosted component
        this.boundaryRef.changeDetectorRef.detectChanges();
    }

    private setupView(template: TemplateRef<T>): void {
        this.viewRef = template.createEmbeddedView(
            <never>{},
            this.options.injector
        );
        this._element = this.viewRef.rootNodes[0] as HTMLElement;

        this.appRef.attachView(this.viewRef);
        this.viewRef.markForCheck();
    }

    dispose(): void {
        const component = this.componentRef;
        // Components attach through a boundary. Templates attach directly.
        const rootView = this.boundaryRef?.hostView ?? this.viewRef;
        this.componentRef = null;
        this.boundaryRef = null;
        this.viewRef = null;

        try {
            component?.destroy();
        } finally {
            if (rootView) {
                this.appRef.detachView(rootView);
                rootView.destroy();
            }
        }
        // Intentionally retain `_element` after dispose. Dockview's overlay
        // teardown reads `panel.view.content.element` while removing the node
        // from its overlay parent, so nulling here would make the getter throw
        // mid-cascade. The HTMLElement reference is cheap and will be GC'd
        // when the renderer itself is collected.
    }
}
