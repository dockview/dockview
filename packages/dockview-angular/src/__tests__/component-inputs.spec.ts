import {
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    Input,
    input,
    OnInit,
    provideZoneChangeDetection,
    provideZonelessChangeDetection,
    signal,
    Type,
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DockviewApi, DockviewReadyEvent } from 'dockview';
import { DockviewAngularModule } from '../lib/dockview-angular.module';

/**
 * What a component rendered by the binding receives, and when. Each part runs
 * with every way to declare an input, with and without zone.js: new Angular
 * apps have no zone.js, and there a value set after the first render does not
 * show up by itself.
 */

/** `[part, id seen in ngOnInit]`, in the order the components were created. */
let seenOnInit: [string, string | undefined][] = [];

@Component({
    selector: 'decorator-part',
    template: `<i class="part">{{ api?.id }}|{{ params?.label }}</i>`,
})
class DecoratorPart implements OnInit {
    @Input() api?: { id: string };
    @Input() params?: { label?: string };

    ngOnInit(): void {
        seenOnInit.push(['decorator', this.api?.id]);
    }
}

@Component({
    selector: 'on-push-part',
    template: `<i class="part">{{ api?.id }}|{{ params?.label }}</i>`,
    changeDetection: ChangeDetectionStrategy.OnPush,
})
class OnPushPart implements OnInit {
    @Input() api?: { id: string };
    @Input() params?: { label?: string };

    ngOnInit(): void {
        seenOnInit.push(['onPush', this.api?.id]);
    }
}

@Component({
    selector: 'signal-part',
    template: `<i class="part">{{ api()?.id }}|{{ params()?.label }}</i>`,
})
class SignalPart implements OnInit {
    readonly api = input<{ id: string }>();
    readonly params = input<{ label?: string }>();

    ngOnInit(): void {
        seenOnInit.push(['signal', this.api()?.id]);
    }
}

@Component({
    selector: 'required-part',
    template: `<i class="part">{{ api().id }}|{{ params().label }}</i>`,
})
class RequiredPart implements OnInit {
    readonly api = input.required<{ id: string }>();
    readonly params = input.required<{ label?: string }>();

    ngOnInit(): void {
        seenOnInit.push(['required', this.api().id]);
    }
}

@Component({
    selector: 'aliased-part',
    template: `<i class="part">{{ panel()?.id }}|{{ data()?.label }}</i>`,
})
class AliasedPart implements OnInit {
    readonly panel = input<{ id: string } | undefined>(undefined, {
        alias: 'api',
    });
    readonly data = input<{ label?: string } | undefined>(undefined, {
        alias: 'params',
    });

    ngOnInit(): void {
        seenOnInit.push(['aliased', this.panel()?.id]);
    }
}

@Component({
    selector: 'named-params-part',
    template: `<i class="part">{{ api().id }}|{{ record() }}|{{ label }}|{{ params().recordId }}|{{ params().api }}|{{ params().panelApi }}</i>`,
})
class NamedParamsPart {
    readonly api = input.required<{ id: string }>({ alias: 'panelApi' });
    readonly params = input.required<Record<string, string>>();
    readonly record = input('default', { alias: 'recordId' });
    @Input() label = 'untouched';
}

@Component({
    selector: 'named-params-tab',
    template: `<i class="part">{{ tabLocation() }}|{{ record() }}|{{ params().recordId }}</i>`,
})
class NamedParamsTab {
    readonly tabLocation = input.required<string>();
    readonly params = input.required<{ recordId?: string }>();
    readonly record = input('default', { alias: 'recordId' });
}

@Component({
    selector: 'mutating-params-part',
    template: `<i class="part">{{ previousLabel }}|{{ label }}</i>`,
})
class MutatingParamsPart {
    @Input() label = 'default';
    previousLabel = '';

    @Input() set params(value: { label: string }) {
        this.previousLabel = this.label;
        value.label = 'mutated';
        this.label = 'changed by params';
    }
}

@Component({ selector: 'blank-panel', template: '' })
class BlankPanel {}

@Component({
    selector: 'decorator-watermark',
    template: `<i class="part">{{ containerApi?.id }}</i>`,
})
class DecoratorWatermark {
    @Input() containerApi?: DockviewApi;
}

@Component({
    selector: 'signal-watermark',
    template: `<i class="part">{{ containerApi().id }}</i>`,
})
class SignalWatermark {
    readonly containerApi = input.required<DockviewApi>();
}

@Component({
    selector: 'decorator-actions',
    template: `<i class="part">{{ panels.length }}|{{ activePanel?.id }}</i>`,
    changeDetection: ChangeDetectionStrategy.OnPush,
})
class DecoratorActions {
    @Input() panels: unknown[] = [];
    @Input() activePanel?: { id: string };
}

@Component({
    selector: 'signal-actions',
    template: `<i class="part">{{ count() }}|{{ activePanel()?.id }}</i>`,
})
class SignalActions {
    readonly panels = input.required<unknown[]>();
    readonly activePanel = input<{ id: string }>();
    readonly count = computed(() => this.panels().length);
}

@Component({
    selector: 'decorator-ghost',
    template: `<i class="ghost">{{ group?.panels?.length }}</i>`,
    changeDetection: ChangeDetectionStrategy.OnPush,
})
class DecoratorGhost {
    @Input() group?: { panels: unknown[] };
}

@Component({
    selector: 'signal-ghost',
    template: `<i class="ghost">{{ group().panels.length }}</i>`,
})
class SignalGhost {
    readonly group = input.required<{ panels: unknown[] }>();
}

@Component({
    selector: 'signal-chip',
    template: `<i class="part">{{ tabGroup().label }}</i>`,
})
class SignalChip {
    readonly tabGroup = input.required<{ label: string }>();
    readonly api = input.required<DockviewApi>();
}

@Component({
    selector: 'test-host',
    imports: [DockviewAngularModule],
    template: `
        <dv-dockview
            [components]="components"
            [bindComponentParams]="bindComponentParams"
            [tabComponents]="tabComponents"
            [defaultTabComponent]="defaultTabComponent"
            [watermarkComponent]="watermarkComponent"
            [rightHeaderActionsComponent]="rightHeaderActionsComponent"
            [tabGroupChipComponent]="tabGroupChipComponent"
            [groupDragGhostComponent]="groupDragGhostComponent"
            (ready)="onReady($event)"
        ></dv-dockview>
    `,
})
class HostComponent {
    components: Record<string, Type<unknown>> = { blank: BlankPanel };
    bindComponentParams = false;
    tabComponents: Record<string, Type<unknown>> = {};
    defaultTabComponent?: Type<unknown>;
    watermarkComponent?: Type<unknown>;
    rightHeaderActionsComponent?: Type<unknown>;
    tabGroupChipComponent?: Type<unknown>;
    groupDragGhostComponent?: Type<unknown>;

    api!: DockviewApi;
    whenReady: (api: DockviewApi) => void = () => undefined;

    onReady(event: DockviewReadyEvent): void {
        this.api = event.api;
        this.api.layout(1000, 1000);
        this.whenReady(this.api);
    }
}

const PARTS: [string, Type<unknown>][] = [
    ['decorator', DecoratorPart],
    ['onPush', OnPushPart],
    ['signal', SignalPart],
    ['required', RequiredPart],
    ['aliased', AliasedPart],
];

describe.each([
    ['with zone.js', () => provideZoneChangeDetection()],
    ['without zone.js', () => provideZonelessChangeDetection()],
])('component inputs %s', (_, provideChangeDetection) => {
    let fixture: ComponentFixture<HostComponent>;

    beforeEach(() => {
        seenOnInit = [];
        TestBed.configureTestingModule({
            providers: [provideChangeDetection()],
        });
    });

    afterEach(() => {
        fixture.destroy();
    });

    async function mount(setup: Partial<HostComponent>): Promise<DockviewApi> {
        fixture = TestBed.createComponent(HostComponent);
        Object.assign(fixture.componentInstance, setup);
        fixture.autoDetectChanges();
        await settle();
        return fixture.componentInstance.api;
    }

    /** Dockview draws tab group chips a moment after the group changes. */
    async function settle(): Promise<void> {
        await new Promise((resolve) => setTimeout(resolve));
        await fixture.whenStable();
    }

    const rendered = (): (string | null)[] =>
        Array.from(
            (fixture.nativeElement as HTMLElement).querySelectorAll('.part'),
            (element) => element.textContent
        );

    test('panels and tabs receive only the whole params object by default', async () => {
        TestBed.overrideTemplate(
            HostComponent,
            `<dv-dockview [components]="components" [defaultTabComponent]="defaultTabComponent" (ready)="onReady($event)" />`
        );
        const api = await mount({
            components: { part: NamedParamsPart },
            defaultTabComponent: NamedParamsTab,
        });
        api.addPanel({
            id: 'p1',
            component: 'part',
            params: { recordId: 'one', label: 'custom' },
        });
        await settle();

        expect(rendered().sort()).toEqual([
            'header|default|one',
            'p1|default|untouched|one||',
        ]);
    });

    test('bindComponentParams binds public input names and protects the panel API and its alias', async () => {
        const api = await mount({
            bindComponentParams: true,
            components: { part: NamedParamsPart },
            whenReady: (api) =>
                api.addPanel({
                    id: 'p1',
                    component: 'part',
                    params: {
                        recordId: 'one',
                        record: 'private',
                        api: 'custom',
                        panelApi: 'alias',
                    },
                }),
        });

        expect(rendered()).toEqual(['p1|one|untouched|one|custom|alias']);

        const [panel] = api.panels;
        panel.api.updateParameters({ recordId: 'two', label: 'updated' });
        await settle();
        expect(rendered()).toEqual(['p1|two|updated|two|custom|alias']);

        panel.api.updateParameters({ recordId: undefined });
        await settle();
        expect(rendered()).toEqual(['p1|default|updated||custom|alias']);
    });

    test('bindComponentParams reads named values before the params setter and assigns them afterwards', async () => {
        const api = await mount({
            bindComponentParams: true,
            components: { part: MutatingParamsPart },
        });
        const panel = api.addPanel({
            id: 'p1',
            component: 'part',
            params: { label: 'one' },
        });
        await settle();
        expect(rendered()).toEqual(['default|one']);

        panel.api.updateParameters({ label: 'two' });
        await settle();
        expect(rendered()).toEqual(['one|two']);

        // the default is the value from before the setter changed it
        panel.api.updateParameters({ label: undefined });
        await settle();
        expect(rendered()).toEqual(['two|default']);
    });

    test('bindComponentParams does not track parameter getters in the calling effect', async () => {
        const api = await mount({
            bindComponentParams: true,
            components: { part: NamedParamsPart },
        });
        const label = signal('one');
        let runs = 0;
        const ref = TestBed.runInInjectionContext(() =>
            effect(() => {
                api.addPanel({
                    id: `p${++runs}`,
                    component: 'part',
                    params: {
                        get label() {
                            return label();
                        },
                    },
                });
            })
        );
        await settle();
        expect(rendered()).toEqual(['p1|default|one|||']);

        label.set('two');
        await settle();
        ref.destroy();
        expect(runs).toBe(1);
    });

    test('bindComponentParams applies only to panel content after restore', async () => {
        const api = await mount({
            bindComponentParams: true,
            components: { part: NamedParamsPart },
            defaultTabComponent: NamedParamsTab,
        });
        api.addPanel({
            id: 'p1',
            component: 'part',
            params: { recordId: 'one', tabLocation: 'custom' },
        });
        await settle();
        const expected = ['header|default|one', 'p1|one|untouched|one||'];
        expect(rendered().sort()).toEqual(expected);

        api.fromJSON(api.toJSON());
        await settle();
        expect(rendered().sort()).toEqual(expected);

        api.panels[0].api.updateParameters({ recordId: undefined });
        await settle();
        expect(rendered().sort()).toEqual([
            'header|default|',
            'p1|default|untouched|||',
        ]);
    });

    test('a removed param shows the same value whether its panel is reused or recreated', async () => {
        const api = await mount({
            bindComponentParams: true,
            components: { part: NamedParamsPart },
        });
        api.addPanel({ id: 'p1', component: 'part' });
        await settle();
        const layout = api.toJSON();
        const expected = ['p1|default|untouched|||'];
        expect(rendered()).toEqual(expected);

        for (const reuseExistingPanels of [true, false]) {
            api.panels[0].api.updateParameters({ recordId: 'x', label: 'y' });
            await settle();
            expect(rendered()).toEqual(['p1|x|y|x||']);

            api.fromJSON(layout, { reuseExistingPanels });
            await settle();
            expect(rendered()).toEqual(expected);
        }
    });

    test('named tabs receive only the full params object in the header and overflow menu', async () => {
        const api = await mount({
            bindComponentParams: true,
            tabComponents: { tab: NamedParamsTab },
        });
        const panel = api.addPanel({
            id: 'p1',
            component: 'blank',
            tabComponent: 'tab',
            params: { recordId: 'one' },
        });
        const overflow = panel.view.createTabRenderer('headerOverflow');
        try {
            await settle();
            expect(rendered()).toEqual(['header|default|one']);
            expect(overflow.element.textContent).toBe(
                'headerOverflow|default|one'
            );
        } finally {
            overflow.dispose?.();
        }
    });

    describe.each(PARTS)('%s inputs', (name, part) => {
        test('a panel has its values from the first render', async () => {
            await mount({
                components: { part },
                whenReady: (api) =>
                    api.addPanel({
                        id: 'p1',
                        component: 'part',
                        params: { label: 'one' },
                    }),
            });

            expect(rendered()).toEqual(['p1|one']);
            expect(seenOnInit).toEqual([[name, 'p1']]);
        });

        test('a panel added after the first render has its values', async () => {
            const api = await mount({ components: { part } });

            api.addPanel({
                id: 'p1',
                component: 'part',
                params: { label: 'one' },
            });
            await settle();

            expect(rendered()).toEqual(['p1|one']);
            expect(seenOnInit).toEqual([[name, 'p1']]);
        });

        test('a panel shows updated parameters', async () => {
            const api = await mount({
                components: { part },
                whenReady: (api) =>
                    api.addPanel({
                        id: 'p1',
                        component: 'part',
                        params: { label: 'one' },
                    }),
            });

            api.getPanel('p1')!.api.updateParameters({ label: 'two' });
            await settle();

            expect(rendered()).toEqual(['p1|two']);
        });

        test('a panel shows parameters updated while it is being added', async () => {
            await mount({
                components: { part },
                whenReady: (api) =>
                    api
                        .addPanel({
                            id: 'p1',
                            component: 'part',
                            params: { label: 'one' },
                        })
                        .api.updateParameters({ label: 'two' }),
            });

            expect(rendered()).toEqual(['p1|two']);
        });

        test('a restored panel has its values from the first render', async () => {
            const api = await mount({
                components: { part },
                whenReady: (api) =>
                    api.addPanel({
                        id: 'p1',
                        component: 'part',
                        params: { label: 'one' },
                    }),
            });

            seenOnInit = [];
            api.fromJSON(api.toJSON());
            await settle();

            expect(rendered()).toEqual(['p1|one']);
            expect(seenOnInit).toEqual([[name, 'p1']]);
        });

        test.each([
            ['tabComponent', { tabComponents: { part } }, 'part'],
            ['defaultTabComponent', { defaultTabComponent: part }, undefined],
        ])('a tab from %s has its values from the first render', async (_, setup, tabComponent) => {
            const api = await mount({
                ...setup,
                whenReady: (api) =>
                    api.addPanel({
                        id: 'p1',
                        component: 'blank',
                        tabComponent,
                        params: { label: 'one' },
                    }),
            });

            expect(rendered()).toEqual(['p1|one']);
            expect(seenOnInit).toEqual([[name, 'p1']]);

            api.getPanel('p1')!.api.updateParameters({ label: 'two' });
            await settle();

            expect(rendered()).toEqual(['p1|two']);
        });
    });

    test('a panel added from an effect has its values', async () => {
        const label = signal<string | undefined>(undefined);
        const api = await mount({ components: { part: RequiredPart } });
        const ref = TestBed.runInInjectionContext(() =>
            effect(() => {
                const value = label();
                if (value) {
                    api.addPanel({
                        id: value,
                        component: 'part',
                        params: { label: value },
                    });
                }
            })
        );

        label.set('one');
        await settle();
        expect(rendered()).toEqual(['one|one']);

        // the panel's own signals must not make the effect run again
        api.getPanel('one')!.api.updateParameters({ label: 'two' });
        await settle();
        expect(rendered()).toEqual(['one|two']);

        ref.destroy();
    });

    test.each([
        ['decorator', DecoratorWatermark],
        ['signal', SignalWatermark],
    ])('a watermark with %s inputs has its values', async (_, component) => {
        const api = await mount({ watermarkComponent: component });

        expect(rendered()).toEqual([api.id]);
    });

    test.each([
        ['decorator', DecoratorActions],
        ['signal', SignalActions],
    ])('header actions with %s inputs follow the group', async (_, component) => {
        const api = await mount({
            rightHeaderActionsComponent: component,
            whenReady: (api) => {
                api.addPanel({ id: 'p1', component: 'blank' });
                api.addPanel({ id: 'p2', component: 'blank' });
            },
        });

        expect(rendered()).toEqual(['2|p2']);

        api.addPanel({ id: 'p3', component: 'blank', inactive: true });
        await settle();
        expect(rendered()).toEqual(['3|p2']);

        api.getPanel('p1')!.api.setActive();
        await settle();
        expect(rendered()).toEqual(['3|p1']);
    });

    // The browser copies the ghost as soon as `dragstart` has been handled.
    test.each([
        ['decorator', DecoratorGhost],
        ['signal', SignalGhost],
    ])('a drag ghost with %s inputs is drawn at once', async (_, component) => {
        await mount({
            groupDragGhostComponent: component,
            whenReady: (api) => {
                api.addPanel({ id: 'p1', component: 'blank' });
                api.addPanel({ id: 'p2', component: 'blank' });
            },
        });

        const event = new Event('dragstart', { bubbles: true });
        Object.assign(event, {
            dataTransfer: {
                items: [],
                setData: jest.fn(),
                setDragImage: jest.fn(),
            },
        });
        fixture.nativeElement
            .querySelector('.dv-void-container')
            .dispatchEvent(event);

        expect(document.querySelector('.ghost')?.textContent).toBe('2');
    });

    test('a tab group chip with signal inputs follows the tab group', async () => {
        const api = await mount({
            tabGroupChipComponent: SignalChip,
            whenReady: (api) => {
                const panel = api.addPanel({ id: 'p1', component: 'blank' });
                const tabGroup = api.createTabGroup({
                    groupId: panel.group.id,
                    label: 'first',
                });
                api.addPanelToTabGroup({
                    groupId: panel.group.id,
                    tabGroupId: tabGroup.id,
                    panelId: 'p1',
                });
            },
        });

        expect(rendered()).toEqual(['first']);

        api.getTabGroupForPanel({
            groupId: api.getPanel('p1')!.group.id,
            panelId: 'p1',
        })!.setLabel('second');
        await settle();

        expect(rendered()).toEqual(['second']);
    });
});
