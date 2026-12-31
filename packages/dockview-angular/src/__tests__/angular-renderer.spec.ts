import { TestBed } from '@angular/core/testing';
import {
    ApplicationRef,
    ChangeDetectionStrategy,
    ChangeDetectorRef,
    Component,
    Directive,
    EnvironmentInjector,
    inject,
    Injector,
    Input,
    input,
    numberAttribute,
    signal,
    TemplateRef,
    ViewChild,
} from '@angular/core';
import { AngularRenderer } from '../lib/utils/angular-renderer';

@Component({
    standalone: false,
    selector: 'test-component',
    template:
        '<div class="test-component">{{ params?.title }} - {{ params?.value }}</div>',
})
class TestComponent {
    @Input() label = 'default';
    params: { title?: string; value?: string } = {};
    api: any = undefined;
    containerApi: any = undefined;
}

@Component({ template: '' })
class ValidatingPanel {
    @Input() label = 'default';
    @Input() category = 'untouched';

    @Input() set params(value: { fail?: boolean }) {
        if (value.fail) {
            throw new Error('Invalid params');
        }
    }

    @Input() set recordId(value: string) {
        if (value === 'bad') {
            throw new Error('Invalid record ID');
        }
    }
}

@Component({ template: '' })
class ThrowingDestroyPanel extends ValidatingPanel {
    ngOnDestroy(): void {
        throw new Error('Destroy failed');
    }
}

@Component({ template: '' })
class DefaultsPanel {
    @Input() plain = 'plain default';
    @Input({ transform: numberAttribute }) size = 5;
    @Input() empty?: string;
    @Input() holder = signal('held');
    readonly fromSignal = input('signal default');
    readonly count = input(7, { transform: numberAttribute });
    readonly needed = input.required<string>();
}

@Component({ template: '' })
class StrictPanel {
    @Input() label = 'default';
    readonly upper = input(undefined, {
        transform: (value: string) => value.toUpperCase(),
    });
}

@Component({ template: '' })
class FrameworkNamesPanel {
    @Input() params?: object;
    @Input() api?: object;
    @Input() group = 'default';
    @Input() panel = 'default';
    @Input() close = 'default';
    @Input() tabGroup = 'default';
    @Input() tabLocation = 'default';
    @Input() componentProps = 'default';
}

@Directive()
class PanelBase {
    @Input('api') service?: object;
}

@Component({ template: '', inputs: ['service: panelService'] })
class AliasedPanel extends PanelBase {}

@Component({
    standalone: false,
    selector: 'test-update-component',
    template: '<div class="test-update-component">Counter: {{ counter }}</div>',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
class TestUpdateComponent {
    private readonly cd: ChangeDetectorRef = inject(ChangeDetectorRef);
    protected counter: number = 0;

    public updateCounter() {
        // use typical OnPush change handling
        this.counter++;
        this.cd.markForCheck();
    }
}

@Component({
    standalone: false,
    selector: 'test-template-holder-component',
    template: `
        <ng-template #template>
            <test-update-component />
        </ng-template>
    `,
})
class TemplateHolderComponent {
    @ViewChild('template', { static: true })
    public template?: TemplateRef<any>;
}

describe('AngularRenderer', () => {
    let injector: Injector;
    let environmentInjector: EnvironmentInjector;
    let application: ApplicationRef;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            declarations: [
                TestComponent,
                TestUpdateComponent,
                TemplateHolderComponent,
            ],
        }).compileComponents();

        injector = TestBed.inject(Injector);
        environmentInjector = TestBed.inject(EnvironmentInjector);
        application = TestBed.inject(ApplicationRef);
    });

    afterEach(() => {
        TestBed.resetTestingModule();
    });

    it('should be testable when Angular dependencies are available', () => {
        expect(injector).toBeDefined();
        expect(environmentInjector).toBeDefined();
        expect(application).toBeDefined();
    });

    it('should initialize and render component', () => {
        const renderer = new AngularRenderer<TestComponent>({
            component: TestComponent,
            injector,
            environmentInjector,
        });

        renderer.init({
            params: { title: 'Updated Title', value: 'test-value' },
            api: {},
            containerApi: {},
        });
        application.tick(); // trigger change detection

        expect(renderer.element).toBeTruthy();
        // element is now the OnPush boundary wrapper hosting the component
        expect(renderer.element.querySelector('test-component')).toBeTruthy();
        expect(renderer.element.innerHTML).toContain(
            'Updated Title - test-value'
        );
    });

    it('should update component properties', () => {
        const renderer = new AngularRenderer<TestComponent>({
            component: TestComponent,
            injector,
            environmentInjector,
        });

        renderer.init({
            params: { title: 'Initial Title' },
            api: {},
            containerApi: {},
        });
        renderer.update({
            params: { title: 'Updated Title', value: 'new-value' },
        });
        application.tick(); // trigger change detection

        expect(renderer.element).toBeTruthy();
        expect(renderer.element.innerHTML).toContain(
            'Updated Title - new-value'
        );
    });

    it('should dispose correctly', () => {
        const renderer = new AngularRenderer<TestComponent>({
            component: TestComponent,
            injector,
            environmentInjector,
        });

        renderer.init({ params: { title: 'Test Title' } });
        const element = renderer.element;

        expect(element).toBeTruthy();

        renderer.dispose();

        // Element reference is intentionally retained after dispose so that
        // dockview's overlay teardown can still detach the node from its
        // parent without the getter throwing mid-cascade. See issue #1220.
        expect(renderer.element).toBe(element);
        expect(renderer.component).toBeNull();
        expect(renderer.view).toBeNull();
    });

    it('should still expose its element after dispose (regression #1220)', () => {
        // Reproduces the disposal-order bug from issue #1220: dockview-core's
        // OverlayRenderContainer reads `panel.view.content.element` while
        // tearing down its own disposables, by which point the renderer has
        // already been disposed.
        const renderer = new AngularRenderer<TestComponent>({
            component: TestComponent,
            injector,
            environmentInjector,
        });

        renderer.init({ params: { title: 'Test Title' } });
        renderer.dispose();

        expect(() => renderer.element).not.toThrow();
        expect(renderer.element).toBeInstanceOf(HTMLElement);
    });

    it('still throws from the element getter when accessed before init', () => {
        const renderer = new AngularRenderer<TestComponent>({
            component: TestComponent,
            injector,
            environmentInjector,
        });

        expect(() => renderer.element).toThrow(
            'Angular renderer not initialized'
        );
    });

    it('should handle component creation errors gracefully', () => {
        jest.spyOn(console, 'error').mockImplementation();

        const renderer = new AngularRenderer({
            component: null as never,
            injector,
            environmentInjector,
        });

        expect(() => {
            renderer.init({});
        }).toThrow();
    });

    it.each([
        ValidatingPanel,
        ThrowingDestroyPanel,
    ])('releases the view and preserves the initial input error for %p', (component) => {
        const renderer = new AngularRenderer({
            component,
            injector,
            bindComponentParams: true,
        });
        const before = application.viewCount;
        const log = jest.spyOn(console, 'error').mockImplementation();
        try {
            expect(() =>
                renderer.init({ params: { recordId: 'bad' } })
            ).toThrow('Invalid record ID');
            expect(application.viewCount).toBe(before);
            expect(renderer.component).toBeNull();
        } finally {
            log.mockRestore();
            renderer.dispose();
        }
    });

    it('should not throw when updating after dispose', () => {
        const renderer = new AngularRenderer<TestComponent>({
            component: TestComponent,
            injector,
            environmentInjector,
        });

        renderer.init({ params: { title: 'Test Title' } });
        renderer.dispose();

        expect(() => {
            renderer.update({ params: { title: 'Updated Title' } });
        }).not.toThrow();
    });

    it('should handle multiple dispose calls', () => {
        const renderer = new AngularRenderer<TestComponent>({
            component: TestComponent,
            injector,
            environmentInjector,
        });

        renderer.init({ params: { title: 'Test Title' } });

        expect(() => {
            renderer.dispose();
            renderer.dispose();
            renderer.dispose();
        }).not.toThrow();
    });

    it('should render view from template', () => {
        const templateRenderer = new AngularRenderer({
            component: TemplateHolderComponent,
            injector,
            environmentInjector,
        });
        templateRenderer.init({});
        const template = (
            templateRenderer.component.instance as TemplateHolderComponent
        ).template;

        expect(template).toBeDefined();

        const renderer = new AngularRenderer({
            component: template,
            injector: templateRenderer.component.injector, // use container injector to ensure we have a view
        });
        renderer.init({});
        application.tick();

        expect(renderer.element.innerHTML).toContain('Counter: 0');
    });

    it('should render when component is marked for change detection', () => {
        const renderer = new AngularRenderer<TestUpdateComponent>({
            component: TestUpdateComponent,
            injector,
            environmentInjector,
        });

        renderer.init({});
        application.tick(); // trigger change detection

        expect(renderer.element.innerHTML).toContain('Counter: 0');
        renderer.component.instance.updateCounter();
        application.tick();
        expect(renderer.element.innerHTML).toContain('Counter: 1');
    });

    it('should only forward params, api, and containerApi from init', () => {
        const renderer = new AngularRenderer<TestComponent>({
            component: TestComponent,
            injector,
            environmentInjector,
        });

        renderer.init({
            params: { title: 'Hello' },
            api: { mockApi: true },
            containerApi: { mockContainerApi: true },
            title: 'should-be-filtered',
        });
        application.tick();

        const instance = renderer.component.instance;
        expect(instance.params).toEqual({ title: 'Hello' });
        expect(instance.api).toEqual({ mockApi: true });
        expect(instance.containerApi).toEqual({ mockContainerApi: true });
        expect((instance as any).title).toBeUndefined();
    });

    it('keeps named inputs when params are omitted and restores their defaults on removal', () => {
        const renderer = new AngularRenderer({
            component: TestComponent,
            injector,
            bindComponentParams: true,
        });
        renderer.init({ params: { label: 'custom' } });
        const instance = renderer.component!.instance;
        expect(instance.label).toBe('custom');

        renderer.update({ api: {} });
        expect(instance.label).toBe('custom');

        renderer.update({ params: undefined });
        expect(instance.label).toBe('default');
        renderer.dispose();
    });

    it('tracks only applied named inputs after a failed update', () => {
        const renderer = new AngularRenderer({
            component: ValidatingPanel,
            injector,
            bindComponentParams: true,
        });
        renderer.init({ params: { label: 'old' } });
        const panel = renderer.component!.instance;
        expect(panel.label).toBe('old');

        expect(() =>
            renderer.update({ params: { fail: true, category: 'new' } })
        ).toThrow('Invalid params');
        renderer.update({ params: {} });
        expect(panel.label).toBe('default');
        expect(panel.category).toBe('untouched');
        renderer.dispose();
    });

    it('restores an input applied before a later setter failed', () => {
        const renderer = new AngularRenderer({
            component: ValidatingPanel,
            injector,
            bindComponentParams: true,
        });
        renderer.init({ params: {} });
        const panel = renderer.component!.instance;
        expect(() =>
            renderer.update({ params: { label: 'applied', recordId: 'bad' } })
        ).toThrow('Invalid record ID');
        expect(panel.label).toBe('applied');

        renderer.update({ params: {} });
        expect(panel.label).toBe('default');
        renderer.dispose();
    });

    it('restores the default of each kind of input when its param is removed', () => {
        const renderer = new AngularRenderer({
            component: DefaultsPanel,
            injector,
            bindComponentParams: true,
        });
        const values = () => {
            const panel = renderer.component!.instance;
            return [
                panel.plain,
                panel.size,
                panel.empty,
                panel.fromSignal(),
                panel.count(),
                panel.needed(),
            ];
        };
        const params = {
            plain: 'a',
            size: '1',
            empty: 'b',
            fromSignal: 'c',
            count: '2',
            needed: 'd',
        };
        // Twice: a param set again after its removal is removed again.
        renderer.init({ params });
        for (let i = 0; i < 2; i++) {
            expect(values()).toEqual(['a', 1, 'b', 'c', 2, 'd']);
            renderer.update({ params: {} });
            expect(values()).toEqual([
                'plain default',
                5,
                undefined,
                'signal default',
                7,
                undefined,
            ]);
            renderer.update({ params });
        }
        renderer.dispose();
    });

    it('restores the same signal when it is the default of a decorator input', () => {
        const renderer = new AngularRenderer({
            component: DefaultsPanel,
            injector,
            bindComponentParams: true,
        });
        renderer.init({ params: { needed: 'a' } });
        const panel = renderer.component!.instance;
        const original = panel.holder;
        renderer.update({ params: { needed: 'a', holder: signal('other') } });
        expect(panel.holder()).toBe('other');
        renderer.update({ params: { needed: 'a' } });
        expect(panel.holder).toBe(original);
        renderer.dispose();
    });

    it('does not retry a removal that the input rejects', () => {
        const renderer = new AngularRenderer({
            component: StrictPanel,
            injector,
            bindComponentParams: true,
        });
        renderer.init({ params: { upper: 'a' } });
        const panel = renderer.component!.instance;
        expect(() => renderer.update({ params: {} })).toThrow(TypeError);

        renderer.update({ params: { label: 'next' } });
        expect(panel.label).toBe('next');
        renderer.update({ params: { upper: 'b' } });
        expect(panel.upper()).toBe('B');
        renderer.dispose();
    });

    it('reserves only the inputs that dockview provides to the component', () => {
        const names = {
            group: 'a',
            panel: 'b',
            close: 'c',
            tabGroup: 'd',
            tabLocation: 'e',
            componentProps: 'f',
        };
        const renderer = new AngularRenderer({
            component: FrameworkNamesPanel,
            injector,
            bindComponentParams: true,
        });
        const api = { id: 'panel' };
        renderer.init({ api, params: { ...names, api: 'custom' } });
        expect(renderer.component!.instance).toMatchObject({ ...names, api });

        renderer.update({ params: { group: 'g', api: 'custom' } });
        expect(renderer.component!.instance).toMatchObject({
            group: 'g',
            panel: 'default',
            api,
        });
        renderer.dispose();
    });

    it('protects the panel API through an inherited input alias', () => {
        const renderer = new AngularRenderer({
            component: AliasedPanel,
            injector,
            bindComponentParams: true,
        });
        const api = { id: 'panel' };
        renderer.init({ api, params: { panelService: 'custom' } });
        expect(renderer.component!.instance.service).toBe(api);
        renderer.dispose();
    });

    it('forwards tabLocation from tab init parameters', () => {
        const renderer = new AngularRenderer<TestComponent>({
            component: TestComponent,
            injector,
            environmentInjector,
        });

        renderer.init({
            params: {},
            api: {},
            containerApi: {},
            tabLocation: 'headerOverflow',
        });

        expect((renderer.component!.instance as any).tabLocation).toBe(
            'headerOverflow'
        );
    });

    it('forwards extraInputs that are present and skips those that are not', () => {
        const renderer = new AngularRenderer<TestComponent>({
            component: TestComponent,
            injector,
            environmentInjector,
            extraInputs: ['title', 'absent'],
        });

        renderer.init({ params: {}, api: {}, title: 'Pane Title' });

        const instance = renderer.component!.instance as any;
        expect(instance.title).toBe('Pane Title');
        expect('absent' in instance).toBe(false);

        // a re-init re-reads the same key set
        renderer.init({ params: {}, api: {}, title: 'Renamed' });
        expect(instance.title).toBe('Renamed');
    });
});
