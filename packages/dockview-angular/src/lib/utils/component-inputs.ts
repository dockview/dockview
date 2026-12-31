import {
    ChangeDetectorRef,
    ComponentRef,
    effect,
    Injectable,
    reflectComponentType,
    signal,
    untracked,
} from '@angular/core';

/**
 * Marks views for check, including while change detection is running. Angular
 * ignores `markForCheck` at that point, and without zone.js nothing checks the
 * view again. An app adds panels at that point when it handles `(ready)`.
 */
@Injectable({ providedIn: 'root' })
export class ViewMarker {
    private readonly pending = new Set<ChangeDetectorRef>();
    private readonly version = signal(0);

    constructor() {
        // Root effects run between passes over the views, where a mark counts.
        effect(() => {
            this.version();
            const views = Array.from(this.pending);
            this.pending.clear();
            untracked(() => views.forEach((view) => view.markForCheck()));
        });
    }

    mark(view: ChangeDetectorRef): void {
        view.markForCheck();
        this.pending.add(view);
        this.version.update((version) => version + 1);
    }
}

/**
 * Set values on a component the binding created. Declared inputs go through
 * Angular, so signal inputs, aliases, transforms and `ngOnChanges` work. A
 * value without a matching input is assigned to the instance.
 */
export function setComponentInputs(
    componentRef: ComponentRef<unknown>,
    values: object
): void {
    const inputs = reflectComponentType(componentRef.componentType)?.inputs;
    const instance = componentRef.instance as Record<string, unknown>;

    // The app may be calling the dockview api from its own effect.
    untracked(() => {
        for (const [key, value] of Object.entries(values)) {
            const input =
                inputs?.find((i) => i.templateName === key) ??
                inputs?.find((i) => i.propName === key);

            if (input) {
                componentRef.setInput(input.templateName, value);
            } else {
                instance[key] = value;
            }
        }

        // `setInput` skips a value it already has, and plain assignment marks
        // nothing. This is the component's own view, so `OnPush` is covered.
        componentRef.injector
            .get(ViewMarker)
            .mark(componentRef.injector.get(ChangeDetectorRef));
    });
}
