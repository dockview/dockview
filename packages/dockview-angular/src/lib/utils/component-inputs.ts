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

type InputEntry = [key: string, value: unknown, param?: 'set' | 'clear'];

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
    // Track which inputs to clear on removal so others keep their defaults.
    boundParams?: Set<string>,
    reservedInputs: readonly string[] = []
): void {
    const inputs =
        reflectComponentType(componentRef.componentType)?.inputs ?? [];
    const instance = componentRef.instance as Record<string, unknown>;

    // The app may be calling the dockview api from its own effect.
    untracked(() => {
        const entries: InputEntry[] = Object.entries(values);
        const entry = boundParams && entries.find(([key]) => key === 'params');
        const params = (entry?.[1] ?? {}) as Record<string, unknown>;
        const eligible = entry ? paramInputs(inputs, reservedInputs) : [];

        // Read named values before any input setter can mutate params.
        for (const { templateName: name } of eligible) {
            if (Object.prototype.propertyIsEnumerable.call(params, name)) {
                entries.push([name, params[name], 'set']);
            } else if (boundParams?.has(name)) {
                entries.push([name, undefined, 'clear']);
            }
        }

        for (const [key, value, param] of entries) {
            const isPublicName =
                param !== undefined ||
                inputs.some((i) => i.templateName === key);
            const name = isPublicName
                ? key
                : inputs.find((i) => i.propName === key)?.templateName;
            if (name === undefined) {
                instance[key] = value;
                continue;
            }

            // A setter can throw. Track only assignments that succeeded.
            componentRef.setInput(name, value);
            if (param === 'set') {
                boundParams?.add(name);
            } else if (param === 'clear') {
                boundParams?.delete(name);
            }
        }

        // `setInput` skips a value it already has, and plain assignment marks
        // nothing. This is the component's own view, so `OnPush` is covered.
        componentRef.injector
            .get(ViewMarker)
            .mark(componentRef.injector.get(ChangeDetectorRef));
    });
}
