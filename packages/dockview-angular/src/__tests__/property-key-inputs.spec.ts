import {
    Component,
    type Type,
    ViewChild,
    reflectComponentType,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
    type DockviewOptions,
    PROPERTY_KEYS_DOCKVIEW,
    PROPERTY_KEYS_GRIDVIEW,
    PROPERTY_KEYS_PANEVIEW,
    PROPERTY_KEYS_SPLITVIEW,
} from 'dockview';
import { DockviewAngularComponent } from '../lib/dockview/dockview-angular.component';
import { GridviewAngularComponent } from '../lib/gridview/gridview-angular.component';
import { PaneviewAngularComponent } from '../lib/paneview/paneview-angular.component';
import { SplitviewAngularComponent } from '../lib/splitview/splitview-angular.component';
import { getTestComponents, setupTestBed } from './__test_utils__/test-helpers';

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
    const mirror = reflectComponentType(component);
    if (!mirror) {
        throw new Error(`dockview: ${component.name} is not a component`);
    }
    const inputs = new Set(mirror.inputs.map((input) => input.templateName));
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

@Component({
    standalone: true,
    imports: [DockviewAngularComponent],
    template: `
        <dv-dockview
            [components]="components"
            [autoHideEdgeGroups]="autoHideEdgeGroups"
            [dockToEdgeGroups]="dockToEdgeGroups"
            [edgeGroupPeek]="edgeGroupPeek"
            [layoutHistory]="layoutHistory"
            [keyboardNavigation]="keyboardNavigation"
            [announcements]="announcements"
            [messages]="messages"
            [floatingGroupDragHandle]="floatingGroupDragHandle"
        ></dv-dockview>
    `,
})
class DockviewHostComponent {
    @ViewChild(DockviewAngularComponent, { static: true })
    dockview!: DockviewAngularComponent;
    components = getTestComponents();
    autoHideEdgeGroups: DockviewOptions['autoHideEdgeGroups'] = { left: true };
    dockToEdgeGroups: DockviewOptions['dockToEdgeGroups'] = true;
    edgeGroupPeek: DockviewOptions['edgeGroupPeek'] = { animate: false };
    layoutHistory: DockviewOptions['layoutHistory'] = { enabled: true };
    keyboardNavigation: DockviewOptions['keyboardNavigation'] = false;
    announcements: DockviewOptions['announcements'] = false;
    messages: DockviewOptions['messages'] = {};
    floatingGroupDragHandle: DockviewOptions['floatingGroupDragHandle'] =
        'tabbar';
}

describe('DockviewAngularComponent template bindings', () => {
    beforeEach(async () => {
        setupTestBed();
        TestBed.configureTestingModule({ imports: [DockviewHostComponent] });
        await TestBed.compileComponents();
    });

    test('bound options reach core at init and on change', () => {
        const fixture = TestBed.createComponent(DockviewHostComponent);
        fixture.detectChanges();
        const host = fixture.componentInstance;
        const api = host.dockview.getDockviewApi();
        if (!api) {
            throw new Error('dockview: api was not created');
        }
        const options = (
            api as unknown as { component: { options: DockviewOptions } }
        ).component.options;

        expect(options.autoHideEdgeGroups).toBe(host.autoHideEdgeGroups);
        expect(options.dockToEdgeGroups).toBe(true);
        expect(options.edgeGroupPeek).toBe(host.edgeGroupPeek);
        expect(options.layoutHistory).toBe(host.layoutHistory);
        expect(options.keyboardNavigation).toBe(false);
        expect(options.announcements).toBe(false);
        expect(options.messages).toBe(host.messages);
        expect(options.floatingGroupDragHandle).toBe('tabbar');

        const updateOptionsSpy = jest.spyOn(api, 'updateOptions');
        host.edgeGroupPeek = { animate: true };
        fixture.detectChanges();
        expect(updateOptionsSpy).toHaveBeenCalledWith({
            edgeGroupPeek: { animate: true },
        });

        fixture.destroy();
    });
});
