import {
    DockviewApi,
    DockviewComponent,
    DockviewComponentOptions,
    DockviewOptions,
    themeDark,
    themeLight,
} from 'dockview-core';
import { setupMockWindow } from '../../../dockview-core/src/__tests__/__mocks__/mockWindow';
import '../index';

const element = (className: string) => {
    const el = document.createElement('div');
    el.className = className;
    return el;
};

const openWindow = () => Object.assign(setupMockWindow(), { focus: () => {} });

/** A value other than the default for every option. Typed so that a new option
 *  does not compile until it is added. */
const OPTIONS: Required<DockviewOptions> = {
    disableAutoResizing: true,
    proportionalLayout: false,
    visibilityDistribution: 'proportional',
    disableSashDoubleClick: true,
    hideBorders: true,
    singleTabMode: 'fullwidth',
    disableFloatingGroups: true,
    floatingGroupBounds: 'boundedWithinViewport',
    transformFloatingGroupDrag: () => undefined,
    smartGuides: { enabled: true },
    floatingGroupDragHandle: 'tabbar',
    popoutUrl: '/other.html',
    popoutWindowFactory: () => openWindow(),
    popoutWindowFeatures: { marker: 1 },
    disablePopoutStyleSync: true,
    nonce: 'nonce',
    defaultRenderer: 'always',
    deferContent: () => true,
    lazyRendering: { maxCached: 1 },
    defaultHeaderPosition: 'left',
    debug: true,
    locked: true,
    disableDnd: true,
    dndStrategy: 'pointer',
    className: 'my-class',
    noPanelsOverlay: 'emptyGroup',
    closeEmptyGroups: false,
    removeSizing: 'adjacent',
    groupIdGenerator: () => 'generated',
    dndEdges: false,
    dropPositionResolver: () => null,
    dndCompass: true,
    dropSizing: 'distribute',
    theme: themeDark,
    disableTabsOverflowList: true,
    overflow: { mode: 'wrap' },
    scrollbars: 'native',
    getTabContextMenuItems: () => [],
    getTabGroupChipContextMenuItems: () => [],
    createTabGroupChipComponent: () => ({
        element: element('my-chip'),
        init: () => {},
        dispose: () => {},
    }),
    createGroupDragGhostComponent: () => ({
        element: element('my-ghost'),
        init: () => {},
    }),
    dropOverlayModel: () => undefined,
    announcements: true,
    getAnnouncement: () => 'announcement',
    announcer: () => {},
    messages: { closeTab: () => 'Schließen' },
    keyboardNavigation: true,
    tabCloseGestures: { middleClick: false },
    layoutHistory: { enabled: true },
    autoHideEdgeGroups: true,
    dockToEdgeGroups: true,
    edgeGroupPeek: { openOn: 'hover' },
    tabGroupColors: [{ id: 'red', value: 'red', label: 'Red' }],
    tabGroupAccent: 'off',
    pinnedTabs: { enabled: true, mode: 'separate-row' },
};

/** Read when a panel or group is added, a popout opens or a group empties, so
 *  what is open stays as it is. */
const READ_LATER: (keyof DockviewOptions)[] = [
    'disableFloatingGroups',
    'defaultRenderer',
    'deferContent',
    'defaultHeaderPosition',
    'groupIdGenerator',
    'closeEmptyGroups',
    'disablePopoutStyleSync',
];

/** Tab strips are measured and drawn on the frames after a change. */
async function drawn(): Promise<void> {
    for (let i = 0; i < 2; i++) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
    }
}

/** A dock with groups in the grid, an edge group, a floating window and a
 *  popout window, and a tab group, so each option has all of them to reach. */
async function createDock(
    options: Partial<DockviewComponentOptions>
): Promise<DockviewComponent> {
    const container = element('container');
    document.body.appendChild(container);
    const dockview = new DockviewComponent(container, {
        createComponent: () => ({
            element: element('content'),
            init: () => {},
        }),
        theme: themeLight,
        ...options,
    });
    dockview.layout(1000, 600);

    const api = new DockviewApi(dockview);
    const add = (id: string, position?: object, floating?: object) =>
        api.addPanel({
            id,
            component: 'default',
            position,
            floating,
        } as Parameters<typeof api.addPanel>[0]);

    api.addEdgeGroup('left', { id: 'edge', initialSize: 200 });
    add('e', { referenceGroup: 'edge' });
    const a = add('a', { direction: 'right' });
    add('b', { referencePanel: 'a' });
    add('c', { referencePanel: 'a', direction: 'right' });
    add('d', { referencePanel: 'c', direction: 'below' });
    add('f', undefined, { width: 300, height: 200 });
    add('g', { referencePanel: 'f', direction: 'right' });
    const groupId = a.group.id;
    const { id: tabGroupId } = api.createTabGroup({ groupId, label: 'group' });
    api.addPanelToTabGroup({ groupId, tabGroupId, panelId: 'a' });
    api.addGroup({ referencePanel: 'c', direction: 'left' });
    // from a floating window, so that leaving it resizes nothing in the grid
    const p = add('p', undefined, { width: 300, height: 200 });
    expect(await api.addPopoutGroup(p)).toBe(true);
    add('q', { referencePanel: 'p', direction: 'right' });
    await drawn();
    return dockview;
}

/** The HTML of the dock and its popout window, without what differs between
 *  two docks that look the same. */
function htmlOf(dockview: DockviewComponent): string[] {
    const popout = dockview.getGroupPanel('p')!.group.element.getRootNode();
    const container = dockview.element.closest('.container')!;
    return [container, popout].flatMap((node) => {
        const root = node.cloneNode(true) as HTMLElement;
        for (const el of Array.from(root.querySelectorAll<HTMLElement>('*'))) {
            normalize(el);
        }
        const html = Array.from(root.childNodes, (child) =>
            child instanceof Element ? child.outerHTML : child.textContent
        );
        return html.join('').replace(/></g, '>\n<').split('\n');
    });
}

function normalize(el: HTMLElement): void {
    for (const name of [
        'id',
        'for',
        'aria-controls',
        'aria-labelledby',
        'data-dv-overlay-level',
    ]) {
        el.removeAttribute(name);
    }
    if (el.classList.contains('dv-live-region')) {
        // what was announced before the change
        el.textContent = '';
    }
    el.setAttribute('class', Array.from(el.classList).sort().join(' '));
    el.style.zIndex = '';
    if (el.style.display === 'none') {
        el.setAttribute('style', 'display: none;');
    }
    for (const name of ['class', 'style']) {
        if (!el.getAttribute(name)) {
            el.removeAttribute(name);
        }
    }
}

describe('updateOptions reaches what is open', () => {
    let docks: DockviewComponent[];

    const open = async (options: Partial<DockviewComponentOptions>) => {
        const dockview = await createDock(options);
        docks.push(dockview);
        return dockview;
    };

    beforeEach(() => {
        docks = [];
        window.open = openWindow;
        jest.spyOn(console, 'warn').mockImplementation(() => {});
    });

    afterEach(() => {
        for (const dockview of docks) {
            dockview.dispose();
            document.body.replaceChildren();
        }
        jest.restoreAllMocks();
    });

    const keys = Object.keys(OPTIONS) as (keyof DockviewOptions)[];
    const live = keys.filter((key) => !READ_LATER.includes(key));

    test.each(
        live
    )('%s: set later is the same as set at the start', async (key) => {
        const atStart = await open({ [key]: OPTIONS[key] });
        const later = await open({});

        later.updateOptions({ [key]: OPTIONS[key] });
        await drawn();

        expect(htmlOf(later)).toEqual(htmlOf(atStart));
    });

    test.each(live)('%s: unset later is the same as never set', async (key) => {
        const never = await open({});
        const unset = await open({ [key]: OPTIONS[key] });

        unset.updateOptions({
            [key]: key === 'theme' ? themeLight : undefined,
        });
        await drawn();

        expect(htmlOf(unset)).toEqual(htmlOf(never));
    });

    test.each(READ_LATER)('%s: leaves what is open alone', async (key) => {
        const dockview = await open({});
        const before = htmlOf(dockview);

        dockview.updateOptions({ [key]: OPTIONS[key] });
        await drawn();

        expect(htmlOf(dockview)).toEqual(before);
    });
});
