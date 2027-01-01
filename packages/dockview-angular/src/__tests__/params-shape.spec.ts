import {
    ApplicationRef,
    Component,
    input,
    provideZoneChangeDetection,
    provideZonelessChangeDetection,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type {
    CommonApi,
    GridviewApi,
    PaneviewApi,
    SplitviewApi,
} from 'dockview';
import { firstValueFrom } from 'rxjs';
import { GridviewAngularComponent } from '../lib/gridview/gridview-angular.component';
import { PaneviewAngularComponent } from '../lib/paneview/paneview-angular.component';
import { SplitviewAngularComponent } from '../lib/splitview/splitview-angular.component';

/**
 * By default, user `params` arrive only on the component's `params` input:
 * never spread as top-level fields (a param named `api` would clobber the
 * real one) and never double-wrapped as `{ params: { params } }`.
 */
@Component({
    standalone: true,
    selector: 'probe-panel',
    template:
        '<div class="probe">wrapped={{ !!params?.params }}|a={{ params?.a }}|b={{ params?.b }}|params.api={{ params?.api }}|api.id={{ api?.id }}</div>',
})
class ProbePanelComponent {
    params?: Record<string, unknown>;
    api?: { id: string };
}

describe('params are delivered on the params input only', () => {
    it('paneview: updateParameters and layout keep params flat', () => {
        TestBed.configureTestingModule({ imports: [PaneviewAngularComponent] });
        const fixture = TestBed.createComponent(PaneviewAngularComponent);
        const component = fixture.componentInstance;
        component.components = { probe: ProbePanelComponent };
        fixture.detectChanges();

        const api = component.getPaneviewApi()!;
        const appRef = TestBed.inject(ApplicationRef);
        const probe = () =>
            fixture.nativeElement.querySelector('.probe')?.textContent;

        api.layout(500, 500);
        const panel = api.addPanel({
            id: 'p1',
            component: 'probe',
            title: 'Probe',
            params: { a: 1, api: 'NOT_AN_API' },
        });
        appRef.tick();
        expect(probe()).toBe(
            'wrapped=false|a=1|b=|params.api=NOT_AN_API|api.id=p1'
        );

        panel.api.updateParameters({ b: 2 });
        appRef.tick();
        expect(probe()).toBe(
            'wrapped=false|a=1|b=2|params.api=NOT_AN_API|api.id=p1'
        );

        api.layout(600, 600);
        appRef.tick();
        expect(probe()).toBe(
            'wrapped=false|a=1|b=2|params.api=NOT_AN_API|api.id=p1'
        );

        api.dispose();
    });

    it('splitview: layout does not spread params as top-level fields', () => {
        TestBed.configureTestingModule({
            imports: [SplitviewAngularComponent],
        });
        const fixture = TestBed.createComponent(SplitviewAngularComponent);
        const component = fixture.componentInstance;
        component.components = { probe: ProbePanelComponent };
        fixture.detectChanges();

        const api = component.getSplitviewApi()!;
        const appRef = TestBed.inject(ApplicationRef);
        const probe = () =>
            fixture.nativeElement.querySelector('.probe')?.textContent;

        api.layout(500, 500);
        api.addPanel({
            id: 'p1',
            component: 'probe',
            params: { a: 1, api: 'NOT_AN_API' },
        });
        appRef.tick();
        const expected = 'wrapped=false|a=1|b=|params.api=NOT_AN_API|api.id=p1';
        expect(probe()).toBe(expected);

        api.layout(600, 600);
        appRef.tick();
        expect(probe()).toBe(expected);

        api.dispose();
    });
});

@Component({
    selector: 'named-params-probe',
    template:
        '<span class="probe">{{ api().id }}|{{ params().recordId }}|{{ record() }}|{{ group() }}|{{ title() }}</span>',
})
class NamedParamsProbe {
    readonly api = input.required<{ id: string }>();
    readonly params = input.required<{ recordId?: string }>();
    readonly record = input('default', { alias: 'recordId' });
    readonly group = input('none');
    readonly title = input('', { alias: 'panelTitle' });
}

const layouts = [
    { name: 'gridview', component: GridviewAngularComponent },
    { name: 'splitview', component: SplitviewAngularComponent },
    { name: 'paneview', component: PaneviewAngularComponent },
];
type Layout = InstanceType<(typeof layouts)[number]['component']>;

function restore(api: CommonApi): void {
    api.fromJSON(api.toJSON());
}

describe.each([
    ['with zone.js', () => provideZoneChangeDetection()],
    ['without zone.js', () => provideZonelessChangeDetection()],
])('bindComponentParams %s', (_, provideChangeDetection) => {
    describe.each(layouts)('$name', ({ component }) => {
        test.each([false, true])('enabled: %s', async (enabled) => {
            TestBed.configureTestingModule({
                providers: [provideChangeDetection()],
            });
            const fixture = TestBed.createComponent<Layout>(component);
            const host = fixture.componentInstance;
            host.components = { probe: NamedParamsProbe };
            const pane = host instanceof PaneviewAngularComponent;
            if (pane) {
                host.headerComponents = { header: NamedParamsProbe };
            }
            if (enabled) {
                fixture.componentRef.setInput('bindComponentParams', true);
            }
            const ready = firstValueFrom<{
                api: GridviewApi | PaneviewApi | SplitviewApi;
            }>(host.ready);
            fixture.autoDetectChanges();
            const { api } = await ready;
            api.layout(500, 500);
            const options = {
                id: 'p1',
                component: 'probe',
                title: 'Title',
                headerComponent: 'header',
                params: {
                    recordId: 'one',
                    record: 'private',
                    api: 'custom',
                    panelTitle: 'custom',
                    group: 'mine',
                },
            };
            const panel = api.addPanel(options);

            const check = async (value: string) => {
                await fixture.whenStable();
                const rendered = Array.from(
                    (fixture.nativeElement as HTMLElement).querySelectorAll(
                        '.probe'
                    ),
                    (el) => el.textContent
                );
                const text = `p1|${value}|${(enabled && value) || 'default'}|${enabled ? 'mine' : 'none'}`;
                const title = enabled ? 'custom' : '';
                expect(rendered).toEqual(
                    pane
                        ? [`p1|${value}|default|none|Title`, `${text}|Title`]
                        : [`${text}|${title}`]
                );
            };

            await check('one');
            panel.api.updateParameters({ recordId: 'two' });
            await check('two');
            api.layout(600, 600);
            await check('two');
            restore(api);
            await check('two');
            api.getPanel('p1')!.api.updateParameters({ recordId: undefined });
            await check('');
            fixture.destroy();
        });
    });
});
