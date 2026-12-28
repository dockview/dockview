import '../../index';
import * as core from 'dockview-core';
import { mockPopoutWindows } from '../../../../dockview-core/src/__tests__/__test_utils__/layoutActions';
import { read, diff } from './dockFuzz';
const { DockviewComponent, themeLight, themeDark } = core as any;
const w = (ms = 15) => new Promise((r) => setTimeout(r, ms));
const lines: string[] = [];
afterAll(() => require('fs').writeFileSync(process.env.OUT!, lines.join('\n') + '\n'));
const el = (c: string) => { const e = document.createElement('div'); e.className = c; return e; };
const OPT: Record<string, any> = {
    proportionalLayout: false, visibilityDistribution: 'neighbour', disableSashDoubleClick: true, hideBorders: true,
    singleTabMode: 'fullwidth', disableFloatingGroups: true, floatingGroupBounds: 'boundedWithinViewport',
    floatingGroupDragHandle: true, defaultRenderer: 'always', defaultHeaderPosition: 'left', locked: true, disableDnd: true,
    dndStrategy: 'pointer', className: 'x-test', noPanelsOverlay: 'emptyGroup', theme: themeDark, disableTabsOverflowList: true,
    overflow: { mode: 'wrap' }, scrollbars: 'native', tabGroupAccent: 'off', tabGroupColors: [{ id: 'zz', value: 'red', label: 'Z' }],
    messages: { closeTab: () => 'CLOSE!' }, keyboardNavigation: true, layoutHistory: { enabled: true }, autoHideEdgeGroups: true,
    dockToEdgeGroups: true, edgeGroupPeek: { openOn: 'hover' }, pinnedTabs: { enabled: true, mode: 'separate-row' }, smartGuides: { enabled: true },
    dndCompass: true, dndEdges: false, tabCloseGestures: { middleClick: false }, announcements: true, disableAutoResizing: true,
    createTabGroupChipComponent: () => ({ element: el('my-chip'), init: () => {}, dispose: () => {} }), debug: true,
};
const build = async (options: object) => {
    mockPopoutWindows();
    const container = document.createElement('div'); document.body.append(container);
    const d = new DockviewComponent(container, { createComponent: () => ({ element: el('c'), init: () => {} }), theme: themeLight, ...options });
    d.layout(1000, 600); return { d, container };
};
const fill = async (d: any) => {
    const add = (id: string, o: any = {}) => d.api.addPanel({ id, component: 'default', ...o });
    d.api.addEdgeGroup('left', { id: 'edge', initialSize: 200 });
    add('e', { position: { referenceGroup: 'edge' } });
    add('a', { position: { direction: 'right' } }); add('b', { position: { referencePanel: 'a' } }); add('c', { position: { referencePanel: 'a', direction: 'right' } });
    add('f', { floating: { width: 300, height: 200 } });
    const groupId = d.api.getPanel('a').group.id; const tg = d.api.createTabGroup({ groupId, label: 'g' });
    d.api.addPanelToTabGroup({ groupId, tabGroupId: tg.id, panelId: 'a' });
    d.api.addGroup({ referencePanel: 'c', direction: 'below' });
    await w();
};
const html = (c: HTMLElement) => c.innerHTML.replace(/dv-(tab|tabpanel|[a-z-]+?)-\d+/g, 'dv-$1-N').replace(/(id|for|aria-\w+)="[^"]*\d[^"]*"/g, '$1=N').replace(/class="([^"]*)"/g, (_, k) => `class="${k.trim().split(/\s+/).sort().join(' ')}"`).replace(/z-index: calc\([^;]*;/g, '').replace(/left: 0px; width: 0px; display: none;/g, 'display: none;').replace(/ style="(display: none;)?"/g, '').replace(/ class=""/g, '').replace(/></g, '>\n<');
const firstDiff = (a: string, b: string) => { const x = a.split('\n'), y = b.split('\n'); const i = x.findIndex((l, n) => l !== y[n]); const k = i < 0 ? x.length : i; const n = x.filter((l, q) => l !== y[q]).length; return `(${n} lines)\n      want ${x[k]?.slice(0, 230)}\n      got  ${y[k]?.slice(0, 230)}`; };
const quiet = () => { for (const k of ['warn', 'error', 'log'] as const) jest.spyOn(console, k).mockImplementation(() => {}); };
beforeEach(() => { quiet(); document.body.replaceChildren(); });
test.each(Object.keys(OPT))('%s', async (key) => {
    const value = OPT[key]; const all: any[] = [];
    try {
        const A = await build({ [key]: value }); await fill(A.d); all.push(A);
        const base = await build({}); await fill(base.d); all.push(base);
        const before = html(base.container);
        base.d.updateOptions({ [key]: value }); await w();
        const want = html(A.container), got = html(base.container);
        if (want !== got) lines.push(`LATE   ${key}: ${firstDiff(want, got)}`);
        const x = diff(read(A.d), read(base.d)); if (x) lines.push(`LATEJSON ${key}: ${x}`);
        base.d.updateOptions({ [key]: key === 'theme' ? themeLight : undefined }); await w();
        if (html(base.container) !== before) lines.push(`BACK   ${key}: ${firstDiff(before, html(base.container))}`);
        A.d.updateOptions({ [key]: value }); await w();
        if (html(A.container) !== want) lines.push(`SAME   ${key}: ${firstDiff(want, html(A.container))}`);
    } catch (e: any) { lines.push(`THROW  ${key}: ${e.stack.split('\n').slice(0, 4).join(' | ')}`); }
    for (const x of all) try { x.d.dispose(); } catch (e: any) { lines.push(`DISPOSE ${key}: ${e.message}`); }
});
test('dispose leaves nothing', async () => {
    const live = new Map<string, number>(); const undo: any[] = [];
    for (const [name, t] of [['window', window], ['document', document], ['body', document.body], ['html', document.documentElement]] as any) {
        const add = t.addEventListener, rem = t.removeEventListener; const keys = new Set();
        const id = new Map<any, number>(); const K = (ty: string, f: any, o: any) => { if (!id.has(f)) id.set(f, id.size); return `${ty}|${id.get(f)}|${typeof o === 'boolean' ? o : !!o?.capture}`; };
        t.addEventListener = function (ty: string, f: any, o: any) { const k = K(ty, f, o); if (!keys.has(k)) { keys.add(k); live.set(`${name}:${ty}`, (live.get(`${name}:${ty}`) ?? 0) + 1); } return add.call(this, ty, f, o); };
        t.removeEventListener = function (ty: string, f: any, o: any) { if (keys.delete(K(ty, f, o))) live.set(`${name}:${ty}`, live.get(`${name}:${ty}`)! - 1); return rem.call(this, ty, f, o); };
        undo.push(() => { t.addEventListener = add; t.removeEventListener = rem; });
    }
    for (const key of ['none', ...Object.keys(OPT)]) {
        live.clear(); document.body.replaceChildren(); const cls = document.body.className + document.documentElement.className;
        const headBefore = document.head.innerHTML;
        const { d, container } = await build(key === 'none' ? {} : { [key]: OPT[key] }); await fill(d);
        d.api.getPanel('b').api.setRenderer('always'); if (!OPT[key] || key !== 'x') { try { await d.api.addPopoutGroup(d.api.getPanel('c').group); } catch {} }
        await w(); d.dispose(); await w();
        const left = [...live].filter(([, n]) => n); if (left.length) lines.push(`LEAK   ${key}: listeners ${left.join(' ')}`);
        if (container.innerHTML) lines.push(`LEAK   ${key}: container keeps ${container.innerHTML.slice(0, 200)}`);
        const extra = [...document.body.children].filter((x) => x !== container && x.id !== 'dv-popout-window'); if (extra.length) lines.push(`LEAK   ${key}: body keeps ${extra.map((x) => (x as any).outerHTML.slice(0, 140))}`);
        if (cls !== document.body.className + document.documentElement.className) lines.push(`LEAK ${key}: class`);
        if (headBefore !== document.head.innerHTML) lines.push(`LEAK   ${key}: head`);
    }
    undo.forEach((f) => f());
}, 60000);
