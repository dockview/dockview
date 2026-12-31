import {
    ChangeDetectorRef,
    type ComponentMirror,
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

type ComponentInput = ComponentMirror<unknown>['inputs'][number];

/** The value an input has before a param is bound to it. */
function currentValue(
    instance: Record<string, unknown>,
    { propName, isSignal }: ComponentInput
): unknown {
    try {
        const value = instance[propName];
        return isSignal ? (value as () => unknown)() : value;
    } catch {
        // a required signal input throws until it has a value
        return undefined;
    }
}

function paramInputs(
    inputs: ComponentMirror<unknown>['inputs'],
    reservedInputs: readonly string[]
) {
    // Inherited inputs can expose the same property under several names.
    const reservedProps = new Set(reservedInputs);
    for (const { propName, templateName } of inputs) {
        if (reservedInputs.includes(templateName)) {
            reservedProps.add(propName);
        }
    }
    return inputs.filter((input) => !reservedProps.has(input.propName));
}

/**
 * Set values on a component the binding created. Declared inputs go through
 * Angular, so signal inputs, aliases, transforms and `ngOnChanges` work. A
 * top-level value without a matching input is assigned to the instance.
 */
export function setComponentInputs(
    componentRef: ComponentRef<unknown>,
    values: object,
    // The inputs params are bound to, with the value each had before.
    boundParams?: Map<string, unknown>,
    reservedInputs: readonly string[] = []
): void {
    const inputs =
        reflectComponentType(componentRef.componentType)?.inputs ?? [];
    const instance = componentRef.instance as Record<string, unknown>;

    // The app may be calling the dockview api from its own effect.
    untracked(() => {
        const entries: [key: string, value: unknown][] = Object.entries(values);
        const entry = boundParams && entries.find(([key]) => key === 'params');
        const params = (entry?.[1] ?? {}) as Record<string, unknown>;
        const eligible = entry ? paramInputs(inputs, reservedInputs) : [];

        // Read everything before any input setter can change it.
        const added = new Map<string, unknown>();
        const removed: [name: string, value: unknown][] = [];
        for (const input of eligible) {
            const name = input.templateName;
            if (Object.prototype.propertyIsEnumerable.call(params, name)) {
                entries.push([name, params[name]]);
                if (!boundParams?.has(name)) {
                    added.set(name, currentValue(instance, input));
                }
            } else if (boundParams?.has(name)) {
                removed.push([name, boundParams.get(name)]);
            }
        }

        for (const [key, value] of entries) {
            const input =
                inputs.find((i) => i.templateName === key) ??
                inputs.find((i) => i.propName === key);
            if (!input) {
                instance[key] = value;
                continue;
            }

            // A setter can throw. Track only assignments that succeeded.
            componentRef.setInput(input.templateName, value);
            if (added.has(key)) {
                boundParams?.set(key, added.get(key));
            }
        }

        for (const [name, value] of removed) {
            // Untrack first, so that an input that rejects its previous value
            // does not throw again on every later update.
            boundParams?.delete(name);
            componentRef.setInput(name, value);
        }

        // `setInput` skips a value it already has, and plain assignment marks
        // nothing. This is the component's own view, so `OnPush` is covered.
        componentRef.injector
            .get(ViewMarker)
            .mark(componentRef.injector.get(ChangeDetectorRef));
    });
}
