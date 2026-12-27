import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
    ApplicationRef,
    Component,
    Input,
    OnDestroy,
    OnInit,
} from '@angular/core';
import { DockviewApi, IDockviewPanelProps, registerModules } from 'dockview';
import { LazyRenderingModule } from '../../../dockview-enterprise/src/lazyRenderingService';
import { DockviewAngularComponent } from '../lib/dockview/dockview-angular.component';

registerModules([LazyRenderingModule]);

const log: string[] = [];

@Component({
    standalone: true,
    selector: 'logging-panel',
    template: '<div class="logging-panel"></div>',
})
class LoggingPanelComponent implements OnDestroy {
    private id: string | undefined;

    @Input() set api(api: IDockviewPanelProps['api']) {
        if (this.id === undefined) {
            this.id = api.id;
            log.push(`mount:${api.id}`);
        }
    }

    ngOnDestroy(): void {
        log.push(`unmount:${this.id}`);
    }
}

/**
 * `renderer: 'lazy'` with Angular components: a component is created on its
 * panel's first show, kept while hidden, and a released one is created afresh.
 */
describe('dockview-angular lazy renderer', () => {
    let fixture: ComponentFixture<DockviewAngularComponent>;

    afterEach(() => {
        fixture.componentInstance.getDockviewApi()?.dispose();
        fixture.destroy();
    });

    it('creates on first show, keeps it, and creates it again after release', async () => {
        log.length = 0;
        TestBed.configureTestingModule({ imports: [DockviewAngularComponent] });
        fixture = TestBed.createComponent(DockviewAngularComponent);
        const appRef = TestBed.inject(ApplicationRef);
        fixture.componentRef.setInput('components', {
            logging: LoggingPanelComponent,
        });
        fixture.componentRef.setInput('defaultRenderer', 'lazy');
        fixture.componentRef.setInput('lazyRendering', { maxCached: 1 });
        fixture.detectChanges();
        const api = fixture.componentInstance.getDockviewApi() as DockviewApi;
        api.layout(500, 500);

        for (const id of ['a', 'b', 'c']) {
            api.addPanel({ id, component: 'logging', inactive: id !== 'a' });
        }
        appRef.tick();
        expect(log).toEqual(['mount:a']);

        api.getPanel('b')?.api.setActive();
        api.getPanel('a')?.api.setActive();
        appRef.tick();
        expect(log).toEqual(['mount:a', 'mount:b']);

        // a, b hidden with maxCached 1: b, shown least recently, goes once
        // c is shown
        api.getPanel('c')?.api.setActive();
        await Promise.resolve();
        appRef.tick();
        expect(log).toEqual(['mount:a', 'mount:b', 'mount:c', 'unmount:b']);

        api.getPanel('b')?.api.setActive();
        await Promise.resolve();
        appRef.tick();
        expect(log.slice(4).sort()).toEqual(['mount:b', 'unmount:a']);
    });
});
