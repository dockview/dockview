import { type Type, reflectComponentType } from '@angular/core';
import {
    PROPERTY_KEYS_DOCKVIEW,
    PROPERTY_KEYS_GRIDVIEW,
    PROPERTY_KEYS_PANEVIEW,
    PROPERTY_KEYS_SPLITVIEW,
} from 'dockview';
import { DockviewAngularComponent } from '../lib/dockview/dockview-angular.component';
import { GridviewAngularComponent } from '../lib/gridview/gridview-angular.component';
import { PaneviewAngularComponent } from '../lib/paneview/paneview-angular.component';
import { SplitviewAngularComponent } from '../lib/splitview/splitview-angular.component';

/** Core option keys deliberately not exposed as inputs of the same name. */
const DOCKVIEW_EXCLUDED: Record<string, string> = {
    createTabGroupChipComponent:
        'built from the [tabGroupChipComponent] input as an Angular renderer',
    createGroupDragGhostComponent:
        'built from the [groupDragGhostComponent] input as an Angular renderer',
};

/**
 * React and Vue forward every PROPERTY_KEYS_* option automatically; Angular
 * only accepts bindings declared as inputs, so a key without one raises
 * NG0303 and never reaches core.
 */
function missingInputs(
    component: Type<unknown>,
    keys: string[],
    excluded: Record<string, string> = {}
): string[] {
    const inputs = new Set(
        (reflectComponentType(component)?.inputs ?? []).map(
            (input) => input.templateName
        )
    );
    return keys.filter((key) => !inputs.has(key) && !(key in excluded));
}

describe('Angular components declare an input for every core option', () => {
    test.each([
        [
            'Dockview',
            DockviewAngularComponent,
            PROPERTY_KEYS_DOCKVIEW,
            DOCKVIEW_EXCLUDED,
        ],
        ['Gridview', GridviewAngularComponent, PROPERTY_KEYS_GRIDVIEW, {}],
        ['Splitview', SplitviewAngularComponent, PROPERTY_KEYS_SPLITVIEW, {}],
        ['Paneview', PaneviewAngularComponent, PROPERTY_KEYS_PANEVIEW, {}],
    ] as [
        string,
        Type<unknown>,
        string[],
        Record<string, string>,
    ][])('%s', (_name, component, keys, excluded) => {
        expect(missingInputs(component, keys, excluded)).toEqual([]);
    });

    test('every Dockview exclusion is still a core option key', () => {
        const keys = new Set<string>(PROPERTY_KEYS_DOCKVIEW);
        expect(
            Object.keys(DOCKVIEW_EXCLUDED).filter((k) => !keys.has(k))
        ).toEqual([]);
    });
});
