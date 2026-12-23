import { describe, test, expect, afterEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { defineComponent, h, onMounted, onUnmounted } from 'vue';
import { DockviewApi, registerModules } from 'dockview';
import DockviewVue from '../dockview/dockview.vue';
import { LazyRenderingModule } from '../../../dockview-enterprise/src/lazyRenderingService';

registerModules([LazyRenderingModule]);

/**
 * `renderer: 'lazy'` with Vue components: a component mounts on its panel's
 * first show, stays mounted while hidden, and a released one mounts afresh.
 */
const log: string[] = [];

const LoggingPanel = defineComponent({
    name: 'LoggingPanel',
    props: ['params'],
    setup(props) {
        const id = props.params.api.id;
        onMounted(() => log.push(`mount:${id}`));
        onUnmounted(() => log.push(`unmount:${id}`));
        return () => h('div', id);
    },
});

describe('dockview-vue lazy renderer', () => {
    let wrapper: ReturnType<typeof mount> | undefined;
    afterEach(() => wrapper?.unmount());

    test('mounts on first show, keeps it mounted, and remounts after release', async () => {
        log.length = 0;
        wrapper = mount(DockviewVue, {
            attachTo: document.body,
            props: { defaultRenderer: 'lazy', lazyRendering: { maxCached: 1 } },
            global: { components: { LoggingPanel } },
        });
        await flushPromises();
        const api = (wrapper.emitted('ready')![0][0] as { api: DockviewApi })
            .api;
        api.layout(1000, 800);
        for (const id of ['a', 'b', 'c']) {
            api.addPanel({
                id,
                component: 'LoggingPanel',
                inactive: id !== 'a',
            });
        }
        await flushPromises();
        expect(log).toEqual(['mount:a']);

        api.getPanel('b')?.api.setActive();
        api.getPanel('a')?.api.setActive();
        await flushPromises();
        expect(log).toEqual(['mount:a', 'mount:b']);

        // a, b hidden with maxCached 1: b, shown least recently, goes
        api.getPanel('c')?.api.setActive();
        await flushPromises();
        expect(log).toEqual(['mount:a', 'mount:b', 'unmount:b', 'mount:c']);

        api.getPanel('b')?.api.setActive();
        await flushPromises();
        expect(log.slice(4).sort()).toEqual(['mount:b', 'unmount:a']);
    });
});
